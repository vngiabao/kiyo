import { createEmptyCard, fsrs, Rating, State } from "ts-fsrs";
import type { Attempt, Memory, Modality } from "./types";
export const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: false });
/**
 * Answers given with help (pinyin or the words shown) schedule a review.
 * Set it to false to restore the old
 * rule exactly: a helped answer makes no memory at all.
 *
 * The rule, when true (an unaided answer is never affected):
 * - No memory for an answer with no verdict (correct === null), or for
 *   speaking, conversation, recall and media, helped or not.
 * - Helped, and no memory yet: a new card rated Again, so it comes back soon,
 *   like a word you missed.
 * - Helped, card in New, Learning or Relearning: right is rated Hard, wrong Again.
 * - Helped, card in Review:
 *   - wrong is rated Again, the same as an unaided miss;
 *   - right applies no rating. The strength stays exactly (stability,
 *     difficulty, reps, lapses, state, last_review), and only the due date moves:
 *     to the earlier of its current due and the answer time + 24 h. A card already
 *     due moves to the answer time + 24 h, so it never stays due (and never
 *     shows twice in one review session) and its strength never drops.
 * - A helped answer never adds a success; it adds a failure only when wrong,
 *   and always adds one to `helped`.
 */
export const HELPED_ANSWERS_SCHEDULE = true;
/** How soon a helped right answer on a Review card comes back, at the latest. */
export const HELPED_REVIEW_HOLD_MS = 24 * 3_600_000;
const NO_MEMORY: Modality[] = ["speaking", "conversation", "recall", "media"];
export function updateMemory(
  previous: Memory | undefined,
  attempt: Attempt,
  scheduleHelped: boolean = HELPED_ANSWERS_SCHEDULE,
): Memory | null {
  if (attempt.correct === null || NO_MEMORY.includes(attempt.modality))
    return null;
  const helped = attempt.support !== "none";
  if (helped && !scheduleHelped) return null;
  const now = new Date(attempt.at);
  const id = `${attempt.phraseId}:${attempt.modality}`;
  if (helped) {
    const count = (previous?.helped ?? 0) + 1;
    const old = previous?.card;
    if (previous && old && old.state === State.Review && attempt.correct) {
      const due = old.due.getTime();
      const at = attempt.at + HELPED_REVIEW_HOLD_MS;
      const nextDue = due > attempt.at ? Math.min(due, at) : at;
      return {
        ...previous,
        card: { ...old, due: new Date(nextDue) },
        due: nextDue,
        helped: count,
        lastEvidence: attempt.at,
      };
    }
    const rating = !old || !attempt.correct ? Rating.Again : Rating.Hard;
    const next = scheduler.next(old ?? createEmptyCard(now)!, now, rating).card;
    return {
      id,
      phraseId: attempt.phraseId,
      modality: attempt.modality,
      card: next,
      due: next.due.getTime(),
      successes: previous?.successes ?? 0,
      failures: (previous?.failures ?? 0) + Number(!attempt.correct),
      helped: count,
      lastEvidence: attempt.at,
    };
  }
  const card = previous?.card ?? createEmptyCard(now)!;
  const rating = attempt.correct ? Rating.Good : Rating.Again;
  const next = scheduler.next(card, now, rating).card;
  return {
    id,
    phraseId: attempt.phraseId,
    modality: attempt.modality,
    card: next,
    due: next.due.getTime(),
    successes: (previous?.successes ?? 0) + Number(attempt.correct),
    failures: (previous?.failures ?? 0) + Number(!attempt.correct),
    ...(previous?.helped ? { helped: previous.helped } : {}),
    lastEvidence: attempt.at,
  };
}
export type CharStatus = "new" | "met" | "recognised" | "secure";
/**
 * A character's status from its two memories. "Can read" needs an
 * unaided reading success, and either a reading card that has reached Review
 * (state 2, a second success after a gap) or an unaided sound success too. A
 * first-time right answer alone shows "Met" until the character's first review.
 * Only unaided answers add successes, so help never raises a status.
 */
export function charStatusOf(
  reading: Memory | undefined,
  listening: Memory | undefined,
  met: boolean,
): CharStatus {
  const recognised =
    !!reading &&
    reading.successes > 0 &&
    reading.card.state !== State.Relearning &&
    (reading.card.state === State.Review || (listening?.successes ?? 0) > 0);
  if (recognised)
    return reading.card.reps >= 3 && reading.card.stability >= 3 ? "secure" : "recognised";
  return met || reading || listening ? "met" : "new";
}
/** One item in the review queue: a memory, or the other skill of a character not yet tested. */
export interface ReviewItem {
  id: string;
  phraseId: string;
  modality: Modality;
  due: number;
  /** Null for a character's missing skill, asked for the first time in Review. */
  memory: Memory | null;
}
/**
 * The review queue: each due memory, and for a due character (c:) with no
 * memory yet for its other skill (reading meaning against sound), that skill
 * first. A lesson's first right answer counts for one skill only; review asks
 * the other.
 */
