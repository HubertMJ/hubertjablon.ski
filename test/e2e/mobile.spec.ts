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

/** Straightness: every run of drawn text (the diagram, its layer, the frames, the banner, the popup)
 * renders at exactly the cell's advance per character (a glyph from another font would widen its
 * run and bend the lines below it), each frame is as wide as its box, and no text in a box leaves
 * the box. */
async function straight(page: Page) {
  return page.evaluate(() => {
    const cw = 8;
    const problems: string[] = [];
    const runs = (root: Element): void => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.nodeValue ?? "";
        if (!text.trim() || text.includes("\n")) continue;
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        const chars = [...text].length;
        if (Math.abs(r.width / chars - cw) > 0.05) problems.push(`${root.className}: "${text.slice(0, 20)}" ${chars} chars ${r.width.toFixed(2)} px`);
      }
    };
    for (const el of document.querySelectorAll("pre.ascii-dg:not([hidden]), .ascii-dg-fx:not([hidden]), .ascii-banner, .ascii-tip:not([hidden])")) if (getComputedStyle(el).display !== "none") runs(el);
    const dg = document.querySelector<HTMLElement>("pre.ascii-dg:not([hidden])");
    if (dg) {
      const cols = [...(dg.textContent ?? "").split("\n")[0]].length;
      if (Math.abs(dg.getBoundingClientRect().width - cols * cw) > 0.5) problems.push(`diagram ${cols} cols but ${dg.getBoundingClientRect().width} px wide`);
      const figure = dg.closest(".box")!.getBoundingClientRect();
      const d = dg.getBoundingClientRect();
      if (d.left < figure.left + cw - 0.5 || d.right > figure.right - cw + 0.5) problems.push(`diagram ${d.left}..${d.right} outside its figure ${figure.left}..${figure.right}`);
    }
    for (const box of document.querySelectorAll<HTMLElement>(".box")) {
      const b = box.getBoundingClientRect();
      const frame = box.querySelector<HTMLElement>(".box__frame");
      if (!frame || Math.abs(frame.getBoundingClientRect().width - b.width) > 0.5 || Math.abs(frame.scrollWidth - Math.round(b.width)) > 1) problems.push(`frame of ${box.className} ${frame?.scrollWidth} px for a box ${b.width} px wide`);
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(".box__frame") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const range = document.createRange();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!(n.nodeValue ?? "").trim()) continue;
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 1) continue;
          if (r.left < b.left + cw - 0.5 || r.right > b.right - cw + 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5) problems.push(`"${(n.nodeValue ?? "").trim().slice(0, 24)}" ${Math.round(r.left)}..${Math.round(r.right)} leaves its box ${Math.round(b.left)}..${Math.round(b.right)}`);
        }
      }
    }
    return problems;
  });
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
      // Straight: every drawn run at the cell's advance, frames the width of their boxes, text inside
      // them; the drawing with a box's words shown, then with a node focused (its popup drawn too).
      expect(await straight(page), `${w}x${h}: ${JSON.stringify(await straight(page))}`).toEqual([]);
      await page.locator('svg.entry-map:visible [data-node="gateway"]').focus();
      await page.waitForTimeout(500);
      await expect(page.locator(".ascii-tip:not([hidden])")).toContainText("Gateway");
      expect(await straight(page), `${w}x${h} with the popup`).toEqual([]);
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
    // No long task; on a software GL (headless SwiftShader renders the display's strips on the CPU,
    // and handing a bitmap over waits for it) a few stalls are the emulation's, not the page's.
    const softwareGl = mock === "b" && await page.evaluate(() => { const gl = document.createElement("canvas").getContext("webgl2"); const d = gl?.getExtension("WEBGL_debug_renderer_info"); return !!gl && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : gl.RENDERER))); });
    const long = perf.long.filter((d) => d > 50);
    if (softwareGl) { expect(long.length, `long tasks on software GL: ${long.join(", ")} ms`).toBeLessThanOrEqual(4); for (const d of long) expect(d).toBeLessThan(200); }
    else expect(long, "long tasks").toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

