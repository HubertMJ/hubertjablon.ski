import { describe, expect, it } from "vitest";
import { CANDIDATES, CELL, DIRECTIONS, chooseRamp, due, fontPx, pickDpr } from "../../src/ascii/gl/ramp";
import { EDGE, GATEWAY, NODES, PACKETS, PIPES, PROJECTS, RIDE_S, camera, glsl, packetsAt } from "../../src/ascii/gl/scene";

// The display's choices that need no GPU: the glyph ramp from measured ink, the frame and pixel
// budgets, and the room's model as the shader and the frame both read it.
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

  it("takes every glyph when fewer were measured than asked for", () => {
    expect(chooseRamp([["#", 0.5], [".", 0.1], [" ", 0]], 8).map(([c]) => c)).toEqual([".", "#"]);
  });

  it("has four line glyphs in the shader's angle order and a cell the page's text is set in", () => {
    expect(DIRECTIONS).toEqual(["-", "/", "|", "\\"]);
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

describe("ASCII display: the room", () => {
  it("has the edge at the back, the gateway between, and the projects in a row in front, in the page's order", () => {
    expect(PROJECTS.map((p) => p.id)).toEqual(["site", "cluster", "lab", "work"]);
    expect(EDGE.pos[2]).toBeLessThan(GATEWAY.pos[2]);
    for (const p of PROJECTS) expect(p.pos[2]).toBeGreaterThan(GATEWAY.pos[2]);
    expect(PROJECTS.map((p) => p.pos[0])).toEqual([...PROJECTS.map((p) => p.pos[0])].sort((a, b) => a - b));
    expect(PIPES).toHaveLength(1 + PROJECTS.length);
  });

  it("rides every packet from the edge through the gateway to a project, and pauses it at the edge between trips", () => {
    const seen = new Set<string>();
    for (let t = 0; t < RIDE_S * 6; t += 0.05) {
      const ps = packetsAt(t);
      expect(ps).toHaveLength(PACKETS);
      for (const p of ps) {
        if (!p) continue;
        expect(p.t).toBeGreaterThanOrEqual(0);
        expect(p.t).toBeLessThanOrEqual(1);
        // Inside the room: never beyond the edge or in front of the projects.
        expect(p.pos[2]).toBeGreaterThanOrEqual(EDGE.pos[2]);
        expect(p.pos[2]).toBeLessThanOrEqual(PROJECTS[0].pos[2]);
        if (p.t > 0.98) seen.add(PROJECTS.find((q) => q.colour === p.colour)?.id ?? "?");
      }
    }
    expect([...seen].sort()).toEqual(["cluster", "lab", "site", "work"]);
    // Between trips a slot is null, so there is always a moment with fewer than all riding.
    expect(Array.from({ length: 64 }, (_, i) => packetsAt(i * 0.05)).some((ps) => ps.includes(null))).toBe(true);
  });

  it("turns the camera with the page's scroll and stands back on a narrow screen", () => {
    const a = camera(0, 0, [0, 0]), b = camera(0, 800, [0, 0]);
    expect(a.eye).not.toEqual(b.eye);
    expect(Math.hypot(a.eye[0], a.eye[2] - a.at[2])).toBeCloseTo(Math.hypot(b.eye[0], b.eye[2] - b.at[2]), 5);
    const phone = camera(0, 0, [0, 0], 390 / 844);
    expect(Math.hypot(phone.eye[0], phone.eye[2] - phone.at[2])).toBeGreaterThan(Math.hypot(a.eye[0], a.eye[2] - a.at[2]) * 1.4);
  });

  it("writes the model as GLSL constants the shader's arrays are sized by", () => {
    const g = glsl();
    expect(g).toContain(`const int NN = ${NODES.length};`);
    expect(g).toContain(`const int NP = ${PIPES.length};`);
    expect(g).toContain(`const int NPK = ${PACKETS};`);
    expect(g.match(/vec3\(/g)?.length).toBe(NODES.length * 3 + PIPES.length * 2);
    // Every number a float literal: an integer alone would not compile into a vec3.
    expect(g).not.toMatch(/vec3\((-?\d+)[,)]/);
  });
});
