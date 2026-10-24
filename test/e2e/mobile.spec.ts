import { expect, test, type Page } from "@playwright/test";

// The mock-ups (src/mock) on phones. Layout: at 360, 375, 390 and 412 px and in landscape, nothing
// overflows sideways, the cell is 8 px (no text scaling), and every frame of box-drawing characters
// is exactly its box: every line as long as the box is wide, as many lines as the box is tall.
// Motion: on a Pixel 7 with the CPU four times slower, scrolling through the page by wheel and by
// touch keeps every frame under 33 ms on average and never runs a long task (over 50 ms).

const WIDTHS: [number, number][] = [[360, 780], [375, 667], [390, 844], [412, 915], [844, 390]];

async function layout(page: Page) {
  return page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: innerWidth,
    cell: (() => { const s = document.createElement("span"); s.textContent = "0".repeat(100); s.style.whiteSpace = "nowrap"; s.style.position = "absolute"; document.body.append(s); const w = s.getBoundingClientRect().width / 100; s.remove(); return Math.round(w * 100) / 100; })(),
    frames: [...document.querySelectorAll<HTMLElement>(".box__frame")].map((f) => {
      const lines = (f.textContent ?? "").split("\n");
      const box = f.parentElement!.getBoundingClientRect();
      return { widths: [...new Set(lines.map((l) => [...l].length))], cols: Math.round(box.width / 8), rows: lines.length, boxRows: Math.round(box.height / 16) };
    }),
    wide: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== "fixed").map((e) => `${e.tagName}.${e.className}`).slice(0, 5),
  }));
}

for (const mock of ["a", "b"] as const) {
  test(`mock-up ${mock}: nothing overflows and every frame is its box, at every phone width and in landscape @mobile @mobile-layout`, async ({ page }) => {
    for (const [w, h] of WIDTHS) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`/mock/${mock}/`);
      // (A box's title is cut to the columns a narrow screen gives the drawing; the Visitor's always fits.)
      await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
      await page.waitForTimeout(400);
      const l = await layout(page);
      expect(l.cell, `${w}x${h} cell`).toBe(8);
      expect(l.wide, `${w}x${h} overflowing`).toEqual([]);
      expect(l.scrollW, `${w}x${h} scrollWidth`).toBe(l.innerW);
      expect(l.frames.length).toBeGreaterThanOrEqual(2);
      for (const f of l.frames) {
        expect(f.widths, `${w}x${h} frame line widths`).toEqual([f.cols]);
        expect(f.rows, `${w}x${h} frame rows`).toBe(f.boxRows);
      }
    }
  });

  test(`mock-up ${mock}: scrolling on a slow phone has no long task and keeps its frames under 33 ms @mobile`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CPU throttling and touch input are CDP");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto(`/mock/${mock}/`);
    await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Cloudflare edge");
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      const w = window as unknown as { __perf: { long: number[]; frames: number[] } };
      w.__perf = { long: [], frames: [] };
      new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.long.push(Math.round(e.duration)); }).observe({ type: "longtask" });
      let last = performance.now();
      const tick = (t: number): void => { w.__perf.frames.push(t - last); last = t; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (let y = 0; y < total; y += 120) { await page.mouse.wheel(0, 120); await page.waitForTimeout(16); }
    for (let k = 0; k < 4; k++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 300 }] });
      for (let i = 1; i <= 16; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 300 + i * 24 }] }); await page.waitForTimeout(8); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(200);
    }
    const perf = await page.evaluate(() => (window as unknown as { __perf: { long: number[]; frames: number[] } }).__perf);
    const frames = perf.frames.slice(3);
    const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
    expect(frames.length).toBeGreaterThan(30);
    expect(avg, `average frame ${avg.toFixed(1)} ms`).toBeLessThan(33);
    expect(perf.long.filter((d) => d > 50), "long tasks").toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
