import { expect, test, type Page } from "@playwright/test";
import { diagramProblems } from "./diagram-check";

/** A phone: the map is folded away until asked for; unfold it. */
const unfold = async (page: Page): Promise<void> => { if (await page.locator(".t3__fold").isVisible()) await page.locator(".t3__fold").click(); };
/** A project's page, opened by its screen's button (the one way there on a phone; Home's rows too on a desktop). */
const openProject = async (page: Page, href: string): Promise<void> => {
  const id = href === "/lab/" ? "lab" : href === "/cluster/" ? "cluster" : href.split("/")[2];
  if (!page.url().endsWith(`#w-${id}`)) await page.goto(`/#w-${id}`);
  await Promise.all([page.waitForURL(`**${href}`), page.locator(`.jw[data-w="${id}"] .s3__head .go`).click()]);
};

// This repository serves only the landing page (/). The detection lab (/lab/) and the cluster
// (/cluster/) come from other repositories' images; the Gateway serves them at those same-origin
// paths. For the slide tests, scripts/serve.mjs --e2e stands them in with this site's own head, so a
// cross-document transition to one runs under the real stylesheet and scripts, exactly as it does
// live (a real served page, so it works in Firefox too, where route interception misses navigations).

test.describe("landing page", () => {
  test("Home lists the six projects, each with its page's link, and sends the old single page's links on to /cluster/", async ({ page }) => {
    await page.goto("/");
    // Six rows, in order: the two live ones, then four systems from work (under /work/).
    const rows = page.locator('.jw[data-w="home"] .pg li');
    await expect(rows).toHaveCount(6);
    expect(await rows.locator(".go").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(["/cluster/", "/lab/", "/work/vllm/", "/work/bridge/", "/work/flota/", "/work/labs/"]);
    await expect(rows.locator(".status")).toHaveText(["Live", "Live", "Mock-up", "How it works", "Tool", "How it works"]);
    // Every project's screen has the one green button to its page.
    for (const [id, href] of [["cluster", "/cluster/"], ["lab", "/lab/"], ["vllm", "/work/vllm/"], ["bridge", "/work/bridge/"], ["flota", "/work/flota/"], ["labs", "/work/labs/"]]) {
      await expect(page.locator(`.jw[data-w="${id}"] .s3__head .go`)).toHaveAttribute("href", href);
    }
    await expect(page.locator('a[href^="https://hubertjablon.ski/"]')).toHaveCount(0);
    await page.goto("/#verify");
    await expect(page).toHaveURL(/\/cluster\/#verify$/);
    await page.goto("/#about");
    await expect(page).toHaveURL(/\/#about$/);
    // The old landing's "the way in" section is its screen now.
    await page.goto("/#entry");
    await expect(page).toHaveURL(/\/#w-way$/);
    await expect.poll(() => page.locator("[data-term]").getAttribute("data-cur")).toBe("way");
  });

  test("About carries a card with my profiles elsewhere: three rows, each a whole-row link that leaves the site safely", async ({ page }) => {
    await page.goto("/");
    const links = page.locator("#about .elsewhere__list a");
    expect(await links.evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(["https://github.com/HubertMJ", "https://www.linkedin.com/in/hubertmichalj/", "https://app.lfx.dev/u/hubertmj"]);
    for (const a of await links.all()) {
      await expect(a).toHaveAttribute("rel", "noopener noreferrer me");
      expect((await a.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expect(links.last()).toContainText("Linux Foundation");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("About lives here alone, always open: a lead, four rows and the tools in three named groups; the old #skills link lands on them", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#about .ab__lead")).toContainText("security engineer since March 2020");
    await expect(page.locator("#about .ab__row > h3")).toHaveText(["At work", "After hours", "How I work", "Where"]);
    expect(await page.locator("#about .ab__row").evaluateAll((rows) => rows.map((r) => r.querySelectorAll("p").length))).toEqual([3, 1, 1, 1]);
    for (const p of await page.locator("#about .ab__row p").all()) await expect(p).toBeVisible();
    await expect(page.locator("#about details")).toHaveCount(0);
    // The employer is a tool in the list, never named in the prose.
    expect(await page.locator("#about .ab__text").textContent()).not.toMatch(/SecureVisio/);
    await expect(page.locator("#about .ab__grpn")).toHaveText(["Security", "Platform", "AI"]);
    expect(await page.locator("#about ul.skills").evaluateAll((ls) => ls.map((l) => [...l.querySelectorAll("li")].map((li) => li.textContent)))).toEqual([
      ["SIEM correlation rules", "MITRE ATT&CK", "SecureVisio", "Falco & Kyverno", "OpenSearch", "cosign & Trivy"],
      ["Kubernetes (k3s)", "Cilium", "Argo CD", "Proxmox", "pfSense & VLANs", "Ansible", "GitHub Actions", "PowerShell", "Grafana, Loki & VictoriaMetrics"],
      ["vLLM on GPUs", "AI coding agents", "AI workflows & MCP", "REST API integrations"],
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('a[href="/cluster/#about"]')).toHaveCount(0);
    await page.goto("/#skills");
    await expect(page).toHaveURL(/\/#skills$/);
    await expect(page.locator("#skills")).toBeInViewport();
  });
});

// The Gateway sends only / and /site-assets to this image (self-defending-portfolio,
// cluster/infra/site/httproute.yaml); anything else a page loads would be answered by the cluster page.
test("every page loads its scripts and styles from /site-assets/ only", async ({ page }) => {
  for (const path of ["/"]) {
    const local: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.origin === "http://127.0.0.1:4290" && r.resourceType() !== "document") local.push(u.pathname);
    });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const outside = local.filter((p) => !p.startsWith("/site-assets/") && p !== "/favicon.svg");
    expect(outside, `${path} requests outside /site-assets/`).toEqual([]);
    page.removeAllListeners("request");
  }
});

// The map of the way in: every word clear of the boxes it is not in, every box name 8 units from its
// edges, every box inside its zone, no arrow through a box, no label on a line or another label, and
// no horizontal scroll, at desktop and phone width.
test("the entry diagram's words fit their boxes and nothing runs past the page", async ({ page }) => {
  await page.goto("/");
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    for (const svg of document.querySelectorAll<SVGSVGElement>("svg.entry-map")) {
      if (getComputedStyle(svg).display === "none") continue;
      const rects = [...svg.querySelectorAll<SVGRectElement>(".em-node rect")].map((e) => e.getBBox());
      const zones = [...svg.querySelectorAll<SVGGraphicsElement>(".em-zone rect, .em-zone path")].map((e) => e.getBBox());
      for (const t of svg.querySelectorAll<SVGTextElement>("text")) {
        const b = t.getBBox();
        for (const r of rects) {
          const inside = b.x >= r.x && b.x + b.width <= r.x + r.width && b.y >= r.y && b.y + b.height <= r.y + r.height;
          const overlaps = b.x < r.x + r.width && b.x + b.width > r.x && b.y < r.y + r.height && b.y + b.height > r.y;
          if (overlaps && !inside) out.push(`"${t.textContent}" crosses a box`);
          if (inside && t.classList.contains("em-label") && Math.min(b.x - r.x, r.x + r.width - b.x - b.width) < 8) out.push(`"${t.textContent}" is under 8 from its box's edge`);
        }
      }
      for (const r of rects) if (!zones.some((z) => r.x >= z.x && r.x + r.width <= z.x + z.width && r.y >= z.y && r.y + r.height <= z.y + z.height)) out.push("a box outside its zone");
      // No arrow runs through a box: it leaves one at its edge and stops at the next one's.
      for (const e of svg.querySelectorAll<SVGPathElement>(".em-edge")) {
        for (let l = 0; l <= e.getTotalLength(); l += 2) {
          const p = e.getPointAtLength(l);
          if (rects.some((r) => p.x > r.x + 1 && p.x < r.x + r.width - 1 && p.y > r.y + 1 && p.y < r.y + r.height - 1)) {
            out.push(`an arrow runs through a box at ${Math.round(p.x)},${Math.round(p.y)}`);
            break;
          }
        }
      }
      // Edge labels clear of each other and of the lines.
      const labels = [...svg.querySelectorAll<SVGTextElement>(".em-edge-label")].map((t) => [t.textContent, t.getBBox()] as const);
      for (const [i, [a, ba]] of labels.entries()) {
        for (const [b, bb] of labels.slice(i + 1)) if (ba.x < bb.x + bb.width && ba.x + ba.width > bb.x && ba.y < bb.y + bb.height && ba.y + ba.height > bb.y) out.push(`"${a}" overlaps "${b}"`);
        for (const e of svg.querySelectorAll<SVGPathElement>(".em-edge")) {
          for (let l = 0; l <= e.getTotalLength(); l += 2) {
            const p = e.getPointAtLength(l);
            if (p.x > ba.x && p.x < ba.x + ba.width && p.y > ba.y && p.y < ba.y + ba.height) {
              out.push(`"${a}" sits on a line`);
              break;
            }
          }
        }
      }
    }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push("horizontal scroll");
    return out;
  });
  expect(problems).toEqual([]);
});

test("moving between the landing page and /lab/ slides like switching desktops: a page opened comes in from the right, going back slides the other way; the header stays", async ({ page }) => {
  await page.goto("/");
  // Read after theme.ts's own pagereveal listener has named the direction.
  await page.addInitScript(() => {
    addEventListener("pagereveal", (e) => {
      const vt = (e as Event & { viewTransition?: { types: Set<string> } | null }).viewTransition;
      setTimeout(() => ((window as unknown as { vt: string }).vt = vt ? [...vt.types].join(",") || "fade" : "none"));
    });
  });
  const vt = () => page.waitForFunction(() => (window as unknown as { vt?: string }).vt).then((h) => h.jsonValue());
  await openProject(page, "/lab/");
  expect(await vt()).toBe("forward");
  expect(await page.locator(".site-header").evaluate((el) => getComputedStyle(el).viewTransitionName)).toBe("site-header");
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
  expect(await vt()).toBe("backward");
  // Forward again is a page opened; home by the logo is a way back.
  await Promise.all([page.waitForURL("**/lab/"), page.goForward()]);
  expect(await vt()).toBe("forward");
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.locator(".site-header a").first().click()]);
  expect(await vt()).toBe("backward");
  // Reduced motion: no transition at all.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openProject(page, "/lab/");
  expect(await vt()).toBe("none");
});

test("a work page slides like the cluster and the lab: opened from the right, home the other way", async ({ page }) => {
  await page.goto("/");
  await page.addInitScript(() => {
    addEventListener("pagereveal", (e) => {
      const vt = (e as Event & { viewTransition?: { types: Set<string> } | null }).viewTransition;
      setTimeout(() => ((window as unknown as { vt: string }).vt = vt ? [...vt.types].join(",") || "fade" : "none"));
    });
  });
  const vt = () => page.waitForFunction(() => (window as unknown as { vt?: string }).vt).then((h) => h.jsonValue());
  for (const href of ["/work/vllm/", "/work/bridge/", "/work/flota/", "/work/labs/"]) {
    await page.goto("/");
    await openProject(page, href);
    expect(await vt()).toBe("forward");
    await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
    expect(await vt()).toBe("backward");
  }
});

test("without cross-document view transitions (Firefox) the page slides by hand: opened from the right, home the other way, back included", async ({ page }) => {
  await page.addInitScript(() => {
    delete (Window.prototype as unknown as { onpagereveal?: unknown }).onpagereveal;
    delete (window as unknown as { CSSViewTransitionRule?: unknown }).CSSViewTransitionRule;
    const seen: string[] = [];
    (window as unknown as { slides: string[] }).slides = seen;
    new MutationObserver(() => {
      for (const c of document.documentElement.classList) if (c.startsWith("slide-") && !seen.includes(c)) seen.push(c);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["class"] });
  });
  const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides);
  await page.goto("/#w-lab");
  const go = page.locator('.jw[data-w="lab"] .s3__head .go');
  await go.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  await go.click();
  expect(await slides()).toEqual(["slide-out-forward"]);
  await page.waitForURL("**/lab/");
  await expect.poll(slides).toEqual(["slide-in-forward"]);
  await expect.poll(() => page.evaluate(() => document.documentElement.className.includes("slide-"))).toBe(false);
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
  await expect.poll(slides).toContain("slide-in-backward");
  // Back where the visitor left: the slide itself never scrolls.
  expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(8);
  // Home's row for a project, on a desktop, slides the same way.
  test.skip(test.info().project.name !== "desktop", "Home's rows are a desktop's");
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.className.includes("slide-"))).toBe(false);
  await page.evaluate(() => ((window as unknown as { slides: string[] }).slides.length = 0));
  await page.locator('.pg a[href="/lab/"]').click();
  expect(await slides()).toEqual(["slide-out-forward"]);
  await page.waitForURL("**/lab/");
});

test("@firefox Firefox slides by hand: a page opened comes in from the right, going back the other way", async ({ page }) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { slides: string[] }).slides = seen;
    new MutationObserver(() => {
      for (const c of document.documentElement.classList) if (c.startsWith("slide-") && !seen.includes(c)) seen.push(c);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["class"] });
  });
  const slides = () => page.evaluate(() => (window as unknown as { slides: string[] }).slides);
  await page.goto("/");
  await page.click('a[href="/lab/"] >> visible=true');
  expect(await slides()).toEqual(["slide-out-forward"]);
  await page.waitForURL("**/lab/");
  await expect.poll(slides).toEqual(["slide-in-forward"]);
  await page.click('.site-header a[href="/"]');
  expect(await slides()).toContain("slide-out-backward");
  await page.waitForURL((u) => u.pathname === "/");
  await expect.poll(slides).toEqual(["slide-in-backward"]);
  // The browser's back button: back to /lab/, then back home.
  await Promise.all([page.waitForURL("**/lab/"), page.goBack()]);
  await Promise.all([page.waitForURL((u) => u.pathname === "/"), page.goBack()]);
  await expect.poll(slides).toContain("slide-in-backward");
});

