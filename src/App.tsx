import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { setSfxEnabled, sfx } from "./sfx";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ArrowUpRight,
  Check,
  DotsThree,
  DownloadSimple,
  Flame,
  GearSix,
  MagnifyingGlass,
  X,
  ArrowLeft,
  ArrowCounterClockwise,
} from "@phosphor-icons/react";
import { db, defaultProfile, importRecord } from "./db";
import {
  characters,
  charByHanzi,
  lessons,
  phrases,
  phraseById,
  readingLessons,
  standards,
  packUnits,
  packLessons,
  exercisesFor,
} from "./content";
import { readings, characterSpeech } from "./hanzi";
import {
  dailyPlan,
  searchNormalize,
  skillEvidence,
  type PlanItem,
} from "./learning";
import { AudioButton, Arrow, PhraseText, Pinyin } from "./components";
import { useSpeech } from "./useSpeech";
import {
  CharacterAnatomy,
  HanziStage,
  ReadHome,
  Reader,
  coverage,
  knownSet,
  STATUS_WORD,
  useCharacterStatus,
} from "./Characters";
import { mandarinVoices } from "./audio";
import { answerFeedback } from "./answer-voice";
import { SealBook } from "./SealBook";
import { StudyDesk } from "./StudyDesk";
import { ReminderSettings, SayoNote } from "./SayoNote";
import { TypeCase } from "./TypeCase";
import { StrokeGlyph } from "./StrokeGlyph";
import { signInAgain, useSignInExpired, useUpdateBlocked } from "./session";
import "./retention.css";
import { loadAudioCatalog } from "./audio-catalog";
import { setKnownCharacters, startInteractions } from "./interactions";
import { startSayoDirector } from "./sayo-director";
import { backupDue, downloadBackup } from "./backup";
import { OfflinePanel } from "./OfflinePanel";
import { sayoVoiceURI } from "./sayo-voice";
import {
  Journey,
  PathMap,
  stoneIcon,
  type PathNode,
  type PathUnit,
} from "./PathMap";
import type { Profile, Modality, LearningPath } from "./types";
import LessonPlayer from "./LessonPlayer";
import Welcome from "./Welcome";
import { authConfigured, oauthConfigured, signInWith, signOut } from "./auth";
import { acceptAccount, detachSync, startSync, syncNow } from "./sync";
import { SyncConsent, SyncPanel, useSyncStatus } from "./SyncPanel";
import { BrandSignature, brand } from "./brand";
import { Mascot, MascotGallery, MoSays, moLines } from "./Mascot";
import { levelOf, streakOf } from "./progression";
import { HearFirst } from "./HearFirst";
import { GalleyFace } from "./GalleyFace";
import { flushSync } from "react-dom";
import { gsap, quiet, reducedMotion, rise, startedByKey, useGSAP, rememberFlight } from "./motion";
const Conversation = lazy(() => import("./Conversation"));
const MediaLab = lazy(() => import("./MediaLab"));
const Practice = lazy(() => import("./Practice"));
const Hsk = lazy(() => import("./Hsk"));
const CourseLibrary = lazy(() => import("./CourseLibrary"));
const Review = lazy(() =>
  import("./Practice").then((m) => ({ default: m.Review })),
);

/** The rooms the study desk opens, each set on one paper proof (group 3, FR-016..018). */
const ROOMS: string[] = ["library", "practice", "media", "hsk", "progress", "dictionary", "settings", "review"];
type Route =
  | "today"
  | "library"
  | "read"
  | "learn"
  | "practice"
  | "speak"
  | "media"
  | "progress"
  | "dictionary"
  | "settings"
  | "review"
  | "mascot"
  | "hsk";
type LessonMode = "lesson" | "listening" | "assessment";
const nav: { id: Route; label: string; zh: string; mobile?: boolean }[] = [
  { id: "today", label: "Today", zh: "今天", mobile: true },
  { id: "library", label: "Course library", zh: "课程" },
  { id: "read", label: "Read", zh: "读", mobile: true },
  { id: "learn", label: "Listen", zh: "听", mobile: true },
  { id: "speak", label: "Speak", zh: "说", mobile: true },
  { id: "hsk", label: "HSK", zh: "考" },
  { id: "practice", label: "Practice", zh: "练" },
  { id: "media", label: "Media", zh: "看" },
  { id: "progress", label: "Progress", zh: "进步" },
];
const pathOf = (p: Profile): LearningPath => p.path ?? "characters";
const routes: Route[] = [
  ...nav.map((n) => n.id),
  "dictionary",
  "settings",
  "review",
  "mascot",
];
function routeFromHash(): Route {
  const hash = location.hash.slice(1);
  if (hash === "companion") return "mascot";
  if (hash === "listen") return "learn";
  return routes.includes(hash as Route) ? (hash as Route) : "today";
}

/** Days in a row, always in view. It never blocks or punishes; it only counts. */
function StreakChip({ profile, onOpen }: { profile: Profile; onOpen: () => void }) {
  const sessionsQ = useLiveQuery(() => db.sessions.toArray());
  const attemptsQ = useLiveQuery(() => db.attempts.toArray());
  const loaded = sessionsQ !== undefined && attemptsQ !== undefined;
  const sessions = sessionsQ ?? [];
  const attempts = attemptsQ ?? [];
  const { days, studiedToday } = streakOf(sessions, attempts);
  const chip = useRef<HTMLButtonElement>(null);
  const wasLit = useRef<boolean | null>(null);
  // Lights up once a day, the moment today first counts.
  useGSAP(
    () => {
      // Judge only once both queries have loaded, or every page load looks like "first light".
      if (!loaded) return;
      const lit = studiedToday && days > 0;
      const first = wasLit.current === false && lit;
      wasLit.current = lit;
      if (!first || !chip.current) return;
      quiet(chip.current);
      gsap.fromTo(chip.current.querySelector("svg"),
        { scale: 0.4, rotation: -20 },
        { scale: 1, rotation: 0, duration: 0.6, ease: "back.out(3)" });
      gsap.fromTo(chip.current, { scale: 1.18 }, { scale: 1, duration: 0.5, ease: "elastic.out(1, 0.5)", clearProps: "transform,transition" });
    },
    { dependencies: [studiedToday, days], scope: chip },
  );
  if (profile.showStreak === false || !days) return null;
  return (
    <button
      ref={chip}
      className={`streak-chip ${studiedToday ? "is-lit" : ""}`}
      onClick={onOpen}
      aria-label={`${days} ${days === 1 ? "day" : "days"} in a row${studiedToday ? ", today counts" : ", study today to keep it"}`}
      title={studiedToday ? "Today counts" : "Study today to keep it"}
    >
      <Flame size={16} weight={studiedToday ? "fill" : "regular"} aria-hidden />
      <span className="tabular">{days}</span>
    </button>
  );
}

