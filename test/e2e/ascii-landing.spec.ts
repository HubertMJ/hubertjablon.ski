import { expect, test, type Page } from "@playwright/test";

// The landing page in ASCII mode (src/terminal, src/ascii/tui.ts): a TUI on one exact character grid.
// Layout (what shows: on a phone the map is folded away until asked for): at phone and desktop widths nothing overflows sideways, the cell is 8 px, the header and
// About share one column's edges and the terminal the figure's (wider, for the map's strip and the
// list beside a screen), both centred on the axis, on whole cells; every box is a whole number of
// cells and its frame of box-drawing characters is exactly its box, and no text leaves its box. The
// intro (the prompt, the name, the role, the sentence) is the terminal's first rows, inside its frame;
// the tools are three boxes, each titled with its group's name. Motion: packets
// and flashes are the compositor's, the field is CSS, there is no canvas and no WebGL, nothing moves
// off screen or in a hidden tab, scrolling on a slow phone and on a desktop runs no long task, and
// the page never scrolls by itself.

const PHONES: [number, number][] = [[360, 780], [390, 844], [412, 915]];
const DESKTOPS: [number, number][] = [[1440, 900], [1920, 1080], [2560, 1440]];
const BOXES = ".t3__frame, .card, .skills";

/** A phone: the map is folded away until asked for; unfold it. */
const unfold = async (page: Page): Promise<void> => { if (await page.locator(".t3__fold").isVisible()) await page.locator(".t3__fold").click(); };

const cellPx = (page: Page) => page.evaluate(() => { const s = document.createElement("span"); s.textContent = "0".repeat(100); s.style.whiteSpace = "nowrap"; s.style.position = "absolute"; document.body.append(s); const w = s.getBoundingClientRect().width / 100; s.remove(); return Math.round(w * 100) / 100; });

async function layout(page: Page) {
  return page.evaluate((BOXES) => {
    const mid = (el: Element): number => { const b = el.getBoundingClientRect(); return (b.left + b.right) / 2; };
    return {
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      wide: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(e).position !== "fixed").map((e) => `${e.tagName}.${e.className}`).slice(0, 5),
      boxes: [...document.querySelectorAll<HTMLElement>(BOXES)].map((box) => {
        const b = box.getBoundingClientRect();
        const lines = (box.querySelector(".box__frame")?.textContent ?? "").split("\n");
        return { title: box.dataset.title, w: b.width, h: b.height, widths: [...new Set(lines.map((l) => [...l].length))], cols: Math.round(b.width / 8), rows: lines.length, boxRows: Math.round(b.height / 16) };
      }),
      axis: document.documentElement.clientWidth / 2,
      col: (() => { const cs = getComputedStyle(document.documentElement), l = Number(cs.getPropertyValue("--left")) * 8; return [l, l + Number(cs.getPropertyValue("--col")) * 8]; })(),
      fig: (() => { const cs = getComputedStyle(document.documentElement), l = Number(cs.getPropertyValue("--fig-left")) * 8; return [l, l + Number(cs.getPropertyValue("--fig")) * 8]; })(),
      full: { header: (() => { const b = document.querySelector(".site-header__inner")!.getBoundingClientRect(); return [b.left, b.right]; })(), about: (() => { const b = document.querySelector(".d2-about__in")!.getBoundingClientRect(); return [b.left, b.right]; })() },
      term: (() => { const b = document.querySelector(".t3__frame")!.getBoundingClientRect(); return [b.left, b.right]; })(),
      mids: { header: mid(document.querySelector(".site-header__inner")!), terminal: mid(document.querySelector(".t3__frame")!), drawing: mid(document.querySelector("pre.ascii-dg:not([hidden])")!) },
      lefts: { column: document.querySelector(".d2-about__in")!.getBoundingClientRect().left, terminal: document.querySelector(".t3__frame")!.getBoundingClientRect().left },
      // Every eyebrow whole, ┌─[ … ]──, its closing bracket drawn and on screen.
      eyebrows: [...document.querySelectorAll(".eyebrow")].map((e) => { const r = e.getBoundingClientRect(); return { close: getComputedStyle(e, "::after").content, right: r.right }; }),
    };
  }, BOXES);
}

