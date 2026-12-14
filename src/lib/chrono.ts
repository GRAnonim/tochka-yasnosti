import { countLabel } from "./plural";
import type { ChronoPractice, ChronoSlot } from "./types";

/** Same window limits as scripts/chrono-reminders.mjs */
export const CHRONO_DEFAULT_START = 9;
export const CHRONO_DEFAULT_END = 18;
export const CHRONO_MAX_SPAN = 16;
export const CHRONO_NOTE_MAX = 400;
export const CHRONO_TASK_MAX = 80;
export const CHRONO_TASKS_MAX = 8;

const SETTINGS_KEY = "tochka-chrono-settings-v1";

export type ChronoSettings = {
  startHour: number;
  endHour: number;
};

export function asWindow(start: unknown, end: unknown): ChronoSettings | null {
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start < 0 || start > 22 || end < 1 || end > 24) return null;
  if (end <= start || end - start > CHRONO_MAX_SPAN) return null;
  return { startHour: start, endHour: end };
}

export function defaultChronoSettings(): ChronoSettings {
  return { startHour: CHRONO_DEFAULT_START, endHour: CHRONO_DEFAULT_END };
}

/** Move one edge by one hour, or return null if the window would be invalid. */
export function shiftWindow(
  start: number,
  end: number,
  edge: "start" | "end",
  delta: number,
): ChronoSettings | null {
  const next = asWindow(
    edge === "start" ? start + delta : start,
    edge === "end" ? end + delta : end,
  );
  return next;
}

export function loadChronoSettings(): ChronoSettings {
  const fallback = defaultChronoSettings();
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ChronoSettings>;
    return asWindow(parsed.startHour, parsed.endHour) ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveChronoSettings(settings: ChronoSettings): void {
  if (typeof window === "undefined") return;
  if (!asWindow(settings.startHour, settings.endHour)) return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore quota */
  }
}

export function localDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function hourRange(hour: number): string {
  return `${hour}–${hour + 1}`;
}

export function formatChronoDate(
  dateKey: string,
  todayKey = localDateKey(),
): string {
  if (!isDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, (m ?? 1) - 1, d ?? 1);
  const dayMonth = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
  }).format(dt);
  if (dateKey === todayKey) return `Сегодня, ${dayMonth}`;
  const weekday = new Intl.DateTimeFormat("ru-RU", {
    weekday: "short",
  }).format(dt);
  return `${dayMonth}, ${weekday}`;
}

export function slotHasContent(slot: ChronoSlot): boolean {
  return (
    slot.note.trim().length > 0 || slot.tasks.some((t) => t.trim().length > 0)
  );
}

function emptySlot(hour: number): ChronoSlot {
  return { hour, note: "", tasks: [] };
}

function tidyTasks(tasks: string[]): string[] {
  const out: string[] = [];
  for (const task of tasks) {
    const value = task.trim().slice(0, CHRONO_TASK_MAX);
    if (!value || out.includes(value)) continue;
    out.push(value);
    if (out.length >= CHRONO_TASKS_MAX) break;
  }
  return out;
}

/**
 * Rebuild slots for a window. Notes for the same hour are kept.
 * Filled hours that fall outside the window stay, so a narrower day
 * does not throw away what was already written.
 */
export function withWindow(
  day: ChronoPractice,
  startHour: number,
  endHour: number,
): ChronoPractice {
  const byHour = new Map(day.slots.map((slot) => [slot.hour, slot]));
  const slots: ChronoSlot[] = [];
  for (let hour = startHour; hour < endHour; hour += 1) {
    const prev = byHour.get(hour);
    slots.push(
      prev
        ? { hour, note: prev.note, tasks: [...prev.tasks] }
        : emptySlot(hour),
    );
    byHour.delete(hour);
  }
  for (const leftover of byHour.values()) {
    if (slotHasContent(leftover)) {
      slots.push({
        hour: leftover.hour,
        note: leftover.note,
        tasks: [...leftover.tasks],
      });
    }
  }
  slots.sort((a, b) => a.hour - b.hour);
  return {
    ...day,
    startHour,
    endHour,
    slots,
    updatedAt: new Date().toISOString(),
  };
}

export function createChronoDay(
  date: string,
  startHour: number,
  endHour: number,
  id: string,
  now = new Date(),
): ChronoPractice {
  const iso = now.toISOString();
  const blank: ChronoPractice = {
    id,
    kind: "chrono",
    date,
    startHour,
    endHour,
    slots: [],
    createdAt: iso,
    updatedAt: iso,
  };
  return withWindow(blank, startHour, endHour);
}

