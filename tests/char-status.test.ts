import { describe, expect, it } from "vitest";
import { charStatusOf, reviewItemsFor, updateMemory } from "../src/learning";
import type { Attempt, Memory } from "../src/types";

const MIN = 60_000,
  DAY = 86_400_000;
const t0 = new Date(2026, 11, 20, 9).getTime();
const attempt = (o: Partial<Attempt>): Attempt => ({
  id: crypto.randomUUID(),
  phraseId: "c:人",
  modality: "reading",
  correct: true,
  answer: "person",
  expected: "person",
  at: t0,
  latencyMs: 1000,
  support: "none",
  context: "read-2-c:人-meaning",
  ...o,
});
const run = (list: Partial<Attempt>[], start?: Memory) =>
  list.reduce<Memory | undefined>((m, a) => updateMemory(m, attempt(a)) ?? m, start);

describe("character status", () => {
  it("not met, then met", () => {
    expect(charStatusOf(undefined, undefined, false)).toBe("new");
    expect(charStatusOf(undefined, undefined, true)).toBe("met");
  });
  it("a first-time right answer shows Met until the first review", () => {
    const reading = run([{ at: t0 }])!;
    expect(reading.card.state).toBe(1);
    expect(charStatusOf(reading, undefined, true)).toBe("met");
  });
  it("Can read after a second right answer later (card in Review)", () => {
    const reading = run([{ at: t0 }, { at: t0 + 10 * MIN }])!;
    expect(reading.card.state).toBe(2);
    expect(charStatusOf(reading, undefined, true)).toBe("recognised");
  });
  it("or after a right answer for each skill", () => {
    const reading = run([{ at: t0 }])!;
    const listening = run([{ modality: "listening", at: t0 + MIN }])!;
    expect(charStatusOf(reading, listening, true)).toBe("recognised");
    // The sound alone isn't reading.
    expect(charStatusOf(undefined, listening, true)).toBe("met");
  });
  it("help never raises it: a helped right answer adds no success", () => {
    const reading = run([{ support: "pinyin" }, { support: "pinyin", at: t0 + 10 * MIN }])!;
    expect(reading.successes).toBe(0);
    const listening = run([{ modality: "listening", support: "pinyin" }])!;
    expect(charStatusOf(reading, listening, true)).toBe("met");
  });
  it("a lapse (Relearning) drops back to Met; enough spaced successes make it Know well", () => {
    const learnt = run([{ at: t0 }, { at: t0 + 10 * MIN }, { at: t0 + 5 * DAY }, { at: t0 + 30 * DAY }])!;
    expect(charStatusOf(learnt, undefined, true)).toBe("secure");
    const lapsed = run([{ at: t0 + 120 * DAY, correct: false }], learnt)!;
    expect(lapsed.card.state).toBe(3);
    expect(charStatusOf(lapsed, undefined, true)).toBe("met");
  });
});

describe("review asks the missing skill first", () => {
  const reading = run([{ at: t0 }])!;
  it("a due character with no sound memory gets a sound question first", () => {
    const items = reviewItemsFor([reading], [reading]);
    expect(items.map((x) => [x.id, x.memory ? "memory" : "new"])).toEqual([
      ["c:人:listening", "new"],
      ["c:人:reading", "memory"],
    ]);
    expect(items[0].modality).toBe("listening");
    expect(items[0].due).toBe(reading.due);
  });
  it("and the reading question for a character first asked by sound", () => {
    const listening = run([{ modality: "listening" }])!;
    expect(reviewItemsFor([listening], [listening]).map((x) => x.id)).toEqual(["c:人:reading", "c:人:listening"]);
  });
  it("nothing extra when both skills have memories, or for phrases", () => {
    const listening = run([{ modality: "listening" }])!;
    expect(reviewItemsFor([reading], [reading, listening]).map((x) => x.id)).toEqual(["c:人:reading"]);
    const phrase = run([{ phraseId: "hello", modality: "listening" }])!;
    expect(reviewItemsFor([phrase], [phrase]).map((x) => x.id)).toEqual(["hello:listening"]);
  });
  it("never adds the same missing skill twice", () => {
    const items = reviewItemsFor([reading, { ...reading }], [reading]);
    expect(items.filter((x) => x.id === "c:人:listening")).toHaveLength(1);
  });
});
