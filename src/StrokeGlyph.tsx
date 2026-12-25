// A character drawn from its stroke paths (the same /hanzi/{c}.json data HanziStage uses), so every type block
// in the Night Press shows one lettering system (DESIGN.md v3, Typography). Falls back to the font glyph while
// the data loads or if it is missing, and is always hidden from assistive tech: the caller keeps the text.
import { useEffect, useState } from "react";

const cache = new Map<string, Promise<string[] | null>>();

export function strokesOf(c: string): Promise<string[] | null> {
  let p = cache.get(c);
  if (!p) {
    p = fetch(`/hanzi/${encodeURIComponent(c)}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { strokes?: string[] } | null) => d?.strokes ?? null)
      .catch(() => null);
    cache.set(c, p);
  }
  return p;
}

export function StrokeGlyph({ char, className = "" }: { char: string; className?: string }) {
  const [paths, setPaths] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    setPaths(null);
    // Only single CJK characters have stroke data; anything else shows as text.
    if ([...char].length === 1) strokesOf(char).then((s) => live && setPaths(s));
    return () => {
      live = false;
    };
  }, [char]);
  if (!paths)
    return (
      <span className={`stroke-glyph is-text ${className}`} aria-hidden="true" lang="zh-CN">
        {char}
      </span>
    );
  return (
    <svg className={`stroke-glyph ${className}`} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      <g transform="scale(1,-1) translate(0,-900)">
        {paths.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    </svg>
  );
}