/** Straightness: every run of drawn text (the drawing, its layers, the frames, the popup) renders at
 * exactly the cell's advance per character (a glyph from another font would widen its run and bend
 * the lines below it), each frame is as wide as its box, and no text in a box leaves the box. */
async function straight(page: Page) {
  return page.evaluate((BOXES) => {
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
    for (const el of document.querySelectorAll("pre.ascii-dg:not([hidden]), .ascii-dg-fx:not([hidden]), .box__frame, .ascii-tip:not([hidden])")) if (getComputedStyle(el).display !== "none") runs(el);
    const dg = document.querySelector<HTMLElement>("pre.ascii-dg:not([hidden])");
    if (dg) {
      const cols = [...(dg.textContent ?? "").split("\n")[0]].length;
      if (Math.abs(dg.getBoundingClientRect().width - cols * cw) > 0.5) problems.push(`diagram ${cols} cols but ${dg.getBoundingClientRect().width} px wide`);
      const figure = dg.closest(".t3__frame")!.getBoundingClientRect();
      const d = dg.getBoundingClientRect();
      if (d.left < figure.left + cw - 0.5 || d.right > figure.right - cw + 0.5) problems.push(`diagram ${d.left}..${d.right} outside its figure ${figure.left}..${figure.right}`);
    }
    for (const box of document.querySelectorAll<HTMLElement>(BOXES)) {
      const b = box.getBoundingClientRect();
      const frame = box.querySelector<HTMLElement>(".box__frame");
      if (!frame || Math.abs(frame.getBoundingClientRect().width - b.width) > 0.5 || Math.abs(frame.scrollWidth - Math.round(b.width)) > 1) problems.push(`frame of ${box.className} ${frame?.scrollWidth} px for a box ${b.width} px wide`);
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest(".box__frame, .ascii-dg-pk, .ascii-dg-lit, .visually-hidden") || !n.parentElement?.checkVisibility({ visibilityProperty: true }) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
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
  }, BOXES);
}

async function checkLayout(page: Page, sizes: [number, number][]) {
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/?ascii=1");
    await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
    await expect(page.locator(".box__frame")).toHaveCount(5);
    await page.waitForTimeout(400);
    expect(await cellPx(page), `${w}x${h} cell`).toBe(8);
    const l = await layout(page);
    expect(l.wide, `${w}x${h} overflowing`).toEqual([]);
    expect(l.scrollW, `${w}x${h} scrollWidth`).toBe(l.clientW);
    expect(l.boxes.map((b) => b.title)).toEqual(["hubertjablon.ski", "security", "platform", "ai", "elsewhere"]);
    for (const b of l.boxes) {
      expect(b.w % 8, `${w}x${h} ${b.title}: width ${b.w} on the cell`).toBeLessThan(0.01);
      expect(b.h % 16, `${w}x${h} ${b.title}: height ${b.h} on the row`).toBeLessThan(0.01);
      expect(b.widths, `${w}x${h} ${b.title}: frame line widths`).toEqual([b.cols]);
      expect(b.rows, `${w}x${h} ${b.title}: frame rows`).toBe(b.boxRows);
    }
    // One column: the header and About its whole width; the terminal the figure's; the header, the
    // terminal and the drawing centred within a cell of the viewport's axis.
    for (const [name, e] of Object.entries(l.full)) expect(e, `${w}x${h}: ${name} the column's edges`).toEqual(l.col);
    expect(l.term, `${w}x${h}: the terminal the figure's edges`).toEqual(l.fig);
    for (const [name, x] of Object.entries(l.mids)) expect(Math.abs(x - l.axis), `${w}x${h}: ${name} off the axis by ${(x - l.axis).toFixed(1)} px`).toBeLessThanOrEqual(8);
    expect(l.lefts.column % 8, `${w}x${h}: column on a cell`).toBe(0);
    expect(l.lefts.terminal % 8, `${w}x${h}: terminal on a cell`).toBe(0);
    // The intro is the terminal's first rows, inside its frame (a row and two cells in from it): the
    // prompt a row on the grid's cells, the name the page's one h1 on whole rows, the role a row, and
    // the map under them all.
    const intro = await page.evaluate(() => {
      const box = (sel: string): DOMRect => document.querySelector(sel)!.getBoundingClientRect();
      const frame = box(".t3__frame"), mi = box(".t3__frame > .mi"), ps = box(".mi__ps"), who = box(".mi__ps b"), h1 = box(".mi h1"), role = box(".mi__role"), lead = box(".mi .l-lead"), map = box(".t3__map");
      return { h1s: document.querySelectorAll("h1").length, top: mi.top - frame.top, left: mi.left - frame.left, right: frame.right - mi.right, ps: ps.height, who: Math.abs(who.width / 24 - 8) <= 0.05, h1: h1.height % 16, role: role.height % 16, order: [ps.top, h1.top, role.top, mi.bottom, map.top], lead: lead.bottom <= mi.bottom && lead.right <= mi.right + 0.5 && lead.height > 0 };
    });
    expect(intro, `${w}x${h}: the intro in the terminal's frame`).toMatchObject({ h1s: 1, top: 16, left: 16, right: 16, ps: 16, who: true, h1: 0, role: 0, lead: true });
    expect([...intro.order].sort((a, b) => a - b), `${w}x${h}: the prompt, the name, the role, then the map`).toEqual(intro.order);
    expect(l.eyebrows.length).toBe(1);
    for (const e of l.eyebrows) { expect(e.close, `${w}x${h}: an eyebrow's closing bracket`).toMatch(/\]──/); expect(e.right, `${w}x${h}: an eyebrow on screen`).toBeLessThanOrEqual(w); }
    // What I work with: three boxes, each framed and titled on the grid with its group's name (the
    // name above it is then a screen reader's alone), in columns of 25 cells and two of gap, each item
    // a row of its own, every one as the page has it, in order.
    const groups = await page.locator("#about ul.skills").evaluateAll((lists) => lists.map((list) => {
      // From the box's content edge: the frame keeps two columns between it and the words.
      const x0 = list.getBoundingClientRect().left + parseFloat(getComputedStyle(list).paddingLeft);
      const name = list.parentElement!.querySelector(".ab__grpn")!.getBoundingClientRect();
      return { title: (list as HTMLElement).dataset.title, name: [name.width, name.height], items: [...list.querySelectorAll("li")].map((e) => { const r = e.getBoundingClientRect(); return { text: e.textContent, at: (r.left - x0) / 8, h: r.height, before: getComputedStyle(e, "::before").content }; }) };
    }));
    expect(groups.map((g) => [g.title, ...g.items.map((x) => x.text)]), `${w}x${h}: the lists as the page has them`).toEqual([
      ["security", "SIEM correlation rules", "MITRE ATT&CK", "SecureVisio", "Falco & Kyverno", "OpenSearch", "cosign & Trivy"],
      ["platform", "Kubernetes (k3s)", "Cilium", "Argo CD", "Proxmox", "pfSense & VLANs", "Ansible", "GitHub Actions", "PowerShell", "Grafana, Loki & VictoriaMetrics"],
      ["ai", "vLLM on GPUs", "AI coding agents", "AI workflows & MCP", "REST API integrations"],
    ]);
    for (const g of groups) {
      expect(g.name, `${w}x${h}: ${g.title}'s name is its frame's title, not drawn twice`).toEqual([1, 1]);
      for (const x of g.items) {
        expect(x.at % 27, `${w}x${h}: ${x.text} at a column's start`).toBe(0);
        expect(x.h, `${w}x${h}: ${x.text} on one row`).toBe(16);
        expect(x.before, `${w}x${h}: ${x.text} marked`).toBe('"▸ "');
      }
    }
    // Straight: every drawn run at the cell's advance, frames the width of their boxes, text inside
    // them; then again with a node focused (its popup drawn too).
    expect(await straight(page), `${w}x${h}`).toEqual([]);
    await unfold(page);
    await page.waitForTimeout(400);
    expect(await straight(page), `${w}x${h} with the map unfolded`).toEqual([]);
    await page.locator('svg.entry-map:visible a[data-node="gateway"]').focus();
    await page.waitForTimeout(500);
    await expect(page.locator(".ascii-tip:not([hidden])")).toContainText("Gateway");
    expect(await straight(page), `${w}x${h} with the popup`).toEqual([]);
  }
}

