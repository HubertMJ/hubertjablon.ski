// ASCII mode: a hidden second look for every page of the site, kept beside the normal one until the
// owner decides to switch. Off by default; typing "ascii" anywhere (or tapping the page's title five
// times, on a phone) turns it on or off, and ?ascii=1 / ?ascii=0 in a link does the same. The choice is
// stored under one key on the origin, so it follows the visitor from page to page.
//
// What it changes: the stylesheet's html.ascii block re-skins the page as a terminal; this module puts
// a character-cell display behind it (./gl: the way in as a lit room, ray-marched and written in
// glyphs by the GPU, fetched only now; a slow CSS field where there is no WebGL2), a block-letter
// banner over the title, and turns every diagram (any SVG with g[data-node]) into a character drawing
// that follows the SVG's own state each frame. The SVG stays in the page, visually hidden, so screen
// readers, keyboard focus and click handlers keep using it; the drawing shows the focused node and
// passes clicks on a box to its node.
//
// The same directory is copied into every repository that serves a page of the site.

import type { Display } from "./gl";
import { boxFx, packet, pick, type Over } from "./grid";
import { fromSvg, wrap, type Drawing } from "./svg";

import { KEY } from "./prepaint";

export { prepaintAscii } from "./prepaint";
const TICK_MS = 70;
const root = document.documentElement;
const calm = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- block letters for the banner ----------
const FONT: Record<string, string[]> = {
  A: [" ███ ", "█   █", "█████", "█   █", "█   █"], B: ["████ ", "█   █", "████ ", "█   █", "████ "], C: [" ████", "█    ", "█    ", "█    ", " ████"],
  D: ["████ ", "█   █", "█   █", "█   █", "████ "], E: ["█████", "█    ", "████ ", "█    ", "█████"], F: ["█████", "█    ", "████ ", "█    ", "█    "],
  G: [" ████", "█    ", "█  ██", "█   █", " ████"], H: ["█   █", "█   █", "█████", "█   █", "█   █"], I: ["███", " █ ", " █ ", " █ ", "███"],
  J: ["  ███", "   █ ", "   █ ", "█  █ ", " ██  "], K: ["█   █", "█  █ ", "███  ", "█  █ ", "█   █"], L: ["█    ", "█    ", "█    ", "█    ", "█████"],
  M: ["█   █", "██ ██", "█ █ █", "█   █", "█   █"], N: ["█   █", "██  █", "█ █ █", "█  ██", "█   █"], O: [" ███ ", "█   █", "█   █", "█   █", " ███ "],
  P: ["████ ", "█   █", "████ ", "█    ", "█    "], Q: [" ███ ", "█   █", "█ █ █", "█  █ ", " ██ █"], R: ["████ ", "█   █", "████ ", "█  █ ", "█   █"],
  S: [" ████", "█    ", " ███ ", "    █", "████ "], T: ["█████", "  █  ", "  █  ", "  █  ", "  █  "], U: ["█   █", "█   █", "█   █", "█   █", " ███ "],
  V: ["█   █", "█   █", "█   █", " █ █ ", "  █  "], W: ["█   █", "█   █", "█ █ █", "██ ██", "█   █"], X: ["█   █", " █ █ ", "  █  ", " █ █ ", "█   █"],
  Y: ["█   █", " █ █ ", "  █  ", "  █  ", "  █  "], Z: ["█████", "   █ ", "  █  ", " █   ", "█████"],
  0: [" ███ ", "█  ██", "█ █ █", "██  █", " ███ "], 1: [" █ ", "██ ", " █ ", " █ ", "███"], 2: ["████ ", "    █", " ███ ", "█    ", "█████"],
  3: ["████ ", "    █", " ███ ", "    █", "████ "], 4: ["█   █", "█   █", "█████", "    █", "    █"], 5: ["█████", "█    ", "████ ", "    █", "████ "],
  6: [" ███ ", "█    ", "████ ", "█   █", " ███ "], 7: ["█████", "    █", "   █ ", "  █  ", "  █  "], 8: [" ███ ", "█   █", " ███ ", "█   █", " ███ "],
  9: [" ███ ", "█   █", " ████", "    █", " ███ "], ".": [" ", " ", " ", " ", "█"], "-": ["   ", "   ", "███", "   ", "   "],
  "/": ["    █", "   █ ", "  █  ", " █   ", "█    "], " ": ["  ", "  ", "  ", "  ", "  "],
  Ł: ["█    ", "█  █ ", "███  ", "█    ", "█████"],
};
/** The accents, drawn in a row of their own above the letter: the acute (Ń Ó Ś Ć Ź) and the dot (Ż). */
const ACCENT: Record<string, [string, string]> = { Ń: ["N", "  ██ "], Ó: ["O", "  ██ "], Ś: ["S", "  ██ "], Ć: ["C", "  ██ "], Ź: ["Z", "  ██ "], Ż: ["Z", "  █  "] };
const ACCENT_SLIM: Record<string, string> = { Ń: " ██", Ó: " ██", Ś: " ██", Ć: " ██", Ź: " ██", Ż: " █ " };
/** The same letters three cells wide, for the display on a phone, where every cell is one character
 * and the wide letters do not fit a word across. */
