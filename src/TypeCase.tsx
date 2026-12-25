// Today's type case (DESIGN.md v3): the lead lesson's characters as movable type on a walnut case.
// States come from real evidence only: met (any status but "new"), the raised next block, ghosted blocks still
// to meet, and a 明 tag on anything missed today (it comes back in review). The list carries the labels.
import type { CharStatus } from "./Characters";
import { StrokeGlyph } from "./StrokeGlyph";

export function TypeCase({
  chars,
  status,
  next,
  again,
  onPick,
}: {
  chars: string[];
  status: Record<string, CharStatus | undefined>;
  next?: string;
  again: Set<string>;
  /** Read: a block can be picked up, opening its character sheet (the block lifts into the proof). */
  onPick?: (char: string, block: HTMLElement) => void;
}) {
  const shown = chars.slice(0, 10);
  const cols = Math.min(5, Math.max(3, Math.ceil(shown.length / 2)));
  return (
    <section className="type-case-wrap" aria-label="Characters in this lesson">
      <ul className="type-case" style={{ ["--cols" as string]: cols }}>
        {shown.map((c, i) => {
          const s = status[c] ?? "new";
          const state = c === next ? "raised" : s === "new" ? "next" : "seen";
          const back = again.has(c);
          const label =
            state === "raised" ? `${c}, next` : state === "seen" ? `${c}, met${back ? ", back in review soon" : ""}` : `${c}, not met yet`;
          return (
            <li key={c} className={`type-cell ${state}${back ? " again" : ""}${i >= cols ? " row-2" : ""}`} aria-label={label}>
              {onPick ? (
                <button
                  className={`type-block type-pick${state === "raised" ? " hue" : ""}`}
                  data-type-char={c}
                  aria-label={`Open ${c}`}
                  onClick={(ev) => onPick(c, ev.currentTarget)}
                >
                  <StrokeGlyph char={c} />
                </button>
              ) : (
                <span className={`type-block${state === "raised" ? " hue" : ""}`} data-type-char={c} aria-hidden="true">
                  <StrokeGlyph char={c} />
                </span>
              )}
              {back && (
                <span className="tag-again" aria-hidden="true" lang="zh-CN">
                  明
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="type-legend">
        <span>
          <i className="legend-next" aria-hidden="true" />
          Next
        </span>
        <span>
          <i aria-hidden="true" />
          Met
        </span>
        <span>
          <b lang="zh-CN" aria-hidden="true">
            明
          </b>
          Review soon
        </span>
      </p>
    </section>
  );
}
