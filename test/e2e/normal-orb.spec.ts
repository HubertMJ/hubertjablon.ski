import { expect, test, type Page } from "@playwright/test";

// The hero's shell in the normal look (the mode off; src/terminal/orb.ts, mounted by landing.ts into
// the hero's card): beside the words on a desktop, under them on a tablet, not on a phone; never past
// the viewport's edge; its words readable in both themes; the same motion as in ASCII mode (30
// frames a second on screen, none off screen or paused, one still frame under reduced motion); no
// canvas, no WebGL; and it gives way to the mode's own shell when the mode comes on, and back.

const frames = (page: Page) => page.evaluate(() => performance.getEntriesByName("orb").length);
const desktopOnly = () => test.skip(test.info().project.name !== "desktop", "the desktop profile");

async function open(page: Page, theme?: "dark" | "light"): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(({ theme }) => {
    try { if (theme) localStorage.setItem("theme", theme); } catch { /* storage blocked */ }
    // Every context a canvas is asked for, so a test can say none was.
    const w = window as unknown as { __contexts: string[] };
    w.__contexts = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) { w.__contexts.push(id); return (get as (...a: unknown[]) => unknown).call(this, id, ...rest); } as typeof get;
  }, { theme });
  await page.goto("/?ascii=0");
  return errors;
}

async function openShown(page: Page, theme?: "dark" | "light"): Promise<string[]> {
  const errors = await open(page, theme);
  await expect(page.locator(".hero-scene .ascii-orb__scene")).toBeVisible();
  await expect(page.locator(".hero-scene .ascii-orb__g2")).not.toHaveText("");
  return errors;
}

test("beside the words at 1920, in the column, top-aligned, the words keeping their measure", async ({ page }) => {
  desktopOnly();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = await openShown(page);
  const l = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const wrap = document.querySelector(".landing-hero .wrap")!;
    const pad = parseFloat(getComputedStyle(wrap).paddingRight);
    return { card: r(".hero-scene").toJSON(), lead: r(".hero__lead").toJSON(), h1: r(".landing-hero h1").toJSON(), eyebrow: r(".landing-hero .eyebrow").toJSON(), wrapRight: r(".landing-hero .wrap").right - pad,
      scene: r(".hero-scene .ascii-orb__scene").toJSON(), cap: r(".hero-scene .ascii-orb__cap").toJSON(), inner: (() => { const c = document.querySelector(".hero-scene")!, cs = getComputedStyle(c); return c.getBoundingClientRect().bottom - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth); })(), font: getComputedStyle(document.querySelector(".hero-scene .ascii-orb__l")!).fontFamily };
  });
  expect(l.card.left, "clear of the lead").toBeGreaterThan(l.lead.right + 24);
  expect(l.card.left, "clear of the title").toBeGreaterThan(l.h1.right);
  expect(Math.abs(l.card.top - l.eyebrow.top), "top-aligned with the words").toBeLessThanOrEqual(2);
  expect(Math.round(l.card.right), "inside the column").toBeLessThanOrEqual(Math.round(l.wrapRight));
  expect(l.lead.width, "the lead keeps a comfortable measure").toBeGreaterThanOrEqual(520);
  expect(l.scene.width % 8, "whole cells across").toBe(0);
  expect(l.scene.height % 16, "whole rows down").toBe(0);
  expect(Math.abs(l.cap.bottom - l.inner), "the caption the card's last row, the card hugging it").toBeLessThanOrEqual(1);
  expect(l.font).toContain("LabMono");
  await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, "") === "LabMono" && f.status === "loaded")), { message: "the grid's font in" }).toBe(true);
  expect(errors, "no console error").toEqual([]);
});

test("under the words on a tablet", async ({ page }) => {
  desktopOnly();
  await page.setViewportSize({ width: 900, height: 1100 });
  await openShown(page);
  const l = await page.evaluate(() => ({ card: document.querySelector(".hero-scene")!.getBoundingClientRect().toJSON(), lead: document.querySelector(".hero__lead")!.getBoundingClientRect().toJSON() }));
  expect(l.card.top, "under the lead").toBeGreaterThan(l.lead.bottom);
});