export default function App() {
  const syncStatus = useSyncStatus();
  useEffect(startSync, []);
  const profileData = useLiveQuery(() => db.profiles.get("learner"), [], null);
  const profile = profileData ?? defaultProfile;
  // Interface sounds follow Settings and go silent in quiet mode.
  useEffect(() => setSfxEnabled(profile.sfx !== false && !profile.quiet), [profile.sfx, profile.quiet]);
  const profileNow = useRef(profile);
  profileNow.current = profile;
  // Sayo's clip catalogue loads right after the first paint, off the critical path.
  useEffect(() => {
    const start = () => void loadAudioCatalog().catch(() => {});
    if ("requestIdleCallback" in window) {
      const id = requestIdleCallback(start, { timeout: 1500 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(start, 200);
    return () => clearTimeout(id);
  }, []);
  // Sayo's reactions to the learner, and the pointer/click layer (interactions.ts).
  useEffect(() => {
    const stopDirector = startSayoDirector();
    const stopInteractions = startInteractions({
      voiceURI: () => profileNow.current.voiceURI,
      quiet: () => profileNow.current.quiet,
    });
    return () => { stopDirector(); stopInteractions(); };
  }, []);
  // Seals stamp characters the learner has actually met: any character seen in a lesson, plus finished lessons.
  const finishedIds = useLiveQuery(() => db.sessions.toArray().then((s) => s.map((x) => x.lessonId).join("|")), [], "");
  const metStatus = useCharacterStatus();
  const metKey = Object.keys(metStatus).filter((c) => metStatus[c] !== "new").join("");
  useEffect(() => {
    const done = new Set(finishedIds.split("|"));
    const met = new Set([...Array.from(metKey), ...readingLessons.filter((l) => done.has(l.id)).flatMap((l) => l.phrases.map((p) => p.slice(2)))]);
    setKnownCharacters([...met]);
  }, [finishedIds, metKey]);
  // One listener for every answer surface: choices, word banks, match cards, exam options.
  // A Chinese answer tagged data-say is read by Sayo (her recorded clip only); anything else pops.
  useEffect(() => {
    const pick = (event: PointerEvent) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>(
        ".choice, .token-bank button, .assembly button, .match-item, .match-option, .hsk-choices label, .chip-picker button",
      );
      if (!target || target.matches(":disabled, [aria-disabled='true']") || target.closest("fieldset:disabled")) return;
      answerFeedback(target.dataset.say, profileNow.current);
    };
    document.addEventListener("pointerdown", pick, { capture: true });
    return () => document.removeEventListener("pointerdown", pick, { capture: true });
  }, []);
  const [route, setRoute] = useState<Route>(routeFromHash),
    [hskFocus, setHskFocus] = useState(false),
    [speakScenario, setSpeakScenario] = useState<string | undefined>(undefined),
    [lesson, setLesson] = useState<{ id: string; mode: LessonMode } | null>(
      null,
    ),
    [reading, setReading] = useState<string | null>(null),
    [more, setMore] = useState(false),
    [progressSection, setProgressSection] = useState("Capabilities"),
    [online, setOnline] = useState(navigator.onLine),
    signInExpired = useSignInExpired(),
    updateBlocked = useUpdateBlocked(),
    [storageError, setStorageError] = useState("");
  // Review's due count, shown on its tag in the study desk (same rule as Review's own queue).
  const dueCount =
    useLiveQuery(
      () => db.memories.filter((m) => m.due <= Date.now() && !["conversation", "speaking", "recall", "media"].includes(m.modality)).count(),
      [],
    ) ?? 0;
  const moreTrigger = useRef<HTMLButtonElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  // Each page arrives the same way: its heading rises in, then the first sections.
  // Lazy pages mount after Suspense resolves, so wait for the heading to appear.
  useGSAP(
    () => {
      const root = mainRef.current;
      if (!root) return;
      const run = () => {
        const head = root.querySelector(".page-head, .today-head");
        if (!head) return false;
        const after: Element[] = [];
        for (let n = head.nextElementSibling; n && after.length < 3; n = n.nextElementSibling) after.push(n);
        rise([...Array.from(head.children), ...after], { stagger: 0.05, duration: 0.34 });
        return true;
      };
      if (run()) return;
      const watch = new MutationObserver(() => { if (run()) watch.disconnect(); });
      watch.observe(root, { childList: true, subtree: true });
      const stop = setTimeout(() => watch.disconnect(), 3000);
      return () => { watch.disconnect(); clearTimeout(stop); };
    },
    { dependencies: [route], scope: mainRef, revertOnUpdate: true },
  );
  const openMore = (event: MouseEvent<HTMLButtonElement>) => {
    moreTrigger.current = event.currentTarget;
    setMore(true);
  };
  // Each section carries its own hue (src/night.css "Section hues").
  useEffect(() => {
    document.documentElement.dataset.route = route;
  }, [route]);
  useEffect(() => {
    const sync = () => {
      if (location.hash === "#main") return;
      setLesson(null);
      setReading(null);
      setRoute(routeFromHash());
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    const yes = () => setOnline(true),
      no = () => setOnline(false);
    window.addEventListener("online", yes);
    window.addEventListener("offline", no);
    return () => {
      window.removeEventListener("online", yes);
      window.removeEventListener("offline", no);
    };
  }, []);
  useEffect(() => {
    db.open().catch(() =>
      setStorageError(
        "Local storage could not open. Check that your browser allows site data, then reload.",
      ),
    );
  }, []);
  useEffect(() => {
    document.documentElement.dataset.tones =
      profile.toneColors === false ? "off" : "on";
  }, [profile.toneColors]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route, lesson, reading]);
  const navigate = (r: Route) => {
    const go = () => {
      setLesson(null);
      setReading(null);
      setMore(false);
      setRoute(r);
      location.hash = r === "mascot" ? "companion" : r === "learn" ? "listen" : r;
    };
    // v3: sister pages swap like proofs on the bench (a View Transition, pointer-started only;
    // keyboard and reduced motion change at once).
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (doc.startViewTransition && !reducedMotion() && !startedByKey() && r !== route) doc.startViewTransition(() => flushSync(go));
    else go();
  };
  const openLesson = (id: string, mode: LessonMode = "lesson") =>
    setLesson({ id, mode });
  if (syncStatus.phase === "consent") return <SyncConsent />;
  if (route === "mascot")
    return <MascotGallery onBack={() => navigate("today")} />;
  if (storageError)
    return (
      <main className="recovery">
        <Mascot state="error" size={140} />
        <h1>Your learning needs a safe place to stay.</h1>
        <p>{storageError}</p>
        <button className="button" onClick={() => location.reload()}>
          Try again
        </button>
      </main>
    );
  if (profileData === null)
    return (
      <div className="loading-state">
        <Mascot state="think" size={100} />
        <BrandSignature className="brand-loading" />
      </div>
    );
  if (!profile.onboarded && !profile.entry)
    return (
      <Welcome
        onGuest={async () => {
          await db.profiles.put({ ...profile, entry: "guest" });
        }}
        onAccount={async (account) => {
          await acceptAccount(account);
          await syncNow();
        }}
      />
    );
  if (!profile.onboarded)
    return (
      <Onboarding
        base={profile}
        onComplete={async (p) => {
          await db.profiles.put(p);
          openLesson(p.path === "sound" ? "first" : "read-1");
        }}
      />
    );
  if (lesson)
    return (
      <LessonPlayer
        lessonId={lesson.id}
        profile={profile}
        mode={lesson.mode}
        onExit={() => setLesson(null)}
      />
    );
  if (reading)
    return (
      <Reader
        readingId={reading}
        profile={profile}
        onExit={() => setReading(null)}
      />
    );
  const current = nav.find((n) => n.id === route);
  return (
    <div
      className={`app-shell${route === "hsk" && hskFocus ? " hsk-focused" : ""}`}
    >
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          const main = document.getElementById("main");
          main?.focus();
          main?.scrollIntoView();
        }}
      >
        Skip to content
      </a>
      <header className="masthead">
        <button
          className="brand"
          onClick={() => navigate("today")}
          aria-label={`${brand.name}, today`}
        >
          <BrandSignature />
        </button>
        <nav aria-label="Main navigation" className="main-nav">
          {/* v3 nav (option 1): the four study modes, the same as the phone; More opens the study desk. */}
          {nav.filter((n) => n.mobile).map((n) => (
            <button
              key={n.id}
              className={route === n.id ? "active" : ""}
              aria-current={route === n.id ? "page" : undefined}
              onClick={() => navigate(n.id)}
            >
              <span lang="zh-CN" className="nav-zh" aria-hidden="true">{n.zh}</span>
              {n.label}
            </button>
          ))}
        </nav>
        <div className="masthead-tools">
          <button className="text-button desktop-more" aria-controls="study-menu" aria-haspopup="dialog" aria-expanded={more} onClick={openMore}>
            More <DotsThree size={20} />
          </button>
          {!online && (
            <span className="offline-note">
              Offline · local learning available
            </span>
          )}
          <StreakChip profile={profile} onOpen={() => navigate("today")} />
          <button
            className={`icon-button ${route === "dictionary" ? "active" : ""}`}
            aria-label="Dictionary"
            onClick={() => navigate("dictionary")}
          >
            <MagnifyingGlass size={20} />
          </button>
          <button
            className={`icon-button ${route === "settings" ? "active" : ""}`}
            aria-label="Settings"
            onClick={() => navigate("settings")}
          >
            <GearSix size={20} />
          </button>
        </div>
      </header>
      {/* One line, not two: when the update notice already says it, this banner waits. */}
      {signInExpired && online && !updateBlocked && (
        <div className="signin-banner" role="alert">
          <p>
            Your sign-in expired. Sign in again for Sayo’s voice and sync.
          </p>
          <button className="button" onClick={signInAgain}>
            Sign in again
          </button>
        </div>
      )}
      <main id="main" className="main-content" tabIndex={-1} ref={mainRef}>
        <Suspense
          fallback={
            <div className="loading-state">
              <Mascot state="think" size={100} />
              Opening…
            </div>
          }
        >
          {route === "today" && (
            <Today
              profile={profile}
              onNavigate={navigate}
              onLesson={openLesson}
              onReading={setReading}
            />
          )}
          {route === "read" && (
            <ReadHome
              profile={profile}
              onLesson={(id, mode) => openLesson(id, mode ?? "lesson")}
              onReading={setReading}
            />
          )}
          {route === "learn" && (
            <Learn
              onLesson={openLesson}
              onReading={setReading}
              onSpeak={(id) => {
                navigate("speak");
                setSpeakScenario(id);
              }}
            />
          )}
          {route === "speak" && (
            <Conversation
              key={speakScenario ?? "default"}
              profile={profile}
              initialScenario={speakScenario}
            />
          )}
          {ROOMS.includes(route) && <div className={`press-page press-room room-${route}`}>
          {route === "library" && <CourseLibrary onLesson={openLesson} onReading={setReading} onSpeak={(id) => {
            navigate("speak");
            setSpeakScenario(id);
          }} />}
          {route === "practice" && (
            <Practice
              profile={profile}
              onLesson={openLesson}
              onReview={() => navigate("review")}
            />
          )}
          {route === "media" && <MediaLab profile={profile} />}
          {route === "hsk" && (
            <Hsk onLesson={openLesson} onFocus={setHskFocus} />
          )}
          {route === "progress" && <Progress key={progressSection} onLesson={openLesson} voiceURI={profile.voiceURI} initialSection={progressSection} />}
          {route === "dictionary" && <Dictionary profile={profile} />}
          {route === "settings" && (
            <Settings profile={profile} onMascot={() => navigate("mascot")} />
          )}
          {route === "review" && (
            <Review profile={profile} onLearn={() => navigate("read")} />
          )}
          </div>}
        </Suspense>
      </main>
      <nav className="tabbar" aria-label="Main navigation">
        {nav
          .filter((n) => n.mobile)
          .map((n) => (
            <button
              key={n.id}
              className={route === n.id ? "active" : ""}
              aria-current={route === n.id ? "page" : undefined}
              onClick={() => navigate(n.id)}
            >
              <span className="tab-zh" lang="zh-CN" aria-hidden>
                {n.zh}
              </span>
              <span>{n.label}</span>
            </button>
          ))}
        <button
          className={!current?.mobile && !["today", "settings", "dictionary"].includes(route) ? "active" : ""}
          aria-expanded={more}
          aria-controls="study-menu"
          aria-haspopup="dialog"
          onClick={openMore}
        >
          <span className="tab-zh" aria-hidden>
            <DotsThree size={22} weight="bold" />
          </span>
          <span>More</span>
        </button>
      </nav>
      <StudyDesk
        open={more}
        onClose={() => setMore(false)}
        returnFocus={moreTrigger.current}
        dueCount={dueCount}
        onNavigate={(id, opts) => {
          if (id === "progress") setProgressSection(opts?.section ?? "Capabilities");
          navigate(id);
        }}
      />
    </div>
  );
}

