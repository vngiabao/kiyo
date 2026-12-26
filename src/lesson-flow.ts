// How a lesson runs, as pure functions both players share (`npm run sync` copies
// this file to the phone): which steps answer on one tap, the order after first
// answers (drops and returns), where a saved lesson resumes, and the part break.
import { exercisesFor, returnStepFor } from "./content";
import type { Attempt, Draft, Exercise, ExerciseKind, Lesson, StepOutcome } from "./types";

/** Taps on choices in a step's first 0.35 s are ignored (a double tap from the last step). */
export const TAP_GUARD_MS = 350;
/** A right answer stays on screen at least this long after its verdict, clip or not. */
export const MOVE_ON_FLOOR_MS = 1500;
/** After a right answer's clip ends, the lesson waits this much longer before it moves on. */
export const AFTER_CLIP_MS = 500;
/** The longest a right answer may hold the lesson, counted from its verdict. */
export const CLIP_CAP_MS = 4500;
/** Lessons longer than this get a "Part 1 done" stopping point. */
export const PART_MAX_STEPS = 25;

/** Steps kept in listening and assessment modes. */
export const quizKinds: ExerciseKind[] = [
  "choice",
  "glyph",
  "pick",
  "count",
  "dialogue",
  "truefalse",
  "reply",
  "listenfill",
  "typemeaning",
  "typepinyin",
  "build",
  "incontext",
];
/** Steps that count as an attempt in a finished lesson's session. */
export const attemptKinds: ExerciseKind[] = [
  "choice",
  "reorder",
  "read",
  "recall",
  "glyph",
  "pick",
  "spot",
  "count",
  "dialogue",
  "truefalse",
  "reply",
  "listenfill",
  "cloze",
  "match",
  "typemeaning",
  "typepinyin",
  "build",
  "incontext",
];
const choiceKinds: ExerciseKind[] = ["choice", "read", "glyph", "pick", "spot", "count", "register", "incontext"];
/** A step answered by picking one of its choices. */
export const isChoiceKind = (kind: ExerciseKind) => choiceKinds.includes(kind);
/** A step that answers on one tap: every choice, plus true/false and reply tasks (lessons only). */
export const isOneTapKind = (kind: ExerciseKind) => isChoiceKind(kind) || kind === "truefalse" || kind === "reply";
/** Typed and built answers keep a Check button. */
export const isTypedKind = (kind: ExerciseKind) => kind === "typemeaning" || kind === "typepinyin" || kind === "build";

/** Whether a tap on a choice counts: not in the step's first 0.35 s, and not after a verdict. */
export function acceptsTap(shownAt: number, now: number = Date.now(), locked = false): boolean {
  return !locked && now - shownAt >= TAP_GUARD_MS;
}

/** A first answer's outcome: right on your own, right with help, or missed. */
export function outcomeOf(a: Pick<Attempt, "correct" | "support">): StepOutcome | null {
  if (a.correct === null) return null;
  if (!a.correct) return "missed";
  return a.support === "none" ? "proven" : "helped";
}

/**
 * Typed pinyin: right letters with the wrong (or no) tone gets one more try.
 * Right on the second try counts as helped (support "pinyin").
 */
export function pinyinTry(
  results: ("right" | "tone" | "wrong")[],
): { state: "retry" } | { state: "done"; correct: boolean; support: "none" | "pinyin" } {
  const [first, second] = results;
  if (first === "right") return { state: "done", correct: true, support: "none" };
  if (first === "tone" && second === undefined) return { state: "retry" };
  if (first === "tone" && second === "right") return { state: "done", correct: true, support: "pinyin" };
  return { state: "done", correct: false, support: "none" };
}

const CHAR_ASK_KINDS: ExerciseKind[] = ["typemeaning", "typepinyin", "build", "count", "pick", "glyph", "spot"];
const isCharAsk = (e: Exercise) => e.phraseId.startsWith("c:") && CHAR_ASK_KINDS.includes(e.kind) && !e.returnOf;

/**
 * The steps to play, given the first answers so far (characters course only;
 * other lessons come back unchanged). A later ask for a character already
 * proven is dropped. Each first ask that was missed or helped gets one return,
 * in another form, right after the last ask (before the word reads). Steps
 * already passed never move.
 */
export function planSteps(
  base: Exercise[],
  outcomes: Record<string, StepOutcome> = {},
  returnFor: (first: Exercise) => Exercise = returnStepFor,
): Exercise[] {
  if (!base.some((e) => e.kind === "meet")) return base;
  const firstAsk = new Map<string, Exercise>();
  const out: Exercise[] = [];
  let slot = -1;
  for (const e of base) {
    if (isCharAsk(e)) {
      const first = firstAsk.get(e.phraseId);
      if (first && outcomes[first.id] === "proven") continue;
      if (!first) firstAsk.set(e.phraseId, e);
    }
    out.push(e);
    if (isCharAsk(e)) slot = out.length;
  }
  if (slot < 0) return out;
  const returns = [...firstAsk.values()]
    .filter((f) => outcomes[f.id] === "missed" || outcomes[f.id] === "helped")
    .map((f) => returnFor(f));
  if (!returns.length) return out;
  // Never ask the same character twice in a row when there's anything to put between.
  const prev = out[slot - 1]?.phraseId;
  if (returns[0].phraseId === prev) {
    if (returns.length > 1) returns.push(returns.shift()!);
    else if (out[slot] && out[slot].kind !== "meet") slot++;
  }
  out.splice(slot, 0, ...returns);
  return out;
}

