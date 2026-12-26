// The web lesson player's rules as pure functions, so they can be tested without
// a browser: what the footer offers, when a right answer moves on by itself, what
// the finish may claim, and what Review asks for each item.
import { phraseById, reviewTaskFor } from "./content";
import { isChoiceKind, isOneTapKind, isTypedKind, pinyinTry } from "./lesson-flow";
import { checkPinyin } from "./typed-answer";
import type { ReviewItem } from "./learning";
import type { Attempt, Draft, Exercise, ExerciseKind, Mistake } from "./types";

/** What the footer offers before a verdict: Check, a tap hint (one tap), or Continue. */
export function footerMode(kind: ExerciseKind, oneTap: boolean, isTask: boolean): "check" | "tap" | "continue" {
  const testing = isChoiceKind(kind) || isTask || isTypedKind(kind) || kind === "reorder" || kind === "dictation";
  if (!testing) return "continue";
  // Dialogue answers each question on its tap and saves once after the last.
  if (oneTap && (isOneTapKind(kind) || kind === "dialogue")) return "tap";
  return "check";
}

/**
 * Whether a right answer moves on by itself. Lessons only. An
 * in-context question holds, so its notice can be read after the verdict.
 */
export function autoAdvances(kind: ExerciseKind, correct: boolean | null, oneTap: boolean): boolean {
  return oneTap && correct === true && kind !== "incontext" && (isOneTapKind(kind) || isTypedKind(kind));
}

/**
 * What this sitting's saved answers show, in the order met: the attempt counts,
 * each phrase's FIRST graded ask (returns and second tries never inflate it),
 * and what to come back to.
 */
export function finishSummary(rows: Pick<Attempt, "phraseId" | "correct" | "support" | "at">[]) {
  const sorted = [...rows].sort((a, b) => a.at - b.at);
  const unaided = sorted.filter((r) => r.correct === true && r.support === "none").length;
  const helped = sorted.filter((r) => r.correct === true && r.support !== "none").length;
  const missed = sorted.filter((r) => r.correct === false).length;
  const comeBack: string[] = [];
  for (const r of sorted)
    if ((r.correct === false || (r.correct === true && r.support !== "none")) && !comeBack.includes(r.phraseId))
      comeBack.push(r.phraseId);
  // A meet card saves an ungraded attempt (correct null): it counts as met, never as asked.
  const met = new Set(sorted.map((r) => r.phraseId)).size;
  const first = new Map<string, (typeof sorted)[number]>();
  for (const r of sorted) if (r.correct !== null && !first.has(r.phraseId)) first.set(r.phraseId, r);
  const firsts = [...first.values()];
  const firstUnaided = firsts.filter((r) => r.correct === true && r.support === "none").length;
  const firstHelped = firsts.filter((r) => r.correct === true && r.support !== "none").length;
  const firstMissed = firsts.filter((r) => r.correct === false).length;
  return { unaided, helped, missed, comeBack, met, asked: firsts.length, firstUnaided, firstHelped, firstMissed };
}
export type FinishSummary = ReturnType<typeof finishSummary>;

/** A phrase's label on the finish: the character or the word. */
export const labelOf = (phraseId: string) =>
  phraseById[phraseId]?.hanzi ?? (phraseId.startsWith("c:") ? phraseId.slice(2) : phraseId);

/** A strong lesson: at least this share of first asks right without help. */
const STRONG_SHARE = 0.8;
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const say = (n: number) => NUMBER_WORDS[n] ?? String(n);

/**
 * The finish's words. Warm, and only what the first asks show:
 * strong only when most first asks were right without help; otherwise no
 * "Now you can …". It never claims "can read" (that waits for review).
 */
export function finishWords(s: FinishSummary, o: { isRead: boolean; total?: number }) {
  const strong = s.asked > 0 && s.firstUnaided >= s.asked * STRONG_SHARE;
  const met = o.isRead && s.met > 0 ? (o.total && s.met >= o.total ? `Met all ${say(o.total)}. ` : `Met ${say(s.met)}. `) : "";
  const result = o.isRead
    ? s.firstUnaided === 0
      ? "None read without help yet."
      : `Read ${s.firstUnaided} without help.`
    : s.firstUnaided === 0
      ? "None right without help yet."
      : `${s.firstUnaided} of ${s.asked} right without help.`;
  const tally = `${met}${result}`;
  const labels = s.comeBack.map(labelOf);
  return {
    strong,
    /** What the first asks showed, in one line: "Met all ten. Read 6 without help." */
    tally,
    /** The level-up heading; the mission follows it only when strong. */
    levelHeading: strong ? "Now you can" : tally,
    /** A repeat finish's heading. */
    doneHeading: strong && !o.isRead ? "A little more Mandarin in your world." : tally,
    comeBack: labels.length ? `Come back to these next: ${labels.join(" ")}` : null,
    labels,
    after: "Review brings them back when it’s time to try them again.",
  };
}

