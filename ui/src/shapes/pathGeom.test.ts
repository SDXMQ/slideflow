import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { draftToSubpath, fromStage, nearestOnPath, pathBounds, simplify, smoothNodes, splitSegment, svgD, toLocal } from "./pathGeom.ts";

/** 소수 n 자리까지 같은지 */
const close = (a: number, b: number, n: number) => assert.ok(Math.abs(a - b) < 10 ** -n / 2 * 10, `${a} ≈ ${b}`);

describe("경로 계산", () => {
  it("곧은 점들은 양 끝만 남긴다", () => {
    const line = Array.from({ length: 20 }, (_, i) => [i * 5, i * 5 + (i % 2) * 0.5] as [number, number]);
    assert.deepEqual(simplify(line, 2), [line[0], line[19]]);
  });

  it("부드러운 곡선: 열린 경로 끝점에는 바깥 핸들이 없다", () => {
    const n = smoothNodes(
      [
        [0, 0],
        [100, 50],
        [200, 0],
      ],
      false,
    );
    assert.equal(n[0].cin, undefined);
    assert.notEqual(n[0].cout, undefined);
    assert.equal(n[2].cout, undefined);
    // 가운데 점의 두 핸들은 일직선
    const [a, b] = [n[1].cin!, n[1].cout!];
    close(a[1], b[1], 2);
  });

  it("frame 비율로 바꿨다 되돌리면 같은 자리", () => {
    const subs = [{ closed: true, nodes: smoothNodes([[100, 100], [300, 120], [200, 300]], true) }];
    const { frame, content } = fromStage(subs);
    assert.ok(frame.w > 0);
    const back = toLocal(content, frame.w, frame.h);
    close(back[0].nodes[1].x + frame.x, 300, 0);
    const b = pathBounds(content.subpaths);
    close(b.x0, 0, 2);
    close(b.y1, 1, 2);
  });

  it("구간을 나누면 같은 곡선 위의 점이 생긴다", () => {
    const a = { x: 0, y: 0, cout: [0, 100] as [number, number] };
    const b = { x: 100, y: 100, cin: [100, 0] as [number, number] };
    const { mid } = splitSegment(a, b, 0.5);
    close(mid.x, 50, 2);
    close(mid.y, 50, 2);
    const hit = nearestOnPath({ subpaths: [{ closed: false, nodes: [a, b] }] }, [50, 50]);
    assert.ok((hit?.d ?? Infinity) < 2);
  });

  it("SVG 경로: 직선은 L, 닫으면 Z", () => {
    assert.equal(svgD([{ closed: true, nodes: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }]), "M0 0 L10 0 L10 10 L0 0 Z");
  });
});

describe("자유형 그리기", () => {
  it("클릭 점은 모서리, 끈 줄기는 곡선", () => {
    const stroke: [number, number][] = Array.from({ length: 30 }, (_, i) => [100 + i * 4, 100 + Math.sin(i / 4) * 40]);
    const sp = draftToSubpath("freeform", [[[0, 0]], [[100, 0]], stroke], true, 1)!;
    assert.equal(sp.closed, true);
    assert.equal(sp.nodes[0].cout, undefined);
    assert.equal(sp.nodes.some((n: { cout?: unknown }) => n.cout), true);
  });

  it("곡선 도구는 점 두 개 미만이면 만들지 않는다", () => {
    assert.equal(draftToSubpath("curve", [[[0, 0]]], false, 1), null);
    assert.equal(draftToSubpath("curve", [[[0, 0]], [[10, 10]], [[20, 0]]], false, 1)?.nodes.length, 3);
  });
});