test("on a phone nothing overflows, every box is whole cells and its frame is its box, at 360, 390 and 412 @mobile @mobile-layout", async ({ page }) => {
  await checkLayout(page, PHONES);
});

test("on a desktop the header, the words and the figure share the column's edges, the column on the viewport's axis, and every frame is its box, at 1440, 1920 and 2560", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "one profile is enough for the desktop widths");
  await checkLayout(page, DESKTOPS);
});

// The normal look is untouched when the mode is off, and the grid goes with the mode.
test("the normal look is untouched when the mode is off, and the grid comes and goes with it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  expect(await page.evaluate(() => ({ font: getComputedStyle(document.body).fontFamily.includes("LabMono"), frames: document.querySelectorAll(".box__frame").length, cols: document.documentElement.style.getPropertyValue("--cols"), border: getComputedStyle(document.querySelector(".t3__frame")!).borderTopWidth }))).toEqual({ font: false, frames: 0, cols: "", border: "1px" });
  await page.keyboard.type("ascii");
  await expect(page.locator("html")).toHaveClass(/ascii/);
  await expect(page.locator(".box__frame")).toHaveCount(5);
  expect(await page.evaluate(() => ({ font: getComputedStyle(document.body).fontFamily.includes("LabMono"), cols: Number(document.documentElement.style.getPropertyValue("--cols")) > 0, border: getComputedStyle(document.querySelector(".t3__frame")!).borderTopWidth }))).toEqual({ font: true, cols: true, border: "0px" });
  await page.keyboard.type("ascii");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  expect(await page.evaluate(() => ({ font: getComputedStyle(document.body).fontFamily.includes("LabMono"), frames: document.querySelectorAll(".box__frame").length, cols: document.documentElement.style.getPropertyValue("--cols"), border: getComputedStyle(document.querySelector(".t3__frame")!).borderTopWidth }))).toEqual({ font: false, frames: 0, cols: "", border: "1px" });
});