// While packets ride and boxes light, what a box says stays said: in a the drawing's text is not
// touched (the frame is a layer of its own), in b the display's glyph buffer keeps every letter where
// it was; and in both the popup never sits under the sticky header.
for (const mock of ["a", "b"] as const) {
  test(`mock-up ${mock}: box text is never replaced while packets run, and the popup keeps clear of the header @mobile`, async ({ page }) => {
    await page.goto(`/mock/${mock}/`);
    const dg = page.locator("pre.ascii-dg:not([hidden])");
    await expect(dg).toContainText("Visitor");
    await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(600);
    // Letters and digits in the drawing, by position, read five times half a second apart.
    const letters = async (): Promise<string> => {
      if (mock === "a") return dg.evaluate((pre) => (pre.textContent ?? "").replace(/[^\p{L}\p{N}\n]/gu, " "));
      return page.evaluate(() => {
        const pre = document.querySelector<HTMLElement>("pre.ascii-dg:not([hidden])")!;
        const c = document.querySelector("canvas.ascii-screen") as HTMLCanvasElement & { asciiText(r0: number, c0: number, rows: number, cols: number): string[] };
        const rect = pre.getBoundingClientRect();
        const lines = (pre.textContent ?? "").split("\n");
        const r0 = Math.floor((rect.top + scrollY + 8) / 16), c0 = Math.floor((rect.left + 4) / 8);
        return c.asciiText(r0, c0, lines.length - 1, [...lines[0]].length).join("\n").replace(/[^\p{L}\p{N}\n]/gu, " ");
      });
    };
    const first = await letters();
    expect(first).toMatch(/Visitor/);
    expect(first).toMatch(/cloudflared/);
    for (let i = 0; i < 5; i++) {
      await page.waitForTimeout(500);
      expect(await letters(), `sample ${i}`).toBe(first);
    }
    // The layer over the drawing (a) carries shade and the dot only, never a letter.
    if (mock === "a") expect(await page.locator(".ascii-dg-fx:not([hidden])").evaluate((el) => (el.textContent ?? "").replace(/[\s░▒▓●·╔╗╚╝═║┌┐└┘─│┼├┤┬┴]/g, ""))).toBe("");
    // The popup, for every node that can take focus: on screen and clear of the header.
    const header = await page.locator(".site-header").boundingBox();
    const nodes = await page.locator("svg.entry-map:visible [data-node]").evaluateAll((els) => els.map((e) => e.getAttribute("data-node")!));
    for (const id of nodes) {
      await page.locator(`svg.entry-map:visible [data-node="${id}"]`).focus();
      await expect(page.locator(".ascii-tip:not([hidden])")).toBeVisible();
      const tip = (await page.locator(".ascii-tip:not([hidden])").boundingBox())!;
      expect(tip.y, `${id}: popup under the header`).toBeGreaterThanOrEqual(header!.y + header!.height);
      expect(tip.x).toBeGreaterThanOrEqual(0);
      expect(tip.x + tip.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
    }
  });
}

// The display (b) costs a scroll nothing: the page's glyphs are drawn once into strips the browser
// scrolls itself. During two seconds of touch scrolling with no diagram on screen there is no draw
// call, no texture upload and no bitmap handed over (the cursor's blink is off screen too); with the
// diagram on screen its packets are drawn into its own small canvas, still with no texture upload.
test("mock-up b: a touch scroll draws nothing while no diagram is on screen @mobile", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "touch input is CDP");
  await page.addInitScript(() => {
    const w = window as unknown as { __gl: { draw: number; tex: number; bitmap: number } };
    w.__gl = { draw: 0, tex: 0, bitmap: 0 };
    const P = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const k of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) { const f = P[k]; P[k] = function (this: unknown, ...a: unknown[]) { w.__gl.draw++; return f.apply(this, a); }; }
    for (const k of ["texImage2D", "texSubImage2D"]) { const f = P[k]; P[k] = function (this: unknown, ...a: unknown[]) { w.__gl.tex++; return f.apply(this, a); }; }
    const B = ImageBitmapRenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    const t = B.transferFromImageBitmap; B.transferFromImageBitmap = function (this: unknown, ...a: unknown[]) { w.__gl.bitmap++; return t.apply(this, a); };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  // A short viewport: the page's end (the card, the footer) with the drawing and the hero's cursor
  // both above the screen, which the phone's own height does not allow on this short page.
  await page.setViewportSize({ width: 412, height: 300 });
  await page.goto("/mock/b/");
  await expect(page.locator("canvas.ascii-screen")).toHaveAttribute("data-state", "live");
  expect(await page.locator("canvas.ascii-strip").count()).toBeGreaterThan(3);
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(1200);
  // Two seconds of touch dragging, a little up and down, staying within the page's end.
  const drag = async (): Promise<void> => {
    for (let k = 0; k < 4; k++) {
      const dir = k % 2 ? 1 : -1;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 150 }] });
      for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 150 - dir * i * 6 }] }); await page.waitForTimeout(16); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(250);
    }
  };
  // The counts since the last call, with the diagram ticks the display drew meanwhile.
  const gl = () => page.evaluate(() => {
    const w = window as unknown as { __gl: { draw: number; tex: number; bitmap: number; ticks?: number; field?: number } };
    const d = (document.querySelector("canvas.ascii-screen") as HTMLElement).dataset;
    const ticks = Number(d.ticks ?? 0), field = Number(d.fieldFrames ?? 0);
    const r = { draw: w.__gl.draw, tex: w.__gl.tex, bitmap: w.__gl.bitmap, ticks: ticks - (w.__gl.ticks ?? 0), field: field - (w.__gl.field ?? 0) };
    w.__gl.draw = w.__gl.tex = w.__gl.bitmap = 0; w.__gl.ticks = ticks; w.__gl.field = field;
    return r;
  });
  expect(await page.evaluate(() => document.querySelector("pre.ascii-dg:not([hidden])")!.getBoundingClientRect().bottom)).toBeLessThan(0);
  // One drag first, so the field's last idle frame is not counted as the scroll's; then the count.
  await drag();
  await gl();
  await drag();
  const quiet = await gl();
  expect(await page.evaluate(() => document.querySelector("pre.ascii-dg:not([hidden])")!.getBoundingClientRect().bottom)).toBeLessThan(0);
  // The field rests while the page scrolls (the drags are closer together than its rest).
  expect({ draw: quiet.draw, tex: quiet.tex, bitmap: quiet.bitmap, field: quiet.field }, "GL work during a scroll with nothing animating on screen").toEqual({ draw: 0, tex: 0, bitmap: 0, field: 0 });
  // At the diagram its packets move: a tick of the drawing costs at most the three row uploads of
  // the document layer and a strip pass or two, still or scrolling alike; a scroll itself adds
  // nothing (the cursor, if its row comes on screen, two blinks a second).
  await page.setViewportSize({ width: 412, height: 915 });
  await page.locator("pre.ascii-dg:not([hidden])").evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(1200);
  await gl();
  await page.waitForTimeout(2000);
  const still = await gl();
  await drag();
  const moving = await gl();
  expect(still.ticks).toBeGreaterThan(0);
  for (const [name, x] of [["still", still], ["scrolling", moving]] as const) {
    // A tick is one draw of the fx program into the drawing's own canvas (a packet in chunks of
    // 128 cells), no texture upload, no strip; a frame of the field (8 a second on a phone, none
    // while scrolling) one draw and one bitmap.
    expect(x.tex, `${name}: texture uploads during ${x.ticks} ticks`).toBe(0);
    expect(x.draw, `${name}: draws for ${x.ticks} ticks and ${x.field} field frames`).toBeLessThanOrEqual(x.ticks * 2 + x.field + 4);
    expect(x.bitmap, `${name}: bitmaps for ${x.ticks} ticks and ${x.field} field frames`).toBeLessThanOrEqual(x.ticks + x.field + 4);
  }
  expect(moving.field, "the field rests while the page scrolls").toBeLessThanOrEqual(2);
});