const goalsList = [
  "Reading",
  "Conversation",
  "Friends & socializing",
  "Films & videos",
  "Travel & everyday life",
  "Work & ideas",
];
const paths: {
  id: LearningPath;
  title: string;
  zh: string;
  body: string;
  sample: string;
}[] = [
  {
    id: "characters",
    title: "Characters first",
    zh: "先认字",
    body: "Start by counting 一 to 十, then easy words. Every character comes with its pinyin and sound, then short texts to read.",
    sample: "一 二 三",
  },
  {
    id: "together",
    title: "Side by side",
    zh: "读和听",
    body: "A few characters and a few phrases every day, so what you read and what you hear grow together.",
    sample: "好 · hǎo",
  },
  {
    id: "sound",
    title: "Sound first",
    zh: "先听说",
    body: "Start with listening, tones and useful phrases. Characters arrive once the sounds are familiar.",
    sample: "nǐ hǎo",
  },
];
function Onboarding({
  base,
  onComplete,
}: {
  base: Profile;
  onComplete: (p: Profile) => Promise<void>;
}) {
  const [stage, setStage] = useState(0),
    [name, setName] = useState(base.name),
    [minutes, setMinutes] = useState(30),
    [goals, setGoals] = useState([
      "Reading",
      ...defaultProfile.goals.slice(0, 2),
    ]),
    [path, setPath] = useState<LearningPath>("characters"),
    [quiet, setQuiet] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function finish() {
    setBusy(true);
    try {
      await onComplete({
        ...base,
        name: name.trim(),
        minutes,
        goals,
        quiet,
        path,
        pinyin: path !== "characters",
        onboarded: true,
      });
    } catch {
      setError(
        "Your preferences could not be saved. Check browser storage and try again.",
      );
      setBusy(false);
    }
  }
  const titles = [
    "Mandarin, read and spoken.",
    "Where would you like to begin?",
    "Make a little room for it.",
  ];
  return (
    <main className="onboarding">
      <header className="onboarding-top">
        <BrandSignature className="brand-onboarding" />
        <ol className="steps" aria-label={`Step ${stage + 1} of 3`}>
          {[0, 1, 2].map((i) => (
            <li key={i} className={i <= stage ? "on" : ""} />
          ))}
        </ol>
      </header>
      <div className="onboarding-body">
        <section className="onboarding-form" key={stage}>
          <p className="eyebrow">Step {stage + 1} of 3</p>
          <h1>{titles[stage]}</h1>
          {stage === 0 && (
            <>
              <p className="lede">
                Characters you can read. Speech you can follow. Replies that
                come without translating in your head.
              </p>
              <label className="field">
                <span>
                  What should we call you?{" "}
                  <span className="muted">Optional</span>
                </span>
                <input
                  value={name}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your first name"
                  autoComplete="given-name"
                />
              </label>
              <fieldset className="chip-picker">
                <legend>What matters most to you?</legend>
                {goalsList.map((g) => (
                  <button
                    type="button"
                    aria-pressed={goals.includes(g)}
                    key={g}
                    onClick={() =>
                      setGoals((v) =>
                        v.includes(g) ? v.filter((x) => x !== g) : [...v, g],
                      )
                    }
                  >
                    {goals.includes(g) && <Check size={14} weight="bold" />}
                    {g}
                  </button>
                ))}
              </fieldset>
              <div className="onboarding-actions">
                <span />
                <button className="button" onClick={() => setStage(1)}>
                  Continue <Arrow />
                </button>
              </div>
            </>
          )}
          {stage === 1 && (
            <>
              <p className="lede">
                You can change this any time. Every path ends up in the same
                place: reading, listening and speaking.
              </p>
              <div
                className="path-picker"
                role="radiogroup"
                aria-label="Learning path"
              >
                {paths.map((p) => (
                  <button
                    key={p.id}
                    role="radio"
                    aria-checked={path === p.id}
                    className={path === p.id ? "on" : ""}
                    onClick={() => setPath(p.id)}
                  >
                    <span
                      className="path-sample"
                      lang={p.id === "sound" ? "zh-Latn-pinyin" : "zh-CN"}
                    >
                      {p.sample}
                    </span>
                    <span className="path-copy">
                      <strong>
                        {p.title} <span lang="zh-CN">{p.zh}</span>
                      </strong>
                      <span>{p.body}</span>
                    </span>
                    <span className="radio" aria-hidden />
                  </button>
                ))}
              </div>
              <div className="onboarding-actions">
                <button className="text-button" onClick={() => setStage(0)}>
                  <ArrowLeft size={17} /> Back
                </button>
                <button className="button" onClick={() => setStage(2)}>
                  Continue <Arrow />
                </button>
              </div>
            </>
          )}
          {stage === 2 && (
            <>
              <fieldset className="duration-picker">
                <legend>Minutes a day</legend>
                {[10, 20, 30, 45, 60].map((n) => (
                  <button
                    key={n}
                    aria-pressed={minutes === n}
                    onClick={() => setMinutes(n)}
                  >
                    {n}
                  </button>
                ))}
              </fieldset>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={quiet}
                  onChange={(e) => setQuiet(e.target.checked)}
                />
                <span>
                  Start in quiet mode
                  <small>
                    Text alternatives to speaking. Change this any time.
                  </small>
                </span>
              </label>
              <p className="privacy-note">
                Progress is saved in this browser. Bundled voices work offline.
                Recordings stay in the current tab.
              </p>
              <div className="onboarding-actions">
                <button className="text-button" onClick={() => setStage(1)}>
                  <ArrowLeft size={17} /> Back
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void finish()}
                >
                  {busy
                    ? "Preparing…"
                    : path === "sound"
                      ? "Hear your first words"
                      : "Meet your first characters"}{" "}
                  <Arrow />
                </button>
              </div>
              {error && (
                <p role="alert" className="inline-error">
                  {error}
                </p>
              )}
            </>
          )}
        </section>
        <aside className="onboarding-specimen">
          <Mascot
            state={
              stage === 0
                ? "welcome"
                : stage === 1
                  ? path === "sound"
                    ? "listen"
                    : "read"
                  : "encourage"
            }
            size={360}
          />
          <p className="mascot-caption">
            {stage === 0
              ? "A little Mandarin, together."
              : stage === 1
                ? "We’ll find your way into the language."
                : "Small steps. Plenty of room to grow."}
          </p>
          <a className="text-button" href="#companion">
            Meet Sayo
          </a>
        </aside>
      </div>
    </main>
  );
}

