import { useRef, useState } from "react";
import { characters } from "./hanzi";
import { readingLessons } from "./content";
import { Pinyin } from "./components";
import { MoSays } from "./Mascot";
import { STATUS_WORD, type CharStatus } from "./Characters";
import { browserSpeech, hasSayoClip } from "./audio";
import { E, gsap, reducedMotion, startedByKey, useGSAP } from "./motion";
import { sfx } from "./sfx";

/**
 * 印章簿: every character the learner has met, as a seal. The seal deepens with
 * evidence (met → recognised → secure, from unaided reading answers), never by
 * time spent. Tap a seal to hear Sayo say it.
 */
export function SealBook({ status, voiceURI }: { status: Record<string, CharStatus>; voiceURI?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<{ hanzi: string; pointer: boolean } | null>(null);
  const collected = characters.filter((c) => status[c.hanzi] && status[c.hanzi] !== "new");
  // Next to collect follows the course order (the character lessons), not the dictionary's order.
  const courseOrder = [...new Set(readingLessons.flatMap((l) => l.phrases.filter((p) => p.startsWith("c:")).map((p) => p.slice(2))))];
  const byHanzi = new Map(characters.map((c) => [c.hanzi, c]));
  const next = courseOrder
    .filter((h) => !status[h] || status[h] === "new")
    .map((h) => byHanzi.get(h))
    .filter((c): c is (typeof characters)[number] => !!c)
    .slice(0, 8);
  const count = (s: CharStatus) => collected.filter((c) => status[c.hanzi] === s).length;
  const pick = picked && byHanzi.get(picked.hanzi);
  useGSAP(
    () => {
      if (!pick || !picked?.pointer || reducedMotion()) return;
      gsap.from(".seal-impression", {
        scale: 1.25, rotation: -6, opacity: 0.45, duration: 0.16, ease: E,
        clearProps: "transform,opacity",
      });
    },
    { scope: root, dependencies: [picked], revertOnUpdate: true },
  );
  return (
    <div className="seal-book" ref={root}>
      <header className="seal-book-head">
        <h2>
          <span lang="zh-CN">印章簿</span> Your seals
        </h2>
        <p className="muted">
          Each character starts as an outline. Read it without help and the ink deepens.
        </p>
        <dl className="seal-book-counts">
          <div><dt>Seals</dt><dd className="tabular">{collected.length}</dd></div>
          <div><dt>{STATUS_WORD.secure}</dt><dd className="tabular">{count("secure")}</dd></div>
          <div><dt>{STATUS_WORD.recognised}</dt><dd className="tabular">{count("recognised")}</dd></div>
          <div><dt>{STATUS_WORD.met}</dt><dd className="tabular">{count("met")}</dd></div>
        </dl>
      </header>
      {collected.length === 0 ? (
        <div className="seal-book-empty">
          <MoSays state="welcome" size={120} side="left" />
          <p>Your first seal arrives with your first character lesson.</p>
        </div>
      ) : (
        <div className="seal-register">
          <p className="seal-book-detail" role="status" aria-atomic="true">
            {pick ? (
              <>
                <span className="seal-impression" lang="zh-CN">{pick.hanzi}</span>
                <Pinyin text={pick.pinyin} />
                <span>{pick.meaning}</span>
                <small>{STATUS_WORD[status[pick.hanzi]]}</small>
              </>
            ) : "Pick a seal to hear the character and see its meaning."}
          </p>
          <ul className="seal-book-grid" aria-label="Characters you have met">
            {collected.map((c) => (
              <li key={c.id}>
                <button
                  className={`seal tier-${status[c.hanzi]} ${picked?.hanzi === c.hanzi ? "is-picked" : ""}`}
                  lang="zh-CN"
                  aria-label={`${c.hanzi}, ${c.meaning}, ${STATUS_WORD[status[c.hanzi]]}`}
                  aria-pressed={picked?.hanzi === c.hanzi}
                  onClick={(event) => {
                    setPicked({ hanzi: c.hanzi, pointer: event.detail > 0 && !startedByKey() });
                    const say = hasSayoClip(c.say) ? c.say : hasSayoClip(c.hanzi) ? c.hanzi : null;
                    if (say) void browserSpeech.speak(say, { voiceURI }).catch(() => {});
                    else sfx.stamp();
                  }}
                >
                  {c.hanzi}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {next.length > 0 && (
        <section className="seal-book-next" aria-labelledby="seal-next-title">
          <h3 id="seal-next-title">Next to collect</h3>
          <ul className="seal-book-grid is-next">
            {next.map((c) => (
              <li key={c.id}>
                <span className="seal tier-new" lang="zh-CN" aria-label={`${c.hanzi}, ${c.meaning}, not yet met`}>
                  {c.hanzi}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
