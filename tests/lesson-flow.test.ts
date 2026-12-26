import { describe, expect, it } from "vitest";
import { buildForms, exercisesFor, lessonById, packLessons, phraseById, returnStepFor } from "../src/content";
import { readingLessons } from "../src/hanzi";
import { answerClipText } from "../src/answer-text";
import {
  LEGACY_READ_STEPS,
  TAP_GUARD_MS,
  acceptsTap,
  isChoiceKind,
  isOneTapKind,
  isTypedKind,
  outcomeOf,
  pinyinTry,
  planSteps,
  resumeIndex,
  stepKey,
} from "../src/lesson-flow";
import type { Exercise, StepOutcome } from "../src/types";

const ASK = ["typemeaning", "typepinyin", "build", "count", "pick", "glyph", "spot"];
const isAsk = (e: Exercise) => e.phraseId.startsWith("c:") && ASK.includes(e.kind);

describe("the characters sequence", () => {
  it("asks each character once, one or two steps after its meet card, never straight after", () => {
    for (const l of readingLessons) {
      const steps = exercisesFor(l);
      for (const id of l.phrases) {
        const meet = steps.findIndex((e) => e.kind === "meet" && e.phraseId === id);
        const asks = steps.map((e, i) => (isAsk(e) && e.phraseId === id ? i : -1)).filter((i) => i >= 0);
        expect(asks, `${l.id} ${id}`).toHaveLength(1);
        const gap = asks[0] - meet - 1;
        expect(gap, `${l.id} ${id}`).toBeGreaterThanOrEqual(1);
        expect(gap, `${l.id} ${id}`).toBeLessThanOrEqual(2);
      }
    }
  });
  it("mostly has him type or build, with picks and counts at most a quarter", () => {
    for (const l of readingLessons) {
      const asks = exercisesFor(l).filter(isAsk);
      const typed = asks.filter((e) => isTypedKind(e.kind)).length;
      expect(typed / asks.length, l.id).toBeGreaterThanOrEqual(0.6);
      expect(asks.filter((e) => e.kind === "pick" || e.kind === "count").length, l.id).toBeLessThanOrEqual(asks.length * 0.25);
      expect(asks.some((e) => e.kind === "glyph" || e.kind === "spot"), l.id).toBe(false);
    }
  });
  it("builds only from lesson 2, only characters with clean parts, with the parts among the tiles", () => {
    readingLessons.forEach((l, li) => {
      for (const e of exercisesFor(l).filter((x) => x.kind === "build")) {
        expect(li, e.id).toBeGreaterThanOrEqual(1);
        const forms = buildForms(e.phraseId.slice(2))!;
        expect(forms, e.id).not.toBeNull();
        expect(e.correct).toBe(forms.join(""));
        const tiles = [...e.tokens!];
        for (const f of forms) tiles.splice(tiles.indexOf(f), 1);
        expect(tiles.length, e.id).toBeGreaterThanOrEqual(2);
        expect(tiles.some((t) => forms.includes(t)), e.id).toBe(false);
      }
    });
  });
  it("picks only for look-alikes named in the notes, with the partner among the choices", () => {
    const picks = readingLessons.flatMap((l) => exercisesFor(l).filter((e) => e.kind === "pick"));
    expect(picks.map((e) => e.phraseId).sort()).toEqual(["c:下", "c:他", "c:大"].sort());
    const partner: Record<string, string> = { "c:大": "人", "c:他": "她", "c:下": "上" };
    for (const e of picks) expect(e.choices, e.id).toContain(partner[e.phraseId]);
  });
  it("typed asks carry their answer keys; pinyin asks count as listening", () => {
    for (const l of readingLessons)
      for (const e of exercisesFor(l)) {
        if (e.kind === "typemeaning") {
          expect(e.modality).toBe("reading");
          expect(e.accept?.length, e.id).toBeGreaterThan(0);
          expect(e.correct).toBe(phraseById[e.phraseId].meaning);
        }
        if (e.kind === "typepinyin") {
          expect(e.modality).toBe("listening");
          expect(e.correct).toBe(phraseById[e.phraseId].pinyin);
        }
      }
  });
  it("exercisesFor is pure and deterministic", () => {
    for (const l of [...readingLessons, ...packLessons.slice(0, 20)])
      expect(JSON.stringify(exercisesFor(l))).toBe(JSON.stringify(exercisesFor(l)));
  });
});

