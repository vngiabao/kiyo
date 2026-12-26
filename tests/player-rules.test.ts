import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyCard, State } from "ts-fsrs";
import { exercisesFor, lessonById, readingLessons } from "../src/content";
import { acceptsTap, AFTER_CLIP_MS, CLIP_CAP_MS, MOVE_ON_FLOOR_MS, TAP_GUARD_MS } from "../src/lesson-flow";
import { reviewItemsFor } from "../src/learning";
import { autoAdvances, finishSummary, finishWords, footerMode, noteRepeatsMeaning, pinyinStep, reviewExerciseFor } from "../src/player-rules";
import { applyTone } from "../src/typed-answer";
import type { Attempt, Exercise, Memory } from "../src/types";

// moveOnAfter lives with the audio; its imports are mocked so the scheduler runs alone.
vi.mock("../src/audio", () => ({ hasSayoClip: () => false, browserSpeech: { speak: vi.fn() } }));
vi.mock("../src/audio-catalog", () => ({ audioCatalog: () => ({}), loadAudioCatalog: () => Promise.resolve({}) }));
vi.mock("../src/sfx", () => ({ sfx: { tap: vi.fn() } }));
import { moveOnAfter } from "../src/answer-voice";

const times = { floorMs: MOVE_ON_FLOOR_MS, afterClipMs: AFTER_CLIP_MS, capMs: CLIP_CAP_MS };

describe("one tap", () => {
  const countToTen = exercisesFor(lessonById["read-1"]);
  it("a choice in a lesson offers no Check; typed and built answers keep it", () => {
    for (const kind of ["choice", "read", "glyph", "pick", "spot", "count", "register", "incontext", "truefalse", "reply"] as const)
      expect(footerMode(kind, true, kind === "truefalse" || kind === "reply")).toBe("tap");
    for (const kind of ["typemeaning", "typepinyin", "build", "reorder", "dictation"] as const)
      expect(footerMode(kind, true, false)).toBe("check");
    for (const kind of ["cloze", "match", "listenfill"] as const) expect(footerMode(kind, true, true)).toBe("check");
    // A dialogue grades each question on its tap and saves once after the last.
    expect(footerMode("dialogue", true, true)).toBe("tap");
    expect(footerMode("meet", true, false)).toBe("continue");
    // Count to ten's choice steps (its counts and word reads) never show Check.
    const choices = countToTen.filter((e) => ["count", "read", "pick"].includes(e.kind));
    expect(choices.length).toBeGreaterThan(0);
    expect(choices.every((e) => footerMode(e.kind, true, !!e.task) === "tap")).toBe(true);
  });
  it("Review keeps Check on every choice", () => {
    for (const kind of ["choice", "read", "glyph", "pick", "count"] as const) expect(footerMode(kind, false, false)).toBe("check");
    expect(autoAdvances("choice", true, false)).toBe(false);
  });
  it("a right answer moves on by itself; a miss waits for Continue", () => {
    expect(autoAdvances("pick", true, true)).toBe(true);
    expect(autoAdvances("typemeaning", true, true)).toBe(true);
    expect(autoAdvances("reply", true, true)).toBe(true);
    expect(autoAdvances("pick", false, true)).toBe(false);
    expect(autoAdvances("typepinyin", false, true)).toBe(false);
    // An in-context question holds, so its notice can be read.
    expect(autoAdvances("incontext", true, true)).toBe(false);
    expect(autoAdvances("reorder", true, true)).toBe(false);
  });
  it("taps in a step's first 0.35 s are ignored, and none after a verdict", () => {
    const shown = 10_000;
    expect(acceptsTap(shown, shown + 100)).toBe(false);
    expect(acceptsTap(shown, shown + TAP_GUARD_MS - 1)).toBe(false);
    expect(acceptsTap(shown, shown + TAP_GUARD_MS)).toBe(true);
    expect(acceptsTap(shown, shown + 5000, true)).toBe(false);
  });
});

