import assert from "node:assert/strict";
import test from "node:test";
import { isSendKey } from "../src/util/keys";

const base = { key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, isComposing: false };

test("桌面：Enter 发送，Shift+Enter 换行", () => {
  assert.equal(isSendKey(base, false), true);
  assert.equal(isSendKey({ ...base, shiftKey: true }, false), false);
});

test("输入法组词中的 Enter 不发送（避免把半句话发出去）", () => {
  assert.equal(isSendKey({ ...base, isComposing: true }, false), false);
});

test("手机：单按 Enter 仍是换行，Cmd/Ctrl+Enter 仍能发送", () => {
  assert.equal(isSendKey(base, true), false);
  assert.equal(isSendKey({ ...base, ctrlKey: true }, true), true);
  assert.equal(isSendKey({ ...base, metaKey: true }, true), true);
});

test("非 Enter 键一律不发送", () => {
  assert.equal(isSendKey({ ...base, key: "a" }, false), false);
  assert.equal(isSendKey({ ...base, key: " " }, false), false);
});