describe("returns and drops", () => {
  const base = exercisesFor(lessonById["read-1"]);
  const asks = base.filter(isAsk);
  it("all right first time: nothing changes", () => {
    const all = Object.fromEntries(asks.map((e) => [e.id, "proven" as StepOutcome]));
    expect(planSteps(base, all).map((e) => e.id)).toEqual(base.map((e) => e.id));
  });
  it("a miss or a helped answer comes back once after the last ask, in another form", () => {
    for (const outcome of ["missed", "helped"] as StepOutcome[]) {
      const first = asks[0];
      const plan = planSteps(base, { [first.id]: outcome });
      expect(plan).toHaveLength(base.length + 1);
      const again = plan.find((e) => e.returnOf === first.id)!;
      expect(again.id).toBe(`${first.id}-again`);
      expect(again.phraseId).toBe(first.phraseId);
      expect(again.kind).not.toBe(first.kind);
      expect(plan.indexOf(again)).toBeGreaterThan(plan.findIndex((e) => e.id === asks.at(-1)!.id));
    }
  });
  it("every return uses a different form from the first ask, in every lesson", () => {
    for (const l of readingLessons)
      for (const first of exercisesFor(l).filter(isAsk)) {
        const again = returnStepFor(first);
        expect(again.kind, first.id).not.toBe(first.kind);
        expect(again.returnOf).toBe(first.id);
        if (again.choices) expect(again.choices, again.id).toContain(again.correct);
      }
  });
  it("a return is never returned again, and steps already passed never move", () => {
    const outcomes: Record<string, StepOutcome> = {};
    let plan = planSteps(base, outcomes);
    for (let at = 0; at < plan.length; at++) {
      const e = plan[at];
      if (!isAsk(e)) continue;
      outcomes[e.id] = "missed";
      const next = planSteps(base, outcomes);
      expect(next.slice(0, at + 1).map((x) => x.id)).toEqual(plan.slice(0, at + 1).map((x) => x.id));
      plan = next;
    }
    expect(plan.filter((e) => e.returnOf)).toHaveLength(asks.length);
    expect(plan.filter((e) => e.returnOf?.endsWith("-again"))).toHaveLength(0);
  });
  it("drops a later ask for a character already proven", () => {
    const meet = base[0];
    const ask1 = base[2];
    const ask2 = { ...returnStepFor(ask1), id: "read-1-c:一-extra", returnOf: undefined };
    const synthetic = [meet, base[1], ask1, ask2];
    expect(planSteps(synthetic, { [ask1.id]: "proven" }).map((e) => e.id)).toEqual([meet.id, base[1].id, ask1.id]);
    expect(planSteps(synthetic, {}).map((e) => e.id)).toHaveLength(4);
  });
  it("a lone final miss doesn't come straight back when a word read can sit between", () => {
    const l = lessonById["read-2"];
    const steps = exercisesFor(l);
    const last = steps.filter(isAsk).at(-1)!;
    const plan = planSteps(steps, { [last.id]: "missed" });
    const i = plan.findIndex((e) => e.returnOf === last.id);
    expect(plan[i - 1].phraseId).not.toBe(last.phraseId);
  });
  it("leaves HSK and speaking lessons alone", () => {
    for (const l of [...packLessons.slice(0, 6), lessonById.first]) {
      const steps = exercisesFor(l);
      const outcomes = Object.fromEntries(steps.map((e) => [e.id, "missed" as StepOutcome]));
      expect(planSteps(steps, outcomes)).toEqual(steps);
    }
  });
});

