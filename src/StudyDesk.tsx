import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { X } from "@phosphor-icons/react";
import { E, M, gsap, reducedMotion, startedByKey } from "./motion";
import "./press-desk.css";

type DeskRoute = "library" | "practice" | "hsk" | "media" | "review" | "progress" | "dictionary" | "settings" | "mascot";
type Room = [route: DeskRoute, mark: string, name: string, section?: "Seals"];

const groups: { title: string; rooms: Room[] }[] = [
  { title: "Study", rooms: [
    ["review", "复习", "Review"],
    ["practice", "练", "Practice"],
    ["library", "课程", "Course library"],
    ["hsk", "考", "HSK"],
    ["media", "看", "Media"],
  ] },
  { title: "Look up", rooms: [
    ["dictionary", "词典", "Dictionary"],
    ["mascot", "小夜", "Sayo & her voice"],
  ] },
  { title: "Measure", rooms: [
    ["progress", "进步", "Progress"],
    ["progress", "印章", "Seal book", "Seals"],
  ] },
  { title: "Set up", rooms: [["settings", "设置", "Settings"]] },
];

export function StudyDesk(props: {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: DeskRoute, opts?: { section?: "Seals" }) => void;
  dueCount: number;
  returnFocus?: HTMLElement | null;
}) {
  const { open, onClose, onNavigate, dueCount, returnFocus } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<Room | null>(null);
  const backdrop = useRef(false);
  const navigate = useEffectEvent(([route, , , section]: Room) => {
    if (section) onNavigate(route, { section });
    else onNavigate(route);
  });

  useLayoutEffect(() => {
    const desk = dialog.current!;
    if (!open && !desk.open) return;

    const travel = matchMedia("(min-width: 900px)").matches ? -24 : 24;
    const instant = reducedMotion() || startedByKey();
    if (open) {
      pending.current = null;
      const align = () => {
        const right = returnFocus?.getBoundingClientRect().right;
        desk.style.setProperty("--p-desk-right", right ? `${document.documentElement.clientWidth - right}px` : "16px");
      };
      const fresh = !desk.open;
      if (fresh) {
        desk.showModal();
        desk.querySelector("nav")!.scrollTop = 0;
      }
      align();
      window.addEventListener("resize", align);
      if (instant) gsap.set(desk, { clearProps: "transform,opacity,clipPath" });
      else {
        // The drawer shows from the edge it comes out of (effects-radar: clip-path reveal): the masthead on desktop,
        // the tab bar on phone.
        const hidden = travel < 0 ? "inset(0% 0% 100% 0%)" : "inset(100% 0% 0% 0%)";
        if (fresh) gsap.set(desk, { y: travel, opacity: 0, clipPath: hidden });
        gsap.to(desk, { y: 0, opacity: 1, clipPath: "inset(0% 0% 0% 0%)", duration: 0.28, ease: M, clearProps: "transform,opacity,clipPath" });
      }
      return () => {
        window.removeEventListener("resize", align);
        gsap.killTweensOf(desk);
      };
    }

    // Let the drawer leave the top layer before the route takes its view-transition snapshot.
    const finish = () => {
      desk.close();
      gsap.set(desk, { clearProps: "transform,opacity,clipPath" });
      returnFocus?.focus({ preventScroll: true });
      const room = pending.current;
      pending.current = null;
      if (room) navigate(room);
    };
    if (instant) finish();
    else gsap.to(desk, { y: travel, opacity: 0, duration: 0.18, ease: E, onComplete: finish });
    return () => { gsap.killTweensOf(desk); };
  }, [open, returnFocus]);

  function dismiss(room: Room | null = null) {
    if (!open) return;
    pending.current = room;
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      id="study-menu"
      className="study-menu press-desk"
      aria-labelledby="study-menu-title"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onPointerDown={(event) => { backdrop.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (backdrop.current && event.target === event.currentTarget) dismiss();
        backdrop.current = false;
      }}
    >
      <header>
        <h2 id="study-menu-title">Your study desk</h2>
        <button type="button" aria-label="Close study desk" onClick={() => dismiss()}>
          <X size={22} aria-hidden />
        </button>
      </header>
      <nav aria-label="More navigation">
        {groups.map(({ title, rooms }) => (
          <section key={title}>
            <h3>{title}</h3>
            {rooms.map((room) => {
              const [route, mark, name] = room;
              const due = route === "review" && dueCount > 0;
              return (
                <button
                  key={name}
                  type="button"
                  className={due ? "is-due" : undefined}
                  aria-label={name}
                  aria-describedby={due ? "study-menu-due" : undefined}
                  onClick={() => dismiss(room)}
                >
                  <span lang="zh-CN" aria-hidden>{mark}</span>
                  {name}
                  {due && <span id="study-menu-due">{dueCount} due</span>}
                </button>
              );
            })}
          </section>
        ))}
      </nav>
    </dialog>
  );
}
