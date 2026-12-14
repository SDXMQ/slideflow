import assert from "node:assert/strict";
import test from "node:test";
import type { Theme } from "../model.ts";
import { backgroundStylesOf, themeVariantsOf } from "./variants.ts";

const sampleTheme: Theme = {
  name: "샘플",
  colors: ["#111827", "#2563eb", "#f59e0b", "#10b981", "#ffffff"],
  fonts: {
    heading: { family: "Pretendard", fallback: ["sans-serif"] },
    body: { family: "Pretendard", fallback: ["sans-serif"] },
  },
  background: { type: "solid", color: "#ffffff" },
};

test("themeVariantsOf builds 4 distinct theme variants", () => {
  const list = themeVariantsOf(sampleTheme);
  assert.equal(list.length, 4);
  assert.deepEqual(
    list.map((v) => v.id),
    ["default", "accent-swap", "light-tone", "dark-tone"],
  );
  assert.equal(list[1].theme.colors[1], "#f59e0b");
  assert.equal(list[1].theme.colors[2], "#2563eb");
  assert.equal(list[2].theme.colors[0], "#111827");
  assert.equal(list[3].theme.colors[0], "#f8fafc");
});

test("backgroundStylesOf builds 12 valid background presets across solid, linear, and radial", () => {
  const bgs = backgroundStylesOf(sampleTheme);
  assert.equal(bgs.length, 12);
  const solids = bgs.filter((b) => b.background.type === "solid");
  const linear = bgs.filter((b) => b.background.type === "linearGradient" && b.background.shape !== "radial");
  const radial = bgs.filter((b) => b.background.type === "linearGradient" && b.background.shape === "radial");
  assert.equal(solids.length, 4);
  assert.equal(linear.length, 4);
  assert.equal(radial.length, 4);
});
