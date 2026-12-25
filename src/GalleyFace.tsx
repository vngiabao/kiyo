import { StrokeGlyph } from "./StrokeGlyph";

/** Keep a stop with the preceding sort. Punctuation has no Han stroke file. */
function GalleyRun({ text, impression }: { text: string; impression: boolean }) {
  const sorts = text.match(/\p{Script=Han}[^\p{Script=Han}]*|[^\p{Script=Han}]+/gu) ?? [];
  return (
    <span className="galley-run">
      {sorts.map((sort, i) => {
        const han = /^\p{Script=Han}/u.exec(sort)?.[0];
        const stop = sort.slice(han?.length ?? 0);
        return (
          <span className="galley-sort" key={sort + i}>
            {han && (
              <span className={impression ? "galley-mark" : "type-block"}>
                <StrokeGlyph char={han} />
              </span>
            )}
            {stop && <span className="galley-stop">{stop}</span>}
          </span>
        );
      })}
    </span>
  );
}

export function GalleyFace({ text, impression = false }: { text: string; impression?: boolean }) {
  const long = (text.match(/\p{Script=Han}/gu)?.length ?? 0) > 4;
  const classes = ["galley-face", impression && "is-impression", long && "is-long"];
  return (
    <span className={classes.filter(Boolean).join(" ")} lang="zh-CN" aria-hidden="true">
      {text.split(/(?<=[，；。？！、])/u).map((run, i) =>
        run ? <GalleyRun key={i} text={run} impression={impression} /> : null,
      )}
    </span>
  );
}
