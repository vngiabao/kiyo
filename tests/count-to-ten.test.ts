import { describe, expect, it } from "vitest";
import { exercisesFor, lessonById, phraseById } from "../src/content";
import { LEGACY_READ_STEPS, isTypedKind } from "../src/lesson-flow";

// Count to ten, all answers right (the planned sequence).
const EXPECTED = [
  "read-1-c:一-meet",
  "read-1-c:二-meet",
  "read-1-c:一-meaning",
  "read-1-c:三-meet",
  "read-1-c:二-pinyin",
  "read-1-c:四-meet",
  "read-1-c:三-count",
  "read-1-c:五-meet",
  "read-1-c:四-meaning",
  "read-1-c:六-meet",
  "read-1-c:五-pinyin",
  "read-1-c:七-meet",
  "read-1-c:六-meaning",
  "read-1-c:八-meet",
  "read-1-c:七-pinyin",
  "read-1-c:九-meet",
  "read-1-c:八-count",
  "read-1-c:十-meet",
  "read-1-c:九-meaning",
  "read-1-c:十-pinyin",
];
const steps = exercisesFor(lessonById["read-1"]);
const questions = steps.filter((e) => e.kind !== "meet");

describe("Count to ten", () => {
  it("is exactly the planned 20 steps", () => expect(steps.map((e) => e.id)).toEqual(EXPECTED));
  it("asks 10 questions, one per character (9 to 11)", () => {
    expect(questions).toHaveLength(10);
    expect(new Set(questions.map((e) => e.phraseId)).size).toBe(10);
  });
  it("has him type at least 60% of them (8 of 10)", () => {
    const typed = questions.filter((e) => isTypedKind(e.kind)).length;
    expect(typed).toBe(8);
    expect(typed / questions.length).toBeGreaterThanOrEqual(0.6);
  });
  it("takes fewer taps than today's 58, and no longer than today's ~176 s", () => {
    // One model for both: 8 s per meet card; 3 s to think per question, 0.4 s per
    // key, about 1 s of clip; meaning in English words, pinyin letters plus a tone key.
    const english: Record<string, string> = { 一: "one", 四: "four", 六: "six", 九: "nine" };
    let taps = 0,
      seconds = 0;
    for (const e of steps) {
      const h = e.phraseId.slice(2);
      if (e.kind === "meet") (taps += 1), (seconds += 8);
      else if (e.kind === "typemeaning") (taps += 1), (seconds += 3 + 0.4 * english[h].length + 1);
      else if (e.kind === "typepinyin") {
        const letters = phraseById[e.phraseId].pinyin.normalize("NFD").replace(/[^a-z]/g, "").length;
        taps += 2;
        seconds += 3 + 0.4 * letters + 1;
      } else (taps += 1), (seconds += 3 + 1);
    }
    expect(taps).toBe(24);
    expect(taps).toBeLessThan(58);
    expect(seconds).toBeLessThanOrEqual(176);
    expect(Math.round(seconds)).toBe(129);
  });
  it("today's version (frozen) had 26 steps and 16 questions", () => {
    expect(LEGACY_READ_STEPS["read-1"]).toHaveLength(26);
    expect(LEGACY_READ_STEPS["read-1"].filter((id) => !id.endsWith("-meet"))).toHaveLength(16);
  });
});
