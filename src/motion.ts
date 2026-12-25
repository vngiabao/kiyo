// Kiyo's motion vocabulary (GSAP). Transforms and opacity only; everything is
// skipped when the device asks for reduced motion. Frequent motion stays short
// (page entrances, trails); rare moments (level up, a lit streak) may be bigger.
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);
gsap.defaults({ ease: "power3.out", duration: 0.4 });

export { gsap, useGSAP };

export const reducedMotion = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sayo's palette for celebrations: peony blue, sound amber, hair violet, brooch teal. */
export const sayoColours = ["#86a8ff", "#f2c47e", "#b8a6ff", "#72d9b9"];

/** Rise-and-fade a set of elements in order. Returns the tween (or null when motion is off). */
export function rise(targets: gsap.TweenTarget, vars: gsap.TweenVars = {}) {
  if (reducedMotion()) return null;
  const els = quiet(targets);
  if (!els.length) return null;
  return gsap.from(els, {
    y: 14,
    opacity: 0,
    duration: 0.38,
    stagger: 0.05,
    clearProps: "transform,opacity,visibility,transition",
    ...vars,
  });
}

/**
 * Pause CSS transitions on elements GSAP is about to move; a CSS transform
 * transition fights the tween and stutters. Pair with clearProps "transition".
 */
export function quiet(targets: gsap.TweenTarget) {
  const els = gsap.utils.toArray<HTMLElement>(targets);
  gsap.set(els, { transition: "none" });
  return els;
}

/**
 * A short burst of small dots from the centre of `host`, for rare celebrations.
 * The dots are decorative, absolutely positioned and removed when done.
 */
export function burst(host: HTMLElement, count = 14) {
  if (reducedMotion()) return null;
  const dots = Array.from({ length: count }, (_, i) => {
    const d = document.createElement("span");
    d.className = "burst-dot";
    d.setAttribute("aria-hidden", "true");
    d.style.background = sayoColours[i % sayoColours.length];
    host.appendChild(d);
    return d;
  });
  const tl = gsap.timeline({ onComplete: () => dots.forEach((d) => d.remove()) });
  dots.forEach((d, i) => {
    const angle = (i / count) * Math.PI * 2 + gsap.utils.random(-0.2, 0.2);
    const distance = gsap.utils.random(70, 120);
    tl.fromTo(
      d,
      { x: 0, y: 0, scale: gsap.utils.random(0.6, 1.1), opacity: 1 },
      {
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance,
        scale: 0.2,
        opacity: 0,
        duration: gsap.utils.random(0.7, 1),
        ease: "power2.out",
      },
      0,
    );
  });
  return tl;
}

// ---------- v3, The Night Press (DESIGN.md, Motion) ----------
/** E for arrivals, M for travel (GSAP stand-ins for cubic-bezier(.23,1,.32,1) and (.77,0,.175,1)). */
export const E = "expo.out";
export const M = "power3.inOut";

let pendingFlight: { rect: DOMRect; html: string } | null = null;
/** Today: remember the raised type block just before a lesson opens, so it can fly into the stick. */
export function rememberFlight(el: Element | null) {
  pendingFlight = !el || reducedMotion() || startedByKey() ? null : { rect: el.getBoundingClientRect(), html: el.outerHTML };
}
/**
 * Lesson: fly the remembered block onto the prompt (a FLIP shared element). Call inside useGSAP so the
 * context reverts the target's opacity; the returned cleanup removes the clone even if the tween never ends
 * (StrictMode double mount, or leaving within 280 ms).
 */
export function playFlight(target: HTMLElement | null): (() => void) | null {
  const f = pendingFlight;
  pendingFlight = null;
  if (!f || !target || reducedMotion()) return null;
  const to = target.getBoundingClientRect();
  if (!to.width || !to.height) return null;
  const host = document.createElement("div");
  host.innerHTML = f.html;
  const clone = host.firstElementChild as HTMLElement;
  clone.setAttribute("aria-hidden", "true");
  Object.assign(clone.style, { position: "fixed", left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`, margin: "0", zIndex: "40", pointerEvents: "none", transform: "none" });
  document.body.append(clone);
  gsap.set(target, { opacity: 0 });
  let done = false;
  const tween = gsap.fromTo(
    clone,
    { x: f.rect.left - to.left, y: f.rect.top - to.top, scaleX: f.rect.width / to.width, scaleY: f.rect.height / to.height, transformOrigin: "0 0" },
    { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: 0.28, ease: M, onComplete: () => { done = true; gsap.set(target, { clearProps: "opacity" }); clone.remove(); } },
  );
  // Cleanup: if the flight was cut short (StrictMode runs effects twice in dev; or the view left within 280 ms),
  // remove the clone, show the target again, and put the flight back so a second run can still play it.
  return () => {
    if (done) return;
    tween.kill();
    clone.remove();
    gsap.set(target, { clearProps: "opacity" });
    if (!pendingFlight) pendingFlight = f;
  };
}

/** True when the last input was a key press: keyboard-started changes don't animate (emil). */
let lastKey = false;
if (typeof window !== "undefined") {
  addEventListener("keydown", () => { lastKey = true; }, { capture: true, passive: true });
  addEventListener("pointerdown", () => { lastKey = false; }, { capture: true, passive: true });
}
export const startedByKey = () => lastKey;
