// What a picked answer sounds like: Sayo reads a Chinese answer (her recorded clip
// only, never the device voice); anything else gets the interface pop.
import { browserSpeech, hasSayoClip } from "./audio";
import { answerSpeechText } from "./answer-text";
import { audioCatalog, loadAudioCatalog } from "./audio-catalog";
import { sfx } from "./sfx";
import { sayoVoiceURI } from "./sayo-voice";
import type { Profile } from "./types";

let lastAnswer = 0;
export function answerFeedback(
  say: string | undefined,
  profile: Pick<Profile, "readChoices" | "quiet" | "voiceURI">,
) {
  const request = ++lastAnswer;
  const raw = say?.trim();
  // A single character is read with its taught pronunciation, like its own sound button.
  const text = raw && answerSpeechText(raw);
  if (!text || profile.readChoices === false || profile.quiet) {
    sfx.tap();
    return;
  }
  // First interaction can precede the lazy catalogue. Wait for it instead of
  // incorrectly treating every recorded answer as absent on a cold page.
  if (!audioCatalog()) {
    void loadAudioCatalog()
      .then(() => {
        if (request === lastAnswer) answerFeedback(say, profile);
      })
      .catch(() => {
        if (request === lastAnswer) sfx.tap();
      });
    return;
  }
  // A bare polyphonic glyph is not a safe substitute for its taught reading.
  const clip = hasSayoClip(text) ? text : null;
  if (clip) {
    const preferred = sayoVoiceURI(profile.voiceURI);
    void browserSpeech
      .speak(clip, {
        voiceURI: preferred.startsWith("local:") ? preferred : "local:clear",
        allowDeviceFallback: false,
      })
      .catch(() => {
        if (request === lastAnswer) sfx.tap();
      });
    return;
  }
  sfx.tap();
}

/**
 * A right answer's clip before the lesson moves on: Sayo's recording of the
 * answer, never the device voice. Resolves "ended" when the clip played to its
 * end, and "none" when there was nothing to play (quiet, answers not read
 * aloud, no recording) or it failed or was stopped.
 */
export async function playAnswer(
  say: string | undefined,
  profile: Pick<Profile, "readChoices" | "quiet" | "voiceURI">,
  signal?: AbortSignal,
): Promise<"ended" | "none"> {
  const raw = say?.trim();
  if (!raw || profile.readChoices === false || profile.quiet) return "none";
  if (!audioCatalog()) {
    try {
      await loadAudioCatalog();
    } catch {
      return "none";
    }
  }
  const text = answerSpeechText(raw);
  if (!text || !hasSayoClip(text) || signal?.aborted) return "none";
  const preferred = sayoVoiceURI(profile.voiceURI);
  let ended = false;
  try {
    await browserSpeech.speak(text, {
      voiceURI: preferred.startsWith("local:") ? preferred : "local:clear",
      allowDeviceFallback: false,
      signal,
      onComplete: () => {
        ended = true;
      },
    });
  } catch {
    return "none";
  }
  return ended && !signal?.aborted ? "ended" : "none";
}

/**
 * After a right answer: move on at the later of `floorMs` after the verdict and
 * the clip's end plus `afterClipMs`, and never later than `capMs` after the
 * verdict. No clip, or one that fails, moves on at the floor. `now()` moves on
 * at once (a tap or Enter); `cancel()` drops it (the step unmounted).
 */
export function moveOnAfter(
  play: () => Promise<"ended" | "none">,
  next: () => void,
  times: { floorMs: number; afterClipMs: number; capMs: number },
) {
  let settled = false;
  const started = Date.now();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const clear = () => timers.forEach(clearTimeout);
  const go = () => {
    if (settled) return;
    settled = true;
    clear();
    next();
  };
  /** Move on once `ms` have passed since the verdict. */
  const at = (ms: number) => timers.push(setTimeout(go, Math.max(0, ms - (Date.now() - started))));
  timers.push(setTimeout(go, times.capMs));
  play().then(
    (r) => {
      if (settled) return;
      at(r === "ended" ? Math.max(times.floorMs, Date.now() - started + times.afterClipMs) : times.floorMs);
    },
    () => {
      if (!settled) at(times.floorMs);
    },
  );
  return {
    now: go,
    cancel() {
      settled = true;
      clear();
    },
  };
}
