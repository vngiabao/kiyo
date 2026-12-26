// The answers he produces instead of picks: type the meaning, type the
// pinyin with tone keys, build the character from its parts, and read a word in
// its sentence. The shell (ExerciseView) owns checking, saving and the verdict.
import { useRef, type RefObject } from "react";
import { SpeakerHigh } from "@phosphor-icons/react";
import { AudioButton, Pinyin, Speakable } from "./components";
import { StrokeGlyph } from "./StrokeGlyph";
import { applyTone, stripTones } from "./typed-answer";
import { useSpeech } from "./useSpeech";
import { sayoVoiceURI } from "./sayo-voice";

/** The character on the composing stick, drawn from its strokes. Hear and pinyin are support. */
export function GlyphStage({
  hanzi,
  sound,
  pinyin,
  revealed,
  onHear,
}: {
  hanzi: string;
  /** What Hear plays; omitted when hearing it would give the answer away. */
  sound?: string;
  pinyin: string;
  revealed: boolean;
  onHear?: () => void;
}) {
  const glyph = (
    <>
      <span className="sr-only">{hanzi}</span>
      <StrokeGlyph char={hanzi} className="glyph-strokes" />
    </>
  );
  return (
    <div className="big-glyph" lang="zh-CN">
      {sound ? (
        <Speakable text={sound} onHear={onHear}>
          {glyph}
        </Speakable>
      ) : (
        glyph
      )}
      {revealed && <Pinyin text={pinyin} className="glyph-pinyin" />}
    </div>
  );
}

const fieldProps = {
  autoComplete: "off",
  autoCapitalize: "off",
  autoCorrect: "off",
  spellCheck: false,
  enterKeyHint: "done",
} as const;

/** Type what it means: any of the course's own meanings counts. */
export function TypeMeaning({
  value,
  onChange,
  onEnter,
  disabled,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  onEnter: () => void;
  disabled: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="recall-entry">
      <label className="recall-field">
        <span className="recall-label">Type what it means</span>
        <input
          ref={inputRef}
          value={value}
          disabled={disabled}
          onChange={(ev) => onChange(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === "Enter") {
              ev.preventDefault();
              onEnter();
            }
          }}
          placeholder="In English"
          {...fieldProps}
        />
      </label>
    </div>
  );
}

const TONES = [
  { n: 1, mark: "ā", name: "1st tone ā" },
  { n: 2, mark: "á", name: "2nd tone á" },
  { n: 3, mark: "ǎ", name: "3rd tone ǎ" },
  { n: 4, mark: "à", name: "4th tone à" },
  { n: 5, mark: "a", name: "neutral" },
];

/** Type the pinyin; five named tone keys put the mark on the last syllable, plus a ü key. */
export function TypePinyin({
  value,
  onChange,
  onEnter,
  disabled,
  toneMiss,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  onEnter: () => void;
  disabled: boolean;
  /** The first try had the right letters and the wrong tone. */
  toneMiss: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  // The tone keys wait for letters; the label says so instead of leaving greyed keys unexplained.
  const hasLetters = !!stripTones(value).trim();
  const put = (next: string) => {
    onChange(next);
    // Keep typing where you were: the keys never take the caret away.
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(next.length, next.length);
    });
  };
  return (
    <div className="recall-entry">
      <label className="recall-field is-pinyin">
        <span className="recall-label" aria-live="polite">
          {hasLetters ? "Type the pinyin, then pick its tone" : "Type the letters first"}
        </span>
        <input
          ref={input}
          value={value}
          disabled={disabled}
          lang="zh-Latn-pinyin"
          onChange={(ev) => onChange(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === "Enter") {
              ev.preventDefault();
              onEnter();
            }
          }}
          // The format, tone marks included, without giving away a one-syllable answer (三 sān is in Count to ten).
          placeholder="e.g. pīnyīn"
          {...fieldProps}
        />
      </label>
      <div className="tone-keys" role="group" aria-label="Tone marks">
        {TONES.map((t) => (
          <button
            key={t.n}
            type="button"
            className="tone-key"
            aria-label={t.name}
            disabled={disabled || !hasLetters}
            onClick={() => put(applyTone(value, t.n))}
          >
            <span className="tone-mark" aria-hidden>
              {t.mark}
            </span>
            <span className="tone-name" aria-hidden>
              {t.n === 5 ? "neutral" : t.name.split(" ")[0]}
            </span>
          </button>
        ))}
        <button
          type="button"
          className="tone-key"
          aria-label="ü, u with dots"
          disabled={disabled}
          onClick={() => put(`${value}ü`)}
        >
          <span className="tone-mark" aria-hidden>
            ü
          </span>
          <span className="tone-name" aria-hidden>
            u with dots
          </span>
        </button>
      </div>
      {toneMiss && !disabled && (
        <p className="recall-retry" role="status">
          Right sound, wrong tone. One more try.
        </p>
      )}
    </div>
  );
}