// No canvas and no WebGL anywhere on the page, in the mode or out of it, through a whole scroll.
test("the page makes no canvas and asks for no WebGL context", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __gl: number };
    w.__gl = 0;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (/webgl/i.test(kind)) w.__gl++;
      return (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof get;
    if (typeof OffscreenCanvas === "function") {
      const og = OffscreenCanvas.prototype.getContext;
      OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, kind: string, ...rest: unknown[]) {
        if (/webgl/i.test(kind)) w.__gl++;
        return (og as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      } as typeof og;
    }
  });
  await page.goto("/?ascii=1");
  await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
  const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let y = 0; y < total; y += 400) { await page.mouse.wheel(0, 400); await page.waitForTimeout(50); }
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => ({ gl: (window as unknown as { __gl: number }).__gl, canvases: document.querySelectorAll("canvas").length }))).toEqual({ gl: 0, canvases: 0 });
});

/** Frame times and long tasks while the page is scrolled by wheel and (over CDP) by touch. */
async function scrollPerf(page: Page, touch: boolean) {
  await page.evaluate(() => {
    const w = window as unknown as { __perf: { long: number[]; frames: number[] } };
    w.__perf = { long: [], frames: [] };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.long.push(Math.round(e.duration)); }).observe({ type: "longtask" });
    let last = performance.now();
    const tick = (t: number): void => { w.__perf.frames.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  // Down the page and back, at least sixty steps (the page is about a screen and a half).
  const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const steps = Math.max(30, Math.ceil(total / 120));
  for (let i = 0; i < 2 * steps; i++) { await page.mouse.wheel(0, i < steps ? 120 : -120); await page.waitForTimeout(16); }
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    for (let k = 0; k < 4; k++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 300 }] });
      for (let i = 1; i <= 16; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 300 + i * 24 }] }); await page.waitForTimeout(8); }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(200);
    }
  }
  const perf = await page.evaluate(() => (window as unknown as { __perf: { long: number[]; frames: number[] } }).__perf);
  const frames = perf.frames.slice(3);
  return { avg: frames.reduce((a, b) => a + b, 0) / frames.length, frames: frames.length, long: perf.long.filter((d) => d > 50) };
}

