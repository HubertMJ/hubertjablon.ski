import { expect, test, type Page } from "@playwright/test";

// The hero's centrepiece in ASCII mode (src/ascii/orb.ts): the cluster as a lit, turning shell of
// characters. Layout: beside the name where the screen is wide, under it where it is not, on the
// cell grid, never past the viewport's edge. Motion: 30 frames a second while on screen, none off
// screen, in a hidden tab or paused, one still frame under reduced motion. Cost: a frame's maths
// well under the budget and no long task, on a desktop and on a slow phone while scrolling by
// touch. Story: a click plays the attack through its phases, the words light in order, the SIEM's
// line is typed, and the link leads to the real cluster.

const WIDTHS: [number, number][] = [[360, 780], [390, 844], [1440, 900], [1920, 1080], [2560, 1440]];

const orbFrames = (page: Page) => page.evaluate(() => performance.getEntriesByName("orb").length);

async function openOrb(page: Page): Promise<void> {
  await page.goto("/?ascii=1");
  await expect(page.locator(".ascii-orb__scene")).toBeVisible();
  await expect(page.locator(".ascii-orb__g2")).not.toHaveText("");
}

test("the shell sits beside the name on a wide screen, under it on a laptop, and is not shown on a phone", async ({ page }) => {
  for (const [w, h] of WIDTHS) {
    await page.setViewportSize({ width: w, height: h });
    if (w < 768) {
      await page.goto("/?ascii=1");
      await page.waitForFunction(() => document.documentElement.classList.contains("ascii"));
      await page.waitForTimeout(300);
      const shown = await page.evaluate(() => { const o = document.querySelector<HTMLElement>(".ascii-orb"); return !!o && !o.hidden && o.getBoundingClientRect().height > 0; });
      expect(shown, `${w}: no shell on a phone`).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${w}: no horizontal overflow`).toBe(true);
      continue;
    }
    await openOrb(page);
    const l = await page.evaluate(() => {
      const orb = document.querySelector<HTMLElement>(".ascii-orb")!.getBoundingClientRect();
      const scene = document.querySelector<HTMLElement>(".ascii-orb__scene")!.getBoundingClientRect();
      const wrap = document.querySelector(".hero .wrap")!.getBoundingClientRect();
      const lead = document.querySelector(".hero__lead")!.getBoundingClientRect();
      const cols = Math.max(...[...document.querySelectorAll(".ascii-orb__l")].flatMap((p) => (p.textContent ?? "").split("\n").map((r) => [...r].length)));
      const cap = document.querySelector(".ascii-orb__cap")!.getBoundingClientRect();
      return { col: Number(getComputedStyle(document.documentElement).getPropertyValue("--col")), scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, side: document.querySelector(".ascii-orb")!.classList.contains("ascii-orb--side"),
        left: orb.left, right: orb.right, top: orb.top, width: scene.width, height: scene.height, wrapLeft: wrap.left, leadBottom: lead.bottom, leadRight: lead.right, cols, capRight: cap.right, capScroll: document.querySelector(".ascii-orb__cap")!.scrollWidth, capWidth: cap.width };
    });
    expect(l.scrollW, `${w}: no horizontal overflow`).toBeLessThanOrEqual(l.clientW);
    expect(l.right, `${w}: the shell keeps clear of the edge`).toBeLessThanOrEqual(w - (l.side ? 32 : 0));
    expect(l.width % 8, `${w}: whole cells across`).toBe(0);
    expect(l.height % 16, `${w}: whole rows down`).toBe(0);
    expect(l.cols * 8, `${w}: no row of the drawing wider than the shell`).toBeLessThanOrEqual(l.width);
    expect(l.capScroll, `${w}: the caption fits its row`).toBeLessThanOrEqual(Math.round(l.capWidth) + 1);
    if (w >= 1440) {
      expect(l.side, `${w}: beside the name`).toBe(true);
      expect(Math.round(l.right), `${w}: flush with the column's right edge`).toBe(l.wrapLeft + l.col * 8);
      expect(l.left, `${w}: clear of the words`).toBeGreaterThanOrEqual(l.leadRight);
    } else {
      expect(l.side, `${w}: under the words`).toBe(false);
      expect(l.top, `${w}: below the lead`).toBeGreaterThanOrEqual(l.leadBottom);
    }
  }
});

