"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PracticeHeader } from "@/components/practice-ui";
import {
  CHRONO_NOTE_MAX,
  CHRONO_TASK_MAX,
  chronoDayStats,
  chronoJournalLine,
  chronoSummaryCopy,
  commitDay,
  createChronoDay,
  formatChronoDate,
  hourRange,
  isDateKey,
  loadChronoSettings,
  localDateKey,
  materializeDay,
  saveChronoSettings,
  shiftWindow,
  slotHasContent,
  slotRoles,
  withWindow,
  type ChronoSettings,
} from "@/lib/chrono";
import { countLabel } from "@/lib/plural";
import { uid } from "@/lib/storage";
import type { ChronoPractice, ChronoSlot } from "@/lib/types";

type Mode = "day" | "history";

function draftFor(
  date: string,
  entries: ChronoPractice[],
  cache: Map<string, ChronoPractice>,
  settings: ChronoSettings,
): ChronoPractice {
  const cached = cache.get(date);
  if (cached) return materializeDay(cached);
  const found = entries.find((entry) => entry.date === date);
  if (found) return materializeDay(found);
  return createChronoDay(date, settings.startHour, settings.endHour, uid("chrono"));
}

export function ChronoPractice({
  entries,
  focusDate,
  onSave,
}: {
  entries: ChronoPractice[];
  focusDate: string | null;
  onSave: (day: ChronoPractice) => void;
}) {
  const today = localDateKey();
  const initialDate =
    focusDate && isDateKey(focusDate) ? focusDate : today;
  const [settings, setSettings] = useState<ChronoSettings>(() => loadChronoSettings());
  const [activeDate, setActiveDate] = useState(initialDate);
  const [mode, setMode] = useState<Mode>("day");
  const [draft, setDraft] = useState<ChronoPractice>(() =>
    draftFor(initialDate, entries, new Map(), loadChronoSettings()),
  );
  const [taskDrafts, setTaskDrafts] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(() => new Date());

  const dayRef = useRef(draft);
  dayRef.current = draft;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const cacheRef = useRef(new Map<string, ChronoPractice>());
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const timerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const scrolledRef = useRef("");

  const flash = (text: string) => {
    setNotice(text);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    if (!text) return;
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 2500);
  };

  const persist = (day: ChronoPractice) => {
    const committed = commitDay(day);
    if (committed) cacheRef.current.set(day.date, committed);
    else cacheRef.current.delete(day.date);
    onSaveRef.current(day);
    flash(committed ? "Сохранено" : "");
  };

  const flush = () => {
    if (timerRef.current == null) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = null;
    persist(dayRef.current);
  };

  const schedule = (day: ChronoPractice) => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      persist(day);
    }, 400);
  };

  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearInterval(tick);
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        onSaveRef.current(dayRef.current);
      }
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const replaceDraft = (next: ChronoPractice, save: "now" | "soon" | "none") => {
    dayRef.current = next;
    setDraft(next);
    if (save === "now") {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      persist(next);
    } else if (save === "soon") {
      schedule(next);
    }
  };

  const updateSlot = (
    hour: number,
    patch: (slot: ChronoSlot) => ChronoSlot,
    save: "now" | "soon",
  ) => {
    const prev = dayRef.current;
    const slots = prev.slots.map((slot) => (slot.hour === hour ? patch(slot) : slot));
    replaceDraft({ ...prev, slots }, save);
  };

  const showDate = (date: string) => {
    flush();
    const next = draftFor(date, entriesRef.current, cacheRef.current, settings);
    dayRef.current = next;
    setDraft(next);
    setActiveDate(date);
    setMode("day");
    setTaskDrafts({});
  };

  const changeWindow = (edge: "start" | "end", delta: number) => {
    const next = shiftWindow(settings.startHour, settings.endHour, edge, delta);
    if (!next) return;
    saveChronoSettings(next);
    setSettings(next);
    if (activeDate !== localDateKey()) return;
    const rebuilt = withWindow(dayRef.current, next.startHour, next.endHour);
    replaceDraft(rebuilt, "now");
  };

  const addTask = (hour: number) => {
    const value = (taskDrafts[hour] || "").trim();
    if (!value) return;
    const slot = dayRef.current.slots.find((item) => item.hour === hour);
    if (!slot) return;
    if (slot.tasks.some((task) => task.trim() === value)) {
      setTaskDrafts((prev) => ({ ...prev, [hour]: "" }));
      return;
    }
    if (slot.tasks.length >= 8) return;
    updateSlot(hour, (current) => ({ ...current, tasks: [...current.tasks, value] }), "now");
    setTaskDrafts((prev) => ({ ...prev, [hour]: "" }));
  };

  const isToday = activeDate === today;
  const roles = isToday
    ? slotRoles(now, draft.startHour, draft.endHour)
    : { current: null, justFinished: null };
  const focusHour = roles.justFinished ?? roles.current;
  const stats = chronoDayStats(draft);
  const summary = chronoSummaryCopy(draft);

  useEffect(() => {
    if (mode !== "day" || focusHour == null) return;
    const key = `${activeDate}:${focusHour}`;
    if (scrolledRef.current === key) return;
    scrolledRef.current = key;
    document
      .querySelector(`[data-testid="chrono-slot-${focusHour}"]`)
      ?.scrollIntoView({ block: "center" });
  }, [mode, activeDate, focusHour]);

  const pastDays = [...entries]
    .filter((entry) => entry.date !== today && isDateKey(entry.date))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const startShift = {
    dec: shiftWindow(settings.startHour, settings.endHour, "start", -1) == null,
    inc: shiftWindow(settings.startHour, settings.endHour, "start", 1) == null,
  };
  const endShift = {
    dec: shiftWindow(settings.startHour, settings.endHour, "end", -1) == null,
    inc: shiftWindow(settings.startHour, settings.endHour, "end", 1) == null,
  };

  return (
    <section className="practice-sheet" data-testid="chrono-screen">
      <PracticeHeader
        practiceKey="chrono"
        intro="Хронометраж: не отчёт, а способ заметить, куда уходит день. Достаточно одной фразы на час."
      />

      <div className="flex gap-2">
        <button
          type="button"
          data-testid="chrono-today"
          className={
            mode === "day" && isToday
              ? "inline-flex h-10 flex-1 items-center justify-center rounded-xl bg-[color-mix(in_oklab,var(--primary)_16%,var(--surface-strong))] text-[0.95rem] font-medium text-[var(--ink)]"
              : "inline-flex h-10 flex-1 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[0.95rem] text-[var(--ink-soft)]"
          }
          onClick={() => showDate(today)}
        >
          Сегодня
        </button>
        <button
          type="button"
          data-testid="chrono-history-open"
          className={
            mode === "history"
              ? "inline-flex h-10 flex-1 items-center justify-center rounded-xl bg-[color-mix(in_oklab,var(--primary)_16%,var(--surface-strong))] text-[0.95rem] font-medium text-[var(--ink)]"
              : "inline-flex h-10 flex-1 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[0.95rem] text-[var(--ink-soft)]"
          }
          onClick={() => {
            flush();
            setMode("history");
          }}
        >
          Прошлые дни
        </button>
      </div>

      {notice ? (
        <p
          className="text-[0.88rem] text-[var(--accent-ink)]"
          data-testid="chrono-saved"
          aria-live="polite"
        >
          {notice}
        </p>
      ) : null}

      {mode === "history" ? (
        <div className="space-y-2" data-testid="chrono-history">
          {pastDays.length === 0 ? (
            <p
              className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] px-3.5 py-4 text-[0.98rem] leading-relaxed text-[var(--ink-muted)]"
              data-testid="chrono-history-empty"
            >
              Других дней пока нет. Сегодняшняя запись останется здесь завтра.
            </p>
          ) : (
            <ul className="space-y-2">
              {pastDays.map((day) => (
                <li key={day.date}>
                  <button
                    type="button"
                    data-testid={`chrono-history-${day.date}`}
                    className="w-full rounded-2xl border border-[var(--line)] bg-[var(--surface-strong)] px-3.5 py-3 text-left"
                    onClick={() => showDate(day.date)}
                  >
                    <span className="block text-[1rem] font-medium text-[var(--ink)]">
                      {formatChronoDate(day.date, today)}
                    </span>
                    <span className="mt-1 block text-[0.9rem] leading-snug text-[var(--ink-muted)]">
                      {chronoJournalLine(day)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-display text-[1.15rem] text-[var(--ink)]">
              {formatChronoDate(activeDate, today)}
            </h3>
            <p className="text-[0.88rem] tabular-nums text-[var(--ink-muted)]" data-testid="chrono-progress">
              {stats.filled} из {stats.total}
            </p>
          </div>

          {!isToday ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[0.9rem] text-[var(--ink-muted)]">
                Окно того дня: {draft.startHour}:00–{draft.endHour}:00. Можно поправить запись.
              </p>
              <button
                type="button"
                data-testid="chrono-back-today"
                className="shrink-0 text-[0.9rem] text-[var(--accent-ink)] underline-offset-2 hover:underline"
                onClick={() => showDate(today)}
              >
                К сегодня
              </button>
            </div>
          ) : (
            <details
              className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-3"
              data-testid="chrono-settings"
            >
              <summary className="cursor-pointer text-[0.98rem] font-medium text-[var(--ink)]">
                Часы дня · {settings.startHour}:00–{settings.endHour}:00
              </summary>
              <p className="mt-2 text-[0.9rem] leading-relaxed text-[var(--ink-muted)]">
                По умолчанию с 9:00 до 18:00. Окно от 1 до 16 часов. Уже записанное не пропадает, если час окажется снаружи.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <WindowEdge
                  label="С"
                  value={`${settings.startHour}:00`}
                  testId="chrono-start"
                  decDisabled={startShift.dec}
                  incDisabled={startShift.inc}
                  onDec={() => changeWindow("start", -1)}
                  onInc={() => changeWindow("start", 1)}
                />
                <WindowEdge
                  label="До"
                  value={`${settings.endHour}:00`}
                  testId="chrono-end"
                  decDisabled={endShift.dec}
                  incDisabled={endShift.inc}
                  onDec={() => changeWindow("end", -1)}
                  onInc={() => changeWindow("end", 1)}
                />
              </div>
              <p className="mt-3 text-[0.88rem] leading-relaxed text-[var(--ink-muted)]">
                Напоминание в конце часа включается в боте командой /chrono. Там своё окно, по умолчанию 9:00–18:00, Москва.
              </p>
            </details>
          )}

          <ul className="space-y-3">
            {draft.slots.map((slot) => {
              const outside = slot.hour < draft.startHour || slot.hour >= draft.endHour;
              const role = outside
                ? "idle"
                : roles.justFinished === slot.hour
                  ? "just"
                  : roles.current === slot.hour
                    ? "now"
                    : "idle";
              const empty = !slotHasContent(slot);
              return (
                <li
                  key={slot.hour}
                  data-testid={`chrono-slot-${slot.hour}`}
                  data-role={role}
                  data-empty={empty ? "true" : "false"}
                  data-outside={outside ? "true" : "false"}
                  className={
                    role === "just"
                      ? "rounded-2xl border border-[color-mix(in_oklab,var(--primary)_48%,var(--line))] bg-[color-mix(in_oklab,var(--primary)_8%,var(--surface-strong))] px-3.5 py-3"
                      : role === "now"
                        ? "rounded-2xl border border-[color-mix(in_oklab,var(--primary)_32%,var(--line))] bg-[var(--surface-strong)] px-3.5 py-3"
                        : empty
                          ? "rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] px-3.5 py-3"
                          : "rounded-2xl border border-[var(--line)] bg-[var(--surface-strong)] px-3.5 py-3"
                  }
                >
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h3 className="text-[1.05rem] font-semibold tabular-nums text-[var(--ink)]">
                      {hourRange(slot.hour)}
                    </h3>
                    <span className="text-[0.82rem] text-[var(--accent-ink)]">
                      {role === "just"
                        ? "Только что"
                        : role === "now"
                          ? "Сейчас"
                          : outside
                            ? "вне выбранных часов"
                            : empty
                              ? "пусто"
                              : ""}
                    </span>
                  </div>
                  <label
                    className="mb-1 block text-[0.88rem] text-[var(--ink-muted)]"
                    htmlFor={`chrono-note-${slot.hour}`}
                  >
                    Чем занимался
                  </label>
                  <Textarea
                    id={`chrono-note-${slot.hour}`}
                    data-testid={`chrono-note-${slot.hour}`}
                    rows={2}
                    maxLength={CHRONO_NOTE_MAX}
                    value={slot.note}
                    placeholder="одной фразой"
                    className="min-h-[4.25rem]"
                    onChange={(event) =>
                      updateSlot(
                        slot.hour,
                        (current) => ({ ...current, note: event.target.value }),
                        "soon",
                      )
                    }
                  />
                  <p className="mb-1.5 mt-3 text-[0.88rem] text-[var(--ink-muted)]">
                    Что получилось завершить
                  </p>
                  {slot.tasks.length > 0 && (
                    <ul className="mb-2 space-y-1.5">
                      {slot.tasks.map((task, index) => (
                        <li
                          key={`${slot.hour}-${index}-${task}`}
                          className="flex items-center gap-2"
                          data-testid={`chrono-task-${slot.hour}-${index}`}
                        >
                          <span className="min-w-0 flex-1 text-[0.95rem] leading-snug text-[var(--ink)]">
                            {task}
                          </span>
                          <button
                            type="button"
                            data-testid={`chrono-task-remove-${slot.hour}-${index}`}
                            className="inline-flex h-9 shrink-0 items-center rounded-lg px-2 text-[0.85rem] text-[var(--ink-muted)]"
                            onClick={() =>
                              updateSlot(
                                slot.hour,
                                (current) => ({
                                  ...current,
                                  tasks: current.tasks.filter((_, i) => i !== index),
                                }),
                                "now",
                              )
                            }
                          >
                            убрать
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form
                    className="flex items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      addTask(slot.hour);
                    }}
                  >
                    <Input
                      data-testid={`chrono-task-input-${slot.hour}`}
                      value={taskDrafts[slot.hour] ?? ""}
                      maxLength={CHRONO_TASK_MAX}
                      placeholder="короткое дело"
                      aria-label={`Завершённое дело, ${hourRange(slot.hour)}`}
                      className="h-11"
                      onChange={(event) =>
                        setTaskDrafts((prev) => ({
                          ...prev,
                          [slot.hour]: event.target.value,
                        }))
                      }
                    />
                    <button
                      type="submit"
                      data-testid={`chrono-task-add-${slot.hour}`}
                      className="inline-flex h-11 shrink-0 items-center rounded-xl border border-[var(--line)] bg-[var(--surface-strong)] px-3 text-[0.92rem] font-medium text-[var(--ink)] disabled:opacity-40"
                      disabled={!(taskDrafts[slot.hour] || "").trim() || slot.tasks.length >= 8}
                    >
                      Добавить
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>

          <section
            className="rounded-2xl border border-[color-mix(in_oklab,var(--primary)_18%,transparent)] bg-[color-mix(in_oklab,var(--primary)_7%,var(--surface))] px-3.5 py-3.5"
            data-testid="chrono-summary"
          >
            <h3 className="font-display text-base text-[var(--ink)]">Итог дня</h3>
            <p className="mt-1.5 text-[0.98rem] leading-relaxed text-[var(--ink-soft)]">
              {summary.lead}
            </p>
            {summary.emptyLine ? (
              <p className="mt-1 text-[0.92rem] leading-relaxed text-[var(--ink-muted)]">
                {summary.emptyLine}
              </p>
            ) : null}
            {stats.tasks.length > 0 ? (
              <div className="mt-3" data-testid="chrono-summary-tasks">
                <p className="text-[0.88rem] text-[var(--ink-muted)]">
                  {countLabel(stats.tasks.length, "завершённое дело", "завершённых дела", "завершённых дел")}
                </p>
                <ul className="mt-1.5 space-y-1">
                  {stats.tasks.map((task) => (
                    <li key={task} className="text-[0.98rem] leading-snug text-[var(--ink)]">
                      {task}
                    </li>
                  ))}
                </ul>
              </div>
            ) : stats.filled > 0 ? (
              <p className="mt-2 text-[0.92rem] leading-relaxed text-[var(--ink-muted)]">
                Завершённых дел в записях пока нет. Час мог уйти на процесс — это тоже заметка.
              </p>
            ) : null}
          </section>
        </div>
      )}
    </section>
  );
}

function WindowEdge({
  label,
  value,
  testId,
  decDisabled,
  incDisabled,
  onDec,
  onInc,
}: {
  label: string;
  value: string;
  testId: string;
  decDisabled: boolean;
  incDisabled: boolean;
  onDec: () => void;
  onInc: () => void;
}) {
  return (
    <div className="rounded-xl bg-[var(--field)] px-2 py-2">
      <p className="px-1 text-[0.78rem] text-[var(--ink-muted)]">{label}</p>
      <div className="mt-1 flex items-center justify-between gap-1">
        <button
          type="button"
          data-testid={`${testId}-dec`}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-lg text-[var(--ink)] disabled:opacity-30"
          aria-label={`${label}: на час раньше`}
          disabled={decDisabled}
          onClick={onDec}
        >
          –
        </button>
        <span className="tabular-nums text-[1rem] font-medium text-[var(--ink)]" data-testid={`${testId}-value`}>
          {value}
        </span>
        <button
          type="button"
          data-testid={`${testId}-inc`}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-lg text-[var(--ink)] disabled:opacity-30"
          aria-label={`${label}: на час позже`}
          disabled={incDisabled}
          onClick={onInc}
        >
          +
        </button>
      </div>
    </div>
  );
}
