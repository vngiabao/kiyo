import { useRef, useState } from "react";
import { E, gsap, reducedMotion, startedByKey, useGSAP } from "./motion";
import { useLiveQuery } from "dexie-react-hooks";
import { CaretRight, Check } from "@phosphor-icons/react";
import { db } from "./db";
import { lessons, packUnits, phraseById, readingLessons } from "./content";
import { GalleyFace } from "./GalleyFace";
import { Arrow } from "./components";

type Kind = "words" | "grammar" | "read" | "speak";
type Entry = { id: string; kind: Kind; type: string; title: string; detail: string; meta: string; open: () => void };
type Unit = { id: string; level: string; title: string; titleZh?: string; detail: string; preparation: string; entries: Entry[] };

const levels = ["foundation", "1", "2", "3", "4", "5", "6"];
const levelNames: Record<string, [string, string]> = {
  foundation: ["Foundation", "Characters, first readings and first conversations."],
  "1": ["HSK 1", "Hello, names, numbers and friends."],
  "2": ["HSK 2", "Everyday life: plans, food, places."],
  "3": ["HSK 3", "Tell your story and follow a longer one."],
  "4": ["HSK 4", "Media and social life at real pace."],
  "5": ["HSK 5", "Opinions, nuance and longer reading."],
  "6": ["HSK 6", "Native pace: drama, songs and group chat."],
};
const shortName = (l: string) => (l === "foundation" ? "Foundation" : `HSK ${l}`);
const action: Record<Kind, string> = { words: "Open", grammar: "Open", read: "Read", speak: "Speak" };

const firstHan = (text = "") => text.match(/\p{Script=Han}/u)?.[0] ?? "";
const lessonType = (ids: string[]) => firstHan(ids.map((id) => phraseById[id]?.hanzi).join(""));