describe("auto move-on: the later of 1.5 s after the verdict, or the clip's end + 0.5 s", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  /** A clip that ends `ms` after the verdict. */
  const clipEndingAt = (ms: number) => () => new Promise<"ended">((r) => setTimeout(() => r("ended"), ms));
  it("the timings are 1500, 500 and 4500 ms", () => {
    expect([MOVE_ON_FLOOR_MS, AFTER_CLIP_MS, CLIP_CAP_MS]).toEqual([1500, 500, 4500]);
  });
  it("a short clip (ends at 300 ms) still holds the answer until 1500 ms", async () => {
    const next = vi.fn();
    moveOnAfter(clipEndingAt(300), next, times);
    await vi.advanceTimersByTimeAsync(1499);
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(next).toHaveBeenCalledOnce();
  });
  it("a long clip (ends at 1800 ms) moves on 500 ms after it ends, at 2300 ms", async () => {
    const next = vi.fn();
    moveOnAfter(clipEndingAt(1800), next, times);
    await vi.advanceTimersByTimeAsync(2299);
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(next).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(CLIP_CAP_MS);
    expect(next).toHaveBeenCalledOnce();
  });
  it("with no clip (quiet, none recorded, or it failed) it moves on at 1500 ms", async () => {
    const next = vi.fn();
    moveOnAfter(() => Promise.resolve("none"), next, times);
    await vi.advanceTimersByTimeAsync(1499);
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(next).toHaveBeenCalledOnce();
    const failed = vi.fn();
    moveOnAfter(() => Promise.reject(new Error("no audio")), failed, times);
    await vi.advanceTimersByTimeAsync(1500);
    expect(failed).toHaveBeenCalledOnce();
  });
  it("nothing holds the lesson past 4500 ms: a clip that never ends, or one ending at 4200 ms", async () => {
    const next = vi.fn();
    moveOnAfter(() => new Promise(() => {}), next, times);
    await vi.advanceTimersByTimeAsync(4499);
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(next).toHaveBeenCalledOnce();
    const late = vi.fn();
    moveOnAfter(clipEndingAt(4200), late, times);
    await vi.advanceTimersByTimeAsync(4500);
    expect(late).toHaveBeenCalledOnce();
  });
  it("a tap or Enter moves on at once, once; leaving the step cancels it", async () => {
    const next = vi.fn();
    const run = moveOnAfter(clipEndingAt(1800), next, times);
    await vi.advanceTimersByTimeAsync(200);
    run.now();
    expect(next).toHaveBeenCalledOnce();
    run.now();
    await vi.advanceTimersByTimeAsync(CLIP_CAP_MS);
    expect(next).toHaveBeenCalledOnce();
    const gone = vi.fn();
    moveOnAfter(() => Promise.resolve("none"), gone, times).cancel();
    await vi.advanceTimersByTimeAsync(CLIP_CAP_MS);
    expect(gone).not.toHaveBeenCalled();
  });
});

describe("typed pinyin's second try", () => {
  it("right sound, wrong tone gets one more try, then saves one attempt", () => {
    expect(pinyinStep(null, "sān", "sān")).toEqual({ state: "done", correct: true, support: "none", answer: "sān" });
    expect(pinyinStep(null, "sán", "sān")).toEqual({ state: "retry" });
    expect(pinyinStep(null, "san", "sān")).toEqual({ state: "retry" });
    // Right on the second try counts as helped (support pinyin), so it is never unaided.
    expect(pinyinStep("sán", "sān", "sān")).toEqual({ state: "done", correct: true, support: "pinyin", answer: "sán → sān" });
    expect(pinyinStep("sán", "sǎn", "sān")).toEqual({ state: "done", correct: false, support: "none", answer: "sán → sǎn" });
    // Wrong letters are a miss at once, with no second try.
    expect(pinyinStep(null, "shān", "sān")).toMatchObject({ state: "done", correct: false });
  });
  it("the tone keys write what the check accepts", () => {
    expect(pinyinStep(null, applyTone("san", 1), "sān")).toMatchObject({ correct: true, support: "none" });
    expect(pinyinStep(null, applyTone("nü", 3), "nǚ")).toMatchObject({ correct: true });
    expect(pinyinStep(null, applyTone("ma", 5), "ma")).toMatchObject({ correct: true });
    expect(pinyinStep(null, "san1", "sān")).toMatchObject({ correct: true });
  });
});