const ROLE: Record<string, "meet" | "ask" | "word"> = {
  meet: "meet",
  notice: "meet",
  glyph: "ask",
  pick: "ask",
  count: "ask",
  spot: "ask",
  meaning: "ask",
  pinyin: "ask",
  build: "ask",
  incontext: "ask",
  choice: "ask",
  read: "ask",
  word: "word",
};
/** The phrase a step is about and its role (meet, ask, word), read from its id. */
export function stepKey(id: string, lessonId: string): { phraseId: string; role: string } | null {
  if (!id.startsWith(`${lessonId}-`)) return null;
  const rest = id.slice(lessonId.length + 1).replace(/-again$/, "");
  const dash = rest.lastIndexOf("-");
  if (dash <= 0) return null;
  const tag = rest.slice(dash + 1);
  return { phraseId: rest.slice(0, dash), role: ROLE[tag] ?? tag };
}

/**
 * Where a saved lesson opens: the same step by id; else the same character and
 * role; else the same character; an old draft (a number only) on a characters
 * lesson is read through LEGACY_READ_STEPS first; anything else keeps its
 * number, clamped to the lesson.
 */
export function resumeIndex(plan: Exercise[], draft: Pick<Draft, "id" | "step" | "stepId"> | undefined, lessonId?: string): number {
  if (!draft || !plan.length) return 0;
  const lesson = lessonId ?? draft.id.slice(draft.id.indexOf(":") + 1);
  if (draft.stepId) {
    const at = plan.findIndex((e) => e.id === draft.stepId);
    if (at >= 0) return at;
  }
  const legacy = !draft.stepId && draft.id.startsWith("lesson:") ? LEGACY_READ_STEPS[lesson]?.[draft.step] : undefined;
  const target = draft.stepId ?? legacy;
  const key = target && stepKey(target, lesson);
  if (key) {
    const same = plan.findIndex((e) => {
      const k = stepKey(e.id, lesson);
      return k?.phraseId === key.phraseId && k.role === key.role;
    });
    if (same >= 0) return same;
    const phrase = plan.findIndex((e) => e.phraseId === key.phraseId);
    if (phrase >= 0) return phrase;
  }
  return Math.max(0, Math.min(Number.isInteger(draft.step) ? draft.step : 0, plan.length - 1));
}

/**
 * Where Part 2 starts in an HSK lesson over 25 steps (a "Part 1 done" stopping
 * point near step 21), or null. Never between a word and its check or a
 * pattern card and its build, and both parts stay at 25 steps or fewer.
 */
export function partBreakAt(lesson: Lesson, steps: Exercise[] = exercisesFor(lesson)): number | null {
  if (lesson.track !== "pack" || steps.length <= PART_MAX_STEPS) return null;
  const lo = Math.max(1, steps.length - PART_MAX_STEPS),
    hi = Math.min(PART_MAX_STEPS, steps.length - 1);
  const ok = (i: number) =>
    i >= lo && i <= hi && !["notice", "grammar", "hear"].includes(steps[i - 1].kind) && steps[i].kind !== "reorder";
  for (let d = 0; d <= PART_MAX_STEPS; d++) {
    if (ok(21 - d)) return 21 - d;
    if (ok(21 + d)) return 21 + d;
  }
  return null;
}

/**
 * Today's step ids for each characters lesson, frozen on 25 Dec 2026 from the
 * old exercisesFor, before the new sequence. A draft saved by the old version
 * holds only a step number; this turns it back into the content it pointed at.
 */
