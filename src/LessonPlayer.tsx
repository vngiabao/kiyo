import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Eye, X } from "@phosphor-icons/react";
import {
  lessonById,
  lessons,
  exercisesFor,
  phraseById,
  charByHanzi,
  grammarById,
  returnStepFor,
  buildForms,
} from "./content";
import type { CompiledGrammar } from "./packs";
import { db, saveAttempt } from "./db";
import {
  AudioButton,
  Arrow,
  PhraseText,
  Pinyin,
  Recorder,
  ToneCurve,
  Speakable,
} from "./components";
import { CharacterAnatomy, HanziStage } from "./Characters";
import type { Attempt, Exercise, Profile, StepOutcome } from "./types";
import { normalize } from "./learning";
import { Mascot, MoSays, moLines, type MascotState, type MoLine } from "./Mascot";
import { levelOf, streakOf } from "./progression";
import { TaskView, type TaskAnswer } from "./TaskView";
import { nextReaction, type ReactionKind } from "./sayo-reactions";
import { burst, E, gsap, playFlight, quiet, reducedMotion, rise, startedByKey, useGSAP } from "./motion";
import { sfx, voiceDelay } from "./sfx";
import { answerFeedback, moveOnAfter, playAnswer } from "./answer-voice";
import { answerClipText, answerSpeechText } from "./answer-text";
import { StrokeGlyph } from "./StrokeGlyph";
import { characters } from "./hanzi";
import {
  acceptsTap,
  attemptKinds,
  AFTER_CLIP_MS,
  CLIP_CAP_MS,
  isChoiceKind,
  isTypedKind,
  MOVE_ON_FLOOR_MS,
  outcomeOf,
  partBreakAt,
  planSteps,
  quizKinds,
  resumeIndex,
} from "./lesson-flow";
import { acceptedMeanings, checkMeaning } from "./typed-answer";
import { autoAdvances, finishSummary, finishWords, footerMode, helpShownFor, keptHelp, noteRepeatsMeaning, pinyinStep, supportAfterHelp, withHelpShown, type FinishSummary } from "./player-rules";
import { BuildFromParts, ChoiceHear, GlyphStage, InContextCue, TypeMeaning, TypePinyin } from "./RecallSteps";
import { audioCatalog, loadAudioCatalog } from "./audio-catalog";
import { hasSayoClip } from "./audio";

const listeningTasks = ["dialogue", "truefalse", "reply", "listenfill"];

/** True once Sayo's clip list has loaded, so per-choice Hear buttons know what she recorded. */
function useCatalogReady() {
  const [ready, setReady] = useState(() => !!audioCatalog());
  useEffect(() => {
    if (ready) return;
    let alive = true;
    void loadAudioCatalog()
      .then(() => alive && setReady(true))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ready]);
  return ready;
}

/** A first ask's outcome, kept for the returns near the end (characters only). */
function recordOutcome(prev: Record<string, StepOutcome>, e: Exercise, a: Pick<Attempt, "correct" | "support">) {
  const o = outcomeOf(a);
  if (!o || e.returnOf || !e.phraseId.startsWith("c:") || e.id in prev) return prev;
  return { ...prev, [e.id]: o };
}

