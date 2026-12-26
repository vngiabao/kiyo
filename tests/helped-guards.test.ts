// Guards for helped answers: an answer given with help schedules a review and never counts as
// an unaided success. Three faults found in a sister app (26 Dec); these tests check that Kiyo has
// none of them at the level the store and the scheduler decide.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { State } from "ts-fsrs";
import { db, defaultProfile, saveAttempt } from "../src/db";
import { dailyPlan, reviewItemsFor, updateMemory } from "../src/learning";
import { pinyinStep, reviewExerciseFor } from "../src/player-rules";
import { phraseById } from "../src/content";
import type { Attempt } from "../src/types";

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

describe("fault 1: turning sound off after help keeps the helped mark", () => {
  it("quiet switched on between the help and the save changes nothing that is saved", async () => {
    await db.profiles.put({ ...defaultProfile, onboarded: true, quiet: false });
    // He shows the pinyin, then sound goes off (Settings in another tab, or a synced profile).
    await db.profiles.update("learner", { quiet: true });
    await saveAttempt(attempt({ phraseId: "c:一", modality: "reading", support: "pinyin" }));
    const saved = await db.attempts.toArray();
    expect(saved[0].support).toBe("pinyin");
    const m = await db.memories.get("c:一:reading");
    expect(m?.successes).toBe(0);
    expect(m?.helped).toBe(1);
  });
  it("the tone's second try is helped, whatever sound is doing", () => {
    const first = pinyinStep(null, "ni3", "nǐ");
    expect(first.state).toBe("done");
    const retry = pinyinStep(null, "ni2", "nǐ");
    expect(retry.state).toBe("retry");
    const second = pinyinStep("ni2", "ni3", "nǐ");
    expect(second).toMatchObject({ state: "done", correct: true, support: "pinyin" });
  });
});

describe("fault 2: a listening question answered without hearing never counts as listening", () => {
  it("a listening review stays a hearing step: quiet mode never turns it into a reading one", () => {
    // Every phrase: the step waits for the audio or for "Show the words" (support "transcript").
    // The builder takes no profile, so sound being off can't swap it for something to read.
    const hearing = ["choice", "dialogue", "truefalse", "reply", "listenfill"];
    for (const phraseId of Object.keys(phraseById)) {
      const e = reviewExerciseFor(
        { id: `${phraseId}:listening`, phraseId, modality: "listening", due: 0, memory: null },
        [],
      );
      expect(hearing, `${phraseId}: ${e.kind}`).toContain(e.kind);
      expect(e.modality).toBe("listening");
    }
  }, 60_000);
  it("listening answers given with the words shown never feed the listening evidence", () => {
    const now = Date.now();
    const attempts = [
      ...[0, 1, 2].map((i) => attempt({ modality: "reading", at: now + i })),
      // Sound off: he read the words and answered. Right, wrong, right.
      ...[true, false, true].map((correct, i) => attempt({ correct, support: "transcript", at: now + 10 + i })),
    ];
    expect(dailyPlan(20, attempts, 0).reason).not.toMatch(/listening/);
    const m = attempts.slice(3).reduce<ReturnType<typeof updateMemory>>(
      (prev, a) => updateMemory(prev ?? undefined, a),
      null,
    );
    expect(m?.successes).toBe(0);
    expect(m?.helped).toBe(3);
  });
});

describe("fault 3: a helped first answer adds no card an unaided one wouldn't", () => {
  it("a word's first answer makes one card, helped or not, and help adds no success", async () => {
    await saveAttempt(attempt({ phraseId: "c:一", modality: "reading" }));
    await saveAttempt(attempt({ phraseId: "c:二", modality: "reading", support: "pinyin" }));
    expect(await db.memories.count()).toBe(2);
    const helped = await db.memories.get("c:二:reading");
    expect(helped?.successes).toBe(0);
    expect(helped?.card.state).toBe(State.Learning);
  });
  it("a character's other skill, first asked in Review and answered with help, makes one card", async () => {
    await saveAttempt(attempt({ phraseId: "c:一", modality: "reading", at: Date.now() - 86_400_000 * 3 }));
    const all = await db.memories.toArray();
    const items = reviewItemsFor(all, all);
    expect(items.map((i) => i.id)).toEqual(["c:一:listening", "c:一:reading"]);
    await saveAttempt(attempt({ phraseId: "c:一", modality: "listening", support: "transcript" }));
    expect(await db.memories.count()).toBe(2);
    expect((await db.memories.get("c:一:listening"))?.successes).toBe(0);
  });
});
