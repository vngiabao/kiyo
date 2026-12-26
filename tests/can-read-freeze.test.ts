import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { createEmptyCard, State } from "ts-fsrs";
import { characters } from "../src/hanzi";
import { CAN_READ_FROZEN_ID, frozenCanReadIds, legacyCharStatus, statusFor } from "../src/can-read";
import type { Memory } from "../src/types";

// The new "Can read" rule must never lower the count a long-time
// learner already sees. A synthetic record shaped like a real one (never a live one).
const DAY = 86_400_000;
const now = new Date(2026, 11, 25, 20).getTime();
function memory(phraseId: string, modality: "reading" | "listening", state: State, successes: number, reps: number, stability: number): Memory {
  const card = { ...createEmptyCard(new Date(now - 30 * DAY)), state, reps, stability, due: new Date(now + DAY), last_review: new Date(now - DAY) };
  return { id: `${phraseId}:${modality}`, phraseId, modality, card, due: card.due.getTime(), successes, failures: 0, lastEvidence: now - DAY };
}
/** 240 characters: half with one reading success still in Learning (the old rule's "Can read"), the rest mixed. */
function longTimeRecord() {
  const out: Memory[] = [];
  characters.slice(0, 240).forEach((c, i) => {
    const kind = i % 8;
    if (kind < 4) out.push(memory(c.id, "reading", State.Learning, 1, 1, 0.4));
    else if (kind === 4) out.push(memory(c.id, "reading", State.Review, 4, 4, 12));
    else if (kind === 5) out.push(memory(c.id, "reading", State.Relearning, 2, 5, 1));
    else if (kind === 6) out.push(memory(c.id, "reading", State.Learning, 0, 1, 0.2));
    else out.push(memory(c.id, "reading", State.Learning, 1, 1, 0.4), memory(c.id, "listening", State.Learning, 1, 1, 0.4));
  });
  return out;
}
const canRead = (s: string) => s === "recognised" || s === "secure";

describe("the frozen “Can read” set", () => {
  it("the first open after the change freezes the old rule's set, once, and the count never drops", async () => {
    const record = longTimeRecord();
    // The database as the old version left it (schema 4, no meta table).
    const old = new Dexie("tingjian-v1");
    old.version(1).stores({ profiles: "id", attempts: "id,phraseId,modality,at", memories: "id,phraseId,modality,due", mistakes: "id,modality,at", sessions: "id,lessonId,completedAt", drafts: "id" });
    old.version(2).stores({ syncState: "id" });
    old.version(3).stores({ savedLines: "id,at", watchLog: "id,at" });
    old.version(4).stores({ personalWords: "id,at", readingSpeed: "id,at" });
    await old.table("memories").bulkPut(record);
    old.close();

    const { db, exportRecord, importRecord } = await import("../src/db");
    const row = await db.meta.get(CAN_READ_FROZEN_ID);
    expect(row).toBeDefined();
    expect(row!.phraseIds).toEqual(frozenCanReadIds(record));

    const reading = new Map(record.filter((m) => m.modality === "reading").map((m) => [m.phraseId, m]));
    const listening = new Map(record.filter((m) => m.modality === "listening").map((m) => [m.phraseId, m]));
    const ids = characters.slice(0, 240).map((c) => c.id);
    const before = ids.filter((id) => canRead(legacyCharStatus(reading.get(id), true))).length;
    const frozen = new Set(row!.phraseIds);
    const after = ids.filter((id) => canRead(statusFor(reading.get(id), listening.get(id), true, frozen.has(id)))).length;
    const ruleAlone = ids.filter((id) => canRead(statusFor(reading.get(id), listening.get(id), true, false))).length;
    expect(before).toBeGreaterThanOrEqual(150);
    expect(after).toBeGreaterThanOrEqual(before);
    // Without the freeze the new rule would have lowered it: the test can tell.
    expect(ruleAlone).toBeLessThan(before);
    // A frozen character keeps the old rule, and can still reach "Know well" by it.
    const grown = { ...reading.get(ids[0])!, successes: 4, card: { ...reading.get(ids[0])!.card, state: State.Review, reps: 4, stability: 9 } };
    expect(statusFor(grown, undefined, true, true)).toBe("secure");

    // A character learned after the change follows the new rule: one first-time success shows "Met".
    const fresh = characters[500];
    const one = memory(fresh.id, "reading", State.Learning, 1, 1, 0.4);
    await db.memories.put(one);
    const later = (await db.meta.get(CAN_READ_FROZEN_ID))!;
    expect(later.phraseIds).not.toContain(fresh.id);
    expect(statusFor(one, undefined, true, false)).toBe("met");
    expect(statusFor(one, memory(fresh.id, "listening", State.Learning, 1, 1, 0.4), true, false)).toBe("recognised");

    // It is never recomputed: reopening keeps the row as it was.
    db.close();
    await db.open();
    expect(await db.meta.get(CAN_READ_FROZEN_ID)).toEqual(later);

    // Export carries the row, and import keeps it (and an older backup gets the old rule over its memories).
    const backup = await exportRecord();
    expect(backup.meta.find((m) => m.id === CAN_READ_FROZEN_ID)?.phraseIds).toEqual(row!.phraseIds);
    await db.meta.clear();
    await importRecord(JSON.parse(JSON.stringify(backup)));
    expect((await db.meta.get(CAN_READ_FROZEN_ID))!.phraseIds).toEqual(row!.phraseIds);
    const { meta: _meta, ...older } = JSON.parse(JSON.stringify(backup));
    await db.meta.clear();
    await importRecord(older);
    expect((await db.meta.get(CAN_READ_FROZEN_ID))!.phraseIds).toEqual(frozenCanReadIds((await db.memories.toArray())));
  });

  it("a saved lesson's new fields are checked on import", async () => {
    const { exportRecord, importRecord } = await import("../src/db");
    const good = await exportRecord();
    const draft = { id: "lesson:read-1", step: 4, stepId: "read-1-c:二-pinyin", outcomes: { "read-1-c:一-meaning": "proven" }, updatedAt: now };
    await expect(importRecord(JSON.parse(JSON.stringify({ ...good, drafts: [draft] })))).resolves.toBeUndefined();
    for (const bad of [
      { ...draft, stepId: 7 },
      { ...draft, stepId: "x".repeat(201) },
      { ...draft, outcomes: { a: "maybe" } },
      { ...draft, outcomes: ["proven"] },
      { ...draft, outcomes: null },
    ])
      await expect(importRecord(JSON.parse(JSON.stringify({ ...good, drafts: [bad] })))).rejects.toThrow("A saved lesson is invalid.");
  });
});