export default function LessonPlayer({
  lessonId,
  profile,
  onExit,
  mode = "lesson",
}: {
  lessonId: string;
  profile: Profile;
  onExit: () => void;
  mode?: "lesson" | "listening" | "assessment";
}) {
  // The print's recap counts only attempts saved during this sitting.
  const startedAt = useRef(Date.now());
  const lesson = lessonById[lessonId] ?? lessons[0];
  const [completionLine] = useState(() => nextReaction("done"));
  const base = useMemo(
    () =>
      mode === "lesson"
        ? exercisesFor(lesson)
        : exercisesFor(lesson).filter((e) => quizKinds.includes(e.kind)),
    [lesson, mode],
  );
  // First answers decide what comes back near the end.
  const [outcomes, setOutcomes] = useState<Record<string, StepOutcome>>({});
  // Steps where help was shown before answering; kept in the draft so a resumed step keeps its help.
  const [helped, setHelped] = useState<string[]>([]);
  const steps = useMemo(() => planSteps(base, outcomes), [base, outcomes]);
  const partBreak = useMemo(() => (mode === "lesson" ? partBreakAt(lesson, base) : null), [lesson, base, mode]);
  const [step, setStep] = useState(0),
    [ready, setReady] = useState(false),
    [done, setDone] = useState(false),
    [atBreak, setAtBreak] = useState(false),
    [summary, setSummary] = useState<FinishSummary | null>(null),
    // "Practise them now": a short run of the returns for what to come back to.
    [practice, setPractice] = useState<{ steps: Exercise[]; at: number } | null>(null),
    [practised, setPractised] = useState(false),
    [levelUp, setLevelUp] = useState<{
      level: number;
      streak: number;
      newDay: boolean;
    } | null>(null),
    [error, setError] = useState("");
  const advancing = useRef(false);
  const doneRef = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      if (!doneRef.current || practice) return;
      // A repeat finish arrives in about 0.5 s, its buttons with it (nothing pops in late).
      sfx.complete();
      rise(doneRef.current.querySelectorAll(".print-side, .print-main > *"), { stagger: 0.03, duration: 0.3 });
    },
    { dependencies: [done], scope: doneRef },
  );
  const started = useRef(Date.now()),
    draftKey = `${mode}:${lessonId}`;
  useEffect(() => {
    let alive = true;
    db.drafts
      .get(draftKey)
      .then((d) => {
        if (!alive) return;
        const kept = d?.outcomes ?? {};
        setOutcomes(kept);
        setHelped(keptHelp(d?.helped));
        setStep(resumeIndex(planSteps(base, kept), d, lessonId));
        setReady(true);
      })
      .catch(() => {
        if (alive)
          setError(
            "Your saved position could not be loaded. Reload before continuing.",
          );
      });
    return () => {
      alive = false;
    };
  }, [draftKey, base, lessonId]);
  async function finish() {
    // A first finish of a lesson is a level-up; a repeat is just practice.
    const before = await db.sessions.toArray();
    const attemptTimes = await db.attempts.toArray();
    const firstFinish =
      mode === "lesson" &&
      !before.some((s) => s.lessonId === lessonId && s.kind === "lesson");
    const hadToday = streakOf(before, []).studiedToday;
    await db.transaction("rw", db.sessions, db.drafts, async () => {
      await db.sessions.add({
        id: crypto.randomUUID(),
        lessonId: mode === "listening" ? `listening:${lessonId}` : lessonId,
        kind: mode === "assessment" ? "assessment" : "lesson",
        completedAt: Date.now(),
        attempts: steps.filter((e) => attemptKinds.includes(e.kind)).length,
        seconds: Math.round((Date.now() - started.current) / 1000),
      });
      await db.drafts.delete(draftKey);
    });
    // The finish claims only what this sitting's saved answers show.
    setSummary(finishSummary(attemptTimes.filter((a) => a.at >= startedAt.current)));
    if (firstFinish) {
      const after = await db.sessions.toArray();
      const run = streakOf(after, attemptTimes);
      setLevelUp({
        level: levelOf(after).level,
        streak: run.days,
        newDay: !hadToday,
      });
    }
    setDone(true);
  }
  async function next() {
    if (advancing.current) return;
    advancing.current = true;
    setError("");
    try {
      if (practice) {
        if (practice.at + 1 >= practice.steps.length) {
          setPractice(null);
          setPractised(true);
        } else setPractice({ ...practice, at: practice.at + 1 });
      } else if (step + 1 >= steps.length) await finish();
      else {
        await db.drafts.put({
          id: draftKey,
          step: step + 1,
          stepId: steps[step + 1].id,
          outcomes,
          helped,
          updatedAt: Date.now(),
        });
        // A long HSK lesson stops once at "Part 1 done"; the draft is already saved there.
        if (partBreak !== null && step + 1 === partBreak) setAtBreak(true);
        setStep((s) => s + 1);
      }
    } catch {
      setError(
        "Your progress could not be saved. Keep this tab open and try again.",
      );
    } finally {
      advancing.current = false;
    }
  }
  // The returns for what to come back to, from this lesson's own steps.
  const practiceSteps = useMemo(() => {
    if (!summary) return [];
    return summary.comeBack.flatMap((phraseId) => {
      const first = steps.find((e) => e.phraseId === phraseId && e.kind !== "meet" && e.kind !== "notice" && !e.returnOf);
      if (!first) return [];
      if (phraseId.startsWith("c:") && first.id.includes(`-${phraseId}-`)) return [returnStepFor(first)];
      return [first];
    });
  }, [summary, steps]);
  const isRead = lesson.track === "read";
  const words = summary ? finishWords(summary, { isRead, total: lesson.phrases.length }) : null;
  // The finish and the Part 1 stop open at the top, never mid-page under the header.
  useEffect(() => {
    if (done || atBreak) window.scrollTo({ top: 0, behavior: "auto" });
  }, [done, atBreak]);
  const comeBack = words?.comeBack ? (
    <div className="come-back">
      <p>
        Come back to these next: <span lang="zh-CN">{words.labels.join(" ")}</span>
      </p>
      {practised ? (
        <p className="muted">Practised just now. {words.after}</p>
      ) : practiceSteps.length > 0 ? (
        <button className="button secondary" onClick={() => setPractice({ steps: practiceSteps, at: 0 })}>
          Practise them now
        </button>
      ) : null}
    </div>
  ) : null;
  const total = practice ? practice.steps.length : steps.length,
    at = practice ? practice.at : atBreak ? step - 1 : step;
  return (
    <main className={`focus-layout ${isRead ? "track-read" : "track-speak"}`}>
      <header className="focus-header">
        <button
          className="text-button"
          onClick={onExit}
          aria-label="Save and exit"
        >
          <ArrowLeft size={18} />{" "}
          <span className="hide-sm">Save &amp; exit</span>
        </button>
        <span className="focus-title">
          <span className="hide-sm">
            {isRead ? "Characters" : lesson.unit} ·{" "}
          </span>
          {lesson.title}
        </span>
        <span className="focus-count">
          {practice ? `Practice ${at + 1} / ${total}` : done ? "Done" : atBreak ? "Part 1 of 2" : `${at + 1} / ${total}`}
        </span>
      </header>
      <div
        className="lesson-progress"
        role="progressbar"
        aria-label="Lesson progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done && !practice ? total : atBreak ? step : at}
      >
        <div
          style={{ transform: `scaleX(${done && !practice ? 1 : (atBreak ? step : at) / total})` }}
        />
      </div>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {practice ? (
        <ExerciseView
          key={`practice-${practice.at}-${practice.steps[practice.at].id}`}
          exercise={practice.steps[practice.at]}
          lessonNotice={lesson.notice}
          context={lesson.context}
          profile={profile}
          oneTap
          onNext={next}
        />
      ) : done && levelUp ? (
        <LevelUp
          level={levelUp.level}
          streak={profile.showStreak === false ? 0 : levelUp.streak}
          newDay={levelUp.newDay}
          heading={words?.levelHeading ?? "Now you can"}
          strong={!words || words.strong}
          tally={words?.strong ? words.tally : null}
          mission={words && !words.strong ? null : lesson.mission}
          glyphs={isRead ? lesson.phrases.map((p) => p.slice(2)) : []}
          after={comeBack ?? <p className="muted">{words?.after}</p>}
          onExit={onExit}
        />
      ) : done ? (
        <div className="lesson-done print-split" ref={doneRef}>
          <div className="print-side">
            <MoSays
              autoSpeak
              state={!words || words.strong ? "stamp" : "encourage"}
              say={!words || words.strong ? completionLine : moLines.done}
              size={150}
              side="top"
            />
            {summary && <PrintRecap summary={summary} />}
          </div>
          <div className="print-main">
            <h1>{words?.doneHeading ?? "A little more Mandarin in your world."}</h1>
            {(!words || words.strong) && <p>{lesson.mission}</p>}
            {isRead ? (
              <p className="done-glyphs" lang="zh-CN">
                {lesson.phrases.map((p) => (
                  <span key={p}>{p.slice(2)}</span>
                ))}
              </p>
            ) : (
              <div className="complete-mark">
                <Check size={30} weight="bold" />
              </div>
            )}
            {comeBack ?? <p className="muted">{words?.after}</p>}
            <button className="button" onClick={onExit}>
              Back to your day <Arrow />
            </button>
          </div>
        </div>
      ) : atBreak ? (
        <div className="lesson-done part-break print-split" role="status">
          <div className="print-side">
            <MoSays state="thumbsup" say={moLines.done} size={150} side="top" />
          </div>
          <div className="print-main">
          <h1>Part 1 of 2 done.</h1>
          <p>
            {steps.length - step} {steps.length - step === 1 ? "step" : "steps"} left. Your place is saved, so the rest can wait for another sitting.
          </p>
          <div className="part-break-actions">
            <button className="button" onClick={() => setAtBreak(false)} ref={(b) => b?.focus({ preventScroll: true })}>
              Keep going <Arrow />
            </button>
            <button className="button secondary" onClick={onExit}>
              Save &amp; exit
            </button>
          </div>
          </div>
        </div>
      ) : ready ? (
        <ExerciseView
          key={`${draftKey}-${step}-${steps[step].id}`}
          exercise={steps[step]}
          lessonNotice={lesson.notice}
          context={lesson.context}
          profile={profile}
          oneTap
          onResult={(e, a) => setOutcomes((prev) => recordOutcome(prev, e, a))}
          helpShown={helpShownFor({ helped }, steps[step].id)}
          onHelp={(ex) => {
            const list = withHelpShown(helped, ex.id);
            if (list.length === helped.length) return;
            setHelped(list);
            // Saved at once, so Save & exit or a reload can't turn a helped answer into an unaided one.
            // A failed write only loses the mark across a resume; this sitting still saves the support.
            void db.drafts
              .put({ id: draftKey, step, stepId: steps[step].id, outcomes, helped: list, updatedAt: Date.now() })
              .catch(() => {});
          }}
          onNext={next}
        />
      ) : (
        <div className="loading-state">
          <Mascot state="think" size={100} />
          Opening your saved lesson…
        </div>
      )}
    </main>
  );
}

const kindLabel: Record<string, string> = {
  hear: "Listen",
  notice: "Notice",
  record: "Speak",
  recall: "Recall",
  read: "Read",
  choice: "Understand",
  reorder: "Build",
  dictation: "Write what you hear",
  meet: "New character",
  glyph: "Read",
  pick: "Find",
  spot: "Spot the part",
  grammar: "Pattern",
  register: "Say it naturally",
  count: "Count",
  dialogue: "Listen to the conversation",
  truefalse: "True or false",
  reply: "Choose the reply",
  listenfill: "Fill in what you hear",
  cloze: "Fill the gaps",
  match: "Match",
  typemeaning: "Meaning",
  typepinyin: "Sound",
  build: "Build",
  incontext: "In context",
};