export const LEGACY_READ_STEPS: Readonly<Record<string, readonly string[]>> = {
  "read-1": [
    "read-1-c:一-meet", "read-1-c:二-meet", "read-1-c:三-meet", "read-1-c:一-glyph", "read-1-c:四-meet", "read-1-c:二-glyph",
    "read-1-c:二-count", "read-1-c:五-meet", "read-1-c:三-glyph", "read-1-c:六-meet", "read-1-c:四-glyph", "read-1-c:四-pick",
    "read-1-c:七-meet", "read-1-c:五-glyph", "read-1-c:五-count", "read-1-c:八-meet", "read-1-c:六-glyph", "read-1-c:九-meet",
    "read-1-c:七-glyph", "read-1-c:十-meet", "read-1-c:八-glyph", "read-1-c:八-count", "read-1-c:九-glyph", "read-1-c:十-glyph",
    "read-1-c:十-count", "read-1-c:八-pick",
  ],
  "read-2": [
    "read-2-c:人-meet", "read-2-c:大-meet", "read-2-c:小-meet", "read-2-c:人-glyph", "read-2-c:你-meet", "read-2-c:大-glyph",
    "read-2-c:人-pick", "read-2-c:我-meet", "read-2-c:小-glyph", "read-2-c:你-spot", "read-2-c:好-meet", "read-2-c:你-glyph",
    "read-2-c:不-meet", "read-2-c:我-glyph", "read-2-c:你-pick", "read-2-c:是-meet", "read-2-c:好-glyph", "read-2-c:不-glyph",
    "read-2-c:好-pick", "read-2-c:是-glyph", "read-2-c:不-pick", "read-2-hello-word", "read-2-s1-u22-w01-word",
  ],
  "read-3": [
    "read-3-c:口-meet", "read-3-c:日-meet", "read-3-c:月-meet", "read-3-c:口-glyph", "read-3-c:山-meet", "read-3-c:日-glyph",
    "read-3-c:口-pick", "read-3-c:水-meet", "read-3-c:月-glyph", "read-3-c:月-pick", "read-3-c:火-meet", "read-3-c:山-glyph",
    "read-3-c:木-meet", "read-3-c:水-glyph", "read-3-c:山-pick", "read-3-c:目-meet", "read-3-c:火-glyph", "read-3-c:木-glyph",
    "read-3-c:火-pick", "read-3-c:目-glyph", "read-3-c:木-pick", "read-3-s2-u29-w11-word",
  ],
  "read-4": [
    "read-4-c:女-meet", "read-4-c:子-meet", "read-4-c:马-meet", "read-4-c:女-glyph", "read-4-c:妈-meet", "read-4-c:子-glyph",
    "read-4-c:女-pick", "read-4-c:吗-meet", "read-4-c:马-glyph", "read-4-c:妈-spot", "read-4-c:他-meet", "read-4-c:妈-glyph",
    "read-4-c:她-meet", "read-4-c:吗-glyph", "read-4-c:妈-pick", "read-4-c:们-meet", "read-4-c:他-glyph", "read-4-c:她-glyph",
    "read-4-c:他-pick", "read-4-c:们-glyph", "read-4-c:她-pick", "read-4-s1-u01-w-women-word", "read-4-s1-u01-w-nimen-word",
  ],
  "read-5": [
    "read-5-c:明-meet", "read-5-c:休-meet", "read-5-c:林-meet", "read-5-c:明-glyph", "read-5-c:看-meet", "read-5-c:休-glyph",
    "read-5-c:明-pick", "read-5-c:门-meet", "read-5-c:林-glyph", "read-5-c:明-spot", "read-5-c:问-meet", "read-5-c:看-glyph",
    "read-5-c:听-meet", "read-5-c:门-glyph", "read-5-c:看-pick", "read-5-c:见-meet", "read-5-c:问-glyph", "read-5-c:听-glyph",
    "read-5-c:问-pick", "read-5-c:见-glyph", "read-5-c:听-pick", "read-5-s1-u06-w-haokan-word", "read-5-s1-u11-w-haoting-word",
  ],
  "read-6": [
    "read-6-c:的-meet", "read-6-c:了-meet", "read-6-c:有-meet", "read-6-c:的-glyph", "read-6-c:这-meet", "read-6-c:了-glyph",
    "read-6-c:的-pick", "read-6-c:在-meet", "read-6-c:有-glyph", "read-6-c:有-spot", "read-6-c:上-meet", "read-6-c:这-glyph",
    "read-6-c:下-meet", "read-6-c:在-glyph", "read-6-c:这-pick", "read-6-c:中-meet", "read-6-c:上-glyph", "read-6-c:下-glyph",
    "read-6-c:上-pick", "read-6-c:中-glyph", "read-6-c:下-pick", "read-6-s1-u05-w-haode-word", "read-6-s1-u16-w07-word",
  ],
  "read-7": [
    "read-7-c:说-meet", "read-7-c:话-meet", "read-7-c:叫-meet", "read-7-c:说-glyph", "read-7-c:吃-meet", "read-7-c:话-glyph",
    "read-7-c:说-pick", "read-7-c:喝-meet", "read-7-c:叫-glyph", "read-7-c:说-spot", "read-7-c:名-meet", "read-7-c:吃-glyph",
    "read-7-c:学-meet", "read-7-c:喝-glyph", "read-7-c:吃-pick", "read-7-c:生-meet", "read-7-c:名-glyph", "read-7-c:学-glyph",
    "read-7-c:名-pick", "read-7-c:生-glyph", "read-7-c:学-pick", "read-7-student-word", "read-7-s1-u01-w-shengri-word",
  ],
  "read-8": [
    "read-8-c:国-meet", "read-8-c:朋-meet", "read-8-c:友-meet", "read-8-c:国-glyph", "read-8-c:天-meet", "read-8-c:朋-glyph",
    "read-8-c:国-pick", "read-8-c:文-meet", "read-8-c:友-glyph", "read-8-c:国-spot", "read-8-c:家-meet", "read-8-c:天-glyph",
    "read-8-c:来-meet", "read-8-c:文-glyph", "read-8-c:天-pick", "read-8-c:去-meet", "read-8-c:家-glyph", "read-8-c:来-glyph",
    "read-8-c:家-pick", "read-8-c:去-glyph", "read-8-c:来-pick", "read-8-china-word", "read-8-mandarin-word",
  ],
};