const SLIM: Record<string, string[]> = {
  A: [" █ ", "█ █", "███", "█ █", "█ █"], B: ["██ ", "█ █", "██ ", "█ █", "██ "], C: ["███", "█  ", "█  ", "█  ", "███"], D: ["██ ", "█ █", "█ █", "█ █", "██ "],
  E: ["███", "█  ", "██ ", "█  ", "███"], F: ["███", "█  ", "██ ", "█  ", "█  "], G: ["███", "█  ", "█ █", "█ █", "███"], H: ["█ █", "█ █", "███", "█ █", "█ █"],
  I: ["███", " █ ", " █ ", " █ ", "███"], J: ["  █", "  █", "  █", "█ █", "███"], K: ["█ █", "█ █", "██ ", "█ █", "█ █"], L: ["█  ", "█  ", "█  ", "█  ", "███"],
  M: ["█ █", "███", "███", "█ █", "█ █"], N: ["██ ", "█ █", "█ █", "█ █", "█ █"], O: ["███", "█ █", "█ █", "█ █", "███"], P: ["███", "█ █", "███", "█  ", "█  "],
  Q: ["███", "█ █", "█ █", "███", "  █"], R: ["███", "█ █", "██ ", "█ █", "█ █"], S: ["███", "█  ", "███", "  █", "███"], T: ["███", " █ ", " █ ", " █ ", " █ "],
  U: ["█ █", "█ █", "█ █", "█ █", "███"], V: ["█ █", "█ █", "█ █", "█ █", " █ "], W: ["█ █", "█ █", "███", "███", "█ █"], X: ["█ █", "█ █", " █ ", "█ █", "█ █"],
  Y: ["█ █", "█ █", " █ ", " █ ", " █ "], Z: ["███", "  █", " █ ", "█  ", "███"], Ł: ["█  ", "█ █", "██ ", "█  ", "███"],
  0: ["███", "█ █", "█ █", "█ █", "███"], 1: [" █ ", "██ ", " █ ", " █ ", "███"], 2: ["███", "  █", "███", "█  ", "███"], 3: ["███", "  █", "███", "  █", "███"],
  4: ["█ █", "█ █", "███", "  █", "  █"], 5: ["███", "█  ", "███", "  █", "███"], 6: ["███", "█  ", "███", "█ █", "███"], 7: ["███", "  █", "  █", "  █", "  █"],
  8: ["███", "█ █", "███", "█ █", "███"], 9: ["███", "█ █", "███", "  █", "███"], ".": [" ", " ", " ", " ", "█"], "-": ["   ", "   ", "███", "   ", "   "],
  "/": ["  █", "  █", " █ ", "█  ", "█  "], " ": [" ", " ", " ", " ", " "],
};
/** Block letters, five cells wide (three with `slim`), five rows, with a sixth row above for the
 * accents when the text has an accented letter (Jabłoński keeps its ł and ń; other accents are
 * dropped); unknown characters are gaps. */
