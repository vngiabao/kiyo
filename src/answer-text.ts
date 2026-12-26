import type { Exercise, Phrase } from "./types";
import { characterSpeech } from "./hanzi";

/** English explanations mentioning hanzi are labels, not Mandarin to read aloud. */
export function answerSpeechText(raw: string): string | null {
  const text = raw.trim();
  if (!/\p{Script=Han}/u.test(text) || /[a-z]/i.test(text)) return null;
  return Array.from(text).length === 1 ? characterSpeech(text) : text;
}

/**
 * What Sayo reads after a right answer, before the lesson moves on: the Chinese
 * answer itself when it is Chinese (pick, spot, count, register), the item's
 * own recording for meaning, typed, built and in-context steps, the right reply
 * for a reply task. The player moves on at the later of 1.5 s or the clip's end plus 0.5 s, capped
 * at 4.5 s (lesson-flow.ts); undefined means no clip, so it waits the 1.5 s floor.
 */
export function answerClipText(e: Exercise, p: Pick<Phrase, "audio">): string | undefined {
  const ok = (t: string | undefined) => (t && answerSpeechText(t) ? t : undefined);
  if (["pick", "spot", "count", "register"].includes(e.kind)) return ok(e.correct);
  if (["glyph", "read", "choice", "typemeaning", "typepinyin", "build", "incontext"].includes(e.kind)) return ok(p.audio.text);
  if (e.task?.type === "reply") return ok(e.task.answer);
  return undefined;
}
