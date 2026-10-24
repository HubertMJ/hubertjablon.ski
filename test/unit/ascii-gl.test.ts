import { describe, expect, it } from "vitest";
import { CANDIDATES, CELL, chooseRamp, due, fontPx, pickDpr } from "../../src/ascii/gl/ramp";
import { BOLD, Charset, HAS_BG, LIGHT, Layer, ROLE, dim, frame, rgb, tone } from "../../src/ascii/gl/screen";

// The display's parts that need no GPU and no layout: the glyph ramp from measured ink, the frame and
// pixel budgets, the cell memory, and how a diagram's classes become colours and light.
describe("ASCII display: the glyph ramp", () => {
  const ink: [string, number][] = CANDIDATES.map((c, i) => [c, c === " " ? 0 : i / CANDIDATES.length]);

  it("steps from the faintest to the heaviest glyph, each once, never a blank", () => {
    const ramp = chooseRamp(ink, 8);
    expect(ramp).toHaveLength(8);
    expect(new Set(ramp.map(([c]) => c)).size).toBe(8);
    expect(ramp.map(([c]) => c)).not.toContain(" ");
    for (let i = 1; i < ramp.length; i++) expect(ramp[i][1]).toBeGreaterThan(ramp[i - 1][1]);
    expect(ramp[0][1]).toBe(ink.filter(([, v]) => v > 0).sort((a, b) => a[1] - b[1])[0][1]);
    expect(ramp[ramp.length - 1][1]).toBe(Math.max(...ink.map(([, v]) => v)));
  });

  it("takes every glyph when fewer were measured than asked for, and never a dash (a line glyph)", () => {
    expect(chooseRamp([["#", 0.5], [".", 0.1], [" ", 0]], 8).map(([c]) => c)).toEqual([".", "#"]);
    expect(CANDIDATES).not.toContain("-");
  });

  it("has the cell the page's text is set in", () => {
    expect(CELL).toEqual({ w: 8, h: 16 });
    // LabMono's advance is 0.602 em: one cell wide at about 13.3px.
    expect(fontPx(0.602)).toBeCloseTo(13.29, 1);
    expect(fontPx(0)).toBeCloseTo(13.29, 1);
  });
});

describe("ASCII display: the budget", () => {
  it("caps the device pixel ratio and never goes under one", () => {
    expect(pickDpr(3)).toBe(1.5);
    expect(pickDpr(1.25)).toBe(1.25);
    expect(pickDpr(0)).toBe(1);
    expect(pickDpr(2, 1)).toBe(1);
  });

  it("lets a frame through at most 30 times a second: every second frame on a 60 Hz screen", () => {
    let last = 0, drawn = 0;
    for (let f = 1; f <= 60; f++) { const now = f * 16.667; if (due(now, last, 30)) { drawn++; last = now; } }
    expect(drawn).toBe(30);
    expect(due(10, 0, 30)).toBe(false);
  });
});