export const bigText = (s: string, slim = false): string[] => {
  const font = slim ? SLIM : FONT;
  const chars = [...s.toUpperCase()].map((ch) => (font[ch] || ACCENT[ch] ? ch : ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const accents = chars.some((ch) => ACCENT[ch]);
  const glyph = (ch: string): string[] => font[ACCENT[ch]?.[0] ?? ch] ?? font[" "];
  const rows = [0, 1, 2, 3, 4].map((r) => chars.map((ch) => glyph(ch)[r]).join(" "));
  if (!accents) return rows;
  return [chars.map((ch) => (ACCENT[ch] ? (slim ? ACCENT_SLIM[ch] : ACCENT[ch][1]) : " ".repeat([...glyph(ch)[0]].length))).join(" "), ...rows];
};

/** The largest font size, at most `max` px, at which the pre's drawn text fits its container. Measured
 * on the drawing itself, not assumed: some platforms round each glyph's advance to whole pixels. */
const fitted = new WeakMap<HTMLElement, string>();
function fit(pre: HTMLElement, cols: number, max: number, styled: HTMLElement = pre): void {
  // On the display, or a page on a grid, every drawn character is one cell: the cell's font, whatever was asked.
  if (display) max = display.fontPx; else if (cellFont) max = cellFont;
  // Nothing measured (a layout flush every frame would be) unless the window's width, the columns,
  // the size asked or the font changed since the last fit.
  const key = `${innerWidth}:${cols}:${max}:${document.fonts?.check("12px LabMono") ?? true}`;
  if (fitted.get(pre) === key) return;
  const avail = contentWidth(styled.parentElement);
  const fits = (size: number): boolean => {
    styled.style.setProperty("--fs", `${size.toFixed(2)}px`);
    return pre.scrollWidth <= avail + 0.5;
  };
  let fs = Math.min(max, avail / cols / 0.602);
  if (!fits(fs)) {
    let lo = 4, hi = fs;
    for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    fs = lo;
    fits(fs);
  }
  fitted.set(pre, key);
}

/** The width a child of `el` can take: its box less its padding. */
function contentWidth(el: Element | null): number {
  if (!el) return innerWidth;
  const cs = getComputedStyle(el);
  return el.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
}

// ---------- the parts the mode adds, and how they are taken away ----------
interface View { svg: SVGSVGElement; pre: HTMLPreElement; /** The frame's layer over the drawing, rebuilt each frame instead of the drawing. */ layer: HTMLPreElement; d: Drawing; dirty: boolean; onScreen: boolean; mo: MutationObserver; io: IntersectionObserver;
  /** On the display, the drawing whose plain grid the pre holds (for its size): rendered once per drawing. */
  shown?: Drawing;
  packets: { e: Drawing["edges"][number]; pos: number; step: number }[]; fx: Map<string, number>; wasLit: Map<Element, boolean>; wasState: Map<string, string>; t: number;
  /** The box under the pointer, and the popup beside it (or beside the focused node). */
  hover: string | null; tip: HTMLPreElement; tipFor: string | null; tipT: number }

let views: View[] = [];
let added: Element[] = [];
let timers: number[] = [];
let watch: MutationObserver | null = null;
let banner = "";
const cleanups: (() => void)[] = [];

let mountGen = 0;
/** The GPU display while it is on: the diagrams draw into it instead of their <pre>s, and every
 * drawn text is sized to its cell. */
let display: Display | null = null;
/** Draws the banner again (on the display, in its cell font). */
let relayout: (() => void) | null = null;
/** How the mode is wanted: with the GPU display (default), and, for a page laid out on a character
 * grid (the mock-ups), the font size of its cell, so every drawn character is one cell there too. */
let wantDisplay = true, cellFont: number | null = null, wantField = true;

/** The display behind the page: the GPU one (./gl, fetched now, not before) where WebGL2 is there,
 * else the slow CSS field. Whichever it is, it is gone again with the mode. */
async function mountDisplay(still: boolean): Promise<void> {
  const gen = ++mountGen;
  let d: Display | null = null;
  try {
    d = wantDisplay ? (await import("./gl")).mountGl({ still }) : null;
  } catch {
    d = null; // the chunk did not arrive, or the GPU refused: the field below stands in
  }
  // The mode may have been turned off, or off and on, while the chunk was on its way.
  if (gen !== mountGen || !root.classList.contains("ascii")) { d?.destroy(); return; }
  if (d) {
    root.classList.add("ascii-gl");
    display = d;
    for (const v of views) v.dirty = true;
    relayout?.();
    const dd = d;
    cleanups.push(() => { dd.destroy(); display = null; root.classList.remove("ascii-gl"); });
  } else if (wantField) mountField(still);
}

function mountField(still: boolean): void {
  const bg = document.createElement("pre");
  bg.className = "ascii-bg";
  bg.setAttribute("aria-hidden", "true");
  document.body.prepend(bg);
  added.push(bg);
  const ramp = " .·:-=+";
  let ft = 0;
  const field = (): void => {
    const cols = Math.ceil(innerWidth / 8.4) + 1, rows = Math.ceil(innerHeight / 16.8) + 1;
    let out = "";
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = Math.sin(c * 0.09 + ft * 0.5) + Math.sin(r * 0.21 - ft * 0.35) + Math.sin((c + r * 1.7) * 0.045 + ft * 0.22);
        out += ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(((v + 3) / 6) * ramp.length)))];
      }
      out += "\n";
    }
    bg.textContent = out;
    ft += 0.05;
  };
  field();
  if (!still) timers.push(window.setInterval(() => { if (!document.hidden) field(); }, 100));
}