test("scrolling on a slow phone has no long task and keeps its frames under 33 ms @mobile", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CPU throttling and touch input are CDP");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto("/?ascii=1");
  await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Cloudflare");
  await page.waitForTimeout(1200);
  const p = await scrollPerf(page, true);
  expect(p.frames).toBeGreaterThan(30);
  expect(p.avg, `average frame ${p.avg.toFixed(1)} ms`).toBeLessThan(33);
  expect(p.long, "long tasks").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("scrolling on a desktop at 1920x1080 has no long task and keeps its frames under 33 ms", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "the desktop profile");
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/?ascii=1");
  await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Cloudflare");
  await page.waitForTimeout(1200);
  const p = await scrollPerf(page, false);
  expect(p.frames).toBeGreaterThan(30);
  expect(p.avg, `average frame ${p.avg.toFixed(1)} ms`).toBeLessThan(33);
  expect(p.long, "long tasks").toEqual([]);
});

// The drawing's motion: packets ride (a dot and its tail of dots, in the role's colour), a box reached flashes
// with its words untouched, and all of it waits while the drawing is off screen or the tab hidden.
test("packets ride the lines and boxes flash, the words stay, and the motion pauses off screen and in a hidden tab", async ({ page }) => {
  await page.goto("/?ascii=1");
  const dg = page.locator("pre.ascii-dg:not([hidden])");
  await expect(dg).toContainText("Visitor");
  await unfold(page);
  await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
  // Within a few seconds a packet is on its way, and a box it reached has flashed.
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll(".ascii-pk.pk")].some((e) => parseFloat(getComputedStyle(e).opacity) > 0.5)), { timeout: 8000 }).toBe(true);
  await expect.poll(() => page.locator(".ascii-dg-lit").count(), { timeout: 12000 }).toBeGreaterThan(0);
  // The packets' layer carries dots only; a flash carries its frame, never a letter nor a dot in place of a space.
  expect(await page.locator(".ascii-dg-pk:not([hidden])").first().evaluate((el) => (el.textContent ?? "").replace(/[●•·\s]/g, ""))).toBe("");
  expect(await page.locator(".ascii-dg-lit").first().evaluate((el) => (el.textContent ?? "").replace(/[\s┌┐└┘─│├┤┬┴┼]/g, ""))).toBe("");
  // Letters and digits in the drawing, by position, read five times half a second apart: the same.
  const letters = (): Promise<string> => dg.evaluate((pre) => (pre.textContent ?? "").replace(/[^\p{L}\p{N}\n]/gu, " "));
  const first = await letters();
  expect(first).toMatch(/Visitor/);
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(500); expect(await letters(), `sample ${i}`).toBe(first); }
  // The compositor moves them: a packet's animation is transform and opacity, nothing else.
  expect(await page.evaluate(() => [...document.querySelectorAll(".ascii-pk")].flatMap((e) => e.getAnimations()).flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p)))).filter((p, i, all) => all.indexOf(p) === i).sort())).toEqual(["opacity", "transform"]);
  // (A cell that has arrived is finished until its span goes, a frame later: neither running nor paused.)
  const states = () => page.evaluate(() => [...new Set([...document.querySelectorAll(".ascii-dg-wrap")].flatMap((w) => [...w.querySelectorAll("*")].flatMap((e) => e.getAnimations())).map((a) => a.playState).filter((s) => s !== "finished"))].sort());
  expect(await states()).toEqual(["running"]);
  // Hidden tab: everything pauses; shown again: it runs.
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
  expect(await states()).toEqual(["paused"]);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); document.dispatchEvent(new Event("visibilitychange")); });
  expect(await states()).toEqual(["running"]);
  // Off screen: the drawing's motion waits, and nothing new is sent.
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await page.waitForTimeout(600);
  expect(await states()).not.toContain("running");
  const n = await page.locator(".ascii-pk").count();
  await page.waitForTimeout(1500);
  expect(await page.locator(".ascii-pk").count()).toBe(n);
});

