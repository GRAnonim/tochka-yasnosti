/**
 * Hourly time-log reminders. Plain JS, no npm packages.
 * Window limits match src/lib/chrono.ts (default 9–18, max 16 hours).
 * Reminders fire at the end of each hour in that window, Europe/Moscow:
 * 10:00 asks about 9–10, …, 18:00 asks about 17–18.
 */

export const DEFAULT_START = 9;
export const DEFAULT_END = 18;
export const MAX_SPAN = 16;
export const GRACE_MINUTES = 10;

export function normalizeWindow(start, end) {
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start < 0 || start > 22 || end < 1 || end > 24) return null;
  if (end <= start || end - start > MAX_SPAN) return null;
  return { startHour: start, endHour: end };
}

export function parseChronoCommand(text) {
  const rest = String(text || "")
    .trim()
    .replace(/^\/chrono(?:@\w+)?/i, "")
    .trim();
  if (!rest) return { type: "status" };
  const low = rest.toLowerCase();
  if (low === "on" || low === "вкл") return { type: "on" };
  if (low === "off" || low === "выкл") return { type: "off" };
  const match = rest.match(/^(\d{1,2})\s+(\d{1,2})$/);
  if (!match) return { type: "invalid" };
  const window = normalizeWindow(Number(match[1]), Number(match[2]));
  if (!window) return { type: "invalid" };
  return { type: "window", ...window };
}

export function moscowParts(date) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const bag = { year: "", month: "", day: "", hour: "", minute: "" };
  for (const part of fmt.formatToParts(date)) {
    if (part.type in bag) bag[part.type] = part.value;
  }
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return {
    date: `${bag.year}-${bag.month}-${bag.day}`,
    hour,
    minute: Number(bag.minute),
  };
}

function dateDaysBefore(date, days) {
  return moscowParts(new Date(date.getTime() - days * 24 * 60 * 60 * 1000)).date;
}

export function reminderText(slotStart, slotEnd) {
  return [
    `Прошёл час. Что ты делал с ${slotStart} до ${slotEnd}?`,
    "",
    "Одной фразы достаточно.",
  ].join("\n");
}

/**
 * The reminder that should go out now, or null.
 * `sent` is a map of marks already delivered.
 * A window ending at 24 is asked at 00:00 Moscow of the next day (slot 23–24).
 */
export function dueReminder(sub, now = new Date()) {
  if (!sub?.enabled) return null;
  const window = normalizeWindow(Number(sub.startHour), Number(sub.endHour)) || {
    startHour: DEFAULT_START,
    endHour: DEFAULT_END,
  };
  const parts = moscowParts(now);
  if (parts.minute >= GRACE_MINUTES) return null;

  let slotEnd = parts.hour;
  let slotStart = slotEnd - 1;
  let markDate = parts.date;
  if (parts.hour === 0) {
    if (window.endHour !== 24) return null;
    slotStart = 23;
    slotEnd = 24;
    markDate = dateDaysBefore(now, 1);
  }
  if (slotEnd < window.startHour + 1 || slotEnd > window.endHour) return null;
  if (slotStart < window.startHour) return null;

  const mark = `${markDate}-${String(slotEnd).padStart(2, "0")}`;
  if (sub.sent && sub.sent[mark]) return null;
  return {
    mark,
    slotStart,
    slotEnd,
    text: reminderText(slotStart, slotEnd),
  };
}
