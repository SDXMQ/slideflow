import test from "node:test";
import assert from "node:assert/strict";
import { hitsStroke, inkPath, pointInPolygon } from "./geometry.ts";

test("inkPath generates expected SVG path strings for 0, 1, 2, and many points", () => {
  assert.equal(inkPath([]), "");
  assert.equal(inkPath([[10, 20]]), "M10 20l0 0");
  assert.equal(
    inkPath([
      [0, 0],
      [10, 20],
    ]),
    "M0 0L10 20",
  );
  assert.equal(
    inkPath([
      [0, 0],
      [10, 10],
      [20, 0],
    ]),
    "M0 0Q10 10 15 5L20 0",
  );
});

test("hitsStroke and pointInPolygon detect geometry intersections", () => {
  assert.equal(
    hitsStroke(
      [5, 2],
      {
        pts: [
          [0, 0],
          [10, 0],
        ],
        width: 4,
      },
      1,
    ),
    true,
  );
  assert.equal(
    hitsStroke(
      [5, 10],
      {
        pts: [
          [0, 0],
          [10, 0],
        ],
        width: 4,
      },
      1,
    ),
    false,
  );

  const square: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  assert.equal(pointInPolygon([5, 5], square), true);
  assert.equal(pointInPolygon([15, 5], square), false);
});