test("it draws thirty frames a second on screen, none off screen, in a hidden tab, or paused", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) < 768, "no shell on a phone: the layout test asserts it is not shown there");
  await openOrb(page);
  await page.waitForTimeout(500);
  const a = await orbFrames(page);
  await page.waitForTimeout(1000);
  const b = await orbFrames(page);
  expect(b - a, "frames in a second on screen").toBeGreaterThanOrEqual(24);
  expect(b - a).toBeLessThanOrEqual(32);
  // Paused by the visitor: nothing drawn, and the words say so.
  await page.locator(".ascii-orb__pause").click();
  await expect(page.locator(".ascii-orb__pause")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(300);
  const c = await orbFrames(page);
  await page.waitForTimeout(800);
  expect(await orbFrames(page), "frames while paused").toBe(c);
  await page.locator(".ascii-orb__pause").click();
  await page.waitForTimeout(500);
  expect(await orbFrames(page), "frames once played again").toBeGreaterThan(c + 5);
  // Off screen: nothing drawn.
  await page.locator("#about").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.waitForTimeout(400);
  const d = await orbFrames(page);
  await page.waitForTimeout(800);
  expect(await orbFrames(page), "frames off screen").toBe(d);
  // Hidden tab: nothing drawn.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(200);
  const e = await orbFrames(page);
  await page.waitForTimeout(800);
  expect(await orbFrames(page), "frames in a hidden tab").toBeLessThanOrEqual(e + 1);
});

/** Frame times, the shell's own cost and long tasks over a stretch at rest and a scroll. */
async function cost(page: Page, touch: boolean) {
  await page.evaluate(() => {
    const w = window as unknown as { __perf: { long: number[]; frames: number[] } };
    w.__perf = { long: [], frames: [] };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.long.push(Math.round(e.duration)); }).observe({ type: "longtask" });
    let last = performance.now();
    const tick = (t: number): void => { w.__perf.frames.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    performance.clearMeasures("orb");
  });
  await page.waitForTimeout(2000);
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    for (let k = 0; k < 4; k++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 600 }] });
      for (let i = 1; i <= 16; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 600 - i * 24 }] }); await page.waitForTimeout(8); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(200);
    }
  } else for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(16); }
  return page.evaluate(() => {
    const w = window as unknown as { __perf: { long: number[]; frames: number[] } };
    const frames = w.__perf.frames.slice(3);
    const orb = performance.getEntriesByName("orb").map((e) => e.duration);
    return { frames: frames.length, avg: frames.reduce((a, b) => a + b, 0) / frames.length, orb: orb.length, orbAvg: orb.reduce((a, b) => a + b, 0) / orb.length, orbMax: Math.max(...orb), long: w.__perf.long.filter((d) => d > 50) };
  });
}

test("a frame costs little on a desktop at 1920x1080, at rest and scrolling, with no long task", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "the desktop profile");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOrb(page);
  await page.waitForTimeout(800);
  const p = await cost(page, false);
  expect(p.orb, "frames drawn").toBeGreaterThan(40);
  expect(p.avg, `average frame ${p.avg.toFixed(1)} ms`).toBeLessThan(20);
  expect(p.orbAvg, `the shell's maths ${p.orbAvg.toFixed(2)} ms a frame`).toBeLessThan(8);
  expect(p.long, "long tasks").toEqual([]);
});