describe("the finish: decided by each character's first ask", () => {
  type Row = Pick<Attempt, "phraseId" | "correct" | "support" | "at">;
  const rows = (spec: [string, boolean | null, "none" | "pinyin"][]): Row[] =>
    spec.map(([phraseId, correct, support], i) => ({ phraseId, correct, support, at: 1000 + i }));
  const chars = "一二三四五六七八九十".split("");
  const met = chars.map((h) => [`c:${h}`, null, "none"] as [string, null, "none"]);
  it("10 missed and 6 right never says “Now you can”; it says what was read and what to come back to", () => {
    const s = finishSummary(
      rows([
        ...met,
        ...chars.map((h) => [`c:${h}`, false, "none"] as [string, boolean, "none"]),
        ...chars.slice(0, 6).map((h) => [`c:${h}`, true, "none"] as [string, boolean, "none"]),
      ]),
    );
    expect(s).toMatchObject({ unaided: 6, helped: 0, missed: 10, met: 10, asked: 10, firstUnaided: 0, firstMissed: 10 });
    const w = finishWords(s, { isRead: true, total: 10 });
    expect(w.strong).toBe(false);
    expect(w.levelHeading).toBe("Met all ten. None read without help yet.");
    expect(w.levelHeading).not.toMatch(/now you can/i);
    expect(w.doneHeading).toBe(w.levelHeading);
    expect(w.comeBack).toBe("Come back to these next: 一 二 三 四 五 六 七 八 九 十");
    expect(w.comeBack).not.toMatch(/comes back now/);
  });
  it("3 first-ask misses and 1 helped out of 10 is not strong, even when every return is right", () => {
    const first: [string, boolean, "none" | "pinyin"][] = chars.map((h, i) => [`c:${h}`, i >= 4, i === 3 ? "pinyin" : "none"]);
    first[3][1] = true; // 四: right with help
    const returns = chars.slice(0, 4).map((h) => [`c:${h}`, true, "none"] as [string, boolean, "none"]);
    const s = finishSummary(rows([...met, ...first, ...returns]));
    expect(s).toMatchObject({ asked: 10, firstUnaided: 6, firstHelped: 1, firstMissed: 3 });
    // The attempt counts include the returns; the finish does not.
    expect(s.unaided).toBe(10);
    const w = finishWords(s, { isRead: true, total: 10 });
    expect(w.strong).toBe(false);
    expect(w.tally).toBe("Met all ten. Read 6 without help.");
    expect(w.levelHeading).toBe("Met all ten. Read 6 without help.");
    expect(w.levelHeading).not.toMatch(/now you can|can read/i);
    expect(w.comeBack).toBe("Come back to these next: 一 二 三 四");
  });
  it("a strong lesson keeps “Now you can”: at least 8 of 10 first asks right without help", () => {
    const first = chars.map((h, i) => [`c:${h}`, i < 8, "none"] as [string, boolean, "none"]);
    const s = finishSummary(rows([...met, ...first, ["c:九", true, "none"], ["c:十", true, "none"]]));
    const w = finishWords(s, { isRead: true, total: 10 });
    expect(w.strong).toBe(true);
    expect(w.levelHeading).toBe("Now you can");
    expect(w.tally).toBe("Met all ten. Read 8 without help.");
    expect(w.tally).not.toMatch(/can read/i);
    expect(w.comeBack).toBe("Come back to these next: 九 十");
  });
  it("helped answers come back too, in the order met; a second try never makes a lesson strong", () => {
    const s = finishSummary(rows([["c:三", true, "pinyin"], ["c:一", true, "none"], ["c:二", false, "none"], ["c:四", true, "none"], ["c:二", true, "none"]]));
    expect(s).toMatchObject({ unaided: 3, helped: 1, missed: 1, comeBack: ["c:三", "c:二"], asked: 4, firstUnaided: 2 });
    const w = finishWords(s, { isRead: true });
    expect(w.strong).toBe(false);
    expect(w.levelHeading).toBe("Met four. Read 2 without help.");
  });
  it("nothing to come back to says so in Review's words; nothing unaided never claims", () => {
    const clean = finishWords(finishSummary(rows([["c:一", true, "none"]])), { isRead: true });
    expect(clean.strong).toBe(true);
    expect(clean.comeBack).toBeNull();
    expect(clean.after).toBe("Review brings them back when it’s time to try them again.");
    const helped = finishWords(finishSummary(rows([["c:一", true, "pinyin"]])), { isRead: true });
    expect(helped.strong).toBe(false);
    expect(helped.levelHeading).toBe("Met one. None read without help yet.");
    // Nothing graded (a sitting of reading cards only) is never strong.
    expect(finishWords(finishSummary(rows([["c:一", null, "none"]])), { isRead: true }).strong).toBe(false);
  });
  it("the speaking course says how many were right, never “read”", () => {
    const w = finishWords(finishSummary(rows([["hello", true, "none"], ["bye", false, "none"], ["good", true, "none"]])), { isRead: false });
    expect(w.strong).toBe(false);
    expect(w.levelHeading).toBe("2 of 3 right without help.");
    expect(w.levelHeading).not.toMatch(/read/i);
  });
});