export function ExerciseView({
  exercise: e,
  lessonNotice = "",
  context = "",
  profile,
  oneTap = false,
  onResult,
  onNext,
  helpShown = false,
  onHelp,
}: {
  exercise: Exercise;
  lessonNotice?: string;
  context?: string;
  profile: Profile;
  /** Lessons answer a choice on one tap and move on after a right answer. Review keeps Check. */
  oneTap?: boolean;
  /** Called after an answer is saved. */
  onResult?: (e: Exercise, attempt: Pick<Attempt, "correct" | "support">) => void;
  onNext: () => void | Promise<void>;
  /** Help was already shown on this step before a Save & exit or a reload; it stays shown and counted. */
  helpShown?: boolean;
  /** Called once help shows on this step, before an answer, so the lesson can keep it in the draft. */
  onHelp?: (e: Exercise) => void;
}) {
  const p = phraseById[e.phraseId];
  const char = charByHanzi[p.hanzi];
  const [feedback, setFeedback] = useState<{
    state: MascotState;
    say: MoLine;
  } | null>(null);
  const [revealed, setRevealed] = useState(helpShown),
    [answer, setAnswer] = useState(""),
    [selected, setSelected] = useState<number[]>([]),
    [result, setResult] = useState<boolean | null>(null),
    [submitted, setSubmitted] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [heard, setHeard] = useState(false),
    [recorded, setRecorded] = useState(false),
    [taskAnswer, setTaskAnswer] = useState<TaskAnswer | null>(null),
    // Typed pinyin: the first try, when it had the right letters and the wrong tone.
    [firstTry, setFirstTry] = useState<string | null>(null),
    [autoAdvancing, setAutoAdvancing] = useState(false);
  const start = useRef(Date.now()),
    shownAt = useRef(Date.now()),
    id = useRef(crypto.randomUUID()),
    audioRef = useRef<HTMLDivElement>(null),
    primary = useRef<HTMLButtonElement>(null),
    footerRef = useRef<HTMLElement>(null),
    moRef = useRef<HTMLDivElement>(null),
    fieldRef = useRef<HTMLInputElement>(null),
    moveOn = useRef<ReturnType<typeof moveOnAfter> | null>(null),
    clip = useRef<AbortController | null>(null),
    onNextRef = useRef(onNext);
  onNextRef.current = onNext;
  const catalogReady = useCatalogReady();
  const isChoice = isChoiceKind(e.kind),
    isTyped = isTypedKind(e.kind),
    isTask = !!e.task,
    listeningTask = listeningTasks.includes(e.kind),
    footer = footerMode(e.kind, oneTap, isTask),
    glyphChoices = ["pick", "spot", "count"].includes(e.kind),
    needsAudio = e.kind === "choice" && !heard && !revealed;
  const supportKind = ["glyph", "read", "cloze", "match", "typemeaning", "pick", "count", "spot"].includes(e.kind)
    ? "pinyin"
    : "transcript";
  // Help shown before an answer goes into the lesson's draft at once (a resumed step keeps it).
  useEffect(() => {
    if (revealed && !submitted) onHelp?.(e);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal, not on every parent render
  }, [revealed, submitted]);
  // The answer clip stops when the step leaves (a tap moved on, or the lesson closed).
  useEffect(
    () => () => {
      moveOn.current?.cancel();
      clip.current?.abort();
    },
    [],
  );
  async function submit(
    correct: boolean | null,
    value: string,
    support: "none" | "self-report" | "transcript" | "pinyin" = "none",
  ): Promise<boolean> {
    if (busy || submitted) return false;
    setBusy(true);
    setError("");
    const finalSupport = supportAfterHelp(revealed, support, supportKind);
    try {
      await saveAttempt({
        id: id.current,
        phraseId: p.id,
        modality: e.modality,
        correct,
        answer: value,
        expected: e.correct ?? p.hanzi,
        latencyMs: Date.now() - start.current,
        support: finalSupport,
        context: e.id,
      });
      setResult(correct);
      if (correct === true) sfx.correct();
      else if (correct === false) sfx.wrong();
      setFeedback(reaction(e, p.topic, correct, finalSupport !== "none"));
      setSubmitted(true);
      onResult?.(e, { correct, support: finalSupport });
      if (autoAdvances(e.kind, correct, oneTap)) {
        // A right answer: Sayo reads it, then the next step arrives by itself.
        const ctl = new AbortController();
        clip.current = ctl;
        setAutoAdvancing(true);
        moveOn.current = moveOnAfter(
          () =>
            new Promise<void>((r) => setTimeout(r, voiceDelay())).then(() =>
              ctl.signal.aborted ? "none" : playAnswer(answerClipText(e, p), profile, ctl.signal),
            ),
          () => {
            ctl.abort();
            void onNextRef.current();
          },
          { floorMs: MOVE_ON_FLOOR_MS, afterClipMs: AFTER_CLIP_MS, capMs: CLIP_CAP_MS },
        );
      }
      return true;
    } catch {
      // Nothing is marked: Sayo stays neutral and the answer stays as typed. The attempt keeps
      // its id, so a second try can never record it twice (saveAttempt skips a saved id).
      setError(
        footer === "check" ? "Not saved yet. Tap Check again." : footer === "tap" ? "Not saved yet. Tap your answer again." : "Not saved yet. Tap Continue again.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  /** A tap on a choice. In lessons it answers at once, after the 0.35 s guard. */
  const pick = (choice: string) => {
    if (submitted || busy || needsAudio) return;
    if (!oneTap) {
      setAnswer(choice);
      return;
    }
    if (!acceptsTap(shownAt.current)) return;
    setAnswer(choice);
    void submit(normalize(choice) === normalize(e.correct ?? p.hanzi), choice);
  };
  // One tap for true/false and reply; a dialogue saves once its last question is answered.
  useEffect(() => {
    if (footer === "tap" && isTask && taskAnswer?.complete && !submitted && !busy)
      void submit(taskAnswer.correct, taskAnswer.value);
  }, [taskAnswer]); // eslint-disable-line react-hooks/exhaustive-deps
  const builtValue = () => selected.map((i) => e.tokens?.[i]).join("");
  const check = () => {
    if (isTask) {
      if (taskAnswer) void submit(taskAnswer.correct, taskAnswer.value);
      return;
    }
    if (e.kind === "typemeaning") {
      void submit(checkMeaning(answer, e.accept ?? acceptedMeanings(e.correct ?? p.meaning, p.hanzi), e.reject), answer);
      return;
    }
    if (e.kind === "typepinyin") {
      const t = pinyinStep(firstTry, answer, e.correct ?? p.pinyin);
      if (t.state === "retry") {
        // Right sound, wrong tone: one more try before it counts.
        setFirstTry(answer);
        sfx.wrong();
        fieldRef.current?.focus({ preventScroll: true });
        return;
      }
      void submit(t.correct, t.answer, t.support);
      return;
    }
    if (e.kind === "build") {
      const forms = buildForms(p.hanzi);
      void submit(builtValue() === (forms ? forms.join("") : e.correct), builtValue());
      return;
    }
    const value = e.kind === "reorder" ? builtValue() : answer;
    void submit(normalize(value) === normalize(e.correct ?? p.hanzi), value);
  };
  const advance = async () => {
    if (autoAdvancing) {
      moveOn.current?.now();
      return;
    }
    if (e.kind === "meet" && !submitted && !(await submit(null, "Met the character"))) return;
    await onNext();
  };
  const canContinue = !(
    busy ||
    (["recall", "record"].includes(e.kind) && !submitted) ||
    (e.kind === "hear" && !heard && !revealed)
  );
  const canCheck =
    !busy &&
    (isTask
      ? !!taskAnswer?.complete
      : e.kind === "reorder"
        ? selected.length === e.tokens?.length
        : e.kind === "build"
          ? selected.length > 0
          : !!answer.trim());
  // Keyboard: Space replays, 1 to the number of choices chooses, Enter checks or continues.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement)?.tagName;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (event.code === "Space" && tag !== "BUTTON") {
        event.preventDefault();
        (
          audioRef.current?.querySelector<HTMLButtonElement>(
            "[data-audio] button",
          ) ?? audioRef.current?.querySelector("button")
        )?.click();
      } else if (isChoice && !submitted && /^[1-9]$/.test(event.key)) {
        const c = e.choices?.[+event.key - 1];
        if (c && !needsAudio) {
          if (oneTap) pick(c);
          else {
            setAnswer(c);
            answerFeedback(!listeningTask && /\p{Script=Han}/u.test(c) ? c : undefined, profile);
          }
        }
      } else if (
        event.key === "Enter" &&
        (tag !== "BUTTON" ||
          (event.target as HTMLElement).classList.contains("choice"))
      ) {
        event.preventDefault();
        primary.current?.click();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  // Typed steps start with the caret in the field (keyboard-first, as a real exam).
  useEffect(() => {
    if (e.kind === "typemeaning" || e.kind === "typepinyin")
      fieldRef.current?.focus({ preventScroll: true });
  }, [e.kind]);
  // Sayo stands just above the verdict bar, whose height changes with its content.
  useEffect(() => {
    const el = footerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() =>
      root.style.setProperty("--verdict-h", `${el.offsetHeight}px`),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // v3: the verdict prints on the proof; bring Continue into view at every size (a miss can push it below the fold).
  useEffect(() => {
    if (!submitted || e.kind === "meet") return;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    // Wait for the verdict bar to grow and report its height, or the page can't scroll far enough yet.
    const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
    const bring = () => {
      const foot = footerRef.current;
      const cue = e.kind === "incontext" ? exRef.current?.querySelector(".incontext") : null;
      if (!foot) return;
      if (!cue) return foot.scrollIntoView({ block: "nearest", behavior });
      // Scroll toward the card's foot, but never so far that the sentence and its reveal slide under the header.
      // The footer itself is pinned to the window's foot meanwhile (press.css), so Continue is always in reach;
      // its stuck position says nothing about how far the card runs, so measure the card.
      const top = (document.querySelector(".lesson-progress") ?? document.querySelector(".focus-header"))?.getBoundingClientRect().bottom ?? 0;
      const need = (exRef.current ?? foot).getBoundingClientRect().bottom - window.innerHeight;
      const room = cue.getBoundingClientRect().top - top - 12;
      const by = Math.min(need, room);
      if (by > 0) window.scrollBy({ top: by, behavior });
    };
    const t1 = setTimeout(() => {
      bring();
      // A keyboard check hands focus to Continue, so Enter carries on.
      if (startedByKey() || isTyped)
        footerRef.current
          ?.querySelector<HTMLButtonElement>(".button:not(:disabled)")
          ?.focus({ preventScroll: true });
    }, 120);
    const t2 = setTimeout(bring, 420);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [submitted, e.kind, isTyped]);
  // A new character's footer pins to the window's foot; it gets its paper fade only while something scrolls under it.
  useEffect(() => {
    const el = footerRef.current;
    // An in-context verdict pins the same way, so Continue never drops below the window after the reveal.
    if (!el || !(e.kind === "meet" || (e.kind === "incontext" && submitted)) || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 1) el.dataset.stuck = "";
        else delete el.dataset.stuck;
      },
      { threshold: [1], rootMargin: "0px 0px -1px 0px" },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      delete el.dataset.stuck;
    };
  }, [e.kind, e.id, submitted]);
  const exRef = useRef<HTMLElement>(null);
  // v3: the first step catches the block flying in from Today; every later step dims in and rises (never empty).
  useGSAP(
    () => {
      const root = exRef.current;
      // Every step opens at the top, so the prompt is never hidden under the header (v3, short screens).
      if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "auto" });
      if (!root || reducedMotion()) return;
      const prompt = root.querySelector<HTMLElement>(".exercise-stage :is(.hanzi-grid, .big-glyph, .count-dots)");
      const undo = playFlight(prompt);
      if (undo) return undo;
      if (startedByKey()) return; // keyboard-started steps arrive at once
      gsap.fromTo(root, { opacity: 0.35, y: 6 }, { opacity: 1, y: 0, duration: 0.18, ease: E, clearProps: "transform,opacity" });
    },
    { dependencies: [], scope: exRef },
  );
  // The answer reacts physically: a right one springs, a wrong one shakes its head.
  // Both finish inside 0.26 s; the lesson bar gives one 0.2 s glow on a right answer.
  useGSAP(
    () => {
      if (!submitted || result === null || reducedMotion()) return;
      const root = exRef.current!;
      const picked = root.querySelectorAll(result ? ".choice.correct, .match-item.correct" : ".choice.incorrect, .match-item.incorrect");
      const targets = picked.length ? picked : root.querySelectorAll(".exercise-stage");
      // Keyframed tweens can leave a zero transform behind; clear it once they finish.
      const settle = () => gsap.set(targets, { clearProps: "transform,transition" });
      if (result) {
        gsap.to(quiet(targets), { keyframes: { scale: [1, picked.length ? 1.06 : 1.015, 0.985, 1] }, duration: 0.24, ease: "power2.out", onComplete: settle });
        // No glow on the progress fill (DESIGN.md: "no glow"); the fill's own advance carries the moment.
      } else {
        gsap.to(quiet(targets), { keyframes: { x: [0, -8, 7, -5, 3, 0] }, duration: 0.26, ease: "none", onComplete: settle });
      }
    },
    { dependencies: [submitted, result], scope: exRef },
  );
  return (
    <section
      ref={exRef}
      // Typed meaning and pinyin set the character on the composing stick, as a glyph step does.
      className={`exercise kind-${e.kind}${e.kind === "typemeaning" || e.kind === "typepinyin" ? " kind-glyph" : ""}`}
      aria-labelledby="exercise-title"
    >
      <div className="exercise-head">
        <p className="eyebrow">{kindLabel[e.kind]}</p>
        <h1 id="exercise-title">{e.prompt}</h1>
        {e.kind === "hear" && <p className="exercise-context">{context}</p>}
        {e.task?.type === "dialogue" && (
          <p className="exercise-context">{e.task.setting}</p>
        )}
        {(e.kind === "spot" || e.kind === "register") && (
          <p className="exercise-context">{e.cue}</p>
        )}
      </div>

      <div className="exercise-stage" ref={isTask ? audioRef : undefined}>
        {e.task && (
          <TaskView
            task={e.task}
            profile={profile}
            oneTap={oneTap}
            shownAt={shownAt.current}
            submitted={submitted}
            revealed={revealed}
            heard={heard}
            onHeard={() => setHeard(true)}
            onAnswer={setTaskAnswer}
          />
        )}
        {e.kind === "meet" && char && (
          <div className="meet">
            <HanziStage char={char.hanzi} size={260} autoplay />
            <CharacterAnatomy entry={char} profile={profile} />
          </div>
        )}
        {e.kind === "glyph" && (
          <div className="big-glyph" lang="zh-CN">
            <Speakable
              text={p.audio.text ?? p.hanzi}
              onHear={() => {
                if (!submitted) setRevealed(true);
              }}
            >
              {[...p.hanzi].length === 1 ? (
                <>
                  <span className="sr-only">{p.hanzi}</span>
                  <StrokeGlyph char={p.hanzi} className="glyph-strokes" />
                </>
              ) : (
                p.hanzi
              )}
            </Speakable>
            {revealed && <Pinyin text={p.pinyin} className="glyph-pinyin" />}
          </div>
        )}
        {(e.kind === "typemeaning" || e.kind === "typepinyin") && (
          <GlyphStage
            hanzi={p.hanzi}
            pinyin={p.pinyin}
            // Hearing it would give the pinyin away, so only the meaning step offers it (as support).
            sound={e.kind === "typemeaning" ? (p.audio.text ?? p.hanzi) : undefined}
            revealed={revealed || (submitted && e.kind === "typemeaning")}
            onHear={() => {
              if (!submitted) setRevealed(true);
            }}
          />
        )}
        {e.kind === "incontext" && e.cue && (
          <InContextCue
            zh={e.cue}
            word={p.hanzi}
            voiceURI={profile.voiceURI}
            // After the verdict: the sentence's pinyin and English under it, the word's block beside it.
            reveal={submitted ? { py: p.example?.zh === e.cue ? p.example.py : undefined, en: p.example?.zh === e.cue ? p.example.en : undefined, pinyin: p.pinyin, meaning: p.meaning } : undefined}
          />
        )}
        {e.kind === "grammar" && grammarById[e.cue ?? ""] && (
          <GrammarCard
            g={grammarById[e.cue ?? ""]}
            voiceURI={profile.voiceURI}
          />
        )}
        {e.kind === "count" && (
          // Rows of five (a ten-frame), so 8 reads as 5 + 3 instead of a column counted one by one.
          <div className="count-dots" role="img" aria-label={`${e.cue} dots`} style={{ "--cols": Math.min(5, Number(e.cue) || 1) } as React.CSSProperties}>
            {Array.from({ length: Number(e.cue) }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        )}
        {e.kind === "spot" && (
          <div className="spot-cue" lang="zh-CN">
            {e.prompt.match(/contains (.+)\?/)?.[1]}
          </div>
        )}
        {["hear", "choice", "notice", "record", "dictation"].includes(
          e.kind,
        ) && (
          <div ref={audioRef} className="stage-audio">
            <AudioButton
              text={p.audio.text}
              mood={
                e.modality === "tone" || p.topic === "sounds"
                  ? "clear"
                  : undefined
              }
              companion={!submitted && !revealed && !error}
              voiceURI={profile.voiceURI}
              large={["hear", "choice", "dictation"].includes(e.kind)}
              onPlayed={() => setHeard(true)}
            />
          </div>
        )}
        {e.kind === "hear" && revealed && <PhraseText phrase={p} />}
        {e.kind === "notice" && <NoticeBody p={p} lessonNotice={lessonNotice} voiceURI={profile.voiceURI} />}
        {e.kind === "read" && (
          <PhraseText
            phrase={p}
            pinyin={revealed}
            meaning={false}
            onHear={() => {
              if (!submitted) setRevealed(true);
            }}
          />
        )}
        {e.kind === "choice" && revealed && (
          <PhraseText phrase={p} meaning={false} />
        )}
        {e.kind === "recall" && (
          <>
            <p className="recall-meaning">{p.meaning}</p>
            {revealed ? (
              <>
                <PhraseText phrase={p} meaning={false} />
                <AudioButton
                  text={p.audio.text}
                  voiceURI={profile.voiceURI}
                />
              </>
            ) : (
              <p className="muted">
                Say it aloud from memory, then reveal it to compare.
              </p>
            )}
          </>
        )}
        {e.kind === "reorder" && (
          <>
            <p className="recall-meaning">{p.meaning}</p>
            <div className="assembly" aria-label="Your sentence" lang="zh-CN">
              {selected.map((index, i) => (
                <button
                  key={`${index}-${i}`}
                  disabled={submitted}
                  onClick={() =>
                    setSelected((s) => s.filter((_, j) => j !== i))
                  }
                >
                  {e.tokens?.[index]}
                </button>
              ))}
              {!selected.length && <span>Tap the characters in order</span>}
            </div>
            <div className="token-bank" lang="zh-CN">
              {e.tokens?.map((token, i) => (
                <button
                  key={i}
                  disabled={selected.includes(i) || submitted}
                  data-say={e.kind === "reorder" ? e.tokens?.[i] : undefined}
                  onClick={() => setSelected((s) => [...s, i])}
                >
                  {token}
                </button>
              ))}
            </div>
          </>
        )}
        {e.kind === "dictation" && (
          <label className="field">
            Type what you hear
            <input
              value={answer}
              onChange={(v) => setAnswer(v.target.value)}
              onKeyDown={(k) =>
                k.key === "Enter" && canCheck && !submitted && check()
              }
              lang="zh-CN"
              placeholder="输入中文"
            />
          </label>
        )}
        {e.kind === "record" && (
          <>
            <PhraseText phrase={p} />
            <p className="muted">
              Listen, repeat, then compare your recording with the model.
            </p>
            {!profile.quiet && <Recorder onAttempt={() => setRecorded(true)} />}
          </>
        )}
      </div>

      {e.kind === "typemeaning" && (
        <TypeMeaning
          value={answer}
          onChange={setAnswer}
          onEnter={() => canCheck && !submitted && check()}
          disabled={submitted}
          inputRef={fieldRef}
        />
      )}
      {e.kind === "typepinyin" && (
        <TypePinyin
          value={answer}
          onChange={setAnswer}
          onEnter={() => canCheck && !submitted && check()}
          disabled={submitted}
          toneMiss={firstTry !== null}
          inputRef={fieldRef}
        />
      )}
      {e.kind === "build" && (
        <BuildFromParts
          tokens={e.tokens ?? []}
          selected={selected}
          onAdd={(i) => setSelected((s) => [...s, i])}
          onRemove={(at) => setSelected((s) => s.filter((_, j) => j !== at))}
          disabled={submitted}
        />
      )}
      {isChoice && (
        <div
          className={`choices ${glyphChoices ? "glyph-choices" : ""} ${e.kind === "register" ? "zh-choices" : ""}`}
          role="radiogroup"
          aria-label="Answers"
        >
          {e.choices?.map((choice, i) => {
            const state = submitted
              ? choice === e.correct
                ? "correct"
                : answer === choice
                  ? "incorrect"
                  : "dim"
              : answer === choice
                ? "selected"
                : "";
            const sound = !listeningTask ? answerSpeechText(choice) : null;
            const hear = oneTap && catalogReady && !!sound && hasSayoClip(sound);
            const button = (
              <button
                key={choice}
                role="radio"
                aria-checked={answer === choice}
                disabled={submitted || busy || needsAudio}
                className={`choice ${state}`}
                // Sayo reads a Chinese answer when you pick it (never in listening checks). In lessons
                // the right answer's clip plays after the verdict instead, so it never plays twice.
                data-say={!oneTap && !listeningTask && /\p{Script=Han}/u.test(choice) ? choice : undefined}
                onClick={() => pick(choice)}
                lang={
                  glyphChoices || e.kind === "register" ? "zh-CN" : undefined
                }
              >
                <span className="choice-key" aria-hidden>
                  {i + 1}
                </span>
                {/* v3: a single character is set as type from its strokes; the text stays for screen readers. */}
                {[...choice].length === 1 && /\p{Script=Han}/u.test(choice) ? (
                  <>
                    <span className="choice-text sr-only">{choice}</span>
                    <StrokeGlyph char={choice} />
                  </>
                ) : (
                  <span className="choice-text">{choice}</span>
                )}
                {submitted && choice === e.correct && (
                  <Check size={18} weight="bold" className="choice-mark" />
                )}
              </button>
            );
            // Each choice Sayo recorded gets its own Hear. In a meaning question it is a hint.
            return hear ? (
              <div className="choice-cell" key={choice} onClickCapture={(ev) => {
                if ((ev.target as Element).closest(".choice-hear") && !submitted) setRevealed(true);
              }}>
                {button}
                <ChoiceHear text={sound!} voiceURI={profile.voiceURI} />
              </div>
            ) : (
              button
            );
          })}
        </div>
      )}

      <div className="exercise-support">
        {e.kind === "incontext" && submitted && (p.usage || lessonNotice) && (
          <div className="teaching-note">
            {p.usage && <p>{p.usage}</p>}
            {lessonNotice && lessonNotice !== p.usage && (
              <details>
                <summary>How the pieces fit</summary>
                <p>{lessonNotice}</p>
              </details>
            )}
          </div>
        )}
        {e.kind === "hear" && (
          <button
            className="text-button"
            onClick={() => setRevealed(!revealed)}
          >
            <Eye size={17} /> {revealed ? "Hide the words" : "Show the words"}
          </button>
        )}
        {["choice", "read", "glyph", "typemeaning"].includes(e.kind) &&
          !submitted &&
          !revealed && (
            <button className="text-button" onClick={() => setRevealed(true)}>
              <Eye size={17} />
              {e.kind === "choice" ? "Show the words" : "Show pinyin"}
            </button>
          )}
        {isTask && !submitted && !revealed && (
          <button className="text-button" onClick={() => setRevealed(true)}>
            <Eye size={17} />
            {listeningTask ? "Show the words" : "Show pinyin"}
          </button>
        )}
        {e.kind === "recall" && !revealed && (
          <button
            className="button secondary"
            onClick={() => setRevealed(true)}
          >
            Reveal phrase
          </button>
        )}
        {e.kind === "recall" && revealed && !submitted && (
          <div className="rating-row">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => submit(false, "Needed a reminder", "self-report")}
            >
              Needed a reminder
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => submit(true, "Recalled aloud", "self-report")}
            >
              I had it
            </button>
          </div>
        )}
        {e.kind === "record" && !submitted && (
          <button
            className="text-button"
            disabled={busy}
            onClick={() =>
              submit(
                null,
                recorded
                  ? "Recorded local speaking practice"
                  : profile.quiet
                    ? "Quiet-mode alternative"
                    : "Practiced without recording",
                "self-report",
              )
            }
          >
            {recorded
              ? "Save this speaking attempt"
              : profile.quiet
                ? "I rehearsed it silently"
                : "I said it aloud"}
          </button>
        )}
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
      </div>

      {/* Sayo lives in one place beside the task: idle pose while you work, a reaction with her line after you check. */}
      <div
        ref={moRef}
        className={`lesson-mo ${submitted && e.kind !== "meet" ? "is-reacting" : ""}`}
      >
        {submitted && e.kind !== "meet" ? (
          <MoSays autoSpeak={!autoAdvancing} collapsible side="top" size={250} {...feedback!} />
        ) : error ? (
          /* An answer that didn't save: no line and no reaction, only her quiet storage pose. */
          <Mascot state="error" size={250} />
        ) : (
          /* v3: her line sits above her on every step (recorded; tap to hear), not only after a verdict. */
          <MoSays
            say={e.kind === "meet" || e.kind === "glyph" ? moLines.look : moLines.think}
            size={250}
            side="top"
            follow
            state={
              error
                ? "error"
                : revealed
                  ? "hint"
                  : e.kind === "meet"
                    ? "read"
                    : e.kind === "record"
                      ? "speak"
                      : [
                            "hear",
                            "choice",
                            "dictation",
                            ...listeningTasks,
                          ].includes(e.kind)
                        ? "listen"
                        : "think"
            }
          />
        )}
      </div>
      <footer
        ref={footerRef}
        // While a right answer moves on by itself, a tap on the verdict moves on at once.
        onClick={autoAdvancing ? () => moveOn.current?.now() : undefined}
        className={`exercise-footer ${submitted && e.kind !== "meet" ? (result === false ? "is-wrong" : "is-right") : footer === "tap" ? "is-tap" : ""}`}
      >
        <div className="verdict" role="status" aria-live="polite">
          {submitted && e.kind !== "meet" ? (
            <>
              <span className="verdict-icon">
                {result === false ? (
                  <X size={18} weight="bold" />
                ) : (
                  <Check size={18} weight="bold" />
                )}
              </span>
              <span className="verdict-text">
                <strong>
                  {result === true
                    ? "Right."
                    : result === false
                      ? "Not quite."
                      : "Saved."}
                </strong>
                {result === false && isTask ? (
                  <span className="verdict-answer">
                    {taskAnswer && taskAnswer.total > 1
                      ? `${taskAnswer.right} of ${taskAnswer.total} right. `
                      : ""}
                    The answers are marked above.
                  </span>
                ) : result === true && isTyped ? (
                  <span className="verdict-answer">
                    <span lang="zh-CN" className="verdict-zh">
                      {p.hanzi}
                    </span>
                    <Pinyin text={p.pinyin} />
                    <span>“{p.meaning}”</span>
                  </span>
                ) : result === false && (isTyped || e.kind === "incontext") ? null /* typed misses print as blocks below; in context, the word's block stands beside the sentence */ : result === false ? (
                  <span className="verdict-answer">
                    <span lang="zh-CN" className="verdict-zh">
                      {p.hanzi}
                    </span>
                    <Pinyin text={p.pinyin} />
                    <span>“{p.meaning}”</span>
                    <AudioButton
                      text={p.audio.text}
                      voiceURI={profile.voiceURI}
                    />
                  </span>
                ) : null}
                {result === false && isTyped && (
                  <TypedMiss e={e} p={p} typed={e.kind === "build" ? builtValue() : answer.trim()} voiceURI={profile.voiceURI} />
                )}
                {result === false && isChoice && e.kind === "incontext" ? (
                  // In context the word's block and sound already stand beside the sentence: one line, no second pair of blocks.
                  <span className="press-why">
                    You chose “{answer}”. Here <span lang="zh-CN">{p.hanzi}</span> means {e.correct ?? p.meaning}.
                  </span>
                ) : result === false && isChoice ? (
                  <MissCompare picked={answer} correct={e.correct} asked={p.hanzi} voiceURI={profile.voiceURI} />
                ) : null}
                <span className="verdict-evidence">
                  {result === false
                    ? "Goes back into review soon."
                    : e.kind === "typepinyin" && firstTry !== null
                      ? "Right on the second try, so this counts as helped."
                      : revealed
                      ? glyphChoices
                        ? "You heard the choices, so this counts as supported."
                        : `${e.kind === "choice" || listeningTask ? "The words were" : "Pinyin was"} shown, so this counts as supported.`
                      : e.kind === "record"
                        ? "Practice saved. Your recording stays in this tab."
                        : result === null
                          ? "Practice saved."
                          : "Recalled without help."}
                </span>
              </span>
            </>
          ) : (
            <span className="footer-hint">
              {needsAudio || (!isChoice && listeningTask && !heard && !revealed) ? (
                <>Play the audio first<span className="key-hint"> · Space</span></>
              ) : (
                footer === "tap" ? (
                  <>
                    {e.kind === "dialogue" ? "Tap an answer to each question" : "Tap an answer"}
                    {isChoice && <span className="key-hint"> · 1–{e.choices?.length ?? 4}</span>}
                  </>
                ) : (
                  <span className="key-hint">
                    {isChoice ? `1–${e.choices?.length ?? 4} to choose · Enter to check` : isTask || isTyped ? "Enter to check" : e.kind === "meet" ? "Enter to continue" : ""}
                  </span>
                )
              )}
            </span>
          )}
        </div>
        {footer === "tap" && !submitted ? null : footer === "check" && !submitted ? (
          <button
            ref={primary}
            className="button"
            disabled={!canCheck}
            onClick={check}
          >
            {busy ? "Saving…" : "Check"}
          </button>
        ) : (
          <button
            ref={primary}
            className="button"
            disabled={!canContinue}
            onClick={() => void advance()}
          >
            Continue <Arrow />
          </button>
        )}
      </footer>
    </section>
  );
}

/** A word's reading card: the word, its example sentence, and the usage note. */
function NoticeBody({ p, lessonNotice, voiceURI }: { p: (typeof phraseById)[string]; lessonNotice: string; voiceURI: string }) {
  return (
    <>
      <PhraseText phrase={p} />
      {p.example && (
        <div className="example-line">
          <span className="gx-text">
            <span className="gx-zh" lang="zh-CN">
              {p.example.zh}
            </span>
            <Pinyin text={p.example.py} />
            <span className="gx-en">{p.example.en}</span>
          </span>
          <AudioButton text={p.example.zh} voiceURI={voiceURI} />
        </div>
      )}
      {(p.usage || lessonNotice) && (
        <div className="teaching-note">
          {p.usage && <p>{p.usage}</p>}
          {lessonNotice && lessonNotice !== p.usage && (
            <details>
              <summary>How the pieces fit</summary>
              <p>{lessonNotice}</p>
            </details>
          )}
        </div>
      )}
      {p.id === "hello" && (
        <div className="tone-pair">
          <ToneCurve tone={2} />
          <ToneCurve tone={3} />
          <span className="small">
            ní + hǎo · how it is actually said
          </span>
        </div>
      )}
    </>
  );
}

/** Sayo's reaction to a checked answer: brief, specific, always in Mandarin. */
function reaction(
  e: Exercise,
  topic: string,
  result: boolean | null,
  supported: boolean,
): { state: MascotState; say: MoLine } {
  const kind: ReactionKind =
    result === null
      ? "saved"
      : result && supported
        ? "supported"
        : result
          ? "right"
          : topic === "sounds" || e.modality === "tone"
            ? "tone"
            : "wrong";
  const say = nextReaction(kind);
  const state: MascotState =
    kind === "saved"
      ? "thumbsup"
      : kind === "supported"
        ? "hint"
        : kind === "tone"
          ? "listen"
          : kind === "wrong"
            ? "encourage"
            : say.mood === "deadpan"
              ? "smug"
              : say.mood === "intense"
                ? "celebrate"
                : "thumbsup";
  return { state, say };
}

/** First finish of a lesson: the level earned, and only what the first asks showed. */
function LevelUp({
  level,
  streak,
  newDay,
  heading,
  strong,
  tally,
  mission,
  glyphs,
  after,
  onExit,
}: {
  level: number;
  streak: number;
  newDay: boolean;
  /** "Now you can", or what the first asks showed when the lesson wasn't strong. */
  heading: string;
  /** Most first asks right without help: the celebration plays. Otherwise a quieter print. */
  strong: boolean;
  /** On a strong finish, the plain count under the mission ("Met all ten. Read 9 without help."). */
  tally: string | null;
  mission: string | null;
  glyphs: string[];
  /** What to come back to, and the button to practise it now. */
  after: React.ReactNode;
  onExit: () => void;
}) {
  // The level and its seal stay whatever the answers were; only Sayo's line and the moment change.
  const [levelLine] = useState(() => (strong ? nextReaction("levelUp") : moLines.done));
  const root = useRef<HTMLDivElement>(null);
  // Print and seal, about 600 ms in all (DESIGN.md, Motion): Sayo, the seal and its count, and the words land
  // together in 280 ms; the glyphs follow 30 ms apart; the come-back block and both buttons ride the same timeline.
  useGSAP(
    () => {
      if (strong) sfx.levelUp();
      else sfx.complete();
      if (reducedMotion()) return;
      const r = root.current!;
      const number = r.querySelector<HTMLElement>(".level-number")!;
      const count = { n: Math.max(0, level - 1) };
      const badge = r.querySelector<HTMLElement>(".level-badge")!;
      const mo = r.querySelector<HTMLElement>(".mo-says");
      const words = r.querySelectorAll(".level-main > :is(h1, .level-mission, .level-tally, .level-streak)");
      const glyphs = r.querySelectorAll(".done-glyphs span");
      const next = r.querySelectorAll(".level-main > :is(.come-back, .muted, .button)");
      gsap
        .timeline({ defaults: { ease: E, duration: 0.28 } })
        .from([mo, ...words], { y: 10, opacity: 0 }, 0)
        .from(badge, strong ? { scale: 0.7, opacity: 0, ease: "back.out(1.4)" } : { scale: 0.94, opacity: 0 }, 0)
        .add(() => { if (strong) burst(badge); }, 0.14)
        .to(count, { n: level, ease: "power1.out", onUpdate: () => { number.textContent = String(Math.round(count.n)); } }, 0)
        .from(glyphs, { y: 8, opacity: 0, duration: 0.26, stagger: 0.03 }, 0.04)
        .from(next, { y: 8, opacity: 0, duration: 0.26 }, 0.1)
        .add(() => gsap.set([mo, badge, ...words, ...glyphs, ...next], { clearProps: "transform,opacity" }));
    },
    { scope: root },
  );
  return (
    <div className={`level-up print-split${strong ? "" : " is-quiet"}`} role="status" ref={root}>
      <div className="print-side level-side">
        <MoSays
          autoSpeak
          state={strong ? "thumbsup" : "encourage"}
          say={levelLine}
          size={156}
          side="top"
        />
        <div className="level-badge" aria-label={`Level ${level}`}>
          <span className="level-word">Level</span>
          <span className="level-number tabular">{level}</span>
        </div>
      </div>
      <div className="print-main level-main">
        <h1 className={mission ? undefined : "level-plain"}>{heading}</h1>
        {mission && <p className="level-mission">{mission}</p>}
        {tally && <p className="level-tally">{tally}</p>}
        {glyphs.length > 0 && (
          <p
            className="done-glyphs"
            lang="zh-CN"
            aria-label={`Met: ${glyphs.join(" ")}`}
          >
            {glyphs.map((g) => (
              <span key={g}>{g}</span>
            ))}
          </p>
        )}
        {streak > 0 && (
          <p className="level-streak">
            <Mascot state="run" size={44} still />
            <span>
              <strong className="tabular">{streak}</strong>{" "}
              {streak === 1 ? "day" : "days in a row"}
              {newDay && streak > 1 ? " · one more today" : ""}
            </span>
          </p>
        )}
        {after}
        <button
          className="button"
          onClick={onExit}
          ref={(b) => b?.focus({ preventScroll: true })}
        >
          Continue <Arrow />
        </button>
      </div>
    </div>
  );
}

/** A grammar pattern: what it's for, how it works, real examples, and the usual traps. */
function GrammarCard({
  g,
  voiceURI,
}: {
  g: CompiledGrammar;
  voiceURI: string;
}) {
  return (
    <div className="grammar-card">
      <p className="grammar-pattern" lang="zh-CN">
        {g.pattern}
      </p>
      <p className="grammar-explain">{g.explanation}</p>
      <ul className="grammar-examples">
        {g.examples.map((ex) => (
          <li key={ex.zh}>
            <span className="gx-text">
              <span className="gx-zh" lang="zh-CN">
                {ex.zh}
              </span>
              <Pinyin text={ex.py} />
              <span className="gx-en">{ex.en}</span>
            </span>
            <AudioButton text={ex.zh} voiceURI={voiceURI} />
          </li>
        ))}
      </ul>
      {!!g.commonMistakes?.length && (
        <div className="grammar-mistakes">
          <p className="eyebrow">Watch out</p>
          {g.commonMistakes.map((m) => (
            <p key={m.wrong} className="gm-row">
              <s lang="zh-CN">{m.wrong}</s>
              <span aria-hidden> → </span>
              <span lang="zh-CN" className="gm-right">
                {m.right}
              </span>
              <span className="gm-why">{m.why}</span>
            </p>
          ))}
        </div>
      )}
      {g.contrastWith && <p className="small">Compare: {g.contrastWith}</p>}
    </div>
  );
}

/** v3 miss comparison: the learner's pick beside the answer, set as equal type blocks (DESIGN.md, Components). */
/** The learner's character and the answer's, when a miss names another character; else null. */
function missPair(picked: string, correct: string | undefined, asked: string): [string, string] | null {
  const han = (t?: string) => !!t && [...t].length === 1 && /\p{Script=Han}/u.test(t);
  const toChar = (t?: string) => (han(t) ? t : characters.find((c) => c.meaning.toLowerCase() === (t ?? "").toLowerCase())?.hanzi);
  const mine = toChar(picked), right = han(correct) ? correct : han(asked) ? asked : toChar(correct);
  return mine && right && mine !== right ? [mine, right] : null;
}

function MissCompare({ picked, correct, asked, voiceURI, mine: mineLabel = "Your choice" }: { picked: string; correct?: string; asked: string; voiceURI?: string; mine?: string }) {
  const pair = missPair(picked, correct, asked);
  if (!pair) return null;
  const [mine, right] = pair;
  const card = (c: string, label: string, hue = false) => {
    const d = charByHanzi[c];
    return (
      <figure>
        <span className={`type-block${hue ? " hue" : ""}`} aria-hidden="true"><StrokeGlyph char={c} /></span>
        <figcaption>
          <b>{label}</b>
          <span lang="zh-CN">{c}</span> {d && <Pinyin text={d.pinyin} className="py" />}{d ? ` · ${d.meaning}` : ""}
        </figcaption>
      </figure>
    );
  };
  const dm = charByHanzi[mine], dr = charByHanzi[right];
  return (
    <>
    {dm && dr && (
      <span className="press-why">
        {mineLabel === "Your choice" ? "You chose" : "You wrote the meaning of"} <span lang="zh-CN">{mine}</span>, {dm.meaning}. This one is <span lang="zh-CN">{right}</span>, {dr.meaning}
        {(() => {
          // The answer's own picture (a whole character's gloss), else the first sentence of its note.
          const h = characters.find((c) => c.hanzi === right);
          const why = h && h.parts.length === 1 && h.parts[0].gloss ? h.parts[0].gloss : dr.usage?.split(/(?<=\.)\s/)[0]?.replace(/\.$/, "");
          // Say it once: a note that only repeats the meaning adds nothing.
          return why && !noteRepeatsMeaning(why, dr.meaning) ? `: ${why.charAt(0).toLowerCase()}${why.slice(1)}.` : ".";
        })()}{" "}
        <AudioButton text={dr.audio.text} voiceURI={voiceURI} />
      </span>
    )}
    <span className="press-compare" aria-label="Your choice beside the answer">
      {card(mine, mineLabel)}
      {card(right, "The answer", true)}
    </span>
    </>
  );
}

/**
 * A typed or built miss: the answer set as type blocks (a build shows its parts in order, then the
 * character), as MissCompare sets a choice. A meaning that names another character gets the comparison.
 */
function TypedMiss({ e, p, typed, voiceURI }: { e: Exercise; p: (typeof phraseById)[string]; typed: string; voiceURI?: string }) {
  const compare = e.kind === "typemeaning" && missPair(typed, e.correct, p.hanzi);
  const parts = e.kind === "build" ? buildForms(p.hanzi) : null;
  return (
    <>
      {compare ? (
        <MissCompare picked={typed} correct={e.correct} asked={p.hanzi} voiceURI={voiceURI} mine="Your answer" />
      ) : (
        <span className="press-answer" aria-label="The answer">
          {parts?.map((f, i) => (
            <span className="press-part" key={`${f}-${i}`}>
              <figure>
                <span className="type-block" aria-hidden="true"><StrokeGlyph char={f} /></span>
                <figcaption><span lang="zh-CN">{f}</span></figcaption>
              </figure>
              <span className="press-join" aria-hidden="true">{i < parts.length - 1 ? "+" : "="}</span>
            </span>
          ))}
          <figure className="is-whole">
            <span className="type-block hue" aria-hidden="true"><StrokeGlyph char={p.hanzi} /></span>
            <figcaption>
              <b>The answer</b>
              <span lang="zh-CN">{p.hanzi}</span> <Pinyin text={p.pinyin} className="py" /> · {p.meaning}{" "}
              <AudioButton text={p.audio.text} voiceURI={voiceURI ?? ""} />
            </figcaption>
          </figure>
        </span>
      )}
      <span className="recall-yours" lang="en">
        {typed ? (
          <>
            {e.kind === "build" ? "You built" : "You typed"} “<span lang={e.kind === "typemeaning" ? "en" : e.kind === "build" ? "zh-CN" : "zh-Latn-pinyin"}>{typed}</span>”.
          </>
        ) : (
          "You built nothing yet."
        )}
      </span>
    </>
  );
}

/** v3 print recap: what each first ask showed this sitting (frozen at the finish; returns never inflate it). */
function PrintRecap({ summary }: { summary: FinishSummary }) {
  if (!summary.asked) return null;
  return (
    <div className="print-recap">
      <span className="press-seal" aria-hidden="true" lang="zh-CN">清</span>
      <ol className="press-recap" aria-label="What this lesson showed">
        <li><b className="tabular">{summary.firstUnaided}</b> right first time</li>
        <li><b className="tabular">{summary.firstHelped}</b> right with help</li>
        <li><b className="tabular">{summary.firstMissed}</b> missed first time</li>
      </ol>
    </div>
  );
}