test("a frame costs little on a slow phone scrolling by touch, with no long task @mobile", async ({ page, browserName }) => {
  test.skip((page.viewportSize()?.width ?? 1280) < 768, "no shell on a phone: the layout test asserts it is not shown there");
  test.skip(browserName !== "chromium", "CPU throttling and touch input are CDP");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await openOrb(page);
  await page.waitForTimeout(800);
  const p = await cost(page, true);
  expect(p.orb, "frames drawn").toBeGreaterThan(30);
  expect(p.avg, `average frame ${p.avg.toFixed(1)} ms`).toBeLessThan(20);
  expect(p.orbAvg, `the shell's maths ${p.orbAvg.toFixed(2)} ms a frame`).toBeLessThan(12);
  expect(p.long, "long tasks").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("under reduced motion it is one still frame, lit, with the answered node and the SIEM's lines", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) < 768, "no shell on a phone: the layout test asserts it is not shown there");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openOrb(page);
  await page.waitForTimeout(600);
  const scene = page.locator(".ascii-orb__scene");
  const a = (await scene.screenshot()).toString("base64");
  const n = await orbFrames(page);
  await page.waitForTimeout(2200);
  expect((await scene.screenshot()).toString("base64"), "the same frame two seconds later").toBe(a);
  expect(await orbFrames(page), "no frame drawn since").toBe(n);
  expect(n).toBeLessThanOrEqual(2);
  await expect(page.locator(".ascii-orb__respond")).not.toHaveText("");
  await expect(page.locator(".ascii-orb__cap .on")).toHaveText(/record/);
  await expect(page.locator(".ascii-orb__log")).toContainText("falco");
  await expect(page.locator(".ascii-orb__log")).toContainText("talon");
  await expect(page.locator(".ascii-orb__log")).toContainText("siem");
  await expect(page.locator(".ascii-orb__pause")).toBeHidden();
  expect(await page.evaluate(() => [...document.querySelectorAll(".ascii-orb *")].flatMap((e) => e.getAnimations()).length)).toBe(0);
});

/** The cells of a layer, as [row, col, glyph]. */
const cellsOf = (page: Page, layer: string) => page.evaluate((layer) => {
  const out: [number, number, string][] = [];
  (document.querySelector(`.ascii-orb__${layer}`)?.textContent ?? "").split("\n").forEach((row, r) => { [...row].forEach((ch, c) => { if (ch !== " ") out.push([r, c, ch]); }); });
  return out;
}, layer);

test("the ring runs out from the node hit, the cut follows the edges' directions, and the pause stops the field behind the page too", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "the desktop profile");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openOrb(page);
  const box = (await page.locator(".ascii-orb__scene").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  // The attack's node is the red ● (then ×); the ring is amber. Through the detect phase, the
  // ring's cells are never far from the node, and its first cells are next to it.
  let first: { node: [number, number]; ring: [number, number, string][] } | null = null;
  let cutGlyphs = new Set<string>();
  const until = Date.now() + 6000;
  while (Date.now() < until) {
    const ph = await page.evaluate(() => document.querySelector(".ascii-orb__cap .on")?.className.match(/cap-(\d)/)?.[1] ?? "");
    if (ph === "1") {
      const attack = await cellsOf(page, "attack");
      const node = attack.find(([, , ch]) => ch === "●");
      const ring = await cellsOf(page, "detect");
      if (node && ring.length && !first) first = { node: [node[0], node[1]], ring };
    }
    if (ph === "2") for (const [, , ch] of await cellsOf(page, "attack")) cutGlyphs.add(ch);
    await page.waitForTimeout(60);
  }
  expect(first, "a frame of the ring with the node").not.toBeNull();
  const { node, ring } = first!;
  const far = ring.filter(([r, c]) => Math.abs(r - node[0]) > 12 || Math.abs(c - node[1]) > 24);
  expect(far.length, `ring cells far from the node ${node}: ${far.slice(0, 5).map((x) => x.join(":")).join(" ")}`).toBe(0);
  expect(ring.some(([r, c]) => Math.abs(r - node[0]) <= 8 && Math.abs(c - node[1]) <= 16), "the ring begins round the node (outside its red facets)").toBe(true);
  // The cut edges keep their lines' glyphs: no hyphen, no ╌.
  expect([...cutGlyphs].filter((ch) => !"╱╲─│×●∙·:=+*#%@".includes(ch)), "glyphs in the cut").toEqual([]);
  expect(cutGlyphs.has("×"), "the node marked ×").toBe(true);
  // The pause control stops the field behind the page as well as the shell.
  await page.locator(".ascii-orb__pause").click();
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target === document.body).map((a) => a.playState))).toEqual(["paused", "paused", "paused", "paused"]);
  await page.locator(".ascii-orb__pause").click();
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target === document.body).every((a) => a.playState === "running"))).toBe(true);
});