/** Fill missing hours and drop junk if an older save is incomplete. */
export function materializeDay(raw: ChronoPractice): ChronoPractice {
  const window = asWindow(raw?.startHour, raw?.endHour) ?? defaultChronoSettings();
  const startHour = window.startHour;
  const endHour = window.endHour;
  const slots: ChronoSlot[] = Array.isArray(raw?.slots)
    ? raw.slots.flatMap((slot) => {
        if (!slot || typeof slot.hour !== "number" || !Number.isInteger(slot.hour)) {
          return [];
        }
        return [
          {
            hour: slot.hour,
            note: typeof slot.note === "string" ? slot.note : "",
            tasks: Array.isArray(slot.tasks)
              ? slot.tasks.filter((task): task is string => typeof task === "string")
              : [],
          },
        ];
      })
    : [];
  const iso = new Date().toISOString();
  const base: ChronoPractice = {
    id: typeof raw?.id === "string" && raw.id ? raw.id : "chrono",
    kind: "chrono",
    date: typeof raw?.date === "string" && isDateKey(raw.date) ? raw.date : localDateKey(),
    startHour,
    endHour,
    slots,
    createdAt: typeof raw?.createdAt === "string" ? raw.createdAt : iso,
    updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : iso,
  };
  return withWindow(base, startHour, endHour);
}

/** Persistable day, or null when every slot is empty (drop it from the journal). */
export function commitDay(day: ChronoPractice): ChronoPractice | null {
  const tidied = withWindow(
    {
      ...day,
      slots: day.slots.map((slot) => ({
        hour: slot.hour,
        note: slot.note.trim().slice(0, CHRONO_NOTE_MAX),
        tasks: tidyTasks(slot.tasks),
      })),
    },
    day.startHour,
    day.endHour,
  );
  if (!tidied.slots.some(slotHasContent)) return null;
  return { ...tidied, updatedAt: new Date().toISOString() };
}

export type ChronoDayStats = {
  total: number;
  filled: number;
  emptyHours: number[];
  tasks: string[];
};

export function chronoDayStats(day: ChronoPractice): ChronoDayStats {
  const window = asWindow(day.startHour, day.endHour) ?? defaultChronoSettings();
  const start = window.startHour;
  const end = window.endHour;
  const emptyHours: number[] = [];
  let filled = 0;
  for (let hour = start; hour < end; hour += 1) {
    const slot = day.slots.find((item) => item.hour === hour);
    if (slot && slotHasContent(slot)) filled += 1;
    else emptyHours.push(hour);
  }
  const tasks: string[] = [];
  for (const slot of [...day.slots].sort((a, b) => a.hour - b.hour)) {
    for (const task of slot.tasks) {
      const value = task.trim();
      if (value && !tasks.includes(value)) tasks.push(value);
    }
  }
  return { total: end - start, filled, emptyHours, tasks };
}

export function chronoSummaryCopy(day: ChronoPractice): {
  lead: string;
  emptyLine: string | null;
} {
  const { total, filled, emptyHours } = chronoDayStats(day);
  let lead: string;
  if (total === 0 || filled === 0) {
    lead =
      "Пока ни один час не отмечен. Можно начать с того, который только что прошёл.";
  } else if (filled === total) {
    lead =
      total === 1
        ? "Единственный час окна отмечен. День уже виден целиком."
        : `Все ${countLabel(total, "час", "часа", "часов")} отмечены. День уже виден целиком.`;
  } else {
    lead = `Отмечено ${filled} из ${countLabel(total, "час", "часа", "часов")}.`;
  }
  let emptyLine: string | null = null;
  if (filled > 0 && emptyHours.length > 0 && emptyHours.length <= 4) {
    emptyLine = `Пока пусто: ${emptyHours.map(hourRange).join(", ")}.`;
  } else if (filled > 0 && emptyHours.length > 4) {
    emptyLine = `Пустых часов: ${emptyHours.length}. Их можно дописать позже, если вспомнится.`;
  }
  return { lead, emptyLine };
}

export function chronoJournalLine(day: ChronoPractice): string {
  const { filled, total, tasks } = chronoDayStats(day);
  const head = `заполнено ${filled} из ${total}`;
  if (tasks.length === 0) return head;
  const shown = tasks.slice(0, 3).join(", ");
  const more = tasks.length > 3 ? ` +${tasks.length - 3}` : "";
  return `${head} · ${shown}${more}`;
}

/** Which hour to emphasize. The one that just ended stays primary for 15 minutes. */
export function slotRoles(
  now: Date,
  startHour: number,
  endHour: number,
): { current: number | null; justFinished: number | null } {
  const hour = now.getHours();
  const minute = now.getMinutes();
  const inside = (value: number) => value >= startHour && value < endHour;
  return {
    current: inside(hour) ? hour : null,
    justFinished: minute < 15 && inside(hour - 1) ? hour - 1 : null,
  };
}