describe("ASCII display: the cell memory", () => {
  it("gives each character one atlas index, after the ramp, and knows when the atlas is stale", () => {
    const cs = new Charset(15);
    expect(cs.index("a")).toBe(15);
    expect(cs.index("b")).toBe(16);
    expect(cs.index("a")).toBe(15);
    expect(cs.chars).toEqual(["a", "b"]);
    expect(cs.dirty).toBe(true);
    cs.dirty = false;
    cs.index("a");
    expect(cs.dirty).toBe(false);
    cs.index("ł");
    expect(cs.dirty).toBe(true);
  });

  it("holds a glyph, a light or a background in a cell, and nothing outside its bounds", () => {
    const l = new Layer(4, 2);
    l.glyph(0, 1, 300, [1, 2, 3], true);
    expect(l.glyphAt(0, 1)).toBe(300);
    expect(l.a[(0 * 4 + 1) * 4 + 2] & BOLD).toBe(BOLD);
    expect([...l.fg.slice(4, 8)]).toEqual([1, 2, 3, 255]);
    l.light(1, 2, 0.5, [9, 9, 9]);
    expect(l.lightAt(1, 2)).toBeCloseTo(0.5, 1);
    expect(l.glyphAt(1, 2)).toBe(0);
    l.fill(0, 0, 1, 3, [7, 7, 7]);
    expect(l.a[2] & HAS_BG).toBe(HAS_BG);
    // A glyph written over a background keeps the background; a light too.
    l.glyph(0, 0, 20, [0, 0, 0]);
    expect(l.a[2] & HAS_BG).toBe(HAS_BG);
    expect(l.a[(1 * 4 + 2) * 4 + 2] & (HAS_BG | LIGHT)).toBe(HAS_BG | LIGHT);
    expect(l.has(0, 1)).toBe(true);
    l.erase(0, 0, 0, 3);
    expect(l.has(0, 1)).toBe(false);
    expect(() => l.glyph(5, 5, 1, [0, 0, 0])).not.toThrow();
    expect(l.glyphAt(5, 5)).toBe(0);
    l.resize(2, 2);
    expect(l.has(0, 0)).toBe(false);
  });

  it("box-draws a frame, dashed or solid, with corners only where two sides meet", () => {
    const cs = new Charset(1);
    const l = new Layer(5, 3);
    frame(l, cs, 0, 0, 2, 4, { top: true, right: true, bottom: true, left: true, dashed: false }, [1, 1, 1]);
    const at = (r: number, c: number): string => cs.chars[l.glyphAt(r, c) - 1] ?? " ";
    expect([0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => at(r, c)).join(""))).toEqual(["┌───┐", "│   │", "└───┘"]);
    const m = new Layer(5, 3);
    frame(m, cs, 0, 0, 2, 4, { top: false, right: false, bottom: true, left: false, dashed: true }, [1, 1, 1]);
    expect([0, 1, 2, 3, 4].map((c) => cs.chars[m.glyphAt(2, c) - 1]).join("")).toBe("┄┄┄┄┄");
    expect(m.has(0, 0)).toBe(false);
  });

  it("reads the computed colours, drops what is as good as transparent, and dims over the display's black", () => {
    expect(rgb("rgb(201, 212, 197)")).toEqual([201, 212, 197]);
    expect(rgb("rgba(11, 15, 13, 0.92)")).toEqual([11, 15, 13]);
    expect(rgb("rgba(0, 0, 0, 0)")).toBeNull();
    expect(rgb("transparent")).toBeNull();
    expect(dim([255, 255, 255], 0.5, [1, 1, 1])).toEqual([128, 128, 128]);
  });
});

describe("ASCII display: a diagram's classes as light and colour", () => {
  it("lights a packet's head fully and its trail less, so the shader writes the glyphs by brightness", () => {
    expect(tone("pk r-entry", "a").lum).toBe(1);
    const trail = ["▓", "▒", "░"].map((ch) => tone("hot r-entry", ch).lum);
    expect(trail[0]).toBeGreaterThan(trail[1]);
    expect(trail[1]).toBeGreaterThan(trail[2]);
    expect(trail[2]).toBeGreaterThan(0);
    expect(tone("hot r-entry", "─").lum).toBe(0);
  });

  it("draws a frame dim at rest and in its full colour when lit, reached or focused; a lit box's inside as faint light", () => {
    const rest = tone("b-site", "│"), lit = tone("on b-site", "│");
    expect(lit.fg).toEqual(ROLE.site);
    expect(rest.fg.every((v, i) => v <= ROLE.site[i])).toBe(true);
    expect(rest.fg).not.toEqual(ROLE.site);
    expect(tone("focus b-lab", "│").fg).toEqual(ROLE.lab);
    expect(tone("fill on b-lab", " ").lum).toBeGreaterThan(0);
    expect(tone("fill focus b-lab", " ").lum).toBeGreaterThan(tone("fill on b-lab", " ").lum);
    expect(tone("b-work-t", "W")).toMatchObject({ fg: ROLE.work, bold: true, lum: 0 });
    expect(tone("inv b-attack", "x")).toMatchObject({ fg: [7, 9, 10], bg: ROLE.attack });
    expect(tone("z", "┄").fg).toEqual([58, 70, 62]);
    expect(tone("lbl", "/").bold).toBe(false);
  });
});