// The drawing's own traffic is a journey: from the Visitor, box after box, to a destination, each box
// lit as it is reached (four flashes on the way to any of them), the packet in the destination's
// colour the whole way.
test("a journey rides from the visitor to a destination, lighting every box on its way", async ({ page }) => {
  await page.goto("/?ascii=1");
  const dg = page.locator("pre.ascii-dg:not([hidden])");
  await expect(dg).toContainText("Visitor");
  await unfold(page);
  await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
  // The flashes as they come (each fades in its turn), gathered over a journey or two.
  const lit = new Set<string>();
  for (let i = 0; i < 60 && !([...lit].filter((c) => /b-path/.test(c)).length >= 3 && [...lit].some((c) => /b-(site|lab|work|project)/.test(c))); i++) {
    for (const c of await page.locator(".ascii-dg-lit").evaluateAll((els) => els.map((e) => { const on = e.querySelector(".on"); const r = on?.getBoundingClientRect(); return `${on?.className ?? ""} @${Math.round(r?.left ?? 0)},${Math.round((r?.top ?? 0) + scrollY)}`; }))) lit.add(c);
    await page.waitForTimeout(200);
  }
  expect([...lit].filter((c) => /b-path/.test(c)).length, "the boxes on the way lit").toBeGreaterThanOrEqual(3);
  expect([...lit].some((c) => /b-(site|lab|work|project)/.test(c)), "a destination lit").toBe(true);
  // One journey's cells share one colour: the destination's.
  const colours = await page.evaluate(() => [...new Set([...document.querySelectorAll(".ascii-pk")].filter((e) => parseFloat(getComputedStyle(e).opacity) > 0).map((e) => getComputedStyle(e).color))]);
  expect(colours.length).toBeGreaterThan(0);
  expect(colours.length).toBeLessThanOrEqual(2);
});

// Under reduced motion nothing rides: the way to this page stays lit instead, its lines hot and its
// boxes on, and nothing in the drawing animates.
test("under reduced motion no packet rides and the route to this page stays lit", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?ascii=1");
  const dg = page.locator("pre.ascii-dg:not([hidden])");
  await expect(dg).toContainText("Visitor");
  await unfold(page);
  await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(2500);
  expect(await page.locator(".ascii-pk").count()).toBe(0);
  expect(await page.locator(".ascii-dg-lit").count()).toBe(0);
  // (Cells, not spans: the layer draws a run of neighbouring cells of one class as one span.)
  const layer = page.locator(".ascii-dg-wrap:has(pre.ascii-dg:not([hidden])) .ascii-dg-fx:not(.ascii-dg-pk)");
  const cells = (sel: string) => layer.locator(sel).evaluateAll((es) => es.reduce((n, e) => n + [...(e.textContent ?? "")].length, 0));
  expect(await cells(".hot"), "hot line cells").toBeGreaterThan(10);
  expect(await cells(".on.b-site:not(.fill)"), "this site's frame on").toBeGreaterThan(10);
  expect(await cells(".on.b-path:not(.fill)"), "the boxes on the way on").toBeGreaterThan(30);
  // A lit box is its own frame in its colour (not doubled, which read as a border, not a line): no dot stands in for a space inside it, between its words or round them.
  expect(await layer.evaluate((el) => [...(el.textContent ?? "")].filter((ch) => ch === "·").length), "dots in the lit layer").toBe(0);
  expect(await layer.locator(".on").evaluateAll((es) => es.map((e) => e.textContent ?? "").join("").replace(/[┌┐└┘─│├┤┬┴┼]/g, "")), "a lit frame, its lines only").toBe("");
  expect(await page.evaluate(() => [...document.querySelectorAll(".ascii-dg-wrap *")].flatMap((e) => e.getAnimations()).length)).toBe(0);
});

