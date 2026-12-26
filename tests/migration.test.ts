import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, exportRecord, importRecord } from "../src/db";
import { allLessons, exercisesFor, lessonById, packLessons } from "../src/content";
import { updateMemory } from "../src/learning";
import { LEGACY_READ_STEPS, planSteps, resumeIndex, stepKey } from "../src/lesson-flow";
import { levelOf, streakOf } from "../src/progression";
import type { Attempt, Draft, Memory, Session } from "../src/types";

// A synthetic record shaped like a real one made before the change
// (never the learner's live record): finished lessons, a run of study days,
// memories made under the old rules, and drafts saved by step number only.
const DAY = 86_400_000;
const now = new Date(2026, 11, 25, 20).getTime();
const words = packLessons.find((l) => l.packPart === "words" && exercisesFor(l).some((e) => e.kind === "incontext"))!;
const converted = exercisesFor(words).findIndex((e) => e.kind === "incontext");

function oldRecord() {
  const attempts: Attempt[] = [];
  const memories = new Map<string, Memory>();
  const at = (days: number, i: number) => now - days * DAY + i * 60_000;
  const add = (a: Omit<Attempt, "id" | "latencyMs" | "answer" | "expected">) => {
    const full: Attempt = { ...a, id: `a${attempts.length}`, latencyMs: 1500, answer: "x", expected: "x" };
    attempts.push(full);
    const key = `${a.phraseId}:${a.modality}`;
    // Made by the old version: a helped answer made no memory.
    const m = updateMemory(memories.get(key), full, false);
    if (m) memories.set(key, m);
  };
  // Old characters-lesson contexts, from the frozen ids.
  LEGACY_READ_STEPS["read-1"].forEach((context, i) => {
    const key = stepKey(context, "read-1")!;
    add({ phraseId: key.phraseId, modality: "reading", correct: key.role === "meet" ? null : i % 7 !== 3, support: i % 5 === 1 ? "pinyin" : "none", at: at(3, i), context });
  });
  LEGACY_READ_STEPS["read-2"].forEach((context, i) => {
    const key = stepKey(context, "read-2")!;
    if (key.role === "word") return;
    add({ phraseId: key.phraseId, modality: "reading", correct: key.role === "meet" ? null : true, support: "none", at: at(2, i), context });
  });
  add({ phraseId: "hello", modality: "listening", correct: true, support: "none", at: at(1, 0), context: "first-hello-choice" });
  const sessions: Session[] = [
    { id: "s1", lessonId: "read-1", completedAt: at(3, 30), attempts: 16, seconds: 400, kind: "lesson" },
    { id: "s2", lessonId: "read-2", completedAt: at(2, 30), attempts: 13, seconds: 380, kind: "lesson" },
    { id: "s3", lessonId: "first", completedAt: at(1, 30), attempts: 10, seconds: 300, kind: "lesson" },
    { id: "s4", lessonId: words.id, completedAt: at(1, 60), attempts: 12, seconds: 600, kind: "lesson" },
    { id: "s5", lessonId: "listening:first", completedAt: at(0, 1), attempts: 5, seconds: 100, kind: "lesson" },
  ];
  const drafts: Draft[] = [
    { id: "lesson:read-3", step: 7, updatedAt: at(0, 2) },
    { id: `lesson:${words.id}`, step: converted, updatedAt: at(0, 3) },
    { id: "lesson:read-1", step: 25, updatedAt: at(0, 4) },
  ];
  return {
    schemaVersion: 1,
    exportedAt: new Date(now).toISOString(),
    profiles: [],
    attempts,
    memories: [...memories.values()],
    mistakes: [],
    sessions,
    drafts,
  };
}

beforeEach(async () => {
  await db.transaction("rw", db.tables, async () => {
    for (const t of db.tables) await t.clear();
  });
});

describe("records made before the change", () => {
  it("finished lessons stay finished, and the level, streak and memories hold", async () => {
    const record = oldRecord();
    const before = {
      level: levelOf(record.sessions),
      streak: streakOf(record.sessions, record.attempts, now),
      memories: record.memories.length,
    };
    await importRecord(JSON.parse(JSON.stringify(record)));
    const sessions = await db.sessions.toArray();
    const after = levelOf(sessions);
    // Every finished lesson id still exists, so all 4 count.
    for (const s of record.sessions.filter((x) => x.kind === "lesson" && !x.lessonId.includes(":")))
      expect(allLessons.some((l) => l.id === s.lessonId), s.lessonId).toBe(true);
    expect(after.level).toBe(before.level.level);
    expect(after.level).toBe(5);
    expect([...after.finished].sort()).toEqual([...before.level.finished].sort());
    expect(streakOf(sessions, await db.attempts.toArray(), now)).toEqual(before.streak);
    expect(await db.memories.count()).toBe(before.memories);
    // Past rows are kept as they were: nothing is recomputed under the new rule.
    const stored = await db.memories.toArray();
    for (const m of record.memories) {
      const s = stored.find((x) => x.id === m.id)!;
      expect(s.due, m.id).toBe(m.due);
      expect(s.successes, m.id).toBe(m.successes);
      expect(s.failures, m.id).toBe(m.failures);
      expect(s.helped, m.id).toBeUndefined();
    }
  });
  it("old drafts resume at the same content, or the nearest step that still exists", async () => {
    await importRecord(JSON.parse(JSON.stringify(oldRecord())));
    const read3 = (await db.drafts.get("lesson:read-3"))!;
    const plan3 = planSteps(exercisesFor(lessonById["read-3"]), {});
    const old3 = stepKey(LEGACY_READ_STEPS["read-3"][7], "read-3")!;
    expect(plan3[resumeIndex(plan3, read3)].phraseId).toBe(old3.phraseId);
    // The old last step of Count to ten (八, a pick) opens on 八's question.
    const read1 = (await db.drafts.get("lesson:read-1"))!;
    const plan1 = exercisesFor(lessonById["read-1"]);
    expect(plan1[resumeIndex(plan1, read1)].id).toBe("read-1-c:八-count");
    // HSK: the same step number, now the same word asked in its sentence.
    const pack = (await db.drafts.get(`lesson:${words.id}`))!;
    const planP = exercisesFor(words);
    const at = resumeIndex(planP, pack);
    expect(at).toBe(converted);
    expect(planP[at].kind).toBe("incontext");
  });
  it("a new draft (step id and outcomes) survives a backup round trip", async () => {
    const plan = exercisesFor(lessonById["read-1"]);
    await db.drafts.put({ id: "lesson:read-1", step: 4, stepId: plan[4].id, outcomes: { [plan[2].id]: "missed" }, updatedAt: now });
    const backup = JSON.parse(JSON.stringify(await exportRecord()));
    await db.drafts.clear();
    await importRecord(backup);
    const d = (await db.drafts.get("lesson:read-1"))!;
    const replanned = planSteps(plan, d.outcomes);
    expect(replanned[resumeIndex(replanned, d)].id).toBe(plan[4].id);
    expect(replanned.some((e) => e.returnOf === plan[2].id)).toBe(true);
  });
});
