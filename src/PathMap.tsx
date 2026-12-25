import { useRef, useState, type ReactNode } from "react";
import { gsap, M, reducedMotion, startedByKey, useGSAP } from "./motion";
import { BookOpen, ChatCircle, Check, Lightning } from "@phosphor-icons/react";
import { Mascot } from "./Mascot";
import { Pinyin } from "./components";

export type PathNode = {
  id: string;
  /** What sits inside the stepping stone: a character, or an icon. */
  face: ReactNode;
  title: string;
  detail: string;
  /** Listen: the lesson's sample phrase in pinyin, set in the pinyin face (never Besley). */
  pinyin?: string;
  status: "done" | "next" | "open";
  kind?: "learn" | "check" | "read";
  onOpen: () => void;
};
export type PathUnit = {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  preview?: string;
  nodes: PathNode[];
};

/**
 * The course as a type cabinet (v3, DESIGN.md group 2). Each unit is a drawer; the one you're working in
 * is pulled out, showing its stops as paper slips (and, on Read, its characters as type in the case).
 * Every other drawer shows its front: open one to see its stops. Nothing is locked; the cabinet only
 * suggests an order. "You are here" sits on the drawer that holds your real next stop.
 */
export function PathMap({
  units,
  label,
  renderCase,
  renderHear,
}: {
  units: PathUnit[];
  label: string;
  /** Read: the drawer's characters as type in the case. */
  renderCase?: (unit: PathUnit) => ReactNode;
  /** Listen: the "Hear first" proof beside the next lesson. */
  renderHear?: (node: PathNode) => ReactNode;
}) {
  const root = useRef<HTMLOListElement>(null);
  const { contextSafe } = useGSAP({ scope: root });
  const here = units.find((u) => u.nodes.some((n) => n.status === "next"))?.id ?? units[0]?.id;
  const [open, setOpen] = useState<Set<string>>(() => new Set(here ? [here] : []));
  const single = units.length === 1;
  const toggle = (id: string, from: HTMLElement) => {
    const opening = !open.has(id);
    // One drawer out at a time, as in a real cabinet.
    setOpen((o) => (o.has(id) ? new Set() : new Set([id])));
    // The drawer slides out (travel: M, 280ms), only when a pointer opened it.
    if (opening && !reducedMotion() && !startedByKey()) {
      requestAnimationFrame(contextSafe(() => {
        const body = from.closest(".cab-drawer")?.querySelector(".drawer-body");
        if (body) gsap.fromTo(body, { y: -10, opacity: 0.4 }, { y: 0, opacity: 1, duration: 0.28, ease: M, clearProps: "transform,opacity" });
      }));
    }
  };
  return (
    <ol className={`path-map cabinet${single ? " is-single" : ""}`} aria-label={label} ref={root}>
      {units.map((unit) => {
        const done = unit.nodes.filter((n) => n.status === "done").length;
        const complete = done > 0 && done === unit.nodes.length;
        const isOpen = single || open.has(unit.id);
        const isHere = unit.id === here;
        const count = complete ? "Done" : `${done} of ${unit.nodes.length} done`;
        const front = (
          <>
            <span className="unit-number">Unit {unit.number}</span>
            <h3>{unit.title}</h3>
            {unit.preview && !isOpen && (
              <span className="unit-preview" lang="zh-CN">
                {unit.preview}
              </span>
            )}
            <span className="unit-count tabular">
              {complete && <Check size={14} weight="bold" aria-hidden />} {count}
            </span>
            {isHere && <span className="drawer-here">You are here</span>}
          </>
        );
        return (
          <li key={unit.id} className={`path-unit cab-drawer${isOpen ? " is-open" : ""}${complete ? " is-complete" : ""}${isHere ? " is-here" : ""}`}>
            {single ? (
              <header className="unit-banner drawer-front">{front}</header>
            ) : (
              <button
                className="unit-banner drawer-front"
                aria-expanded={isOpen}
                aria-controls={`drawer-${unit.id}`}
                onClick={(e) => toggle(unit.id, e.currentTarget)}
              >
                {front}
              </button>
            )}
            {isOpen && (
              <div className="drawer-body" id={`drawer-${unit.id}`}>
                <p className="drawer-subtitle">{unit.subtitle}</p>
                {renderCase?.(unit)}
                <ol className="path-stones slips">
                  {unit.nodes.map((node) => (
                    <li key={node.id} className={`stone-row slip-row is-${node.status}`}>
                      <button
                        className={`stone slip kind-${node.kind ?? "learn"}`}
                        onClick={node.onOpen}
                        aria-label={`${node.title}. ${node.pinyin ? node.pinyin + ", " : ""}${node.detail}${node.status === "done" ? ". Done" : node.status === "next" ? ". Start here" : ""}`}
                      >
                        <span className="stone-face" aria-hidden>
                          {node.face}
                        </span>
                        <span className="stone-label" aria-hidden>
                          <strong>{node.title}</strong>
                          <span>
                            {node.pinyin && <><Pinyin text={node.pinyin} />{" "}</>}
                            <span className={node.pinyin ? "nw" : undefined}>{node.pinyin ? "· " : ""}{node.detail}</span>
                          </span>
                        </span>
                        {node.status === "done" && (
                          <span className="stone-check" aria-hidden>
                            <Check size={16} weight="bold" />
                          </span>
                        )}
                      </button>
                      {node.status === "next" && renderHear?.(node)}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export const stoneIcon = {
  check: <Lightning size={26} weight="fill" />,
  read: <BookOpen size={26} weight="fill" />,
  speak: <ChatCircle size={26} weight="fill" />,
};

/** Plain-language stages of the whole journey, for complete beginners. */
export const journey = [
  { zh: "你好", title: "Hello and numbers", can: "Count to ten, say hello and read your first characters." },
  { zh: "认识", title: "Meeting people", can: "Say your name, where you’re from, and ask simple questions." },
  { zh: "生活", title: "Everyday life", can: "Food, time, places and making plans." },
  { zh: "故事", title: "Telling little stories", can: "Talk about your day and what you like." },
  { zh: "视频", title: "Easy videos", can: "Follow short videos with Chinese captions." },
  { zh: "聊天", title: "Real-speed chatting", can: "Understand people talking at normal speed." },
  { zh: "朋友", title: "Hanging out", can: "Joke, chat in a group and make friends." },
  { zh: "工作", title: "School and work", can: "Talk about projects, ideas and plans." },
  { zh: "得体", title: "Polished speaking", can: "Sound natural and kind in any setting." },
  { zh: "一辈子", title: "Lifelong Chinese", can: "Keep growing with the things you love." },
];

/** The ten big steps as an overview. "You are here" lives on the drawer that holds your real next stop
 *  (FR-013), so the journey marks a stage only when a caller passes one it can prove. */
export function Journey({ current, place = "Your place is the open drawer above." }: { current?: number; place?: string }) {
  return (
    <section className="journey" aria-labelledby="journey-title">
      <h2 id="journey-title">Your whole journey</h2>
      <p className="muted">
        Ten big steps from your first 你好 to chatting with friends. The course
        runs through HSK 6. {place}
      </p>
      <ol className="journey-steps">
        {journey.map((step, i) => (
          <li key={step.title} className={current === undefined ? "" : i < current ? "is-done" : i === current ? "is-here" : ""}>
            <span className="journey-dot tabular" aria-hidden>
              {i + 1}
            </span>
            <span className="journey-zh" lang="zh-CN">
              {step.zh}
            </span>
            <strong>{step.title}</strong>
            <span className="journey-can">{step.can}</span>
            {i === current && (
              <span className="journey-here">
                <Mascot state="read" size={56} still /> You are here
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
