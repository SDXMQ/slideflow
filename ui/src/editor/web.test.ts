import test from "node:test";
import assert from "node:assert/strict";
import { isWebName, scopeStylesheet, shortenDataUris } from "./web.ts";

test("isWebName enforces valid HTML identifier rules", () => {
  assert.equal(isWebName("hero-title_1"), true);
  assert.equal(isWebName("1bad"), false);
  assert.equal(isWebName("-bad"), false);
  assert.equal(isWebName("has space"), false);
  assert.equal(isWebName("a".repeat(65)), false);
});

test("scopeStylesheet wraps stylesheet in @scope (.sf-slide)", () => {
  assert.equal(scopeStylesheet(".card { color: red; }"), "@scope (.sf-slide) {\n.card { color: red; }\n}");
});

test("shortenDataUris truncates long base64 URIs and shortens sf-asset URLs", () => {
  const longB64 = "A".repeat(64);
  const html = `<img src="data:image/png;base64,${longB64}"><img src="http://sf-asset.localhost/3/a12"><video src="sf-asset://localhost/5/v9"></video>`;
  const out = shortenDataUris(html);
  assert.equal(out, '<img src="data:image/png;base64,…"><img src="assets/a12"><video src="assets/v9"></video>');
});
