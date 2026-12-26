// "Can read" before and after the lesson-recall change. The new rule asks for a
// second skill or a review before a character shows "Can read". Characters that
// already showed it under the old rule keep the old rule, so the count he sees
// never drops. The set is frozen on the first open after the change, and grows
// (never shrinks) when a pull or a restore brings older answers.
import { charStatusOf, type CharStatus } from "./learning";
import type { Attempt, Memory } from "./types";

/** The meta row that holds the frozen set. */
export const CAN_READ_FROZEN_ID = "can-read-before-002";
export interface MetaRow {
  id: string;
  phraseIds: string[];
  at: number;
}

/** The rule before the change: one unaided reading success, not relearning; secure at 3 reps and 3 days. */
export function legacyCharStatus(reading: Memory | undefined, met: boolean): CharStatus {
  if (reading && reading.successes > 0 && reading.card.state !== 3)
    return reading.card.reps >= 3 && reading.card.stability >= 3 ? "secure" : "recognised";
  return met || reading ? "met" : "new";
}

/** Phrase ids that showed "Can read" or "Know well" under the old rule. */
export function frozenCanReadIds(memories: Memory[]): string[] {
  return [
    ...new Set(
      memories
        .filter((m) => m.modality === "reading" && m.phraseId.startsWith("c:"))
        .filter((m) => legacyCharStatus(m, true) !== "met")
        .map((m) => m.phraseId),
    ),
  ].sort();
}

/** A character's status: the old rule for the frozen set, the new rule for everything else. */
export function statusFor(
  reading: Memory | undefined,
  listening: Memory | undefined,
  met: boolean,
  frozen: boolean,
): CharStatus {
  return frozen ? legacyCharStatus(reading, met) : charStatusOf(reading, listening, met);
}

// The frozen set on a device that never ran the change: a fresh install
// that pulls an old record from the cloud, or restores a backup. The meta row is
// not synced, so it is derived again from the synced attempts and memories, and
// only ever grows.

const ASK_002 = ["meaning", "pinyin", "build"];
/**
 * An attempt answered on a step that exists only since the change. The attempt's
 * context is the step id: a character's typed meaning, typed pinyin or built
 * character (`<lesson>-c:<hanzi>-meaning|pinyin|build`), any return near a
 * lesson's end (`…-again`), or a word read in context (`<lesson>-<word>-incontext`).
 * Steps from before the change (glyph, pick, spot, count, read, and the grammar build,
 * whose phrase is a pattern, not a character) never match.
 */
export function isAnswerFrom002(a: Pick<Attempt, "phraseId" | "context">): boolean {
  const ctx = a.context ?? "",
    p = a.phraseId;
  if (ctx.endsWith(`-${p}-incontext`)) return true;
  if (!p.startsWith("c:") || !ctx.includes(`-${p}-`)) return false;
  return ctx.endsWith("-again") || ASK_002.some((form) => ctx.endsWith(`-${p}-${form}`));
}

/** When the change started on this record: the first answer on a step new since then, or `now` if there is none. */
export function cutoverAt(attempts: Pick<Attempt, "phraseId" | "context" | "at">[], now: number = Date.now()): number {
  let first = now;
  for (const a of attempts) if (a.at < first && isAnswerFrom002(a)) first = a.at;
  return first;
}

/**
 * Characters that met the old rule's evidence before the cutover: an unaided,
 * right reading answer before it, and a reading memory with a success. The old
 * rule's other clause (not relearning) is left to `legacyCharStatus`, which still
 * decides what a frozen character shows, because a memory's state at the cutover
 * cannot be read back from its state now.
 */
export function deriveFrozen(attempts: Attempt[], memories: Memory[], cutover: number): string[] {
  const reading = new Map(memories.filter((m) => m.modality === "reading").map((m) => [m.phraseId, m]));
  const out = new Set<string>();
  for (const a of attempts)
    if (
      a.at < cutover &&
      a.phraseId.startsWith("c:") &&
      a.modality === "reading" &&
      a.correct === true &&
      a.support === "none" &&
      (reading.get(a.phraseId)?.successes ?? 0) > 0
    )
      out.add(a.phraseId);
  return [...out].sort();
}

/** The stored set joined with the derived one: it never shrinks. */
export function nextFrozen(stored: string[] | undefined, attempts: Attempt[], memories: Memory[], now: number = Date.now()): string[] {
  return [...new Set([...(stored ?? []), ...deriveFrozen(attempts, memories, cutoverAt(attempts, now))])].sort();
}
