import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { exercisesFor, lessons, packLessons, phraseById } from "../src/content";
import { PART_MAX_STEPS, partBreakAt } from "../src/lesson-flow";

// Measured from the code on 25 Dec 2026, before the change.
const BEFORE = { packLessons: 288, steps: 6840, notices: 3294, over25: 145, speakSteps: 488, speakHash: "0349ffe5944ab554" };

describe("long HSK lessons", () => {
  const all = packLessons.map((l) => ({ l, steps: exercisesFor(l) }));
  it("keeps every lesson's steps and length; only reading cards turn into questions", () => {
    expect(all).toHaveLength(BEFORE.packLessons);
    expect(all.reduce((n, x) => n + x.steps.length, 0)).toBe(BEFORE.steps);
    const notices = all.reduce((n, x) => n + x.steps.filter((e) => e.kind === "notice").length, 0);
    const incontext = all.reduce((n, x) => n + x.steps.filter((e) => e.kind === "incontext").length, 0);
    expect(notices + incontext).toBe(BEFORE.notices);
    expect(incontext).toBe(935);
  });
  it("reading cards are under half of every HSK lesson", () => {
    for (const { l, steps } of all) {
      const notices = steps.filter((e) => e.kind === "notice").length;
      expect(notices * 2, l.id).toBeLessThan(steps.length);
    }
  });
  it("no part is over 25 steps: long lessons get a stopping point", () => {
    expect(all.filter((x) => x.steps.length > PART_MAX_STEPS)).toHaveLength(BEFORE.over25);
    for (const { l, steps } of all) {
      const at = partBreakAt(l, steps);
      if (steps.length <= PART_MAX_STEPS) {
        expect(at, l.id).toBeNull();
        continue;
      }
      expect(at, l.id).not.toBeNull();
      expect(at!, l.id).toBeLessThanOrEqual(PART_MAX_STEPS);
      expect(steps.length - at!, l.id).toBeLessThanOrEqual(PART_MAX_STEPS);
      expect(["notice", "grammar"]).not.toContain(steps[at! - 1].kind);
    }
  });
  it("an in-context question shows the word in its own example sentence", () => {
    for (const { steps } of all)
      for (const e of steps.filter((x) => x.kind === "incontext")) {
        const p = phraseById[e.phraseId];
        expect(e.cue, e.id).toBe(p.example!.zh);
        expect(e.cue!.includes(p.hanzi), e.id).toBe(true);
        expect(e.correct).toBe(p.meaning);
        expect(new Set(e.choices).size, e.id).toBe(e.choices!.length);
        expect(e.choices!.length, e.id).toBeGreaterThanOrEqual(2);
        expect(e.choices, e.id).toContain(p.meaning);
      }
  });
  it("the speaking course is untouched", () => {
    const speak = lessons.flatMap((l) => exercisesFor(l).map((e) => `${e.id}|${e.kind}`)).join("\n");
    expect(speak.split("\n")).toHaveLength(BEFORE.speakSteps);
    expect(createHash("sha256").update(speak).digest("hex").slice(0, 16)).toBe(BEFORE.speakHash);
    for (const l of lessons) expect(partBreakAt(l), l.id).toBeNull();
  });
});