/** Build the character: tap its parts in order, as sentence building works. */
export function BuildFromParts({
  tokens,
  selected,
  onAdd,
  onRemove,
  disabled,
}: {
  tokens: string[];
  selected: number[];
  onAdd: (i: number) => void;
  onRemove: (at: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="recall-entry build-entry">
      <div className="assembly build-assembly" aria-label="Your character, part by part" lang="zh-CN">
        {selected.map((index, i) => (
          <button key={`${index}-${i}`} type="button" disabled={disabled} onClick={() => onRemove(i)} aria-label={`Remove ${tokens[index]}`}>
            {tokens[index]}
          </button>
        ))}
        {!selected.length && <span lang="en">Tap the parts in order</span>}
      </div>
      <div className="token-bank build-bank" lang="zh-CN" aria-label="Parts">
        {tokens.map((token, i) => (
          <button key={i} type="button" disabled={selected.includes(i) || disabled} onClick={() => onAdd(i)}>
            {token}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The example sentence with the word marked, for an in-context question. After the verdict the
 * sentence's pinyin and English print under it and the word's type blocks stand beside it, so the
 * choices below never move under a second card.
 */
export function InContextCue({
  zh,
  word,
  reveal,
  voiceURI,
}: {
  zh: string;
  word: string;
  reveal?: { py?: string; en?: string; pinyin: string; meaning: string };
  voiceURI?: string;
}) {
  const at = zh.indexOf(word);
  return (
    <div className={`incontext${reveal ? " is-revealed" : ""}`}>
      <div className="incontext-line">
        <p className="incontext-cue" lang="zh-CN">
          {at < 0 ? (
            zh
          ) : (
            <>
              {zh.slice(0, at)}
              <mark>{word}</mark>
              {zh.slice(at + word.length)}
            </>
          )}
        </p>
        {reveal && (reveal.py || reveal.en) && (
          <p className="incontext-gloss">
            {reveal.py && <Pinyin text={reveal.py} />}
            {reveal.en && <span className="incontext-en">{reveal.en}</span>}
            <AudioButton text={zh} voiceURI={voiceURI ?? ""} />
          </p>
        )}
      </div>
      {reveal && (
        <figure className="incontext-word">
          <span className="incontext-blocks" aria-hidden="true">
            {[...word].map((c, i) => (
              <span className="type-block" key={`${c}-${i}`}>
                <StrokeGlyph char={c} />
              </span>
            ))}
          </span>
          <figcaption>
            <span className="sr-only" lang="zh-CN">{word}</span>
            <Pinyin text={reveal.pinyin} className="py" />
            <span>{reveal.meaning}</span>
          </figcaption>
        </figure>
      )}
    </div>
  );
}

/** Hear one choice in Sayo's voice. It never answers and never counts as hearing the prompt. */
export function ChoiceHear({ text, voiceURI }: { text: string; voiceURI?: string }) {
  const { speak, stop, playing } = useSpeech();
  const preferred = sayoVoiceURI(voiceURI ?? "");
  return (
    <button
      type="button"
      className={`choice-hear ${playing ? "is-playing" : ""}`}
      aria-label={playing ? `Stop ${text}` : `Hear ${text}`}
      onPointerDown={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => ev.stopPropagation()}
      onClick={(ev) => {
        ev.stopPropagation();
        if (playing) stop();
        else
          speak(text, {
            voiceURI: preferred.startsWith("local:") ? preferred : "local:clear",
            allowDeviceFallback: false,
          });
      }}
    >
      <SpeakerHigh size={20} weight="bold" />
    </button>
  );
}
