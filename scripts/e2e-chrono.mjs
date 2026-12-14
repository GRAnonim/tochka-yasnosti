import { chromium } from "playwright";
import { mkdirSync } from "fs";

const base = process.env.APP_URL || "http://127.0.0.1:3000";
const out = "/opt/cursor/artifacts";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  recordVideo: { dir: out, size: { width: 390, height: 844 } },
});
const page = await context.newPage();

function localDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function assertCount(locator, count, label) {
  const actual = await locator.count();
  if (actual !== count) throw new Error(`${label}: count ${actual} !== ${count}`);
}

async function assertText(locator, text, label) {
  const actual = await locator.innerText({ timeout: 5000 });
  if (!actual.includes(text)) throw new Error(`${label}: "${actual}" does not include "${text}"`);
}

async function assertValue(locator, value, label) {
  const actual = await locator.inputValue({ timeout: 5000 });
  if (actual !== value) throw new Error(`${label}: "${actual}" !== "${value}"`);
}

async function assertAttr(locator, name, value, label) {
  const actual = await locator.getAttribute(name);
  if (actual !== value) throw new Error(`${label}: ${name}="${actual}" !== "${value}"`);
}

async function openDiary() {
  await page.getByTestId("home-group-toggle-day").click();
  await page.getByTestId("home-practice-chrono").click();
  await page.getByTestId("chrono-screen").waitFor();
}

await page.goto(base, { waitUntil: "networkidle" });
await page.getByTestId("skip-onboarding").click();
await page.getByTestId("home-screen").waitFor();
await openDiary();

for (let hour = 9; hour <= 17; hour += 1) {
  await assertCount(page.getByTestId(`chrono-slot-${hour}`), 1, `slot ${hour}`);
}
await assertCount(page.getByTestId("chrono-slot-8"), 0, "slot 8");
await assertCount(page.getByTestId("chrono-slot-18"), 0, "slot 18");

const now = new Date();
const hour = now.getHours();
const minute = now.getMinutes();
if (hour >= 9 && hour < 18) {
  await assertAttr(page.getByTestId(`chrono-slot-${hour}`), "data-role", "now", "current hour");
}
if (minute < 15 && hour - 1 >= 9 && hour - 1 < 18) {
  await assertAttr(page.getByTestId(`chrono-slot-${hour - 1}`), "data-role", "just", "just finished");
}
const idle = page.locator('[data-role="idle"][data-empty="true"]').first();
if (await idle.count()) await assertText(idle, "пусто", "empty hour");

await page.getByTestId("chrono-note-9").fill("рано");
await page.getByTestId("chrono-note-10").fill("писал письмо");
await page.getByTestId("chrono-task-input-10").fill("отчёт");
await page.getByTestId("chrono-task-add-10").click();
await assertText(page.getByTestId("chrono-task-10-0"), "отчёт", "task");
await assertText(page.getByTestId("chrono-saved"), "Сохранено", "saved");
await assertText(page.getByTestId("chrono-summary"), "Отмечено 2 из", "summary");
await assertText(page.getByTestId("chrono-summary-tasks"), "отчёт", "summary tasks");
await assertAttr(page.getByTestId("chrono-slot-11"), "data-empty", "true", "empty slot");
await page.screenshot({ path: `${out}/chrono-today.png`, fullPage: true });

await page.getByTestId("chrono-settings").locator("summary").click();
await assertText(page.getByTestId("chrono-start-value"), "9:00", "start");
await page.getByTestId("chrono-start-inc").click();
await assertText(page.getByTestId("chrono-start-value"), "10:00", "start shifted");
await assertAttr(page.getByTestId("chrono-slot-9"), "data-outside", "true", "outside");
await assertValue(page.getByTestId("chrono-note-9"), "рано", "kept note");
await assertValue(page.getByTestId("chrono-note-10"), "писал письмо", "note");

await page.reload({ waitUntil: "networkidle" });
await page.getByTestId("home-screen").waitFor();
await openDiary();
await assertValue(page.getByTestId("chrono-note-10"), "писал письмо", "note after reload");
await assertText(page.getByTestId("chrono-task-10-0"), "отчёт", "task after reload");
await page.getByTestId("chrono-settings").locator("summary").click();
await assertText(page.getByTestId("chrono-start-value"), "10:00", "window after reload");
await assertValue(page.getByTestId("chrono-note-9"), "рано", "outside note after reload");