describe("Review builds its queue with reviewItemsFor", () => {
  const memory = (phraseId: string, modality: Memory["modality"], due: number): Memory => {
    const card = { ...createEmptyCard(new Date(due - 60_000)), due: new Date(due), state: State.Learning };
    return { id: `${phraseId}:${modality}`, phraseId, modality, card, due, successes: 1, failures: 0, lastEvidence: due - 60_000 };
  };
  it("a character's other skill comes first, asked from its modality", () => {
    const reading = memory("c:三", "reading", 5000);
    const items = reviewItemsFor([reading], [reading]);
    expect(items.map((i) => i.id)).toEqual(["c:三:listening", "c:三:reading"]);
    const first = reviewExerciseFor(items[0], [{ id: "c:三:listening", context: "read-1-c:三-pinyin" }]);
    expect(first).toMatchObject({ kind: "choice", modality: "listening", prompt: "What do you hear?", phraseId: "c:三" });
    expect(first.choices).toContain(first.correct);
    const second: Exercise = reviewExerciseFor(items[1], []);
    expect(second).toMatchObject({ kind: "read", modality: "reading", prompt: "What does this mean?" });
    expect(new Set([first.id, second.id]).size).toBe(2);
  });
  it("a character with both skills is asked as it is due, nothing added", () => {
    const r = memory("c:一", "reading", 5000),
      l = memory("c:一", "listening", 6000);
    expect(reviewItemsFor([r], [r, l]).map((i) => i.id)).toEqual(["c:一:reading"]);
    expect(readingLessons.length).toBeGreaterThan(0);
  });
});

describe("noteRepeatsMeaning (a miss says the meaning once)", () => {
  it("drops a note that only repeats the meaning", () => {
    expect(noteRepeatsMeaning("to give; send", "to give; send")).toBe(true);
    expect(noteRepeatsMeaning("To give", "to give; send")).toBe(true);
    expect(noteRepeatsMeaning(undefined, "one")).toBe(true);
    expect(noteRepeatsMeaning("", "one")).toBe(true);
  });
  it("keeps a note that adds a picture or usage", () => {
    expect(noteRepeatsMeaning("one horizontal stroke", "one")).toBe(false);
    expect(noteRepeatsMeaning("used before a measure word", "to give; send")).toBe(false);
  });
});