// The page never scrolls by itself: not on arrival, not while the drawing moves, not with a fragment.
test("the page never scrolls or jumps by itself", async ({ page }) => {
  await page.goto("/?ascii=1");
  await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.locator("#about").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => scrollY)).toBe(y);
  // A link to a screen: where it lands, it stays.
  await page.goto("/?ascii=1#w-lab");
  await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
  await page.waitForTimeout(800);
  const z = await page.evaluate(() => scrollY);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => scrollY)).toBe(z);
});

// The field behind the page moves while the page is still (a region with no text in it changes
// between two looks two seconds apart), by the compositor alone, and stands still with reduced motion.
test("the field moves when idle, with no script in it, and not under reduced motion", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "a wide viewport, for a region beside the words");
  await page.setViewportSize({ width: 1440, height: 900 });
  const clip = { x: 1220, y: 200, width: 200, height: 220 };
  const look = async (): Promise<string> => (await page.screenshot({ clip })).toString("base64");
  const toAbout = () => page.locator("#about").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.goto("/?ascii=1");
  await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
  await toAbout();
  await page.waitForTimeout(1500);
  expect(await page.locator(".d2-about__in").boundingBox().then((b) => b!.x + b!.width)).toBeLessThan(clip.x);
  const a = await look();
  await page.waitForTimeout(2200);
  expect(await look(), "the field changed between two looks").not.toBe(a);
  // CSS animations on the body's pseudo-elements, transform and opacity only.
  expect(await page.evaluate(() => document.getAnimations().filter((x) => (x.effect as KeyframeEffect).target === document.body).map((x) => [(x.effect as KeyframeEffect).pseudoElement, (x as CSSAnimation).animationName, x.playState].join(" ")).sort())).toEqual(["::after field-breathe running", "::after field-far running", "::before field-breathe running", "::before field-near running"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?ascii=1");
  await expect(page.locator("pre.ascii-dg:not([hidden])")).toContainText("Visitor");
  await toAbout();
  await page.waitForTimeout(1500);
  const c = await look();
  await page.waitForTimeout(2200);
  expect(await look(), "still under reduced motion").toBe(c);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

// The popup beside a box, for every node that can take focus: on screen and clear of the header.
test("the popup keeps clear of the sticky header for every node @mobile", async ({ page }) => {
  await page.goto("/?ascii=1");
  const dg = page.locator("pre.ascii-dg:not([hidden])");
  await expect(dg).toContainText("Visitor");
  await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
  await unfold(page);
  await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
  const header = await page.locator(".site-header").boundingBox();
  const nodes = await page.locator("svg.entry-map:visible a[data-node]").evaluateAll((els) => els.map((e) => e.getAttribute("data-node")!));
  expect(nodes.length).toBeGreaterThan(5);
  for (const id of nodes) {
    await page.locator(`svg.entry-map:visible a[data-node="${id}"]`).focus();
    await expect(page.locator(".ascii-tip:not([hidden])")).toBeVisible();
    const tip = (await page.locator(".ascii-tip:not([hidden])").boundingBox())!;
    expect(tip.y, `${id}: popup under the header`).toBeGreaterThanOrEqual(header!.y + header!.height);
    expect(tip.x).toBeGreaterThanOrEqual(0);
    expect(tip.x + tip.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  }
});