test("a click during a round is kept for the next, and a second click gives a second pod", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) < 768, "no shell on a phone: the layout test asserts it is not shown there");
  test.skip(test.info().project.name !== "desktop", "the desktop profile");
  await openOrb(page);
  await page.waitForTimeout(2200);
  const box = (await page.locator(".ascii-orb__scene").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.waitForTimeout(1200);
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.55);
  await expect(page.locator(".ascii-orb__log")).toContainText(/target-[0-9a-f]{4}/, { timeout: 5000 });
  const first = (await page.locator(".ascii-orb__log").textContent())!.match(/target-([0-9a-f]{4})/)![1];
  // The second round follows the first at once, with a pod of its own.
  await expect.poll(async () => (await page.locator(".ascii-orb__log").textContent())!.match(/target-([0-9a-f]{4})/)?.[1], { timeout: 12000 }).not.toBe(first);
});

test("a click plays the attack: the words light in order, the SIEM's line is typed, and the link leads to the cluster", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1280) < 768, "no shell on a phone: the layout test asserts it is not shown there");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await openOrb(page);
  await expect(page.locator(".ascii-orb__cap a")).toHaveAttribute("href", "/cluster/");
  await expect(page.locator(".ascii-orb__cap a")).toHaveText("attack it");
  // On a node near the middle of the shell (the nearest to the click is hit).
  const box = (await page.locator(".ascii-orb__scene").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  const seen: string[] = [];
  const until = Date.now() + 7000;
  while (Date.now() < until) {
    const on = await page.evaluate(() => document.querySelector(".ascii-orb__cap .on")?.className.replace(/ ?on/, "") ?? "");
    if (on && seen[seen.length - 1] !== on) seen.push(on);
    await page.waitForTimeout(80);
  }
  expect(seen, "the phases in order").toEqual(["ascii-orb__cap-0", "ascii-orb__cap-1", "ascii-orb__cap-2", "ascii-orb__cap-3"]);
  const log = await page.locator(".ascii-orb__log").textContent();
  expect(log).toMatch(/\d\d:\d\d:\d\d +falco +(Terminal shell in container +pod\/target-[0-9a-f]{4}|shell +target-[0-9a-f]{4})/);
  expect(log).toMatch(/talon +(terminate target-[0-9a-f]{4} → target-[0-9a-f]{4} up|[0-9a-f]{4} → [0-9a-f]{4} up)/);
  expect(log).toMatch(/siem +(3 events )?indexed ✓/);
  // The packet over the page is gone once it has arrived.
  expect(await page.locator(".ascii-orb__shot span:not([hidden])").count()).toBe(0);
  await expect(page.locator(".ascii-orb__cap a")).toHaveText(/for real →$/);
  // The pause control stays at the row's end while the link says so.
  const row = (await page.locator(".ascii-orb__cap").boundingBox())!, btn = (await page.locator(".ascii-orb__pause").boundingBox())!;
  expect(Math.round(btn.x + btn.width), "the pause at the row's end").toBe(Math.round(row.x + row.width));
  expect(errors, "no error, no CSP or Trusted Types violation").toEqual([]);
});

test("a phone whose layout viewport is wider than its screen (iOS widening it for content) still gets the phone's columns", async ({ browser }) => {
  // iOS Safari can lay a page out wider than the device when something overflows at first layout;
  // the grid is measured against the screen, so it never takes that wider width as its own.
  const ctx = await browser.newContext({ viewport: { width: 980, height: 1800 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto("/?ascii=1");
  await page.waitForFunction(() => document.documentElement.classList.contains("ascii"));
  const cols = await page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue("--cols")));
  expect(cols, "columns from the 390 px screen, not the 980 px layout").toBeLessThanOrEqual(46);
  await ctx.close();
});