export default function CourseLibrary({ onLesson, onReading, onSpeak }: {
  onLesson: (id: string) => void;
  onReading: (id: string) => void;
  onSpeak: (id: string) => void;
}) {
  const sessions = useLiveQuery(() => db.sessions.toArray()) ?? [];
  const done = new Set(sessions.map((s) => s.lessonId));
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  // Sections the learner opened or closed by hand; the rest follow progress.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const foundation: Unit[] = [readingLessons, lessons].map((rows, i) => ({
    id: `foundation-${i}`, level: "foundation", title: i ? "First conversations" : "Characters & first readings",
    detail: "Start here, or return for review.", preparation: "", entries: rows.map((l): Entry => ({
      id: l.id, type: lessonType(l.phrases), kind: "words", title: l.title, detail: "", meta: `${l.minutes} min suggested pace`, open: () => onLesson(l.id),
    })),
  }));
  const units: Unit[] = [...foundation, ...packUnits.map((u): Unit => ({
    id: u.id, level: u.hskTarget ? String(u.hskTarget.level) : "foundation", title: u.title, titleZh: u.titleZh,
    detail: u.canDo.join(" · "),
    preparation: [...new Set((u.prerequisites ?? []).map((id) => packUnits.find((p) => p.id === id || p.lessons.some((l) => l.id === id))?.title).filter(Boolean))].join(" · "),
    entries: [
      ...u.lessons.map((l): Entry => ({
        id: l.id, type: lessonType(l.phrases), kind: l.packPart === "words" ? "words" : "grammar", title: l.packPart === "words" ? "New words" : "Grammar & usage",
        detail: "", meta: `${l.phrases.length} items · ${l.minutes} min suggested pace`, open: () => onLesson(l.id),
      })),
      ...u.texts.map((t): Entry => ({
        id: `read:${t.id}`, kind: "read", type: firstHan(t.titleZh || t.lines[0]?.zh || ""), title: t.id.endsWith("-d") ? `Dialogue: ${t.title}` : `Read: ${t.title}`,
        detail: t.titleZh, meta: "", open: () => onReading(t.id),
      })),
      ...(u.scenario ? [{ id: `conversation:${u.scenario.id}`, kind: "speak" as Kind, type: firstHan(u.scenario.turns[0]?.text || u.titleZh), title: `Role-play: ${u.scenario.title}`,
        detail: u.scenario.place, meta: "", open: () => onSpeak(u.scenario!.id) }] : []),
    ],
  }))];
  const currentLevel = units.find((u) => u.entries.some((e) => !done.has(e.id)))?.level ?? "foundation";
  const needle = query.trim().toLocaleLowerCase();
  const shows = (u: Unit, e: Entry) =>
    (filter === "all" || levels.includes(filter) || filter === e.kind || (filter === "unfinished" && !done.has(e.id))) &&
    (!needle || `${u.title} ${u.titleZh ?? ""} ${u.detail} ${e.title} ${e.detail}`.toLocaleLowerCase().includes(needle));
  const visible = units
    .filter((u) => !levels.includes(filter) || u.level === filter)
    .map((u) => ({ ...u, entries: u.entries.filter((e) => shows(u, e)) }))
    .filter((u) => u.entries.length);
  const count = units.reduce((n, u) => n + u.entries.length, 0);
  const completed = units.reduce((n, u) => n + u.entries.filter((e) => done.has(e.id)).length, 0);
  const index = levels.flatMap((level) => {
    const group = units.filter((u) => u.level === level);
    const all = group.flatMap((u) => u.entries);
    return group.length ? [{ level, units: group.length, total: all.length, n: all.filter((e) => done.has(e.id)).length }] : [];
  });
  const [expanded, setExpanded] = useState(false);
  const preferred = levels.includes(filter) ? filter : currentLevel;
  const activeLevel = visible.some((u) => u.level === preferred) ? preferred : visible[0]?.level ?? preferred;
  const active = index.find((l) => l.level === activeLevel)!;
  const indexToggle = useRef<HTMLButtonElement>(null);
  const register = useRef<HTMLDivElement>(null);
  const draw = useRef(false);
  useGSAP(() => {
    if (!draw.current || reducedMotion() || startedByKey()) return;
    gsap.fromTo(register.current, { y: -10, opacity: 0.65 }, { y: 0, opacity: 1, duration: 0.22, ease: E, clearProps: "transform,opacity" });
  }, { scope: register, dependencies: [filter], revertOnUpdate: true });

  function choose(value: string, pointer = false) {
    draw.current = pointer;
    setFilter(value);
    setExpanded(false);
    setToggled({});
    // A sticky drawer can be picked halfway down a long register.
    if (register.current && register.current.getBoundingClientRect().top < 0) {
      register.current.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }
  const isOpen = (level: string) =>
    toggled[level] ?? (level === active.level || Boolean(needle));
  const groups = index.filter(({ level }) => visible.some((u) => u.level === level))
    .sort((a, b) => Number(b.level === active.level) - Number(a.level === active.level));
  const next = groups.flatMap(({ level }) => isOpen(level) ? visible.filter((u) => u.level === level) : [])
    .flatMap((u) => u.entries).find((e) => !done.has(e.id));

  return <div className="course-library">
    <header className="page-head">
      <h1>Course library.</h1>
      <p className="lede">Characters, everyday exchanges, songs and drama scenes. Choose a level, then open a lesson.</p>
    </header>
    <div className="room-paper catalogue">
      <div className="catalogue-index">
        <nav className="level-index" aria-label="Your path through the course">
          <button className="index-toggle" ref={indexToggle} aria-expanded={expanded} aria-controls="level-drawers" onClick={() => setExpanded(!expanded)}>
            <span className="brass-label">{shortName(active.level)}</span>
            <span className="tabular">{active.n} / {active.total}</span>
            <CaretRight size={18} weight="bold" aria-hidden />
          </button>
          <div id="level-drawers">
            {index.map(({ level, n, total }) => (
              <button key={level} className="level-front" aria-pressed={active.level === level}
                aria-current={level === currentLevel ? "step" : undefined}
                onClick={(event) => {
                  choose(level, event.detail > 0);
                  if (expanded) indexToggle.current?.focus();
                }}>
                <span className="brass-label">{shortName(level)}{n === total && <Check size={16} weight="bold" aria-label="complete" />}</span>
                <span className="tabular">{n} / {total}</span>
                <span className="drawer-measure" aria-hidden><span style={{ width: `${100 * n / total}%` }} /></span>
              </button>
            ))}
          </div>
        </nav>
        <div className="library-summary">
          <p>
            <strong>{packUnits.length}</strong> course units · <strong>{count}</strong> lessons and activities · {completed} finished
          </p>
          <p className="small muted">Take the levels in order, or go back to any lesson.</p>
        </div>
      </div>
      <div className="lesson-register">
        <div className="library-filters">
          <div className="field">
            <label htmlFor="library-filter">Show lessons</label>
            <select id="library-filter" value={filter} onChange={(e) => choose(e.target.value)}>
              <option value="all">All lessons</option>
              <option value="unfinished">Not finished yet</option>
              <option value="words">New words</option>
              <option value="grammar">Grammar & usage</option>
              <option value="read">Readings & dialogues</option>
              <option value="speak">Role-plays</option>
              {levels.filter((l) => units.some((u) => u.level === l)).map((l) => (
                <option key={l} value={l}>{shortName(l)}{l === "foundation" ? "" : " course"}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="library-search">Find a lesson</label>
            <input id="library-search" type="search" value={query} onChange={(e) => { setQuery(e.target.value); setToggled({}); }} placeholder="Topic, title or 中文" />
          </div>
        </div>
        <div className="register-pages" ref={register}>
          {visible.length === 0 && <p role="status">No lessons match. Try another level or a shorter search.</p>}
          {groups.map(({ level, units: unitCount, total, n }) => {
            const own = visible.filter((u) => u.level === level);
            const first = own.find((u) => next && u.entries.includes(next));
            if (first && next) {
              own.unshift(...own.splice(own.indexOf(first), 1));
              first.entries = [next, ...first.entries.filter((e) => e !== next)];
            }
            return (
              <details
                className="course-level"
                id={`level-${level}`}
                key={`${level}-${filter}-${needle ? "search" : "browse"}`}
                open={isOpen(level)}
              >
                <summary onClick={(event) => {
                  event.preventDefault();
                  setToggled({ ...toggled, [level]: !isOpen(level) });
                }}>
                  <CaretRight size={16} weight="bold" className="level-caret" aria-hidden />
                  <h2>{levelNames[level][0]}</h2>
                  <span className="level-summary">
                    <span>{levelNames[level][1]}</span>
                    <small className="tabular">
                      {unitCount} units · {total} lessons · {n} finished
                    </small>
                  </span>
                </summary>
                {isOpen(level) && own.map((u) => {
                  const finished = u.entries.filter((e) => done.has(e.id)).length;
                  return (
                    <section className="course-unit" key={u.id}>
                      <div className="section-title">
                        <h3>
                          {u.title}
                          {u.titleZh && <span className="unit-zh" lang="zh-CN">{u.titleZh}</span>}
                        </h3>
                        {finished > 0 && (
                          <small className="unit-status tabular">
                            {finished === u.entries.length && <Check size={14} weight="bold" aria-hidden />}
                            {finished} / {u.entries.length} finished
                          </small>
                        )}
                      </div>
                      <div className="course-lessons">
                        {u.entries.map((e) => (
                          <div className={e === next ? "register-line is-next" : "register-line"} key={e.id}>
                            <GalleyFace text={e.type} />
                            <div className="lesson-slug">
                              <h4>
                                {e.title}
                                {done.has(e.id) && <Check size={16} weight="bold" className="lesson-done" aria-label="finished" />}
                              </h4>
                              {e.detail && <p lang={e.kind === "read" ? "zh-CN" : undefined}>{e.detail}</p>}
                              {e.meta && <small>{e.meta}</small>}
                              <button className="register-open" aria-label={`${action[e.kind]} ${e.title}`} onClick={e.open}>
                                {action[e.kind]} <Arrow />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="small muted">{u.detail}</p>
                      {u.preparation && <p className="small muted">Suggested preparation: {u.preparation}.</p>}
                    </section>
                  );
                })}
              </details>
            );
          })}
        </div>
      </div>
    </div>
  </div>;
}