// "The way in" diagram, drawn from src/diagram at build time: a dot runs each route (CSS only, not
// with reduced motion), every page but this one is a link that slides its page in, and the page itself
// never moves.
test.describe("the way in", () => {
  const visible = "svg.entry-map:visible";

  test("one dot runs to the box of the screen showing, along its route; none with reduced motion", async ({ page }) => {
    await page.goto("/#w-lab");
    await unfold(page);
    const dot = page.locator(`${visible} .em-dot`);
    await expect(dot).toHaveCount(1);
    // Its route ends at the lab's box: the last point of the box's data-route.
    const route = (await page.locator(`${visible} a.is-here`).getAttribute("data-route"))!;
    const lastX = route.match(/L(-?[\d.]+) -?[\d.]+$/)![1];
    await expect.poll(() => dot.evaluate((d) => getComputedStyle(d).offsetPath)).toContain(lastX);
    expect(await dot.evaluate((d) => d.getAnimations().length > 0 && getComputedStyle(d).display !== "none")).toBe(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await unfold(page);
    expect(await dot.evaluate((d) => getComputedStyle(d).display === "none" || d.getAnimations().length === 0)).toBe(true);
  });

  test("the page loads where it starts, without a console error, inline style or policy violation", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript(() => {
      addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
    });
    for (const path of ["/"]) {
      const res = await page.goto(path);
      expect(res?.headers()["content-security-policy"]).toContain("require-trusted-types-for 'script'");
      await page.waitForTimeout(1200);
      expect(await page.evaluate(() => scrollY), `${path} scrolled by itself`).toBe(0);
      // As served (a script may still set a size through the CSSOM, which the CSP allows).
      expect(await res?.text(), `${path} inline styles`).not.toMatch(/<style|\sstyle=/);
    }
    expect(errors).toEqual([]);
  });
});

