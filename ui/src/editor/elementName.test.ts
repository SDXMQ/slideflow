import assert from "node:assert/strict";
import test from "node:test";
import { clipLabel, customElementName, resolveElementName } from "./elementName.ts";

test("customElementName trims custom name and falls back when empty", () => {
  assert.equal(customElementName({ name: "  히어로 배너  " }), "히어로 배너");
  assert.equal(customElementName({ name: "   " }), null);
  assert.equal(customElementName({}), null);

  assert.equal(resolveElementName({ name: "제목 박스" }, "텍스트"), "제목 박스");
  assert.equal(resolveElementName({ name: "" }, "사각형"), "사각형");
  assert.equal(resolveElementName({}, "그림"), "그림");
});

test("clipLabel truncates strings longer than max", () => {
  assert.equal(clipLabel("짧은 이름", 28), "짧은 이름");
  assert.equal(customElementName({ name: "가나다라마바사아자차카타파하가나다라마바사아자차카타파하끝" }, 10), "가나다라마바사아자차…");
});