function mount(): void {
  const still = calm();
  void mountDisplay(still);

  // The banner over the page's title.
  const h1 = document.querySelector("main h1");
  if (h1 && banner) {
    const pre = document.createElement("pre");
    pre.className = "ascii-banner";
    pre.setAttribute("aria-hidden", "true");
    const words = banner.split(" ");
    const draw = (): void => {
      const narrow = innerWidth <= 760 && words.length > 1;
      const rowsOf = (slim: boolean): string[] => (narrow ? words.flatMap((w, i) => [...(i ? [""] : []), ...bigText(w, slim)]) : bigText(banner, slim));
      let rows = rowsOf(false);
      // On the display a cell is a character: letters that do not fit across are set slim, not shrunk.
      if ((display || cellFont) && Math.max(...rows.map((l) => [...l].length)) > Math.floor(contentWidth(pre.parentElement) / 8)) rows = rowsOf(true);
      const frag = document.createDocumentFragment();
      rows.forEach((line, i) => {
        let buf = "";
        for (const ch of line) {
          if (ch === "█" && !still && !display && Math.random() < 0.005) {
            if (buf) frag.append(buf);
            buf = "";
            const s = document.createElement("span");
            s.className = "ascii-glitch";
            s.textContent = pick("▓▒░");
            frag.append(s);
          } else buf += ch;
        }
        frag.append(buf + (i < rows.length - 1 ? "\n" : ""));
      });
      pre.replaceChildren(frag);
      if (pre.isConnected) fit(pre, Math.max(...rows.map((l) => [...l].length)), 15);
    };
    h1.before(pre);
    draw();
    // When the banner spells the title itself (the landing page's name), the title steps back for
    // screen readers only, rather than saying it twice on screen.
    const plain = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/gi, "l").toLowerCase().trim();
    if (plain(h1.textContent ?? "") === plain(banner)) {
      h1.classList.add("ascii-said");
      cleanups.push(() => h1.classList.remove("ascii-said"));
    }
    added.push(pre);
    // The glitch is the field's; on the display the banner stands (its rows would be read again each time).
    if (!still) timers.push(window.setInterval(() => { if (!document.hidden && !display) draw(); }, 320));
    let width = innerWidth;
    const onResize = (): void => { if (innerWidth !== width) { width = innerWidth; draw(); } };
    addEventListener("resize", onResize);
    cleanups.push(() => removeEventListener("resize", onResize));
    relayout = draw;
    cleanups.push(() => { relayout = null; });
  }

  // The diagrams, now and as pages mount new ones (the lab's incident drawing arrives with its data).
  scan();
  watch = new MutationObserver(() => scan());
  watch.observe(document.body, { childList: true, subtree: true });
  timers.push(window.setInterval(() => { if (!document.hidden) for (const v of views) frame(v, still); }, still ? 500 : TICK_MS));
  // A change of width lays the drawings out again; a change of height alone (a phone's address bar
  // coming and going as the page scrolls) changes nothing here.
  let width = innerWidth;
  const onResize = (): void => { if (innerWidth === width) return; width = innerWidth; for (const v of views) v.dirty = true; };
  addEventListener("resize", onResize);
  cleanups.push(() => removeEventListener("resize", onResize));
}