const zhNum = (n: number) => {
  const d = "〇一二三四五六七八九";
  if (n <= 10) return n === 10 ? "十" : d[n];
  if (n < 20) return "十" + d[n - 10];
  return d[Math.floor(n / 10)] + "十" + (n % 10 ? d[n % 10] : "");
};
function chineseDate(date: Date) {
  return `${zhNum(date.getMonth() + 1)}月${zhNum(date.getDate())}日 星期${"日一二三四五六"[date.getDay()]}`;
}
function greeting(date: Date) {
  const h = date.getHours();
  return h < 5
    ? "Still up"
    : h < 12
      ? "Good morning"
      : h < 18
        ? "Good afternoon"
        : "Good evening";
}

function Today({
  profile,
  onNavigate,
  onLesson,
  onReading,
}: {
  profile: Profile;
  onNavigate: (r: Route) => void;
  onLesson: (id: string, mode?: LessonMode) => void;
  onReading: (id: string) => void;
}) {
  const sessions = useLiveQuery(() => db.sessions.toArray()) ?? [],
    attempts = useLiveQuery(() => db.attempts.toArray()) ?? [],
    memories = useLiveQuery(() => db.memories.toArray()) ?? [];
  const status = useCharacterStatus(),
    known = knownSet(status);
  // The bench waits for the learner's record, so a stale "next" character never flashes while it loads.
  const ready = useLiveQuery(() => db.attempts.count().then(() => db.memories.count()).then(() => true), [], false);
  const path = pathOf(profile);
  const complete = new Set(
    sessions
      .filter(
        (s) =>
          (s.kind === "lesson" || s.kind === "assessment") &&
          !s.lessonId.startsWith("listening:"),
      )
      .map((s) => s.lessonId),
  );
  // The speaking course: the base lessons, then the HSK units in order.
  const course = [...lessons, ...packLessons];
  const nextSpeak = course.find((l) => !complete.has(l.id)) ?? lessons[0];
  const nextRead =
    readingLessons.find((l) => !complete.has(l.id)) ?? readingLessons[0];
  const nextText =
    readings.find(
      (r) => !complete.has(`read:${r.id}`) && coverage(r, known).pct >= 50,
    ) ??
    readings.find((r) => !complete.has(`read:${r.id}`)) ??
    readings[0];
  const due = memories.filter(
    (m) =>
      m.due <= Date.now() &&
      !["conversation", "speaking", "recall", "media"].includes(m.modality),
  ).length;
  const plan = dailyPlan(profile.minutes, attempts, due, path);
  const { level, finished } = levelOf(sessions);
  const { days: streak, studiedToday } = streakOf(sessions, attempts);
  const now = new Date();
  const date = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const readFirst = path !== "sound";
  const featured =
    charByHanzi[
      (
        nextRead.phrases.find((p) => status[p.slice(2)] === "new") ??
        nextRead.phrases[0]
      ).slice(2)
    ];
  const go = (item: PlanItem) => {
    if (item.route === "review") onNavigate("review");
    else if (item.route === "speak") onNavigate("speak");
    else if (item.route === "characters") onLesson(nextRead.id);
    else if (item.route === "reading") onReading(nextText.id);
    else
      onLesson(
        nextSpeak.id,
        item.route === "listening" ? "listening" : "lesson",
      );
  };
  // Characters missed today come back in review: the type case tags them (DESIGN.md, Components).
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const missedToday = new Set(
    attempts
      .filter((a) => a.at >= dayStart && a.correct === false && a.phraseId.startsWith("c:"))
      .map((a) => a.phraseId.slice(2)),
  );
  // After today's study, due reviews lead; Continue stays beside them.
  const reviewFirst = studiedToday && due > 0;
  const recognised = Object.values(status).filter(
    (s) => s === "recognised" || s === "secure",
  ).length;
  const textCover = coverage(nextText, known);
  const syncState = useLiveQuery(() => db.syncState.get("local"));
  const [backupNote, setBackupNote] = useState("");
  const showBackup = backupDue({
    now: Date.now(),
    firstStudyAt: sessions.length
      ? Math.min(...sessions.map((s) => s.completedAt))
      : undefined,
    lastBackupAt: profile.lastBackupAt,
    snoozedAt: profile.backupSnoozedAt,
    lastSyncAt: syncState?.enabled ? syncState.lastSync : undefined,
  });
  async function backupNow() {
    try {
      await downloadBackup();
      await db.profiles.put({ ...profile, lastBackupAt: Date.now() });
      setBackupNote(
        "Backup saved. Keep the file somewhere safe, like a cloud drive.",
      );
    } catch {
      setBackupNote("The backup couldn’t be created. Try again from Settings.");
    }
  }
  return (
    <div className="today press-today" data-ready={ready ? "" : undefined} aria-busy={!ready}>
      {/* v3, The Night Press: the proof sheet, the type case and Sayo at the bench (DESIGN.md, Layout). */}
      <div className="press-bench">
        <section className="proof press-proof lead" aria-labelledby="lead-title">
          <header className="today-head">
            <p className="dateline">
              {date}
              <span lang="zh-CN">{chineseDate(now)}</span>
            </p>
            <h1>
              {greeting(now)}
              {profile.name ? `, ${profile.name}` : ""}.
            </h1>
          </header>
          <div className="lead-actions">
            {reviewFirst && (
              <>
                <button className="button lead-review" onClick={() => onNavigate("review")}>
                  Review · {due} ready <Arrow />
                </button>
                <span className="lead-break" aria-hidden="true" />
              </>
            )}
            <button
              className={reviewFirst ? "button secondary" : "button"}
              onClick={() => {
                // The raised block flies into the lesson's composing stick (v3 motion).
                rememberFlight(document.querySelector(".type-cell.raised .type-block"));
                if (readFirst) onLesson(nextRead.id);
                else onLesson(nextSpeak.id);
              }}
            >
              <span>Continue<span className="lead-cont-title"> · {readFirst ? nextRead.title : nextSpeak.title}</span></span> <Arrow />
            </button>
            <AudioButton
              text={
                readFirst
                  ? featured.say
                  : phraseById[nextSpeak.phrases[0]].audio.text
              }
              voiceURI={profile.voiceURI}
              label={`Hear ${readFirst ? featured.hanzi : phraseById[nextSpeak.phrases[0]].hanzi}`}
            />
          </div>
          <div className="lead-row">
            {readFirst ? (
              <button
                className="lead-glyph"
                onClick={() => onLesson(nextRead.id)}
                aria-label={`Start lesson: ${nextRead.title}`}
              >
                <span lang="zh-CN" className="sr-only">{featured.hanzi}</span>
                <StrokeGlyph char={featured.hanzi} className="lead-strokes" />
                <span className="lead-glyph-gloss">{featured.meaning}</span>
              </button>
            ) : (
              <button
                className="lead-glyph lead-phrase"
                onClick={() => onLesson(nextSpeak.id)}
                aria-label={`Start lesson: ${nextSpeak.title}`}
              >
                <span lang="zh-CN">{phraseById[nextSpeak.phrases[0]].hanzi}</span>
                <Pinyin text={phraseById[nextSpeak.phrases[0]].pinyin} />
              </button>
            )}
            <div className="lead-copy">
              <h2 id="lead-title">
                {readFirst ? nextRead.title : nextSpeak.title}
              </h2>
              <p className="lead-meta">
                {readFirst ? (
                  <><span className="nw">Lesson {readingLessons.indexOf(nextRead) + 1} of {readingLessons.length}</span> · <span className="nw">{exercisesFor(nextRead).length} steps</span></>
                ) : (
                  <>{nextSpeak.unit} · <span className="nw">lesson {course.indexOf(nextSpeak) + 1}</span> · <span className="nw">{exercisesFor(nextSpeak).length} steps</span></>
                )}
              </p>
              {readFirst && (
                <p className="lead-next">
                  Next: <span lang="zh-CN">{featured.hanzi}</span> <Pinyin text={featured.pinyin} /> · {featured.meaning}
                </p>
              )}
              <p className="lead-desc">{readFirst ? nextRead.description : nextSpeak.description}</p>
            </div>
          </div>
        </section>
        {readFirst && (
          <TypeCase
            chars={nextRead.phrases.map((p) => p.slice(2))}
            status={status}
            next={featured.hanzi}
            again={missedToday}
          />
        )}
        {/* Sayo at the bench: her line, her voice, and the pointer lean (K8). */}
        <aside className="sayo-card" aria-label="Sayo, your study mentor">
          <div className="sayo-card-head sr-only">
            <span className="sayo-card-name">
              <span lang="zh-CN">小夜</span> Sayo
            </span>
            <span className="sayo-card-tag" lang="zh-CN">陪你读</span>
          </div>
          <MoSays
            state={due ? "review" : "welcome"}
            say={due ? undefined : studiedToday ? moLines.done : undefined}
            size={190}
            side="top"
            className="is-card"
            follow
          />
        </aside>
      </div>

      <SayoNote
        profile={profile}
        featured={featured}
        lessonId={nextRead.id}
        studiedToday={studiedToday}
        due={due}
        onLesson={(id) => onLesson(id)}
        onReview={() => onNavigate("review")}
      />

      {(showBackup || backupNote) && (
        <aside className="backup-nudge" role="status">
          {backupNote ? (
            <p>{backupNote}</p>
          ) : (
            <>
              <p>
                <strong>Back up your progress.</strong> It lives only in this
                browser until sync is on; clearing site data would erase it.
              </p>
              <div className="backup-actions">
                <button
                  className="button secondary"
                  onClick={() => void backupNow()}
                >
                  <DownloadSimple size={18} /> Export backup
                </button>
                <button
                  className="text-button"
                  onClick={() =>
                    void db.profiles.put({
                      ...profile,
                      backupSnoozedAt: Date.now(),
                    })
                  }
                >
                  Later
                </button>
              </div>
            </>
          )}
        </aside>
      )}

      <div className="today-columns">
        <section className="plan" aria-labelledby="plan-title">
          <div className="section-head">
            <h2 id="plan-title">Today’s session</h2>
            <div
              className="minutes-picker"
              role="radiogroup"
              aria-label="Minutes today"
            >
              {[10, 20, 30, 45, 60].map((n) => (
                <button
                  key={n}
                  role="radio"
                  aria-checked={profile.minutes === n}
                  className="tabular"
                  onClick={() =>
                    void db.profiles.put({ ...profile, minutes: n })
                  }
                >
                  {n}
                </button>
              ))}
              <span aria-hidden>min</span>
            </div>
          </div>
          <p className="plan-reason">{plan.reason}</p>
          <ol>
            {plan.items.map((item, i) => (
              <li key={item.route}>
                <button onClick={() => go(item)}>
                  <span className="plan-index tabular">{i + 1}</span>
                  <span className="plan-text">
                    <strong>{item.label}</strong>
                    <span>{item.detail}</span>
                  </span>
                  <span className="plan-time tabular">{item.minutes} min</span>
                  <span className="plan-go" aria-hidden>
                    <Arrow />
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>

        <section className="today-text" aria-labelledby="text-title">
          <div className="section-head">
            <h2 id="text-title">Something to read</h2>
            <button className="text-button" onClick={() => onNavigate("read")}>
              All readings <ArrowUpRight size={16} />
            </button>
          </div>
          <button
            className="text-teaser"
            onClick={() => onReading(nextText.id)}
          >
            <span className="teaser-title" lang="zh-CN">
              {nextText.titleZh}
            </span>
            <span className="teaser-line" lang="zh-CN">
              {Array.from(nextText.lines[0].zh).map((ch, i) => (
                <span key={i} className={known.has(ch) ? "k" : ""}>
                  {ch}
                </span>
              ))}
            </span>
            <span className="teaser-meta">
              {nextText.title} · you recognise {textCover.known} of{" "}
              {textCover.total} characters
            </span>
          </button>
          <dl className="today-facts">
            <div>
              <dt>Milestone</dt>
              <dd>
                {readFirst
                  ? "First note: read a short message from a friend."
                  : "First contact: greet someone and introduce yourself."}
              </dd>
            </div>
            <div>
              <dt>Level</dt>
              <dd>
                <span className="tabular">{level}</span>
                <span className="muted">
                  {" · "}
                  {finished.size
                    ? `${finished.size} ${finished.size === 1 ? "lesson" : "lessons"} finished`
                    : "finish a lesson to reach 2"}
                </span>
              </dd>
            </div>
            {profile.showStreak !== false && (
              <div>
                <dt>Days in a row</dt>
                <dd>
                  <span className="tabular">{streak}</span>
                  <span className="muted">
                    {studiedToday
                      ? " · today counts"
                      : streak
                        ? " · study today to keep it"
                        : " · start today"}
                  </span>
                </dd>
              </div>
            )}
            <div>
              <dt>Review</dt>
              <dd>
                {due ? (
                  <button
                    className="text-button"
                    onClick={() => onNavigate("review")}
                  >
                    {due} ready now <Arrow />
                  </button>
                ) : (
                  "Nothing due. Memories return when they’re ready."
                )}
              </dd>
            </div>
            <div>
              <dt>Characters</dt>
              <dd>
                <span className="tabular">{recognised}</span> of{" "}
                {characters.length} recognised without help
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}

function Learn({
  onLesson,
  onReading,
  onSpeak,
}: {
  onLesson: (id: string) => void;
  onReading: (id: string) => void;
  onSpeak: (scenarioId: string) => void;
}) {
  const sessions = useLiveQuery(() => db.sessions.toArray()) ?? [],
    done = new Set(sessions.map((s) => s.lessonId));
  const groups = [
    {
      id: "foundation",
      title: "First conversations",
      subtitle: "Hello, your name, yes and no, numbers and friends.",
      match: (u: string) => u === "Sound & survival",
    },
    {
      id: "everyday",
      title: "Everyday moments",
      subtitle: "Cafés, plans, directions, hobbies and your day.",
      match: (u: string) => u !== "Sound & survival",
    },
  ];
  // Units are numbered within their level so HSK 2 starts at unit 1 again.
  const levelOf = new Map<string, string>();
  const units: PathUnit[] = groups.map((g, gi) => ({
    id: g.id,
    number: gi + 1,
    title: g.title,
    subtitle: g.subtitle,
    nodes: lessons
      .filter((l) => g.match(l.unit))
      .map((l) => {
        const sample = phraseById[l.phrases[0]].hanzi;
        return {
          id: l.id,
          face: <GalleyFace text={sample} />,
          title: l.title,
          pinyin: phraseById[l.phrases[0]].pinyin,
          detail: `${l.minutes} min`,
          status: done.has(l.id) ? "done" : "open",
          onOpen: () => onLesson(l.id),
        } satisfies PathNode;
      }),
  }));
  for (const g of groups) levelOf.set(g.id, "foundation");
  // Content-pack units: words, grammar & usage, dialogue, reading, role-play.
  const perLevel = new Map<string, number>();
  for (const u of packUnits) {
    const level = u.hskTarget ? String(u.hskTarget.level) : "foundation";
    levelOf.set(u.id, level);
    perLevel.set(level, (perLevel.get(level) ?? 0) + 1);
    const number = level === "foundation" ? groups.length + perLevel.get(level)! : perLevel.get(level)!;
    const nodes: PathNode[] = u.lessons.map((l) => ({
      id: l.id,
      face:
        l.packPart === "words" ? (
          <GalleyFace text={phraseById[l.phrases[0]]?.hanzi ?? "词"} />
        ) : (
          stoneIcon.check
        ),
      title: l.packPart === "words" ? "New words" : "Grammar & usage",
      pinyin: l.packPart === "words" ? phraseById[l.phrases[0]]?.pinyin : undefined,
      detail: `${l.phrases.length} ${l.packPart === "words" ? "words" : "items"} · ${l.minutes} min`,
      status: done.has(l.id) ? "done" : "open",
      kind: l.packPart === "words" ? "learn" : "check",
      onOpen: () => onLesson(l.id),
    }));
    for (const t of u.texts)
      nodes.push({
        id: `read:${t.id}`,
        face: stoneIcon.read,
        title: t.id.endsWith("-d")
          ? `Dialogue: ${t.title}`
          : `Read: ${t.title}`,
        detail: t.titleZh,
        status: done.has(`read:${t.id}`) ? "done" : "open",
        kind: "read",
        onOpen: () => onReading(t.id),
      });
    if (u.scenario)
      nodes.push({
        id: `conversation:${u.scenario.id}`,
        face: stoneIcon.speak,
        title: `Role-play: ${u.scenario.title}`,
        detail: u.scenario.place,
        status: done.has(`conversation:${u.scenario.id}`) ? "done" : "open",
        kind: "read",
        onOpen: () => onSpeak(u.scenario!.id),
      });
    units.push({
      id: u.id,
      number,
      title: u.title,
      subtitle: u.canDo.join(" · "),
      preview: u.titleZh,
      nodes,
    });
  }
  const firstOpen = units
    .flatMap((u) => u.nodes)
    .find((n) => n.status !== "done");
  if (firstOpen) firstOpen.status = "next";
  const currentUnit =
    units.find((u) => u.nodes.some((n) => n.status === "next")) ?? units[0];
  // One unit on the trail at a time: the whole course is 150 units long.
  const [picked, setPicked] = useState<string | null>(null);
  const [level, setLevel] = useState<string | null>(null);
  const focus = units.find((u) => u.id === picked) ?? currentUnit;
  const levels = ["foundation", "1", "2", "3", "4", "5", "6"].filter((l) =>
    units.some((u) => levelOf.get(u.id) === l),
  );
  const shownLevel = level ?? levelOf.get(focus.id) ?? "foundation";
  const levelName = (l: string) => (l === "foundation" ? "Foundation" : `HSK ${l}`);
  const gridRef = useRef<HTMLUListElement>(null);
  useGSAP(
    () => {
      rise(gridRef.current!.querySelectorAll(".unit-card"), { y: 16, scale: 0.97, stagger: { each: 0.025, grid: "auto", from: "start" }, duration: 0.32 });
    },
    { dependencies: [shownLevel], scope: gridRef, revertOnUpdate: true },
  );
  return (
    <div className="listen-page press-page">
      <div className="page-bench">
        <header className="page-head page-proof">
          <h1>Hear it first. Then say it back.</h1>
          <p className="lede">
            Short lessons that start with sound: say hello, count, order a drink.
            Every new phrase shows its pinyin so you always know how to say it.
          </p>
        </header>
        <aside className="page-sayo">
          <MoSays state="listen" size={190} side="top" className="is-card" follow />
        </aside>
      </div>
      <section className="listen-focus" id="listen-focus" aria-labelledby="listen-focus-title">
        <div className="section-head">
          <h2 id="listen-focus-title">
            {focus.id === currentUnit.id ? "Where you are" : focus.title}
          </h2>
          <p className="muted">
            {levelName(levelOf.get(focus.id) ?? "foundation")} · unit {focus.number}
            {focus.id !== currentUnit.id && (
              <>
                {" · "}
                <button className="text-button" onClick={() => setPicked(null)}>
                  Back to where you are
                </button>
              </>
            )}
          </p>
        </div>
        <PathMap
          label="Listening path"
          units={[focus]}
          renderHear={(node) => {
            const lesson = [...lessons, ...packLessons].find((l) => l.id === node.id);
            const ph = lesson && phraseById[lesson.phrases[0]];
            return ph ? <HearFirst hanzi={ph.hanzi} pinyin={ph.pinyin} meaning={ph.meaning} audio={ph.audio.text} /> : null;
          }}
        />
      </section>
      <section className="listen-units" aria-labelledby="listen-units-title">
        <div className="section-head">
          <h2 id="listen-units-title">Every unit</h2>
          <p className="muted">
            {units.length} units from your first 你好 to HSK 6. Pick one to open it above.
          </p>
        </div>
        <div className="level-strip" role="group" aria-label="Course level">
          {levels.map((l) => (
            <button
              key={l}
              aria-pressed={shownLevel === l}
              onClick={() => setLevel(l)}
            >
              {levelName(l)}
            </button>
          ))}
        </div>
        <ul className="unit-grid" aria-label={`${levelName(shownLevel)} units`} ref={gridRef}>
          {units
            .filter((u) => levelOf.get(u.id) === shownLevel)
            .map((u) => {
              const done = u.nodes.filter((n) => n.status === "done").length;
              const state = [
                u.id === focus.id ? "is-focus" : "",
                done === u.nodes.length ? "is-done" : done ? "is-started" : "",
              ].join(" ");
              return (
                <li key={u.id}>
                  <button
                    className={`unit-card ${state}`}
                    aria-pressed={u.id === focus.id}
                    style={{ "--p": done / u.nodes.length } as CSSProperties}
                    onClick={() => {
                      setPicked(u.id);
                      document.getElementById("listen-focus")?.scrollIntoView({
                        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                        block: "start",
                      });
                    }}
                  >
                    <span className="unit-card-top">
                      <span className="unit-card-number">Unit {u.number}</span>
                      <span className="unit-card-count tabular">
                        {done}/{u.nodes.length}
                      </span>
                    </span>
                    <strong>{u.title}</strong>
                    {u.preview && (
                      <span className="unit-card-zh" lang="zh-CN">
                        {u.preview}
                      </span>
                    )}
                    <span className="unit-card-meter" aria-hidden />
                  </button>
                </li>
              );
            })}
        </ul>
      </section>
      <Journey place="Your place is the lesson raised above." />
    </div>
  );
}

function Progress({
  onLesson,
  voiceURI,
  initialSection = "Capabilities",
}: {
  onLesson: (id: string, mode: "assessment") => void;
  voiceURI?: string;
  initialSection?: string;
}) {
  const attempts = useLiveQuery(() => db.attempts.toArray()) ?? [],
    sessions = useLiveQuery(() => db.sessions.toArray()) ?? [],
    mistakes = useLiveQuery(() => db.mistakes.toArray()) ?? [];
  const status = useCharacterStatus();
  const [section, setSection] = useState(initialSection);
  const dimensions: [Modality, string, string][] = [
    ["reading", "Reading", "Characters and words understood without pinyin"],
    ["listening", "Listening", "Meaning recognised from audio alone"],
    ["typing", "Typing & structure", "Phrases assembled or typed"],
    [
      "conversation",
      "Conversation rehearsal",
      "Limited scripted patterns, typed responses",
    ],
    ["media", "Media listening", "Gist and detail in the original scene"],
    ["speaking", "Speaking", "Words and phrases practised aloud"],
  ];
  const counts = { new: 0, met: 0, recognised: 0, secure: 0 };
  for (const s of Object.values(status)) counts[s]++;
  // Show the ten most recently practised characters, then fill vacant slots in lesson order.
  const recent = new Map<string, number>();
  for (const { phraseId, at } of attempts) {
    if (!phraseId.startsWith("c:")) continue;
    const c = phraseId.slice(2);
    recent.set(c, Math.max(at, recent.get(c) ?? 0));
  }
  const sorts = Object.keys(status)
    .filter((c) => status[c] !== "new")
    .sort((a, b) => (recent.get(b) ?? 0) - (recent.get(a) ?? 0))
    .slice(0, 10);
  for (const lesson of readingLessons) {
    if (sorts.length === 10) break;
    for (const id of lesson.phrases) {
      const c = id.slice(2);
      if (id.startsWith("c:") && status[c] === "new" && !sorts.includes(c)) sorts.push(c);
      if (sorts.length === 10) break;
    }
  }
  return (
    <div className="progress-page">
      <header className="page-head">
        <h1>Your progress.</h1>
        <p className="lede">
          See what you can do without help.
        </p>
      </header>
      <div className="room-paper">
      <div className="tabs" role="tablist" aria-label="Progress sections">
        {["Capabilities", "Seals", "Mistakes", "HSK alignment"].map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={section === s}
            onClick={() => setSection(s)}
          >
            {s}
          </button>
        ))}
      </div>
      {section === "Capabilities" ? (
        <>
          <p className="progress-summary">
            {sessions.length || attempts.length
              ? `${sessions.length} completed study sessions · ${attempts.length} saved attempts`
              : "Your first characters will fill in as you meet them."}
          </p>
          <section className="impressions" aria-label="Character recognition">
            <div className="impression-stick" lang="zh-CN">
              {sorts.map((c) => (
                <span className={`type-block s-${status[c]}`} key={c}>
                  <StrokeGlyph char={c} />
                  <span className="sr-only">{c}, {STATUS_WORD[status[c]]}</span>
                </span>
              ))}
            </div>
            <dl className="impression-key">
              {(["secure", "recognised", "met", "new"] as const).map((k) => (
                <div key={k} className={`s-${k}`}>
                  <dt>{STATUS_WORD[k]}</dt>
                  <dd className="tabular">{counts[k]}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="assessment-invite">
            <div>
              <h2>First contact: a listening checkpoint</h2>
              <p>
                Listen for familiar expressions without a transcript.
              </p>
            </div>
            <button
              className="button"
              onClick={() => onLesson("first", "assessment")}
            >
              Try the checkpoint <Arrow />
            </button>
          </section>
          <dl className="skill-ledger" aria-label="Skill evidence">
            {dimensions.map(([id, name, description]) => {
              const e = skillEvidence(attempts, id);
              return (
                <div key={id} className="capability-row">
                  <dt>
                    {name}
                    <span className="skill-note">{description}</span>
                  </dt>
                  {/* Ten wells per skill, inked one by one as unaided answers come in. */}
                  <dd className="skill-run" aria-hidden="true">
                    {Array.from({ length: 10 }, (_, i) => (
                      <i key={i} className={i < Math.min(10, id === "speaking" ? attempts.filter((a) => a.modality === id).length : e.correct) ? "is-inked" : ""} />
                    ))}
                  </dd>
                  <dd className="skill-evidence">
                    {id === "speaking" ? (
                      <strong className="tabular">
                        {attempts.filter((a) => a.modality === id).length} attempts
                      </strong>
                    ) : e.count ? (
                      <>
                        <strong className="tabular">{e.correct} / {e.count}</strong>{" "}
                        unaided answers correct
                      </>
                    ) : "Not measured yet"}
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : section === "Seals" ? (
        <SealBook status={status} voiceURI={voiceURI} />
      ) : section === "Mistakes" ? (
        <>
          <p className="muted">
            A place to notice, not a list to be perfect at.
          </p>
          {mistakes.length ? (
            <ul className="mistake-list">
              {mistakes
                .sort((a, b) => b.at - a.at)
                .map((m) => (
                  <li className="mistake-row" key={m.id}>
                    <span className="mistake-zh" lang="zh-CN">
                      {phraseById[m.phraseId]?.hanzi}
                    </span>
                    <div>
                      <strong>
                        {m.modality} · missed {m.count}{" "}
                        {m.count === 1 ? "time" : "times"}
                      </strong>
                      <p>
                        You chose “{m.answer}”. Expected “{m.expected}”.
                      </p>
                    </div>
                    <AudioButton
                      text={phraseById[m.phraseId]?.audio.text ?? ""}
                    />
                  </li>
                ))}
            </ul>
          ) : (
            <div className="empty-state">
              <h2>Nothing here yet.</h2>
              <p>
                When an exercise reveals a gap, it is saved here and used in
                review.
              </p>
            </div>
          )}
        </>
      ) : (
        <div className="standards-page">
          <h2>Communication first. Standards alongside.</h2>
          <p>
            Compare the course with the official standards below.
          </p>
          {standards.map((s) => (
            <article key={s.id}>
              <h3>{s.name}</h3>
              <p>{s.note}</p>
              <a href={s.source} target="_blank" rel="noreferrer">
                Official source <ArrowUpRight size={16} />
              </a>
            </article>
          ))}
          <ol className="hsk-levels">
            {Array.from({ length: 9 }, (_, i) => (
              <li key={i}>
                <span className="tabular">{i + 1}</span>
                <strong>
                  {i < 3 ? "Elementary" : i < 6 ? "Intermediate" : "Advanced"}
                </strong>
                <small>Mapping pending</small>
              </li>
            ))}
          </ol>
        </div>
      )}
      </div>
    </div>
  );
}

const PAGE = 60;
function Dictionary({ profile }: { profile: Profile }) {
  const speech = useSpeech();
  const [query, setQuery] = useState(""),
    [selected, setSelected] = useState<string | null>(null),
    [limit, setLimit] = useState(PAGE);
  const q = searchNormalize(query);
  const items = [
    ...characters,
    ...phrases.filter((p) => p.topic !== "sounds" || !charByHanzi[p.hanzi]),
  ];
  const matches = items.filter((p) =>
    searchNormalize([p.hanzi, p.pinyin, p.meaning].join(" ")).includes(q),
  );
  // The course holds thousands of entries; page the list instead of painting them all.
  const filtered = matches.slice(0, limit);
  const more = matches.length - filtered.length;
  const pick = selected ? phraseById[selected] : null,
    pickChar = pick ? charByHanzi[pick.hanzi] : null;
  return (
    <div className="dictionary-page">
      <header className="page-head">
        <h1>Every word in your course.</h1>
      </header>
      <div className="room-paper">
      <label className="search">
        <MagnifyingGlass size={22} />
        <span className="sr-only">Search the course</span>
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
          placeholder="Try 你好, ni hao, or hello…"
        />
        {query && (
          <button
            className="icon-button"
            aria-label="Clear search"
            onClick={() => setQuery("")}
          >
            <X size={18} />
          </button>
        )}
      </label>
      {speech.error && (
        <p className="inline-error" role="alert">
          {speech.error}
        </p>
      )}
      <div className={`dictionary-layout ${pick ? "has-detail" : ""}`}>
        <ul className="word-list">
          {filtered.map((p) => (
            <li key={p.id}>
              <button
                className={selected === p.id ? "selected" : ""}
                onClick={() => {
                  setSelected(p.id);
                  speech.speak(
                    p.audio.text ?? charByHanzi[p.hanzi]?.say ?? p.hanzi,
                  );
                }}
              >
                {/* Each entry is a galley line: the word in metal type, its pinyin and meaning beside it. */}
                <span className="wl-zh">
                  <GalleyFace text={p.hanzi} />
                  <span className="sr-only" lang="zh-CN">{p.hanzi}</span>
                </span>
                <span className="wl-text">
                  <Pinyin text={p.pinyin} />
                  <span className="wl-en">{p.meaning}</span>
                </span>
              </button>
            </li>
          ))}
          {!filtered.length && (
            <li className="empty-state">
              <h2>No match in this course.</h2>
              <p>Try a shorter phrase or its English meaning.</p>
            </li>
          )}
          {more > 0 && (
            <li className="word-list-more">
              <p className="small muted" role="status">
                Showing {filtered.length} of {matches.length}. Type to narrow the list.
              </p>
              <button className="button secondary" onClick={() => setLimit((n) => n + PAGE)}>
                Show {Math.min(more, PAGE)} more
              </button>
            </li>
          )}
        </ul>
        {!pick && (
          <aside className="word-detail is-empty" aria-hidden="true">
            <p>Pick any line to see it written, hear it and read how it is used.</p>
          </aside>
        )}
        {pick && (
          <aside className="word-detail">
            <button className="text-button" onClick={() => setSelected(null)}>
              <X size={16} /> Close
            </button>
            {pickChar ? (
              <>
                <HanziStage char={pickChar.hanzi} size={180} />
                <CharacterAnatomy entry={pickChar} profile={profile} />
              </>
            ) : (
              <>
                <PhraseText phrase={pick} />
                <AudioButton
                  text={pick.audio.text || pick.hanzi}
                  voiceURI={profile.voiceURI}
                  label="Hear it"
                />
                <h3>In real life</h3>
                <p>{pick.usage}</p>
                <dl className="detail-facts">
                  <dt>Register</dt>
                  <dd>{pick.register}</dd>
                  <dt>Traditional</dt>
                  <dd lang="zh-Hant">{pick.traditional}</dd>
                  <dt>Characters</dt>
                  <dd lang="zh-CN" className="detail-chars">
                    {Array.from(pick.hanzi).map((c, i) =>
                      charByHanzi[c] ? (
                        <button
                          key={i}
                          className="text-button"
                          onClick={() => {
                            setSelected(`c:${c}`);
                            speech.speak(characterSpeech(c));
                          }}
                        >
                          {c}
                        </button>
                      ) : (
                        <span key={i}>{c}</span>
                      ),
                    )}
                  </dd>
                </dl>
              </>
            )}
          </aside>
        )}
      </div>
      </div>
    </div>
  );
}

function OrderHeading({ mark, id, children }: { mark: string; id: string; children: string }) {
  return (
    <h2 id={id} tabIndex={-1} className="order-heading">
      <span className="type-block"><StrokeGlyph char={mark} /></span>
      {children}
    </h2>
  );
}

function Settings({
  profile,
  onMascot,
}: {
  profile: Profile;
  onMascot: () => void;
}) {
  const [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [voices, setVoices] = useState(mandarinVoices()),
    [reset, setReset] = useState(false),
    [restoreFile, setRestoreFile] = useState<File | null>(null);
  // Reflect a press immediately while the live query catches up with the write.
  const [preferences, setPreferences] = useState(profile);
  useEffect(() => setPreferences(profile), [profile]);
  useEffect(() => {
    const load = () => setVoices(mandarinVoices());
    globalThis.speechSynthesis?.addEventListener("voiceschanged", load);
    return () =>
      globalThis.speechSynthesis?.removeEventListener("voiceschanged", load);
  }, []);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 2600);
    return () => clearTimeout(t);
  }, [message]);
  async function update(p: Partial<Profile>) {
    setPreferences((current) => ({ ...current, ...p }));
    try {
      await db.profiles.update(profile.id, p);
      setMessage("Saved.");
      setError("");
    } catch {
      setPreferences(profile);
      setError("Preferences could not be saved. Please try again.");
    }
  }
  async function backup() {
    try {
      await downloadBackup();
      await db.profiles.put({ ...profile, lastBackupAt: Date.now() });
      setMessage("Your backup is ready. Keep it somewhere safe.");
    } catch {
      setError("The backup could not be created. Please try again.");
    }
  }
  async function restore() {
    if (!restoreFile) return;
    try {
      if (restoreFile.size > 20000000)
        throw new Error("Choose a backup smaller than 20 MB.");
      await importRecord(JSON.parse(await restoreFile.text()));
      setMessage(
        "Backup restored. Matching records were updated; other records were kept.",
      );
      setRestoreFile(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="settings-page">
      <header className="page-head">
        <h1>Settings.</h1>
        <p className="lede">How Kiyo looks, sounds and keeps your record.</p>
      </header>
      <div className="room-paper">
      <nav className="order-index" aria-label="Settings sections">
        {(["Learning", "Sound", "Account", "Data"] as const).map((label) => (
          <button
            key={label}
            className="text-button"
            onClick={() => {
              const heading = document.getElementById(`order-${label.toLowerCase()}`);
              heading?.focus({ preventScroll: true });
              heading?.scrollIntoView({ block: "start", behavior: "instant" });
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="settings-layout">
        <section>
          <OrderHeading mark="学" id="order-learning">Learning</OrderHeading>
          <fieldset className="segmented">
            <legend>Where to begin each day</legend>
            <div className="path-slugs">
              {paths.map((p) => (
                <button
                  key={p.id}
                  aria-pressed={pathOf(profile) === p.id}
                  onClick={() => void update({ path: p.id })}
                >
                  {p.title}
                </button>
              ))}
            </div>
          </fieldset>
          {/* Daily time as type slugs, the same picker language as onboarding (design review 3). */}
          <fieldset className="segmented daily-time">
            <legend>Daily time, in minutes</legend>
            <div className="path-slugs">
              {[10, 20, 30, 45, 60].map((n) => (
                <button key={n} aria-pressed={profile.minutes === n} aria-label={`${n} minutes`} onClick={() => void update({ minutes: n })}>
                  {n}<span className="slug-unit"> min</span>
                </button>
              ))}
            </div>
          </fieldset>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.mascotEnabled !== false}
              onChange={(e) => void update({ mascotEnabled: e.target.checked })}
            />
            <span>
              Show Sayo
              <small>A companion for learning, practice, and feedback.</small>
            </span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.mascotMotion !== false}
              onChange={(e) => void update({ mascotMotion: e.target.checked })}
            />
            <span>
              Animate Sayo
              <small>
                Your device’s reduced-motion setting always takes priority.
              </small>
            </span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.showStreak !== false}
              onChange={(e) => void update({ showStreak: e.target.checked })}
            />
            <span>
              Show days in a row
              <small>
                A gentle count of study days. It never blocks or punishes
                anything.
              </small>
            </span>
          </label>
          <button className="text-button" onClick={onMascot}>
            Meet Sayo · her moods and phrases <Arrow />
          </button>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.pinyin}
              onChange={(e) => void update({ pinyin: e.target.checked })}
            />
            <span>
              Show pinyin in phrase lessons
              <small>Recognition checks always begin without pinyin.</small>
            </span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.toneColors !== false}
              onChange={(e) => void update({ toneColors: e.target.checked })}
            />
            <span>
              Colour pinyin by tone
              <small>
                <Pinyin text="mā má mǎ mà ma" /> · a visual cue for each tone.
              </small>
            </span>
          </label>
          <ReminderSettings profile={profile} />
          <OrderHeading mark="声" id="order-sound">Sound</OrderHeading>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.sfx !== false}
              onChange={(e) => {
                void update({ sfx: e.target.checked });
                if (e.target.checked) {
                  setSfxEnabled(!profile.quiet);
                  sfx.correct();
                }
              }}
            />
            <span>
              Sound effects
              <small>
                A soft pop when you pick an answer, a chime when it's right, a
                low note when it isn't, and a light buzz on Android phones.
              </small>
              {profile.quiet && <em className="quiet-note">Paused while quiet mode is on.</em>}
            </span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.readChoices !== false}
              onChange={(e) => void update({ readChoices: e.target.checked })}
            />
            <span>
              Sayo reads the answer you pick
              <small>
                Tap a Chinese answer and hear it in her voice. Never in listening
                checks or exams.
              </small>
              {profile.quiet && <em className="quiet-note">Paused while quiet mode is on.</em>}
            </span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={preferences.quiet}
              onChange={(e) => void update({ quiet: e.target.checked })}
            />
            <span>
              Quiet mode
              <small>
                Mute automatic Sayo comments and use text alternatives.
                Tap-to-hear still works.
              </small>
            </span>
          </label>
          <label className="field">
            Sayo’s voice
            <select
              value={sayoVoiceURI(profile.voiceURI)}
              onChange={(e) => void update({ voiceURI: e.target.value })}
            >
              <option value="local:clear">Clear · precise and calm</option>
              <option value="local:cool">Cool · low and unhurried</option>
              <option value="local:playful">Playful · a little smile</option>
              {voices.map((v) => (
                <option value={v.voiceURI} key={v.voiceURI}>
                  {v.name}
                  {v.localService ? " · on device" : " · online service"}
                </option>
              ))}
            </select>
          </label>
          <AudioButton
            text="你好，很高兴认识你。"
            voiceURI={profile.voiceURI}
            label="Preview voice"
          />
          <p className="small">
            One Sayo voice, three reading styles. Her reactions choose their own
            mood. Device voices are a fallback; online device voices may send
            text to your operating system’s speech service.
          </p>
        </section>
        <section>
          <OrderHeading mark="人" id="order-account">Account</OrderHeading>
          <AccountPanel onChange={update} />
          <SyncPanel />
          <OrderHeading mark="存" id="order-data">Your data</OrderHeading>
          <p>
            Keep an exported backup before you clear this browser's data.
          </p>
          <button className="button secondary" onClick={() => void backup()}>
            <DownloadSimple size={18} /> Export learning record
          </button>
          <div className="backup-field">
            <label htmlFor="restore-record">Restore a backup</label>
            <label className="backup-picker" htmlFor="restore-record">
              Choose a backup file
              <input
                id="restore-record"
                aria-label="Restore a backup"
                type="file"
                accept="application/json,.json"
                onChange={(e) => {
                  setRestoreFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                  setError("");
                }}
              />
            </label>
          </div>
          {restoreFile && (
            <div className="confirm-box">
              <p>
                Restore <strong>{restoreFile.name}</strong>? Matching records
                will be replaced by this backup. Other records stay.
              </p>
              <button
                className="button secondary"
                onClick={() => void restore()}
              >
                Restore this backup
              </button>
            </div>
          )}
          <OfflinePanel />
          <h3>Voice privacy</h3>
          <p>
            No recording leaves the tab. Recordings are temporary and not
            included in backups.
          </p>
          <p className="small about-note">
            Stroke data from{" "}
            <a href="https://github.com/skishore/makemeahanzi" target="_blank" rel="noreferrer">Make Me a Hanzi</a>{" "}
            (Arphic Public License).
          </p>
        </section>
        <section className="order-reset">
          <h3>Start again</h3>
          {reset ? (
            <div className="confirm-box danger">
              <p>
                This removes all learning records and preferences from this
                browser. It also signs you out. Cloud data is not deleted.
                Export first if you want to keep a local copy.
              </p>
              <button
                className="button danger"
                onClick={async () => {
                  try {
                    await detachSync();
                    await signOut();
                    await db.transaction("rw", db.tables, async () => {
                      for (const table of db.tables) await table.clear();
                    });
                  } catch {
                    setError(
                      "The reset could not be completed. Please try again.",
                    );
                  }
                }}
              >
                Delete my local learning data
              </button>
              <button className="text-button" onClick={() => setReset(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button className="text-button is-danger" onClick={() => setReset(true)}>
              <ArrowCounterClockwise size={17} /> Reset learning data
            </button>
          )}
        </section>
      </div>
      <p
        className={`toast ${message ? "show" : ""}`}
        role="status"
        aria-live="polite"
      >
        {message}
      </p>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      </div>
    </div>
  );
}

function AccountPanel({
  onChange,
}: {
  onChange: (p: Partial<Profile>) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const a = useSyncStatus().account;
  if (a)
    return (
      <div className="account-card">
        <span className="account-avatar" aria-hidden>
          {(a.name || a.email || "?").charAt(0).toUpperCase()}
        </span>
        <span className="account-body">
          <strong>{a.name || a.email}</strong>
          <span className="small">
            Signed in with{" "}
            {a.provider === "email"
              ? "email"
              : a.provider === "google"
                ? "Google"
                : "Apple"}
            {a.name && a.email ? ` · ${a.email}` : ""}
          </span>
        </span>
        <button
          className="text-button"
          onClick={async () => {
            try {
              await detachSync();
              await signOut();
              await onChange({ account: null, entry: "guest" });
            } catch {
              setError("Sign-out didn’t finish. Try again.");
            }
          }}
        >
          Sign out
        </button>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  return (
    <div className="account-card is-guest">
      <span className="account-body">
        <strong>Studying without an account</strong>
        <span className="small">
          {authConfigured
            ? "Sign in with Google to keep a copy of your progress in the cloud."
            : "Accounts aren’t switched on yet. Everything is saved in this browser."}
        </span>
      </span>
      {authConfigured && (
        <span className="account-actions">
          <button
            className="button secondary"
            disabled={!oauthConfigured("google")}
            onClick={() =>
              void signInWith("google").catch((e) =>
                setError((e as Error).message),
              )
            }
          >
            Sign in with Google
          </button>
          {oauthConfigured("apple") && (
            <button
              className="button secondary"
              onClick={() =>
                void signInWith("apple").catch((e) =>
                  setError((e as Error).message),
                )
              }
            >
              Sign in with Apple
            </button>
          )}
        </span>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
