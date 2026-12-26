import { useEffect, useState } from "react";

/**
 * kiyo.gbaonvo.com sits behind Cloudflare Access. The service worker keeps opening the
 * app from its cache after that sign-in expires, but every network request (Sayo's
 * recordings not saved yet, sync, reminders) is then redirected to the sign-in page and
 * fails, so audio would quietly fall back to the device voice. This notices that case.
 */
let expired = false;
const listeners = new Set<(value: boolean) => void>();
let checking: Promise<boolean> | null = null;

/** True when the network answered with the sign-in redirect (never true offline). */
export function checkSignIn(): Promise<boolean> {
  if (typeof fetch === "undefined" || !navigator.onLine) return Promise.resolve(expired);
  checking ??= fetch("/api/push/key", { redirect: "manual", cache: "no-store", credentials: "same-origin" })
    .then((res) => res.type === "opaqueredirect" || res.status === 401 || res.status === 403)
    .catch(() => false)
    .then((value) => {
      checking = null;
      if (value !== expired) {
        expired = value;
        listeners.forEach((l) => l(value));
      }
      return value;
    });
  return checking;
}

/** Goes through the sign-in page, then back to Today (the Worker answers /api/signin). */
export const signInAgain = () => location.assign("/api/signin");

export function useSignInExpired() {
  const [value, setValue] = useState(expired);
  useEffect(() => {
    listeners.add(setValue);
    const check = () => {
      if (document.visibilityState === "visible") void checkSignIn();
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      listeners.delete(setValue);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, []);
  return value;
}

/**
 * The app's update check goes through the network too. When the sign-in has expired, the
 * check for a new service worker is redirected to the sign-in page and fails, so the app
 * would keep its old copy with no word. This tells that case apart from being offline.
 */
export async function updateOrSignIn(
  update: () => Promise<unknown>,
  check: () => Promise<boolean> = checkSignIn,
): Promise<"ok" | "signin" | "failed"> {
  try {
    await update();
    return "ok";
  } catch {
    return (await check().catch(() => false)) ? "signin" : "failed";
  }
}

let updateBlocked = false;
const blockedListeners = new Set<(value: boolean) => void>();
/** Set when an update couldn't be fetched because the sign-in expired. */
export function setUpdateBlocked(value: boolean) {
  if (value === updateBlocked) return;
  updateBlocked = value;
  blockedListeners.forEach((l) => l(value));
}
export function useUpdateBlocked() {
  const [value, setValue] = useState(updateBlocked);
  useEffect(() => {
    blockedListeners.add(setValue);
    return () => {
      blockedListeners.delete(setValue);
    };
  }, []);
  return value;
}