function unmount(): void {
  timers.forEach(clearInterval);
  timers = [];
  watch?.disconnect();
  watch = null;
  for (const v of views) { v.mo.disconnect(); v.io.disconnect(); v.pre.parentElement?.remove(); v.tip.remove(); v.svg.classList.remove("ascii-src"); }
  views = [];
  added.forEach((el) => el.remove());
  added = [];
  cleanups.splice(0).forEach((f) => f());
}

function scan(): void {
  views = views.filter((v) => {
    if (v.svg.isConnected) return true;
    v.mo.disconnect(); v.io.disconnect(); v.pre.parentElement?.remove(); v.tip.remove();
    return false;
  });
  for (const svg of document.querySelectorAll<SVGSVGElement>("svg")) {
    if (views.some((v) => v.svg === svg) || !svg.querySelector("g[data-node]")) continue;
    const narrow = /narrow/.test(svg.getAttribute("class") ?? "");
    // The drawing, rendered once per drawing, and over it the frame's layer (packets, a lit box's
    // flicker and fill), the only part rebuilt each frame; both in a wrapper that sizes them alike.
    const wrap = document.createElement("div");
    wrap.className = "ascii-dg-wrap";
    const pre = document.createElement("pre");
    pre.className = `ascii-dg${narrow ? " ascii-dg--narrow" : ""}`;
    pre.setAttribute("aria-hidden", "true");
    const layer = document.createElement("pre");
    layer.className = "ascii-dg-fx";
    layer.setAttribute("aria-hidden", "true");
    wrap.append(pre, layer);
    svg.after(wrap);
    svg.classList.add("ascii-src");
    const tip = document.createElement("pre");
    tip.className = "ascii-tip";
    tip.setAttribute("aria-hidden", "true");
    tip.hidden = true;
    // In a modal dialog (the vLLM mock-up's About drawer) the popup must sit in it: the dialog is above the page.
    (svg.closest("dialog") ?? document.body).append(tip);
    const v: View = { svg, pre, layer, d: fromSvg(svg, columns(svg, narrow)), dirty: false, onScreen: true, mo: new MutationObserver(() => { v.dirty = true; }),
      io: new IntersectionObserver((es) => { for (const e of es) v.onScreen = e.isIntersecting; }), packets: [], fx: new Map(), wasLit: new Map(), wasState: new Map(), t: 0,
      hover: null, tip, tipFor: null, tipT: 0 };
    // Words and gauges change as a story plays: redraw the grid then (states are read every frame).
    v.mo.observe(svg, { subtree: true, characterData: true, childList: true, attributes: true, attributeFilter: ["data-on"] });
    v.io.observe(pre);
    const boxUnder = (e: MouseEvent) => {
      const rect = pre.getBoundingClientRect();
      const c = Math.floor(((e.clientX - rect.left) / rect.width) * v.d.g.w);
      const r = Math.floor(((e.clientY - rect.top) / rect.height) * v.d.g.rows);
      return v.d.g.boxAt(r, c);
    };
    let touch = false;
    pre.addEventListener("pointerdown", (e) => { touch = e.pointerType === "touch"; });
    pre.addEventListener("click", (e) => {
      const b = boxUnder(e);
      const el = b ? v.d.nodes.get(b.id) : undefined;
      if (!el) return;
      // On a touch screen the first tap on a box asks what it is (its node takes focus, the popup
      // shows); a second tap on the same box is the click.
      if (touch && document.activeElement !== el && !el.contains(document.activeElement) && typeof (el as HTMLElement).focus === "function") {
        (el as HTMLElement).focus({ preventScroll: true });
        if (document.activeElement === el) return;
      }
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    // The popup follows a pointer that can hover; on a touch screen a tap opens the caption instead.
    if (matchMedia("(hover: hover)").matches) {
      pre.addEventListener("mousemove", (e) => { const b = boxUnder(e); v.hover = b?.id ?? null; pre.classList.toggle("ascii-dg--over", !!b); });
      pre.addEventListener("mouseleave", () => { v.hover = null; pre.classList.remove("ascii-dg--over"); });
    }
    views.push(v);
    frame(v, calm());
  }
}

/** A drawing's width in characters: 176 (48 for the phone variant); on the display, no more than
 * its container holds at one cell a character, so it never shrinks below the cell. */
function columns(svg: SVGSVGElement, narrow: boolean): number {
  const max = narrow ? 48 : 176;
  if (!display && !cellFont) return max;
  const el = svg.closest("figure") ?? svg.parentElement;
  return Math.max(24, Math.min(max, Math.floor(contentWidth(el) / 8)));
}

const FX = 6;
const TONE: Record<string, string> = { run: "r-attack", detect: "r-detect", record: "r-record", deliver: "r-entry", incident: "r-incident", respond: "r-respond" };
const STATE_K: Record<string, string> = { run: "b-attack", detect: "b-detect", record: "b-record", deliver: "b-entry", incident: "b-incident", respond: "b-respond" };

function frame(v: View, still: boolean): void {
  // The drawing follows its SVG: shown when the SVG's own layout would show it (wide or phone).
  // (Rects, not its own display: a page may hide the variant by hiding its container.)
  const shown = v.svg.getClientRects().length > 0;
  // Set only on a change: setting the same value again still counts as a mutation to the display.
  if (v.pre.hidden === shown) { v.pre.hidden = !shown; v.layer.hidden = !shown; }
  if (!shown) { if (!v.tip.hidden) v.tip.hidden = true; return; }
  // Off screen: no drawing, but keep its size right (the font arriving, a resize), so nothing jumps
  // when it scrolls in.
  if (!v.onScreen && v.t > 0) { fit(v.pre, v.d.g.w, 14, v.pre.parentElement ?? v.pre); if (!v.tip.hidden) v.tip.hidden = true; return; }
  if (v.dirty) {
    v.d = fromSvg(v.svg, columns(v.svg, /narrow/.test(v.pre.className)));
    v.dirty = false;
    // Packets on their way stay on it: the redrawn grid has the same edges (only words and gauges
    // change as a story plays), so each rides on from where it was along its edge's new cells.
    v.packets = v.packets.flatMap((p) => {
      const e = v.d.edges.find((x) => x.el === p.e.el);
      return e && p.pos < e.cells.length ? [{ ...p, e: { ...e, k: p.e.k } }] : [];
    });
  }
  const { g, edges, nodes } = v.d;
  const over: Over = new Map();
  const focus = document.activeElement;
  for (const b of g.boxes.values()) {
    const el = nodes.get(b.id);
    const st = el?.getAttribute("data-state") ?? "idle";
    const lit = st !== "idle";
    const k = lit ? STATE_K[st] ?? b.k : b.k;
    if (lit && (v.wasState.get(b.id) ?? "idle") === "idle" && !still) v.fx.set(b.id, st === "incident" ? FX + 1 : FX);
    v.wasState.set(b.id, st);
    if (lit) for (const [r, c] of b.cells) over.set(r * g.w + c, [null, `on ${k}`]);
    if (el && focus && (el === focus || el.contains(focus))) for (const [r, c] of b.cells) over.set(r * g.w + c, [null, `focus ${k}`]);
  }
  for (const e of edges) {
    const lit = e.el?.getAttribute("data-lit") === "true";
    if (lit) {
      const k = TONE[e.el?.getAttribute("data-tone") ?? ""] ?? e.k;
      for (const [r, c] of e.cells) over.set(r * g.w + c, [null, `hot ${k}`]);
      // A packet the page's own story sends rides at twice the pace, to arrive with the SVG's dot.
      if (!v.wasLit.get(e.el!) && !still) v.packets.push({ e: { ...e, k }, pos: 0, step: 2 });
    }
    if (e.el) v.wasLit.set(e.el, lit);
  }
  // Packets ride the edges on their own, so the drawing keeps moving between runs: each edge about
  // once every 90 frames (6 s), at random, the pace the owner settled on in the mock-up.
  if (!still) for (const e of edges) if (Math.random() < 1 / 90) v.packets.push({ e, pos: 0, step: 1 });
  for (const [id, n] of v.fx) {
    if (n <= 0) { v.fx.delete(id); continue; }
    v.fx.set(id, n - 1);
    const b = g.boxes.get(id);
    if (b) boxFx(g, over, b, n, nodes.get(id)?.getAttribute("data-state") === "incident");
  }
  for (let i = v.packets.length - 1; i >= 0; i--) {
    const p = v.packets[i];
    packet(g, over, p.e.cells, p.pos, p.e.k);
    // Every packet shows on its edge's last cell (the arrowhead) before it is gone, whatever its pace.
    const last = p.e.cells.length - 1;
    if (p.pos >= last) { v.packets.splice(i, 1); if (p.e.to && !v.fx.has(p.e.to)) v.fx.set(p.e.to, FX); }
    else p.pos = Math.min(p.pos + p.step, last);
  }
  // The inside of a lit or focused box fills in (light on the display, faint dots in the DOM), so the
  // lit node is the denser one.
  for (const b of g.boxes.values()) {
    const el = nodes.get(b.id);
    const st = el?.getAttribute("data-state") ?? "idle";
    const focused = !!(el && focus && (el === focus || el.contains(focus)));
    if (st === "idle" && !focused) continue;
    const k = st !== "idle" ? STATE_K[st] ?? b.k : b.k;
    for (let r = b.r + 1; r < b.r + b.h - 1; r++) for (let c = b.c + 1; c < b.c + b.w - 1; c++) if (g.get(r, c) === " " && !over.has(r * g.w + c)) over.set(r * g.w + c, [display ? null : "·", `fill ${focused ? "focus" : "on"} ${k}`]);
  }
  // The drawing is rendered once per drawing; each frame only its layer is, with the frame's cells.
  if (v.shown !== v.d) { g.render(v.pre); v.shown = v.d; }
  if (display) {
    display.grid(v.pre, g, over);
    // Whatever the layer drew before the display arrived is the display's now.
    if (v.layer.firstChild) v.layer.replaceChildren();
  } else g.renderOver(v.layer, over);
  // Sized to the column it sits in: as large as 14px allows, never wider than its container.
  fit(v.pre, g.w, 14, v.pre.parentElement ?? v.pre);
  popup(v, focus, still);
  v.t++;
}

const TIP_W = 36;

/** The short words of the box under the pointer (or of the focused node), in a small frame beside it,
 * typed in. Fixed to the screen and never in the flow, so nothing on the page moves. */
function popup(v: View, focus: Element | null, still: boolean): void {
  const { g, nodes } = v.d;
  const focused = [...nodes].find(([, el]) => focus && (el === focus || el.contains(focus)))?.[0] ?? null;
  const id = v.hover ?? focused;
  const el = id ? nodes.get(id) : undefined;
  const text = el?.getAttribute("data-tip");
  const b = id ? g.boxes.get(id) : undefined;
  if (!id || !text || !b) { if (!v.tip.hidden) v.tip.hidden = true; v.tipFor = null; return; }
  if (v.tipFor !== id) { v.tipFor = id; v.tipT = 0; }
  v.tipT++;
  const title = [...(el?.querySelector("text")?.textContent?.trim() ?? id)].slice(0, TIP_W - 6).join("");
  const body = wrap(text, TIP_W - 4);
  let left = still ? Infinity : v.tipT * 14; // characters revealed so far
  const frag = document.createDocumentFragment();
  const span = (cls: string, s: string): void => { const x = document.createElement("span"); x.className = cls; x.textContent = s; frag.append(x); };
  span("ascii-tip__f", "┌─ "); span("ascii-tip__t", title); span("ascii-tip__f", ` ${"─".repeat(Math.max(1, TIP_W - 5 - [...title].length))}┐\n`);
  for (const line of body) {
    const shown = [...line].slice(0, Math.max(0, left)).join("");
    left -= [...line].length;
    span("ascii-tip__f", "│ "); frag.append(shown.padEnd(TIP_W - 4)); span("ascii-tip__f", " │\n");
  }
  span("ascii-tip__f", `└${"─".repeat(TIP_W - 2)}┘`);
  v.tip.replaceChildren(frag);
  v.tip.hidden = false;
  // Beside the box: to its right if there is room, else to its left; with room for neither (a phone)
  // below the box, or above it. Kept on screen, and never under a sticky or fixed header.
  const rect = v.pre.getBoundingClientRect();
  const cw = rect.width / g.w, rh = rect.height / g.rows;
  const tw = v.tip.offsetWidth, th = v.tip.offsetHeight;
  const top = headerBottom() + 8;
  let x = rect.left + (b.c + b.w + 1) * cw, y = rect.top + b.r * rh;
  if (x + tw > innerWidth - 8) x = rect.left + (b.c - 1) * cw - tw;
  if (x < 8) {
    x = rect.left + b.c * cw;
    y = rect.top + (b.r + b.h) * rh + rh;
    if (y + th > innerHeight - 8) y = rect.top + b.r * rh - th - rh;
  }
  x = Math.max(8, Math.min(x, innerWidth - tw - 8));
  y = Math.max(top, Math.min(y, innerHeight - th - 8));
  v.tip.style.setProperty("left", `${Math.round(x)}px`);
  v.tip.style.setProperty("top", `${Math.round(y)}px`);
}

/** Where a header that stays on screen (sticky or fixed) ends, in viewport px; 0 without one. */
function headerBottom(): number {
  const h = document.querySelector("header, .site-header");
  if (!h) return 0;
  const pos = getComputedStyle(h).position;
  return pos === "sticky" || pos === "fixed" ? h.getBoundingClientRect().bottom : 0;
}

function toast(text: string): void {
  const t = document.createElement("p");
  t.className = "ascii-toast";
  t.setAttribute("role", "status");
  t.textContent = text;
  document.body.append(t);
  window.setTimeout(() => t.remove(), 4200);
}

function set(on: boolean, announce = true): void {
  if (on === root.classList.contains("ascii")) return;
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* not kept: holds for this page view */ }
  if (on) { root.classList.add("ascii"); mount(); } else { unmount(); root.classList.remove("ascii"); }
  if (announce) toast(on ? "ASCII mode on — type “ascii” again to leave" : "ASCII mode off");
}

/** Wire the hidden switch, and mount the mode if the page opened in it. `title` is the banner's text
 * (none: no banner). `display: false` keeps the mode in CSS and DOM; `cell` says the page is laid out
 * on a character grid of that font size; `background: false` leaves out the field behind the page. */
export function setupAscii(title: string, opts: { display?: boolean; cell?: number; background?: boolean } = {}): void {
  banner = title;
  wantDisplay = opts.display ?? true;
  cellFont = opts.cell ?? null;
  wantField = opts.background ?? true;
  let typed = "";
  addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    if (e.ctrlKey || e.metaKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
    typed = (typed + e.key.toLowerCase()).slice(-5);
    if (typed === "ascii") { typed = ""; set(!root.classList.contains("ascii")); }
  });
  // On a phone: five quick taps on the page's title, or on the banner that stands in for it in ASCII
  // mode (on the landing page it hides the title), so the way back is where the way in was.
  let taps: number[] = [];
  addEventListener("click", (e) => {
    const t = e.target as Element | null;
    if (!t?.closest?.("main h1, .ascii-banner")) return;
    const now = Date.now();
    taps = [...taps.filter((x) => now - x < 2500), now];
    if (taps.length >= 5) { taps = []; set(!root.classList.contains("ascii")); }
  });
  if (root.classList.contains("ascii")) mount();
}
