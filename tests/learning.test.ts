import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, saveAttempt, exportRecord, importRecord } from "../src/db";
import { charStatusOf, dailyPlan, HELPED_ANSWERS_SCHEDULE, HELPED_REVIEW_HOLD_MS, scheduler, skillEvidence, updateMemory } from "../src/learning";
import { createEmptyCard, Rating, State, type Card } from "ts-fsrs";
import { parseSrt } from "../src/MediaLab";
import { validateContent } from "../scripts/validate-content";
import { exercisesFor, readingLessons, charactersThrough, phraseById } from "../src/content";
import { levelOf, streakOf } from "../src/progression";
import type { Attempt, Memory } from "../src/types";
const attempt = (overrides: Partial<Attempt> = {}): Attempt => ({
  id: crypto.randomUUID(),
  phraseId: "hello",
  modality: "listening",
  correct: true,
  answer: "Hello",
  expected: "Hello",
  at: Date.now(),
  latencyMs: 1400,
  support: "none",
  context: "test",
  ...overrides,
});
beforeEach(async () => {
  await db.transaction("rw", db.tables, async () => {
    for (const t of db.tables) await t.clear();
  });
});
describe("evidence and memory", () => {
  it("failed listening persists atomically without changing reading memory", async () => {
    await saveAttempt(attempt({ modality: "reading" }));
    const reading = await db.memories.get("hello:reading");
    await saveAttempt(attempt({ correct: false, answer: "Thank you" }));
    expect(await db.memories.get("hello:reading")).toEqual(reading);
    expect((await db.memories.get("hello:listening"))?.failures).toBe(1);
    expect((await db.memories.get("hello:listening"))?.due).toBeGreaterThan(
      Date.now() - 1000,
    );
    expect((await db.mistakes.get("hello:listening"))?.answer).toBe(
      "Thank you",
    );
    expect(await db.attempts.count()).toBe(2);
  });
  it("does not award unaided recognition for captions, pinyin, or self-report", () => {
    // Helped answers schedule a review but never count as a success.
    for (const support of ["transcript", "pinyin", "self-report"] as const) {
      const m = updateMemory(undefined, attempt({ support }))!;
      expect(m.successes).toBe(0);
      expect(m.helped).toBe(1);
      expect(updateMemory(undefined, attempt({ support }), false)).toBeNull();
    }
    expect(
      updateMemory(undefined, attempt({ modality: "speaking" })),
    ).toBeNull();
    expect(
      updateMemory(undefined, attempt({ modality: "conversation" })),
    ).toBeNull();
    expect(updateMemory(undefined, attempt({ modality: "media" }))).toBeNull();
    expect(
      skillEvidence([attempt({ support: "transcript" })], "listening").count,
    ).toBe(0);
  });
  it("replaying a transaction is idempotent", async () => {
    const a = attempt();
    await saveAttempt(a);
    await saveAttempt(a);
    expect(await db.attempts.count()).toBe(1);
    expect((await db.memories.get("hello:listening"))?.successes).toBe(1);
  });
  it("records repeated mistakes and uses real FSRS schedules", async () => {
    await saveAttempt(attempt({ correct: false }));
    await saveAttempt(attempt({ correct: false, at: Date.now() + 600000 }));
    expect((await db.mistakes.get("hello:listening"))?.count).toBe(2);
    const m = await db.memories.get("hello:listening");
    expect(m?.card.reps).toBe(2);
    expect(m?.due).toBeGreaterThan(Date.now() + 600000);
  });
  it("adapts listening allocation only with evidence and preserves duration", () => {
    const evidence = [
      ...Array.from({ length: 3 }, () => attempt({ correct: false })),
      ...Array.from({ length: 3 }, () => attempt({ modality: "reading" })),
    ];
    const base = dailyPlan(30, [], 0),
      adapted = dailyPlan(30, evidence, 4);
    expect(
      adapted.items.find((i) => i.route === "listening")!.minutes,
    ).toBeGreaterThan(base.items.find((i) => i.route === "listening")!.minutes);
    for (const minutes of [10, 20, 30, 45, 60])
      expect(
        dailyPlan(minutes, evidence, 5).items.reduce(
          (n, i) => n + i.minutes,
          0,
        ),
      ).toBe(minutes);
  });
  it("exports and restores review dates as Dates", async () => {
    await saveAttempt(attempt());
    const backup = JSON.parse(JSON.stringify(await exportRecord()));
    await db.memories.clear();
    await importRecord(backup);
    expect((await db.memories.get("hello:listening"))?.card.due).toBeInstanceOf(
      Date,
    );
    await saveAttempt(attempt({ at: Date.now() + 86400000 }));
    expect((await db.memories.get("hello:listening"))?.card.reps).toBe(2);
  });
  it("rejects corrupt backups without partial writes", async () => {
    await saveAttempt(attempt());
    const backup = JSON.parse(JSON.stringify(await exportRecord()));
    backup.memories[0].card.stability = -1;
    await expect(importRecord(backup)).rejects.toThrow("schedule");
    expect(await db.attempts.count()).toBe(1);
  });
});
describe("characters-first track", () => {
  it("meeting a character is exposure, not evidence; reading recognition is scheduled separately", async () => {
    await saveAttempt(attempt({ phraseId: "c:人", modality: "reading", correct: null }));
    expect(await db.memories.get("c:人:reading")).toBeUndefined();
    await saveAttempt(attempt({ phraseId: "c:人", modality: "reading", correct: false, answer: "mouth" }));
    const m = await db.memories.get("c:人:reading");
    expect(m?.failures).toBe(1);
    expect((await db.mistakes.get("c:人:reading"))?.answer).toBe("mouth");
    expect(charStatusOf(m, undefined, true)).toBe("met");
    await saveAttempt(attempt({ phraseId: "c:人", modality: "reading", at: Date.now() + 600000 }));
    // One right answer after a miss is still learning: Met until a review, or a sound success too.
    const after = await db.memories.get("c:人:reading");
    expect(charStatusOf(after, undefined, true)).toBe(after!.card.state === State.Review ? "recognised" : "met");
    await saveAttempt(attempt({ phraseId: "c:人", modality: "listening", at: Date.now() + 700000 }));
    expect(charStatusOf(after, await db.memories.get("c:人:listening"), true)).toBe("recognised");
  });
  it("revealing pinyin makes a reading answer supported practice: it comes back, with no success", () => {
    const m = updateMemory(undefined, attempt({ phraseId: "c:人", modality: "reading", support: "pinyin" }))!;
    expect(m.successes).toBe(0);
    expect(m.card.state).toBe(State.Learning);
  });
  it("every character is met before it is quizzed, and words use only known characters", () => {
    for (const lesson of readingLessons) {
      const met = new Set<string>();
      const known = charactersThrough(lesson.id);
      for (const e of exercisesFor(lesson)) {
        if (e.kind === "meet") met.add(e.phraseId);
        if (["glyph", "pick", "spot", "count", "typemeaning", "typepinyin", "build"].includes(e.kind)) expect(met.has(e.phraseId), e.id).toBe(true);
        if (e.kind === "read")
          for (const ch of phraseById[e.phraseId].hanzi) expect(known.has(ch), e.id).toBe(true);
      }
      expect(met.size).toBe(lesson.phrases.length);
    }
  });
  it("characters-first plans still include listening and speaking every day", () => {
    for (const minutes of [10, 20, 30, 45, 60]) {
      const plan = dailyPlan(minutes, [], 3, "characters");
      expect(plan.items.reduce((n, i) => n + i.minutes, 0)).toBe(minutes);
      for (const route of ["characters", "reading", "listening", "speak"])
        expect(plan.items.find((i) => i.route === route)?.minutes).toBeGreaterThan(0);
    }
  });
});
describe("levels and days in a row", () => {
  const day = 86400000;
  const noon = new Date(2026, 9, 4, 12).getTime();
  it("a level is a finished lesson, counted once; checks and readings don't inflate it", () => {
    const s = (lessonId: string) => ({ lessonId, kind: "lesson" as const });
    expect(levelOf([]).level).toBe(1);
    expect(levelOf([s("read-1"), s("read-1"), s("listening:read-1"), s("read:p-horse"), s("first")]).level).toBe(3);
  });
  it("counts consecutive local study days and keeps yesterday's run alive today", () => {
    const at = (t: number) => ({ at: t });
    expect(streakOf([], [at(noon), at(noon - day), at(noon - 2 * day)], noon)).toEqual({ days: 3, studiedToday: true });
    expect(streakOf([], [at(noon - day), at(noon - 2 * day)], noon)).toEqual({ days: 2, studiedToday: false });
    expect(streakOf([], [at(noon - 3 * day)], noon).days).toBe(0);
    expect(streakOf([{ completedAt: noon }], [], noon).days).toBe(1);
  });
});
describe("curriculum and media", () => {
  // Validates all 144 units; needs more than vitest's default 5 s.
  it("has internally consistent content and answer keys", () =>
    expect(validateContent()).toEqual([]), 120_000); // Slow when the PC is busy with other work; correctness is unchanged.
  it("parses captions with CRLF, Unicode, comma or dot milliseconds", () => {
    expect(
      parseSrt(
        "1\r\n00:00:01,500 --> 00:00:03.000\r\n你好\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n再见",
      ),
    ).toEqual([
      { start: 1.5, end: 3, text: "你好" },
      { start: 3, end: 4, text: "再见" },
    ]);
  });
  it("rejects invalid caption timing", () =>
    expect(parseSrt("1\n00:00:05,000 --> 00:00:01,000\nNo")).toEqual([]));
});
describe("helped answers schedule a review", () => {
  const MIN = 60_000,
    DAY = 86_400_000;
  const t = new Date(2026, 11, 25, 9).getTime();
  const helped = (o: Partial<Attempt> = {}) => attempt({ phraseId: "c:人", modality: "reading", support: "pinyin", at: t, ...o });
  const unaided = (o: Partial<Attempt> = {}) => helped({ support: "none", ...o });
  /** A strong card in Review: stability 60, last seen 10 days ago, due in 50 days. */
  const reviewMemory = (due = t + 50 * DAY): Memory => {
    const card: Card = {
      ...createEmptyCard(new Date(t - 10 * DAY)),
      state: State.Review,
      stability: 60,
      difficulty: 5,
      reps: 6,
      lapses: 0,
      scheduled_days: 60,
      elapsed_days: 10,
      learning_steps: 0,
      last_review: new Date(t - 10 * DAY),
      due: new Date(due),
    };
    return { id: "c:人:reading", phraseId: "c:人", modality: "reading", card, due, successes: 6, failures: 0, lastEvidence: t - 10 * DAY };
  };
  const strength = (c: Card) => [c.stability, c.difficulty, c.reps, c.lapses, c.state, c.last_review?.getTime()];

  it("is on, behind one constant", () => expect(HELPED_ANSWERS_SCHEDULE).toBe(true));
  it("turned off, it is today's rule exactly", () => {
    expect(updateMemory(undefined, helped(), false)).toBeNull();
    expect(updateMemory(reviewMemory(), helped(), false)).toBeNull();
    const old = updateMemory(undefined, unaided(), false);
    expect(updateMemory(undefined, unaided())).toEqual(old);
    expect(old).not.toHaveProperty("helped");
  });
  it("no verdict, speaking, conversation, recall and media still make no memory", () => {
    expect(updateMemory(undefined, helped({ correct: null }))).toBeNull();
    for (const modality of ["speaking", "conversation", "recall", "media"] as const)
      expect(updateMemory(undefined, helped({ modality }))).toBeNull();
  });
  it("no memory yet: comes back like a miss (Again), right or wrong", () => {
    for (const correct of [true, false]) {
      const m = updateMemory(undefined, helped({ correct }))!;
      const expected = scheduler.next(createEmptyCard(new Date(t)), new Date(t), Rating.Again).card;
      expect(m.card.state).toBe(State.Learning);
      expect(m.due).toBe(expected.due.getTime());
      expect(m.due - t).toBeLessThanOrEqual(5 * MIN);
      expect([m.successes, m.failures, m.helped]).toEqual([0, Number(!correct), 1]);
    }
  });
  it("learning or relearning: right is Hard, wrong is Again", () => {
    const learning = updateMemory(undefined, unaided())!;
    const at = new Date(t + 10 * MIN);
    const right = updateMemory(learning, helped({ at: at.getTime() }))!;
    expect(right.card).toEqual(scheduler.next(learning.card, at, Rating.Hard).card);
    expect([right.successes, right.failures, right.helped]).toEqual([1, 0, 1]);
    const wrong = updateMemory(learning, helped({ at: at.getTime(), correct: false }))!;
    expect(wrong.card).toEqual(scheduler.next(learning.card, at, Rating.Again).card);
    expect([wrong.successes, wrong.failures]).toEqual([1, 1]);
    const lapsed = updateMemory(reviewMemory(), unaided({ correct: false }))!;
    expect(lapsed.card.state).toBe(State.Relearning);
    const later = new Date(t + 20 * MIN);
    expect(updateMemory(lapsed, helped({ at: later.getTime() }))!.card).toEqual(scheduler.next(lapsed.card, later, Rating.Hard).card);
  });
  it("in Review, helped wrong is a normal miss (Again)", () => {
    const m = updateMemory(reviewMemory(), helped({ correct: false }))!;
    expect(m.card).toEqual(scheduler.next(reviewMemory().card, new Date(t), Rating.Again).card);
    expect(m.card.state).toBe(State.Relearning);
    expect([m.successes, m.failures, m.helped]).toEqual([6, 1, 1]);
  });
  it("in Review with a long gap, helped right comes back within a day, strength untouched", () => {
    const before = reviewMemory();
    const m = updateMemory(before, helped())!;
    expect(m.due).toBe(t + HELPED_REVIEW_HOLD_MS);
    expect(m.card.due.getTime()).toBe(m.due);
    expect(strength(m.card)).toEqual(strength(before.card));
    expect([m.successes, m.failures, m.helped, m.lastEvidence]).toEqual([6, 0, 1, t]);
  });
  it("then an unaided answer at that due date schedules from the last real review", () => {
    const moved = updateMemory(reviewMemory(), helped())!;
    const at = new Date(moved.due);
    const good = updateMemory(moved, unaided({ at: at.getTime() }))!;
    const reference = scheduler.next(reviewMemory().card, at, Rating.Good).card;
    expect(good.card.state).toBe(State.Review);
    expect(good.card.stability).toBe(reference.stability);
    const interval = good.due - at.getTime();
    expect(interval).toBeGreaterThanOrEqual(DAY);
    expect(interval).toBeLessThan(400 * DAY);
    const again = updateMemory(moved, unaided({ at: at.getTime(), correct: false }))!;
    expect(again.card.state).toBe(State.Relearning);
    expect(again.card.lapses).toBe(1);
  });
  it("helped right twice on consecutive days: a day each time, never earlier than now, never weaker", () => {
    const first = updateMemory(reviewMemory(), helped())!;
    const t2 = first.due + MIN;
    const second = updateMemory(first, helped({ at: t2 }))!;
    expect(second.due).toBe(t2 + HELPED_REVIEW_HOLD_MS);
    expect(second.due).toBeGreaterThan(t2);
    expect(strength(second.card)).toEqual(strength(reviewMemory().card));
    expect(second.helped).toBe(2);
  });
  it("a Review card due sooner than a day keeps its earlier due date", () => {
    const soon = reviewMemory(t + 2 * 3_600_000);
    expect(updateMemory(soon, helped())!.due).toBe(t + 2 * 3_600_000);
  });
  it("no loop: a due card answered right with help isn't due again in the same session", () => {
    const due = reviewMemory(t - DAY);
    const m = updateMemory(due, helped())!;
    expect(m.due).toBeGreaterThan(t);
    const isDue = (x: Memory, now: number) => x.due <= now;
    expect(isDue(m, t + 30 * MIN)).toBe(false);
  });
  it("evidence counts only unaided answers", () => {
    expect(skillEvidence([helped(), helped({ correct: false }), unaided()], "reading")).toEqual({ count: 1, correct: 1, accuracy: 100 });
  });
});
