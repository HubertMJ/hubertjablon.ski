import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fold, SCREEN, strip, svg } from "../../src/diagram/layout";
import { DESTINATIONS, HOPS } from "../../src/diagram/model";

const readme = readFileSync(join(__dirname, "../../README.md"), "utf8");
const mermaid = readme.split("## How a request reaches it")[1].split("```")[1];
const page = readFileSync(join(__dirname, "../../src/landing.html"), "utf8");

describe("the way in (the landing page's map)", () => {
  it("README's diagram shows every route and every page the model draws", () => {
    for (const d of DESTINATIONS) {
      expect(mermaid, d.route).toContain(`"${d.route}`);
    }
    for (const label of ["Visitor", "Cloudflare edge", "cloudflared ×2", "Cilium Gateway", "This site", "Detection lab", "Work pages"]) expect(mermaid).toContain(label);
    expect(HOPS.map((h) => h.label)).toEqual(["Visitor", "Cloudflare edge", "cloudflared ×2", "Cilium Gateway"]);
    expect(mermaid).toContain('GW -- "/work/" --> WORK');
  });

  it("four destination colours: this site, the cluster, the lab, the /work/ pages", () => {
    expect(new Set(DESTINATIONS.map((d) => d.role))).toEqual(new Set(["site", "project", "lab", "work"]));
    expect(DESTINATIONS.find((d) => d.id === "lab")).toMatchObject({ repo: "detection-lab", role: "lab", route: "/lab/" });
    expect(DESTINATIONS.find((d) => d.id === "work")).toMatchObject({ route: "/work/", repo: "work-mockups", role: "work" });
    for (const dr of [strip(), fold()]) {
      const s = svg(dr);
      for (const role of ["path", "site", "project", "lab", "work"]) expect(s, `${dr.view} ${role}`).toContain(`class="em-node em-${role}"`);
    }
  });

  it("the strip draws every box; the fold every box but the Cluster API (the way in screen lists it)", () => {
    expect(strip().order).toEqual([...HOPS.map((h) => h.id), ...DESTINATIONS.map((d) => d.id)]);
    expect(fold().order).toEqual([...HOPS.map((h) => h.id), "home", "lab", "work", "cluster"]);
    // Every route's label on the strip is its path at the Gateway.
    const s = svg(strip());
    for (const d of DESTINATIONS) expect(s).toContain(`>${d.route}</text>`);
  });

  it("every box is a link to its screen on the page, and every screen it names is there", () => {
    for (const dr of [strip(), fold()]) {
      const s = svg(dr);
      expect(s).not.toMatch(/ style=|<style|<script/);
      for (const id of dr.order) {
        expect(s).toContain(`<a class="em-link" href="#w-${SCREEN[id]}" data-node="${id}"`);
        // ASCII mode finds a drawing by a group carrying data-node.
        expect(s).toMatch(new RegExp(`<g class="em-node em-[a-z]+" data-node="${id}">`));
      }
      // Every box carries its sentence for ASCII mode's popup.
      expect(s.match(/<a [^>]*data-tip="[^"]+"/g)?.length).toBe(dr.order.length);
    }
    for (const screen of new Set(Object.values(SCREEN))) expect(page, screen).toContain(`id="w-${screen}" data-w="${screen}"`);
  });

  it("the dot's route to each box starts at the visitor and ends at the box's edge", () => {
    for (const dr of [strip(), fold()]) {
      const v = dr.boxes.get("visitor")!;
      for (const id of dr.order) {
        const r = dr.routes.get(id)!;
        const pts = [...r.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
        expect(pts[0], `${dr.view} ${id}`).toEqual([v.x + v.w / 2, v.y + v.h / 2]);
        const b = dr.boxes.get(id)!, [x, y] = pts[pts.length - 1];
        if (HOPS.some((h) => h.id === id)) continue; // the path's boxes share the chain to the Gateway
        expect(x, `${dr.view} ${id}`).toBeCloseTo(b.x + b.w / 2, 1);
        expect(y, `${dr.view} ${id}`).toBe(b.y);
      }
      expect(dr.chain).toBe(dr.routes.get("visitor"));
    }
  });
});
