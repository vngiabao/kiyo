import { useRef, useState } from "react";
import { SpeakerHigh, Stop } from "@phosphor-icons/react";
import { Pinyin } from "./components";
import { GalleyFace } from "./GalleyFace";
import { E, M, gsap, reducedMotion, startedByKey, useGSAP } from "./motion";
import { useSpeech } from "./useSpeech";

type HearFirstProps = {
  hanzi: string;
  pinyin: string;
  meaning: string;
  audio: string;
  voiceURI?: string;
};

export function HearFirst({ hanzi, pinyin, meaning, audio, voiceURI }: HearFirstProps) {
  const { speak, stop, playing, error } = useSpeech();
  const [print, setPrint] = useState<"ready" | "covered" | "shown">("ready");
  const proof = useRef<HTMLDivElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const animate = useRef(false);
  const shown = print === "shown";

  function play() {
    if (playing) {
      stop();
      return;
    }
    // Capture the initiating input. The learner can tab away while the recording plays.
    animate.current = !startedByKey() && !reducedMotion();
    setPrint("ready");
    speak(audio, { voiceURI, onComplete: () => setPrint("shown") });
  }

  function cover() {
    setPrint("covered");
    playButton.current?.focus({ preventScroll: true });
  }

  useGSAP(() => {
    if (!shown || !animate.current || reducedMotion()) return;
    const type = proof.current?.closest(".slip-row")?.querySelector(".stone-face .galley-face");
    const press = gsap.timeline();
    if (type) {
      press.from(type.querySelectorAll(".stroke-glyph, .galley-stop"), { opacity: 0, duration: 0.1, ease: E }, 0)
        .to(type, { y: 6, duration: 0.12, ease: M }, 0)
        .to(type, { y: 0, duration: 0.2, ease: E, clearProps: "transform" }, 0.12);
    }
    press.from(".galley-sort", {
      opacity: 0, scale: 1.08, duration: 0.14, stagger: { amount: 0.12 }, ease: E,
    }, 0.1)
      .from(".hear-reading", { opacity: 0, y: 5, duration: 0.18, ease: E }, 0.26);
  }, { scope: proof, dependencies: [shown], revertOnUpdate: true });

  return (
    <div className={`hear-first is-${playing ? "covered" : print}`} ref={proof}>
      <div className="hear-actions">
        <button type="button" ref={playButton} onClick={play}>
          {playing ? <Stop size={18} weight="fill" aria-hidden /> : <SpeakerHigh size={18} weight="bold" aria-hidden />}
          {playing ? "Stop audio" : shown ? "Replay" : "Hear first"}
        </button>
        {shown && (
          <button type="button" onClick={cover}>
            Cover the print
          </button>
        )}
      </div>
      <div className="hear-print" aria-live="polite" aria-atomic="true">
        {shown ? (
          <>
            <span className="sr-only" lang="zh-CN">{hanzi}</span>
            <GalleyFace text={hanzi} impression />
            <span className="hear-reading">
              <Pinyin text={pinyin} />
              <span>{meaning}</span>
            </span>
          </>
        ) : (
          <span aria-hidden="true">{playing ? "Listen for the tones." : "Listen with the type covered."}</span>
        )}
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>
  );
}
