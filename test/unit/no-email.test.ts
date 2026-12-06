import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Cloudflare's Email Address Obfuscation rewrites anything in the HTML that reads as an address into
// "[email protected]" plus a script of its own (it did to the intro's prompt, visitor@hubertjablon.ski,
// on 6 Dec). The page has no address to protect, so none may appear in its text: the prompt's "@" is
// in an element of its own, which breaks the pattern and reads the same.
describe("the landing page has no text Cloudflare reads as an email address", () => {
  const page = readFileSync(join(__dirname, "../../src/landing.html"), "utf8");
  it("no word@domain in the markup", () => {
    expect(page.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? []).toEqual([]);
  });
});