// ASCII mode, the site's hidden terminal look (src/ascii): off by default, on by a link or by typing
// "ascii", remembered across visits; the page is a TUI on a grid (test/e2e/ascii-landing.spec.ts), the
// entry diagram a character drawing that fits the page.
test("ASCII mode: a link turns it on, the diagram is drawn in characters, typing ascii turns it off and it is remembered", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.status() >= 400 && !/\/(cluster|lab)\//.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  await expect(page.locator("pre.ascii-dg")).toHaveCount(0);
  await page.goto("/?ascii=1");
  await expect(page.locator("html")).toHaveClass(/ascii/);
  const dg = page.locator("pre.ascii-dg:not([hidden])");
  await expect(dg).toHaveCount(1);
  await expect(dg).toContainText("Cloudflare");
  await expect(dg).toContainText("Detection");
  await expect(dg).toContainText("Work pages");
  // The name is the title itself, set large: no banner over it; the terminal, the three lists of tools and the card in frames.
  await expect(page.locator(".ascii-banner")).toHaveCount(0);
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page.locator(".box__frame")).toHaveCount(5);
  // Sized once its font is in (a frame later at most).
  await expect.poll(() => dg.evaluate((el) => el.scrollWidth <= (el.parentElement as HTMLElement).clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // With a pointer that hovers, a box's short words pop up beside it.
  if (test.info().project.name === "desktop") {
    await dg.evaluate((pre) => pre.scrollIntoView({ block: "center", behavior: "instant" }));
    const at = await dg.evaluate((pre) => {
      const lines = (pre.textContent ?? "").split("\n");
      const r = lines.findIndex((l) => l.includes("Cloudflare"));
      const c = lines[r].indexOf("Cloudflare") + 3;
      const rect = pre.getBoundingClientRect();
      return { x: rect.left + ((c + 0.5) / [...lines[0]].length) * rect.width, y: rect.top + ((r + 0.5) / (lines.length - 1)) * rect.height };
    });
    await page.mouse.move(at.x, at.y);
    await expect(page.locator(".ascii-tip:not([hidden])")).toContainText("Cloudflare terminates TLS");
    await page.mouse.move(1, 1);
    await expect(page.locator(".ascii-tip:not([hidden])")).toHaveCount(0);
  }
  await page.keyboard.type("ascii");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  await expect(page.locator("pre.ascii-dg, .ascii-bg, .ascii-banner, .box__frame")).toHaveCount(0);
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  // On a phone: five taps on the title turn it on, five more turn it off.
  for (let i = 0; i < 5; i++) await page.locator("main h1").click();
  await expect(page.locator("html")).toHaveClass(/ascii/);
  await expect(page.locator(".box__frame")).toHaveCount(5);
  for (let i = 0; i < 5; i++) await page.locator("main h1").click();
  await expect(page.locator("html")).not.toHaveClass(/ascii/);
  await expect(page.locator(".box__frame")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the console greets a person once per page load, without an error", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { configurable: true, get: () => false }));
  const logs: string[] = [];
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "log") logs.push(m.text());
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect.poll(() => logs.filter((l) => l.includes("You opened the console")).length).toBe(1);
  expect(logs.some((l) => l.includes("github.com/HubertMJ/hubertjablon.ski"))).toBe(true);
  expect(logs.some((l) => l.includes("?ascii=1"))).toBe(true);
  await page.waitForTimeout(300);
  expect(logs.filter((l) => l.includes("You opened the console")).length).toBe(1);
  expect(errors).toEqual([]);
});

// "The way in" set in the fonts it ships, measured at phone and desktop widths: the words in their
// boxes with room, every label clear of boxes, arrowheads, lines and other labels (diagram-check.ts).
// Tagged @fonts: it runs again with other system fonts (playwright.config.ts, the *-fonts projects).
test("the entry diagram draws in its own fonts and keeps its clearances at every width @fonts", async ({ page }) => {
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await unfold(page);
    await page.waitForTimeout(400);
    const problems = await diagramProblems(page);
    expect(await page.evaluate(() => document.fonts.check("650 14px LabDiagramSans") && document.fonts.check("10.5px LabDiagramMono"))).toBe(true);
    expect(await page.locator("svg.entry-map:visible .em-label").first().evaluate((t) => getComputedStyle(t).fontFamily)).toMatch(/^"?LabDiagramSans/);
    expect(problems, `at ${width}`).toEqual([]);
  }
});
