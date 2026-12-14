import type { Screen } from "./types";

/**
 * Open a practice from a direct link.
 * Telegram puts the value in start_param (t.me/…?startapp=chrono).
 * A plain browser can use ?practice=chrono or #chrono.
 */
const START_TO_SCREEN: Record<string, Screen> = {
  chrono: "chrono",
  mood: "mood",
  gratitude: "gratitude",
  emotions: "emotions",
  questions: "questions",
  abc: "abc",
  wheel: "wheel",
  breath: "breath",
  "ideal-day": "ideal-day",
  "five-whys": "five-whys",
};

function pushKey(keys: string[], value: string | null | undefined) {
  const key = (value || "").trim().toLowerCase();
  if (key) keys.push(key);
}

export function readPracticeStart(): Screen | null {
  if (typeof window === "undefined") return null;
  const keys: string[] = [];
  pushKey(keys, window.Telegram?.WebApp?.initDataUnsafe?.start_param);
  try {
    const params = new URLSearchParams(window.location.search);
    pushKey(keys, params.get("practice"));
    pushKey(keys, params.get("startapp"));
    pushKey(keys, window.location.hash.replace(/^#/, ""));
  } catch {
    /* ignore malformed URL */
  }
  for (const key of keys) {
    const screen = START_TO_SCREEN[key];
    if (screen) return screen;
  }
  return null;
}
