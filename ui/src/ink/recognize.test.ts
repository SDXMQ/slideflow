import assert from "node:assert/strict";
import test from "node:test";
import type { Pt } from "./geometry.ts";
import { recognizeInkEquation, recognizeInkShape } from "./recognize.ts";

function sampleSegment(a: Pt, b: Pt, n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

function samplePolyline(verts: Pt[], perEdge = 12): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < verts.length - 1; i++) {
    const seg = sampleSegment(verts[i], verts[i + 1], perEdge);
    out.push(...(i === 0 ? seg : seg.slice(1)));
  }
  return out;
}

function sampleEllipse(cx: number, cy: number, rx: number, ry: number, n = 48): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

test("recognizeInkShape recognizes lines, ellipses, triangles, rects, diamonds, and rejects scribbles", () => {
  const hLine = recognizeInkShape(sampleSegment([100, 200], [400, 200], 20));
  assert.equal(hLine?.kind, "line");
  assert.equal(hLine?.frame.rotation, 0);
  assert.ok(Math.abs((hLine?.frame.w ?? 0) - 300) <= 2);

  const diagLine = recognizeInkShape(sampleSegment([100, 100], [300, 300], 20));
  assert.equal(diagLine?.kind, "line");
  assert.equal(diagLine?.frame.rotation, 45);

  const circle = recognizeInkShape(sampleEllipse(500, 400, 120, 90));
  assert.equal(circle?.kind, "ellipse");
  assert.equal(circle?.frame.w, 240);
  assert.equal(circle?.frame.h, 180);

  const tri = recognizeInkShape(
    samplePolyline([
      [300, 100],
      [420, 300],
      [180, 300],
      [300, 100],
    ]),
  );
  assert.equal(tri?.kind, "triangle");

  const rect = recognizeInkShape(
    samplePolyline([
      [100, 100],
      [340, 100],
      [340, 260],
      [100, 260],
      [100, 100],
    ]),
  );
  assert.equal(rect?.kind, "rect");

  const diamond = recognizeInkShape(
    samplePolyline([
      [300, 100],
      [420, 220],
      [300, 340],
      [180, 220],
      [300, 100],
    ]),
  );
  assert.equal(diamond?.kind, "diamond");

  // 열린 자유 곡선(S 자)은 도형으로 바꾸지 않음
  const wave: Pt[] = Array.from({ length: 24 }, (_, i) => [100 + i * 12, 300 + Math.sin(i * 0.7) * 55]);
  assert.equal(recognizeInkShape(wave), null);
});

test("recognizeInkEquation recognizes -, =, +, and fractions", () => {
  assert.equal(recognizeInkEquation([sampleSegment([10, 20], [90, 20], 6)]), "-");
  assert.equal(
    recognizeInkEquation([sampleSegment([10, 20], [90, 20], 6), sampleSegment([12, 42], [88, 42], 6)]),
    "=",
  );
  assert.equal(
    recognizeInkEquation([sampleSegment([20, 50], [80, 50], 6), sampleSegment([50, 20], [50, 80], 6)]),
    "+",
  );
  assert.equal(
    recognizeInkEquation([
      sampleSegment([40, 20], [60, 40], 5),
      sampleSegment([20, 60], [100, 60], 8),
      sampleSegment([45, 80], [65, 110], 5),
    ]),
    "\\frac{a}{b}",
  );
  assert.equal(recognizeInkEquation([sampleSegment([0, 0], [40, 40], 5)]), "");
});