export function reviewItemsFor(due: Memory[], all: Memory[]): ReviewItem[] {
  const have = new Set(all.map((m) => m.id));
  const items: ReviewItem[] = [];
  for (const m of due) {
    if (m.phraseId.startsWith("c:") && (m.modality === "reading" || m.modality === "listening")) {
      const other: Modality = m.modality === "reading" ? "listening" : "reading";
      const id = `${m.phraseId}:${other}`;
      if (!have.has(id) && !items.some((x) => x.id === id))
        items.push({ id, phraseId: m.phraseId, modality: other, due: m.due, memory: null });
    }
    items.push({ id: m.id, phraseId: m.phraseId, modality: m.modality, due: m.due, memory: m });
  }
  return items;
}
export function skillEvidence(attempts: Attempt[], modality: Modality) {
  const eligible = attempts.filter(
    (a) =>
      a.modality === modality && a.correct !== null && a.support === "none",
  );
  return {
    count: eligible.length,
    correct: eligible.filter((a) => a.correct).length,
    accuracy: eligible.length
      ? Math.round(
          (100 * eligible.filter((a) => a.correct).length) / eligible.length,
        )
      : null,
  };
}
export type PlanItem = {
  label: string;
  detail: string;
  minutes: number;
  route: "review" | "listening" | "lesson" | "speak" | "characters" | "reading";
};
/**
 * Split today's minutes. Path decides the emphasis; evidence adjusts it.
 * Characters-first learners still hear and say a little every day.
 */
export function dailyPlan(
  minutes: number,
  attempts: Attempt[],
  due: number,
  path: "characters" | "sound" | "together" = "sound",
) {
  const listening = skillEvidence(attempts, "listening");
  const reading = skillEvidence(attempts, "reading");
  const needsListening =
    listening.count >= 3 &&
    reading.count >= 3 &&
    (reading.accuracy ?? 0) > (listening.accuracy ?? 0) + 15;
  const review = due ? Math.max(2, Math.round(minutes * 0.2)) : 0;
  const listenDetail = needsListening
    ? "Your recent reading is stronger than listening"
    : "Start with sound and a little context";
  const listenLabel = needsListening ? "Hear it without the text" : "Listen for meaning";
  const reviewItem: PlanItem[] = due
    ? [{ label: "Bring it back", detail: `${due} ${due === 1 ? "memory" : "memories"} ready to revisit`, minutes: review, route: "review" }]
    : [];
  if (path !== "sound") {
    const rest = minutes - review;
    const share = path === "characters" ? [0.4, 0.25, 0.2] : [0.3, 0.15, 0.3];
    if (needsListening) share[2] += 0.1;
    const chars = Math.max(2, Math.round(rest * share[0]));
    const read = Math.max(2, Math.round(rest * share[1]));
    const listen = Math.max(2, Math.round(rest * share[2]));
    const speak = rest - chars - read - listen;
    return {
      items: [
        ...reviewItem,
        { label: "Meet new characters", detail: "Shape, parts and meaning first", minutes: chars, route: "characters" },
        { label: "Read a short text", detail: "Tap anything you don’t know", minutes: read, route: "reading" },
        { label: listenLabel, detail: listenDetail, minutes: listen, route: "listening" },
        { label: "Say something", detail: "A phrase you can already read", minutes: speak, route: "speak" },
      ] as PlanItem[],
      reason: needsListening
        ? "A little more listening today: your reading is running ahead of your ear."
        : path === "characters"
          ? "Characters first, then a text to read them in. A few minutes of sound keeps your ear awake."
          : "Characters and sound side by side, so what you read and what you hear grow together.",
    };
  }
  const listen = Math.round(minutes * (needsListening ? 0.4 : 0.3));
  const speak = Math.max(2, Math.round(minutes * 0.25));
  const lesson = minutes - review - listen - speak;
  return {
    items: [
      ...reviewItem,
      { label: listenLabel, detail: listenDetail, minutes: listen, route: "listening" },
      { label: "Learn something useful", detail: "Continue your next small conversation", minutes: lesson, route: "lesson" },
      { label: "Say it in a conversation", detail: "Retrieve, respond, and ask something back", minutes: speak, route: "speak" },
    ] as PlanItem[],
    reason: needsListening
      ? "A little more listening today: your last attempts show a gap between reading and hearing."
      : due
        ? "A little retrieval, a new encounter, and a chance to speak."
        : "Begin with sound. Learn a useful phrase. Try it in a conversation.",
  };
}
export const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[\s，。！？,.!?、]/g, "")
    .toLowerCase();
export const searchNormalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f\s1-5]/g, "")
    .toLowerCase();