describe("one tap and the tone retry", () => {
  it("ignores taps in a step's first 0.35 s, and after a verdict", () => {
    expect(TAP_GUARD_MS).toBe(350);
    expect(acceptsTap(1000, 1349)).toBe(false);
    expect(acceptsTap(1000, 1350)).toBe(true);
    expect(acceptsTap(1000, 5000, true)).toBe(false);
  });
  it("sorts kinds into one tap, choice and typed", () => {
    for (const k of ["choice", "read", "glyph", "pick", "spot", "count", "register", "incontext"] as const) expect(isChoiceKind(k), k).toBe(true);
    for (const k of ["truefalse", "reply"] as const) expect(isOneTapKind(k)).toBe(true);
    for (const k of ["dialogue", "reorder", "dictation", "cloze", "match", "typemeaning", "typepinyin", "build"] as const) expect(isOneTapKind(k), k).toBe(false);
    for (const k of ["typemeaning", "typepinyin", "build"] as const) expect(isTypedKind(k)).toBe(true);
  });
  it("right sound, wrong tone gets one more try; right then counts as helped", () => {
    expect(pinyinTry(["right"])).toEqual({ state: "done", correct: true, support: "none" });
    expect(pinyinTry(["wrong"])).toEqual({ state: "done", correct: false, support: "none" });
    expect(pinyinTry(["tone"])).toEqual({ state: "retry" });
    expect(pinyinTry(["tone", "right"])).toEqual({ state: "done", correct: true, support: "pinyin" });
    expect(pinyinTry(["tone", "tone"])).toEqual({ state: "done", correct: false, support: "none" });
    expect(pinyinTry(["tone", "wrong"])).toEqual({ state: "done", correct: false, support: "none" });
  });
  it("outcomes: on your own, with help, missed", () => {
    expect(outcomeOf({ correct: true, support: "none" })).toBe("proven");
    expect(outcomeOf({ correct: true, support: "pinyin" })).toBe("helped");
    expect(outcomeOf({ correct: false, support: "none" })).toBe("missed");
    expect(outcomeOf({ correct: null, support: "none" })).toBeNull();
  });
  it("the answer clip is Sayo's recording of the right answer", () => {
    const steps = exercisesFor(lessonById["read-1"]);
    const count = steps.find((e) => e.kind === "count")!;
    expect(answerClipText(count, phraseById[count.phraseId])).toBe(count.correct);
    const typed = steps.find((e) => e.kind === "typemeaning")!;
    expect(answerClipText(typed, phraseById[typed.phraseId])).toBe(phraseById[typed.phraseId].audio.text);
    expect(answerClipText(steps[0], phraseById[steps[0].phraseId])).toBeUndefined();
    const reply = exercisesFor(lessonById.first).find((e) => e.task?.type === "reply")!;
    expect(answerClipText(reply, phraseById[reply.phraseId])).toBe(reply.task!.type === "reply" ? reply.task!.answer : "");
  });
});

describe("resuming a saved lesson", () => {
  const plan = exercisesFor(lessonById["read-1"]);
  it("froze today's step ids for all 8 characters lessons (186 steps)", () => {
    expect(Object.keys(LEGACY_READ_STEPS)).toEqual(readingLessons.map((l) => l.id));
    expect(Object.values(LEGACY_READ_STEPS).flat()).toHaveLength(186);
    expect(LEGACY_READ_STEPS["read-1"]).toHaveLength(26);
    for (const [lesson, ids] of Object.entries(LEGACY_READ_STEPS))
      for (const id of ids) expect(stepKey(id, lesson), id).not.toBeNull();
  });
  it("a new draft resumes at its step id", () => {
    const id = plan[9].id;
    expect(resumeIndex(plan, { id: "lesson:read-1", step: 3, stepId: id })).toBe(9);
  });
  it("a step id that no longer exists lands on the same character and role", () => {
    expect(resumeIndex(plan, { id: "lesson:read-1", step: 0, stepId: "read-1-c:四-glyph" })).toBe(
      plan.findIndex((e) => e.id === "read-1-c:四-meaning"),
    );
  });
  it("an old numbered draft maps through the frozen ids to the same content", () => {
    for (let step = 0; step < 26; step++) {
      const old = stepKey(LEGACY_READ_STEPS["read-1"][step], "read-1")!;
      const at = resumeIndex(plan, { id: "lesson:read-1", step });
      expect(plan[at].phraseId, `step ${step}`).toBe(old.phraseId);
      if (old.role === "meet") expect(plan[at].kind).toBe("meet");
      else expect(isAsk(plan[at])).toBe(true);
    }
    expect(resumeIndex(plan, { id: "lesson:read-1", step: 3 })).toBe(2);
    expect(resumeIndex(plan, { id: "lesson:read-1", step: 500 })).toBe(plan.length - 1);
  });
  it("other lessons and modes keep the number, clamped", () => {
    const pack = exercisesFor(packLessons[0]);
    expect(resumeIndex(pack, { id: `lesson:${packLessons[0].id}`, step: 7 })).toBe(7);
    expect(resumeIndex(pack, { id: `lesson:${packLessons[0].id}`, step: 999 })).toBe(pack.length - 1);
    expect(resumeIndex(plan, { id: "listening:read-1", step: 4 })).toBe(4);
    expect(resumeIndex(plan, undefined)).toBe(0);
  });
});
