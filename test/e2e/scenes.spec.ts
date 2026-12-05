import { expect, test, type Page } from "@playwright/test";

// The projects' own scenes on the landing page's screens (src/scenes; the cluster's is
// src/terminal/orb.ts): mounted the first time their screen shows, in the normal look and in ASCII
// mode alike; 30 frames a second on screen, none paused, off screen, on a screen not showing or in a
// hidden tab; one still frame under reduced motion; no canvas, no WebGL; never a long task.

const SCENES = [
  { id: "cluster", measure: "orb", root: ".ascii-orb", pause: ".ascii-orb__pause" },
  { id: "lab", measure: "lab-scene", root: ".lab-scene", pause: ".lab-scene__pause" },
  { id: "bridge", measure: "hero", root: ".ascii-hero", pause: ".ascii-hero__pause" },
  { id: "flota", measure: "hero", root: ".ascii-hero", pause: ".ascii-hero__pause" },
  { id: "labs", measure: "hero", root: ".ascii-hero", pause: ".ascii-hero__pause" },
] as const;
const frames = (page: Page, name: string) => page.evaluate((n) => performance.getEntriesByName(n).length, name);
const desktopOnly = () => test.skip(test.info().project.name !== "desktop", "the desktop profile");
const screen = (id: string) => `.jw[data-w="${id}"]`;

async function open(page: Page, id: string, query = ""): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(() => {
    const w = window as unknown as { __contexts: string[] };
    w.__contexts = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, ...rest: unknown[]) { w.__contexts.push(id); return (get as (...a: unknown[]) => unknown).call(this, id, ...rest); } as typeof get;
  });
  await page.goto(`/${query}#w-${id}`);
  return errors;
}

for (const s of SCENES) {
  test(`${s.id}: thirty frames a second on its screen, none paused, on another screen, off screen or in a hidden tab`, async ({ page }) => {
    desktopOnly();
    const errors = await open(page, s.id);
    await expect(page.locator(`${screen(s.id)} ${s.root}`)).toBeVisible();
    await page.waitForTimeout(600);
    const a = await frames(page, s.measure);
    await page.waitForTimeout(1000);
    const b = await frames(page, s.measure);
    expect(b - a, "frames in a second").toBeGreaterThanOrEqual(24);
    expect(b - a).toBeLessThanOrEqual(32);
    const pause = page.locator(`${screen(s.id)} ${s.pause}`);
    await pause.click();
    await expect(pause).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(200);
    const c = await frames(page, s.measure);
    await page.waitForTimeout(700);
    expect(await frames(page, s.measure), "frames while paused").toBe(c);
    await pause.click();
    await page.waitForTimeout(400);
    expect(await frames(page, s.measure), "frames once played again").toBeGreaterThan(c + 5);
    // Another screen: this one's scene is not on screen, so it draws nothing.
    await page.evaluate(() => (location.hash = "w-home"));
    await page.waitForTimeout(500);
    const d = await frames(page, s.measure);
    await page.waitForTimeout(800);
    expect(await frames(page, s.measure), "frames on another screen").toBe(d);
    // Back, then scrolled away: nothing either.
    await page.evaluate((id) => (location.hash = `w-${id}`), s.id);
    await page.waitForTimeout(500);
    await page.locator("#about").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
    await page.waitForTimeout(400);
    const e = await frames(page, s.measure);
    await page.waitForTimeout(800);
    expect(await frames(page, s.measure), "frames off screen").toBe(e);
    expect(await page.evaluate(() => document.querySelectorAll("canvas").length)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __contexts: string[] }).__contexts)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("in a hidden tab no scene draws", async ({ page }) => {
  desktopOnly();
  await open(page, "cluster");
  await expect(page.locator(`${screen("cluster")} .ascii-orb`)).toBeVisible();
  await page.waitForTimeout(400);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(200);
  const a = await frames(page, "orb");
  await page.waitForTimeout(800);
  expect(await frames(page, "orb")).toBeLessThanOrEqual(a + 1);
});

test("a click plays a round: the caption's words light in order, the steps beside follow, the page stays where it is", async ({ page }) => {
  desktopOnly();
  await open(page, "bridge");
  const scene = page.locator(`${screen("bridge")} .ascii-hero__scene`);
  await expect(scene).toBeVisible();
  const y = await page.evaluate(() => scrollY);
  await scene.click();
  const seen = new Set<string>();
  for (let i = 0; i < 40 && seen.size < 3; i++) {
    const p = await page.locator(screen("bridge")).getAttribute("data-phase");
    if (p) seen.add(p);
    await page.waitForTimeout(150);
  }
  expect(seen.size, "phases seen").toBeGreaterThanOrEqual(3);
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

test("under reduced motion every scene is one still frame", async ({ page }) => {
  desktopOnly();
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const s of SCENES) {
    await open(page, s.id);
    const root = page.locator(`${screen(s.id)} ${s.root}`);
    await expect(root).toBeVisible();
    const a = await root.textContent();
    await page.waitForTimeout(700);
    expect(await root.textContent(), s.id).toBe(a);
    expect(await frames(page, s.measure), s.id).toBeLessThanOrEqual(2);
  }
});

test("in ASCII mode the screens keep their scenes, one each, and the mode adds none of its own", async ({ page }) => {
  desktopOnly();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = await open(page, "cluster", "?ascii=1");
  await expect(page.locator("html")).toHaveClass(/ascii/);
  await expect(page.locator(`${screen("cluster")} .ascii-orb`)).toBeVisible();
  expect(await page.locator(".ascii-orb").count()).toBe(1);
  await page.keyboard.type("ascii");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  await expect(page.locator(`${screen("cluster")} .ascii-orb`)).toBeVisible();
  expect(await page.locator(".ascii-orb").count()).toBe(1);
  expect(errors).toEqual([]);
});

/** Long tasks over a stretch at rest and a scroll. */
async function cost(page: Page, touch: boolean) {
  await page.evaluate(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__long.push(Math.round(e.duration)); }).observe({ type: "longtask" });
    performance.clearMeasures();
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

test("no long task at 1920 with the cluster's scene playing, at rest and scrolling", async ({ page }) => {
  desktopOnly();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, "cluster");
  await expect(page.locator(`${screen("cluster")} .ascii-orb`)).toBeVisible();
  await page.waitForTimeout(600);
  const p = await cost(page, false);
  expect(p.orb.length, "frames drawn").toBeGreaterThan(30);
  expect(Math.max(...p.orb), "the slowest frame's maths").toBeLessThan(16);
  expect(p.long, "long tasks").toEqual([]);
});

test("no long task on a 4x-throttled Pixel 7 scrolling by touch, a scene's screen showing @mobile", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CPU throttling and touch input are CDP");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await open(page, "cluster");
  await page.waitForTimeout(800);
  const p = await cost(page, true);
  // Not shown on a phone (an earlier owner decision), so nothing is drawn.
  expect(p.orb.length, "nothing drawn where it is not shown").toBeLessThanOrEqual(2);
  expect(p.long, "long tasks").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
