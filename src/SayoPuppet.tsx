// Layered Sayo (approved watch pose, cut 24 Dec 2026 from approved image edits;
// cut into layers). Plays only the "watch" and "peek" poses:
// her irises and head follow the caret while you type (or the pointer when idle), and her hands rise
// over her eyes for a peek. Same frame as /mascot/web/*.webp, so swapping with a still pose never jumps.
// The caller renders this only when motion is allowed; otherwise the still pose shows (reduced motion,
// "Animate Sayo" off). Decorative: aria-hidden, pointer-transparent. Typing costs at most one caret
// measurement per frame: input and caret keys are coalesced into a requestAnimationFrame, the field's
// font is read once on focus, and moves under half a pixel start no tween (measured on a 4x-throttled
// phone, the design notes).
import { useRef } from "react";
import { gsap, useGSAP } from "./motion";

const L = "/mascot/layers/watch";
const clamp = (a: number, b: number, v: number) => Math.max(a, Math.min(b, v));
const E = "expo.out";

/** Where the caret sits in an <input> (a mirror span measures the text before it). */
function caretPoint(input: HTMLInputElement | HTMLTextAreaElement, mirror: HTMLSpanElement, padLeft: number) {
  mirror.textContent = input.value.slice(0, input.selectionEnd ?? input.value.length) || "";
  const r = input.getBoundingClientRect();
  return { x: Math.min(r.right, r.left + padLeft + mirror.offsetWidth), y: r.top + r.height / 2 };
}

export function SayoPuppet({ peek }: { peek: boolean }) {
  const root = useRef<HTMLSpanElement>(null), head = useRef<HTMLSpanElement>(null), irises = useRef<HTMLImageElement>(null), hands = useRef<HTMLImageElement>(null);

  // Hands over her eyes for a peek; down again otherwise. useGSAP scopes the tweens, so unmounting kills them.
  useGSAP(() => {
    if (!hands.current || !head.current) return;
    gsap.to(hands.current, { opacity: peek ? 1 : 0, yPercent: peek ? 0 : 16, duration: peek ? 0.28 : 0.22, ease: peek ? E : "power3.inOut", overwrite: "auto" });
    if (peek) gsap.to(head.current, { rotation: -2, duration: 0.3, ease: E, overwrite: "auto" });
  }, { dependencies: [peek], scope: root });

  // Eyes and head turn toward the caret (typing) or the pointer (idle). Event handlers run through
  // contextSafe, so every tween they start belongs to this component's GSAP context and dies with it.
  useGSAP((_ctx, contextSafe) => {
    const safe = contextSafe!;
    const mirror = document.createElement("span");
    mirror.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;white-space:pre;pointer-events:none;";
    document.body.append(mirror);
    let last = { ix: 0, iy: 0, rot: 0 };
    const lookAt = safe((x: number, y: number, strong: number) => {
      const el = root.current;
      if (!el || !irises.current || !head.current) return;
      const r = el.getBoundingClientRect();
      const dx = x - (r.left + r.width * 0.53), dy = y - (r.top + r.height * 0.49), d = Math.hypot(dx, dy) || 1;
      const next = { ix: (dx / d) * 0.8 * strong, iy: (dy / d) * 0.45 * strong, rot: clamp(-2.4, 2.4, dx / 160) * strong };
      // Under half a pixel of iris travel (and a twentieth of a degree of tilt): nothing to animate.
      const px = r.width / 100;
      if (Math.abs(next.ix - last.ix) * px < 0.5 && Math.abs(next.iy - last.iy) * px < 0.5 && Math.abs(next.rot - last.rot) < 0.05) return;
      last = next;
      gsap.to(irises.current, { xPercent: next.ix, yPercent: next.iy, duration: 0.5, ease: E, overwrite: "auto" });
      gsap.to(head.current, { rotation: next.rot, duration: 0.8, ease: E, overwrite: "auto" });
    });
    const home = safe(() => {
      last = { ix: 0, iy: 0, rot: 0 };
      if (irises.current) gsap.to(irises.current, { xPercent: 0, yPercent: 0, duration: 0.6, ease: E });
      if (head.current) gsap.to(head.current, { rotation: 0, duration: 0.8, ease: E });
    });
    const field = () => {
      const a = document.activeElement;
      return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement ? a : null;
    };
    // The field's font and padding, read once when it gains focus (not on every key).
    let padLeft = 0, fontOf: Element | null = null;
    const prime = (f: HTMLInputElement | HTMLTextAreaElement) => {
      if (fontOf === f) return;
      const cs = getComputedStyle(f);
      mirror.style.font = cs.font;
      padLeft = parseFloat(cs.paddingLeft) || 0;
      fontOf = f;
    };
    let typeRaf = 0;
    const onType = () => {
      if (typeRaf) return;
      typeRaf = requestAnimationFrame(() => {
        typeRaf = 0;
        const f = field();
        if (!f) return;
        prime(f);
        const p = caretPoint(f, mirror, padLeft);
        lookAt(p.x, p.y, 1.25);
      });
    };
    let raf = 0;
    const onPointer = (e: PointerEvent) => {
      if (field() || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        lookAt(e.clientX, e.clientY, 0.7);
      });
    };
    const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
    document.addEventListener("input", onType, true);
    document.addEventListener("keyup", onType, true);
    document.addEventListener("focusout", home, true);
    if (fine) addEventListener("pointermove", onPointer, { passive: true });
    return () => {
      document.removeEventListener("input", onType, true);
      document.removeEventListener("keyup", onType, true);
      document.removeEventListener("focusout", home, true);
      removeEventListener("pointermove", onPointer);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(typeRaf);
      mirror.remove();
    };
  }, { scope: root });

  return (
    <span className="puppet" ref={root} aria-hidden="true">
      <img className="pl" src={`${L}/body.webp`} alt="" draggable={false} />
      <span className="pl headg" ref={head}>
        <img className="pl" src={`${L}/head.webp`} alt="" draggable={false} />
        <img className="pl" src={`${L}/eye-whites.webp`} alt="" draggable={false} />
        <span className="pl eyes">
          <img className="pl" ref={irises} src={`${L}/irises.webp`} alt="" draggable={false} />
        </span>
      </span>
      <img className="pl hands" ref={hands} src={`${L}/hands.webp`} alt="" draggable={false} />
    </span>
  );
}