await page.getByTestId("chrono-history-open").click();
await assertCount(page.getByTestId("chrono-history-empty"), 1, "empty history");

const yesterday = await page.evaluate(() => {
  const key = "tochka-yasnosti:v1";
  const state = JSON.parse(localStorage.getItem(key) || "{}");
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const date = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  const slots = [];
  for (let h = 9; h < 18; h += 1) {
    slots.push({
      hour: h,
      note: h === 11 ? "вчерашний созвон" : "",
      tasks: h === 11 ? ["письмо"] : [],
    });
  }
  state.practices = [
    {
      id: "chrono_yesterday",
      kind: "chrono",
      date,
      startHour: 9,
      endHour: 18,
      slots,
      createdAt: y.toISOString(),
      updatedAt: y.toISOString(),
    },
    ...(state.practices || []),
  ];
  localStorage.setItem(key, JSON.stringify(state));
  return date;
});

await page.reload({ waitUntil: "networkidle" });
await page.getByTestId("home-screen").waitFor();
await openDiary();
await page.getByTestId("chrono-history-open").click();
await page.getByTestId(`chrono-history-${yesterday}`).click();
await assertValue(page.getByTestId("chrono-note-11"), "вчерашний созвон", "yesterday");
await assertAttr(page.getByTestId("chrono-slot-17"), "data-role", "idle", "past hour is not live");
await assertText(page.getByTestId("chrono-summary-tasks"), "письмо", "yesterday task");
await page.getByTestId("chrono-note-11").fill("вчерашний созвон и заметка");
await page.getByTestId("chrono-saved").waitFor({ timeout: 3000 });
await assertText(page.getByTestId("chrono-saved"), "Сохранено", "yesterday saved");
await page.screenshot({ path: `${out}/chrono-history.png`, fullPage: true });
await page.reload({ waitUntil: "networkidle" });
await page.getByTestId("home-screen").waitFor();
await openDiary();
await page.getByTestId("chrono-history-open").click();
await page.getByTestId(`chrono-history-${yesterday}`).click();
await assertValue(page.getByTestId("chrono-note-11"), "вчерашний созвон и заметка", "edited yesterday");

await page.getByTestId("nav-back").click();
await page.getByTestId("home-screen").waitFor();
await page.getByTestId("open-practice-log").click();
await page.getByTestId("practice-log-view").waitFor();
await assertText(page.getByText("Дневник времени").first(), "Дневник времени", "journal title");
const journal = page.locator('[data-testid^="open-chrono-"]').first();
await journal.click();
await page.getByTestId("chrono-screen").waitFor();

await page.getByTestId("nav-back").click();
await page.getByTestId("open-stats").click();
await page.getByTestId("stats-screen").waitFor();
await assertText(page.getByText("Дневник времени").first(), "Дневник времени", "stats label");
await page.screenshot({ path: `${out}/chrono-stats.png`, fullPage: true });

const deep = await browser.newContext({ viewport: { width: 390, height: 844 } });
const deepPage = await deep.newPage();
await deepPage.addInitScript(() => {
  localStorage.setItem(
    "tochka-yasnosti:v1",
    JSON.stringify({
      version: 2,
      onboardingDone: true,
      goals: [{ id: "g", text: "сон" }],
      specialist: null,
      situations: [],
      practices: [],
    }),
  );
});
await deepPage.goto(`${base}/?practice=chrono`, { waitUntil: "networkidle" });
await deepPage.getByTestId("chrono-screen").waitFor();
await deepPage.screenshot({ path: `${out}/chrono-deeplink.png`, fullPage: true });
await deep.close();

const intro = await browser.newContext({ viewport: { width: 390, height: 844 } });
const introPage = await intro.newPage();
await introPage.goto(`${base}/?practice=chrono`, { waitUntil: "networkidle" });
await introPage.getByTestId("skip-onboarding").click();
await introPage.getByTestId("chrono-screen").waitFor();
await intro.close();

console.log("E2E_CHRONO_OK", { yesterday, hour, minute, today: localDateKey(now) });
await context.close();
await browser.close();
