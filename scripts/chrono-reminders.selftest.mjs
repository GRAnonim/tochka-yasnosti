import {
  dueReminder,
  normalizeWindow,
  parseChronoCommand,
  reminderText,
} from "./chrono-reminders.mjs";
import { markChronoSent, upsertChronoSub } from "./bot-stats.mjs";

const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

if (!normalizeWindow(9, 18)) fail("default window");
if (normalizeWindow(18, 9)) fail("reversed window");
if (normalizeWindow(0, 20)) fail("span over 16");
if (!normalizeWindow(8, 24)) fail("16h window ending at 24");

const status = parseChronoCommand("/chrono");
if (status.type !== "status") fail("status");
const on = parseChronoCommand("/chrono@TochkaBot on");
if (on.type !== "on") fail("on");
const off = parseChronoCommand("/chrono выкл");
if (off.type !== "off") fail("off");
const win = parseChronoCommand("/chrono 8 20");
if (win.type !== "window" || win.startHour !== 8 || win.endHour !== 20) fail("window");
if (parseChronoCommand("/chrono 20 8").type !== "invalid") fail("bad window");

// 2026-12-14 10:03 Moscow = 07:03 UTC. Asks about 9–10.
const at1003 = new Date("2026-12-14T07:03:00Z");
const sub = { enabled: true, startHour: 9, endHour: 18, sent: {}, chatId: 1 };
const due = dueReminder(sub, at1003);
if (!due || due.slotStart !== 9 || due.slotEnd !== 10) fail(`10:03 due ${JSON.stringify(due)}`);
if (!due.text.startsWith("Прошёл час. Что ты делал с 9 до 10?")) fail(due.text);
if (dueReminder({ ...sub, enabled: false }, at1003)) fail("disabled");
if (dueReminder({ ...sub, sent: { [due.mark]: "x" } }, at1003)) fail("already sent");

// 10:12 Moscow is past the 10-minute grace.
if (dueReminder(sub, new Date("2026-12-14T07:12:00Z"))) fail("past grace");
// 09:03 Moscow would be the 8–9 slot, before the window.
if (dueReminder(sub, new Date("2026-12-14T06:03:00Z"))) fail("before window");
// 18:05 Moscow asks about 17–18.
const end = dueReminder(sub, new Date("2026-12-14T15:05:00Z"));
if (!end || end.slotStart !== 17 || end.slotEnd !== 18) fail("18:05");
// 19:02 Moscow is after an 18:00 end.
if (dueReminder(sub, new Date("2026-12-14T16:02:00Z"))) fail("after window");

// 21:02 UTC = 00:02 Moscow the next calendar day. Asks about 23–24 of the previous day.
const midnightDue = dueReminder(
  { enabled: true, startHour: 8, endHour: 24, sent: {}, chatId: 1 },
  new Date("2026-12-14T21:02:00Z"),
);
if (!midnightDue || midnightDue.slotStart !== 23 || midnightDue.slotEnd !== 24) {
  fail(`midnight ${JSON.stringify(midnightDue)}`);
}
if (!midnightDue.mark.startsWith("2026-12-14-")) fail(`midnight mark ${midnightDue.mark}`);
if (dueReminder(sub, new Date("2026-12-14T21:02:00Z"))) fail("midnight outside default");

if (!reminderText(14, 15).includes("с 14 до 15")) fail("copy");

const store = { chronoReminders: {} };
upsertChronoSub(store, 7, 7, { enabled: true, startHour: 9, endHour: 18 });
const first = dueReminder(store.chronoReminders["7"], at1003);
if (!first) fail("store sub due");
markChronoSent(store, 7, first.mark);
if (dueReminder(store.chronoReminders["7"], at1003)) fail("marked sent");

console.log("chrono-reminders.selftest ok");