test("not shown on a phone, and its font not fetched", async ({ page }) => {
  test.skip(test.info().project.name !== "phone", "the phone profile (Pixel 7)");
  const errors = await open(page);
  await page.waitForTimeout(600);
  expect(await page.locator(".hero-scene").isVisible()).toBe(false);
  // The grid's face is not asked for (the diagrams' own mono, the same file, is theirs).
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, "") === "LabMono").map((f) => f.status)), "LabMono not loaded").toEqual(["unloaded", "unloaded"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("no horizontal overflow at 390, 1280 and 1920", async ({ page }) => {
  desktopOnly();
  const errors = await open(page);
  for (const [w, h] of [[390, 844], [1280, 800], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${w}: no overflow`).toBeLessThanOrEqual(0);
    if (w >= 760) expect(await page.evaluate(() => document.querySelector(".hero-scene")!.getBoundingClientRect().right), `${w}: the card in the viewport`).toBeLessThanOrEqual(w);
  }
  expect(errors).toEqual([]);
});

for (const theme of ["dark", "light"] as const) {
  test(`its words and its lit shell read at 3:1 or more on the card, ${theme} theme`, async ({ page }) => {
    desktopOnly();
    await openShown(page, theme);
    const out = await page.evaluate(() => {
      const rgb = (s: string): number[] => { const m = s.match(/[\d.]+/g)!.map(Number); return s.startsWith("color(") ? m.slice(0, 3).map((x) => x * 255) : m.slice(0, 3); };
      const lum = (c: number[]): number => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const bg = rgb(getComputedStyle(document.querySelector(".hero-scene")!).backgroundColor);
      const ratio = (sel: string): number => { const a = lum(rgb(getComputedStyle(document.querySelector(sel)!).color)), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
      return { theme: document.documentElement.dataset.theme, r: Object.fromEntries([".ascii-orb__cap", ".ascii-orb__cap a", ".ascii-orb__g2", ".ascii-orb__g3", ".ascii-orb__g4", ".ascii-orb__attack"].map((s) => [s, Math.round(ratio(`.hero-scene ${s}`) * 100) / 100])) };
    });
    expect(out.theme).toBe(theme);
    for (const [sel, r] of Object.entries(out.r)) expect(r, `${sel}: ${r}:1`).toBeGreaterThanOrEqual(3);
  });
}

test("thirty frames a second on screen, none paused, off screen or in a hidden tab", async ({ page }) => {
  desktopOnly();
  await openShown(page);
  await page.waitForTimeout(500);
  const a = await frames(page);
  await page.waitForTimeout(1000);
  const b = await frames(page);
  expect(b - a, "frames in a second").toBeGreaterThanOrEqual(24);
  expect(b - a).toBeLessThanOrEqual(32);
  await page.locator(".hero-scene .ascii-orb__pause").click();
  await expect(page.locator(".hero-scene .ascii-orb__pause")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(200);
  const c = await frames(page);
  await page.waitForTimeout(700);
  expect(await frames(page), "frames while paused").toBe(c);
  await page.locator(".hero-scene .ascii-orb__pause").click();
  await page.waitForTimeout(400);
  expect(await frames(page), "frames once played again").toBeGreaterThan(c + 5);
  const y = await page.evaluate(() => scrollY);
  await page.locator("#about").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.waitForTimeout(400);
  const d = await frames(page);
  await page.waitForTimeout(800);
  expect(await frames(page), "frames off screen").toBe(d);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(200);
  const e = await frames(page);
  await page.waitForTimeout(800);
  expect(await frames(page), "frames in a hidden tab").toBeLessThanOrEqual(e + 1);
  expect(y, "the page did not scroll by itself").toBe(0);
});

test("a click plays a round: the words light in order; the page stays where it is", async ({ page }) => {
  desktopOnly();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = await openShown(page);
  const box = (await page.locator(".hero-scene .ascii-orb__scene").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  const seen: string[] = [];
  const until = Date.now() + 7000;
  while (Date.now() < until) {
    const on = await page.evaluate(() => document.querySelector(".hero-scene .ascii-orb__cap .on")?.className.replace(/ ?on/, "") ?? "");
    if (on && seen[seen.length - 1] !== on) seen.push(on);
    await page.waitForTimeout(80);
  }
  expect(seen).toEqual(["ascii-orb__cap-0", "ascii-orb__cap-1", "ascii-orb__cap-2", "ascii-orb__cap-3"]);
  await expect(page.locator(".hero-scene .ascii-orb__cap a")).toHaveAttribute("href", "/cluster/");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(errors).toEqual([]);
});

test("under reduced motion, one still frame", async ({ page }) => {
  desktopOnly();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openShown(page);
  await page.waitForTimeout(600);
  const scene = page.locator(".hero-scene .ascii-orb__scene");
  const a = (await scene.screenshot()).toString("base64");
  const n = await frames(page);
  await page.waitForTimeout(2000);
  expect((await scene.screenshot()).toString("base64"), "the same frame two seconds later").toBe(a);
  expect(await frames(page), "no frame drawn since").toBe(n);
  await expect(page.locator(".hero-scene .ascii-orb__respond")).not.toHaveText("");
  await expect(page.locator(".hero-scene .ascii-orb__pause")).toBeHidden();
});

test("no canvas and no WebGL", async ({ page }) => {
  desktopOnly();
  await openShown(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.querySelectorAll("canvas").length)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __contexts: string[] }).__contexts)).toEqual([]);
});

test("the mode coming on takes the card's shell away for its own, and going off brings it back, one at a time", async ({ page }) => {
  desktopOnly();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = await openShown(page);
  const count = () => page.evaluate(() => ({ orbs: document.querySelectorAll(".ascii-orb").length, inCard: document.querySelectorAll(".hero-scene .ascii-orb").length, shots: document.querySelectorAll(".ascii-orb__shot").length }));
  for (let i = 0; i < 2; i++) {
    await page.keyboard.type("ascii");
    await page.waitForFunction(() => document.documentElement.classList.contains("ascii"));
    await page.waitForTimeout(200);
    expect(await count(), "the mode's shell alone").toEqual({ orbs: 1, inCard: 0, shots: 1 });
    expect(await page.locator(".hero-scene").isVisible()).toBe(false);
    await page.keyboard.type("ascii");
    await page.waitForFunction(() => !document.documentElement.classList.contains("ascii"));
    await page.waitForTimeout(200);
    expect(await count(), "the card's shell alone").toEqual({ orbs: 1, inCard: 1, shots: 1 });
    await expect(page.locator(".hero-scene .ascii-orb__g2")).not.toHaveText("");
  }
  expect(errors).toEqual([]);
});

/** Long tasks and the shell's frames over a stretch at rest and a scroll. */
async function cost(page: Page, touch: boolean) {
  await page.evaluate(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__long.push(Math.round(e.duration)); }).observe({ type: "longtask" });
    performance.clearMeasures("orb");
  });
  await page.waitForTimeout(1500);
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    for (let k = 0; k < 4; k++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 600 }] });
      for (let i = 1; i <= 16; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 600 - i * 24 }] }); await page.waitForTimeout(8); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(200);
    }
  } else for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(16); }
  return page.evaluate(() => ({ long: (window as unknown as { __long: number[] }).__long.filter((d) => d > 50), orb: performance.getEntriesByName("orb").map((e) => e.duration) }));
}

test("no long task at 1920 at rest and scrolling", async ({ page }) => {
  desktopOnly();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openShown(page);
  await page.waitForTimeout(600);
  const p = await cost(page, false);
  expect(p.orb.length, "frames drawn").toBeGreaterThan(30);
  expect(Math.max(...p.orb), "the slowest frame's maths").toBeLessThan(16);
  expect(p.long, "long tasks").toEqual([]);
});

test("no long task on a 4x-throttled Pixel 7 scrolling by touch @mobile", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CPU throttling and touch input are CDP");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await open(page);
  await page.waitForTimeout(800);
  const p = await cost(page, true);
  expect(p.orb.length, "nothing drawn where it is not shown").toBeLessThanOrEqual(2);
  expect(p.long, "long tasks").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
