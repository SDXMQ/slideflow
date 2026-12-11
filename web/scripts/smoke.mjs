// 웹 데모 코어(wasm) 연기 시험: 브라우저 없이 Node 에서 데모 shim 이 쓰는 흐름을 한 바퀴 돈다.
// 실행: npm run wasm && node scripts/smoke.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";

const pkg = new URL("../src/wasm-pkg/", import.meta.url);
const { default: init, Session, runtimeCss } = await import(new URL("slideflow.js", pkg));
await init({ module_or_path: readFileSync(new URL("slideflow_bg.wasm", pkg)) });

function png(w, h) {
  const row = (y) => Buffer.concat([Buffer.from([0]), ...Array.from({ length: w }, (_, x) => Buffer.from([x * 4, y * 4, 128, 255]))]);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])));
    return Buffer.concat([len, Buffer.from(type), data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const idat = deflateSync(Buffer.concat(Array.from({ length: h }, (_, y) => row(y))));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

const s = new Session();
const doc = JSON.parse(s.getDocument());
assert.ok(doc.slides.length > 0, "데모 덱에 슬라이드가 있어야 함");
const sid = doc.slides[0].id;
assert.match(s.renderSlide(sid), /sf-/);
assert.ok(runtimeCss().length > 1000);

let st = JSON.parse(s.applyCommand(JSON.stringify({ type: "setSlideNotes", slideId: sid, notes: "웹 노트" })));
assert.deepEqual(st, { canUndo: true, canRedo: false, dirty: true });
st = JSON.parse(s.undo());
assert.equal(st.canRedo, true);
s.redo();

const asset = JSON.parse(s.addAsset("image", "image/png", png(64, 64), 64, 64));
assert.equal(s.getAsset(asset.id).length > 0, true);
assert.throws(() => s.addAsset("image", "bad mime!", png(2, 2), 0, 0));

const sflow = s.saveDocument(true);
assert.equal(JSON.parse(s.status()).dirty, false);
const html = s.exportHtml(85);
assert.match(html, /<!DOCTYPE html>/i);
assert.ok(s.renderShowDeck().includes("sf-deck"));

s.newDocument();
assert.equal(s.openDocument("deck.html", new TextEncoder().encode(html)), true);
assert.equal(s.openDocument("deck.sflow", sflow), false);
assert.equal(JSON.parse(s.getDocument()).slides[0].notes, "웹 노트");
assert.throws(() => s.openDocument("broken.sflow", new Uint8Array([1, 2, 3])));

for (const name of ["demo", "showcase", "effects-demo"]) {
  s.openJson(readFileSync(new URL(`../../samples/${name}.json`, import.meta.url), "utf8"));
}
console.log("웹 코어 연기 시험 통과");
