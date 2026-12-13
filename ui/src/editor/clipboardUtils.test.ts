import assert from "node:assert/strict";
import test from "node:test";
import { choosePasteSource, classifyDroppedFile, normalizePastedText } from "./clipboardUtils.ts";

test("classifyDroppedFile classifies by MIME and extension fallback", () => {
  assert.equal(classifyDroppedFile("photo.png", "image/png"), "image");
  assert.equal(classifyDroppedFile("clip", "video/mp4"), "video");
  assert.equal(classifyDroppedFile("bgm", "audio/mpeg"), "audio");

  assert.equal(classifyDroppedFile("photo.webp", ""), "image");
  assert.equal(classifyDroppedFile("movie.MOV", "application/octet-stream"), "video");
  assert.equal(classifyDroppedFile("voice.m4a", ""), "audio");

  assert.equal(classifyDroppedFile("readme.txt", "text/plain"), null);
  assert.equal(classifyDroppedFile("archive.zip", ""), null);
});

test("choosePasteSource prioritizes fresh internal copy, then system image/text, then fallback internal", () => {
  assert.equal(
    choosePasteSource({ internalCopyFresh: true, hasInternalClipboard: true, hasImage: true, plainText: "abc" }),
    "internal",
  );
  assert.equal(
    choosePasteSource({ internalCopyFresh: false, hasInternalClipboard: true, hasImage: true, plainText: "abc" }),
    "image",
  );
  assert.equal(
    choosePasteSource({ internalCopyFresh: false, hasInternalClipboard: true, hasImage: false, plainText: "hello" }),
    "text",
  );
  assert.equal(
    choosePasteSource({ internalCopyFresh: false, hasInternalClipboard: true, hasImage: false, plainText: "   " }),
    "internal",
  );
  assert.equal(
    choosePasteSource({ internalCopyFresh: false, hasInternalClipboard: false, hasImage: false, plainText: "" }),
    "none",
  );
});

test("normalizePastedText converts CRLF and CR line endings to LF", () => {
  assert.equal(normalizePastedText("a\r\nb\rc\nd"), "a\nb\nc\nd");
});