/**
 * One Review step for a queue item: the task you missed (or a fresh one with the
 * same phrase), else a plain check built from the item's modality. A character's
 * missing skill (memory null) is asked the same way, from its modality.
 */
export function reviewExerciseFor(item: ReviewItem, mistakes: Pick<Mistake, "id" | "context">[]): Exercise {
  const p = phraseById[item.phraseId];
  const task = reviewTaskFor(item, item.memory ? mistakes.find((x) => x.id === item.id)?.context : undefined);
  if (task) return { ...task, id: `review:${task.id}:${item.due}` };
  const alternatives = Object.values(phraseById)
    .filter((v) => v.id !== p.id && v.topic === p.topic)
    .slice(0, 2);
  if (alternatives.length < 2) alternatives.push(phraseById.good, phraseById.bye);
  const choices = [...new Set([...alternatives.map((v) => v.meaning), p.meaning])];
  const hearing = ["listening", "media", "tone"].includes(item.modality);
  return {
    id: `review:${item.id}:${item.due}`,
    kind: hearing ? "choice" : item.modality === "typing" ? "dictation" : "read",
    phraseId: p.id,
    prompt: item.modality === "typing" ? "Type what you hear." : hearing ? "What do you hear?" : "What does this mean?",
    modality: item.modality,
    choices,
    correct: item.modality === "typing" ? p.hanzi : p.meaning,
  };
}

/**
 * One Check on a typed-pinyin step. Right letters with the wrong tone on the
 * first try gets one more try ("Right sound, wrong tone."). Either way the step
 * saves one attempt: right first time (support none), right on the second try
 * (support pinyin, so helped), or wrong.
 */
export function pinyinStep(
  firstTry: string | null,
  value: string,
  target: string,
): { state: "retry" } | { state: "done"; correct: boolean; support: "none" | "pinyin"; answer: string } {
  const tries = [...(firstTry !== null ? [checkPinyin(firstTry, target)] : []), checkPinyin(value, target)];
  const t = pinyinTry(tries);
  if (t.state === "retry") return t;
  return { ...t, answer: firstTry !== null ? `${firstTry} → ${value}` : value };
}

/**
 * A miss explains the answer once: a note that only repeats the meaning ("to give; send" after
 * "This one is 送, to give; send") adds nothing, so the line ends at the meaning instead.
 */
export function noteRepeatsMeaning(note: string | undefined, meaning: string): boolean {
  if (!note) return true;
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z]+/g, " ").trim();
  const n = norm(note), m = norm(meaning);
  return !n || n === m || m.startsWith(n);
}

/** The most help marks a draft keeps, and the longest step id it stores (the draft import checks the same). */
export const HELPED_MAX = 200;
export const HELPED_ID_MAX = 200;

/** A draft's help marks as stored: strings only, each within the id limit, the newest HELPED_MAX kept. Old drafts have none. */
export function keptHelp(helped: unknown): string[] {
  if (!Array.isArray(helped)) return [];
  return helped.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= HELPED_ID_MAX).slice(-HELPED_MAX);
}

/** Help was shown on this step: the draft's list with it added once (oldest dropped past the cap). */
export function withHelpShown(helped: readonly string[] | undefined, stepId: string): string[] {
  const list = keptHelp(helped);
  if (!stepId || stepId.length > HELPED_ID_MAX || list.includes(stepId)) return list;
  return [...list, stepId].slice(-HELPED_MAX);
}

/** Whether a resumed step had its help shown before the learner left (Save & exit or a reload). */
export function helpShownFor(draft: Pick<Draft, "helped"> | undefined, stepId: string): boolean {
  return Array.isArray(draft?.helped) && draft.helped.includes(stepId);
}

/** The support an answer saves: shown help counts as that step's kind of support, never "none". */
export function supportAfterHelp<S extends string>(revealed: boolean, support: S | "none", helpKind: S): S | "none" {
  return revealed && support === "none" ? helpKind : support;
}
