/**
 * 配置目录相关回归：配置目录名由用户配置（不一定是 .obsidian）。
 *
 * 0.4.1 之前这些地方都写死了 `.obsidian`，用户在设置里改过目录名后
 * 路径护栏就会漏掉真正的配置目录——那是这个插件唯一的硬安全边界，必须钉住。
 */

import assert from "node:assert/strict";
import test from "node:test";

import { configureSpillRoot, isSpillPath, spillDir, SPILL_DIR } from "../src/agent/spill";
import { PathError, toVaultPath } from "../src/util/path";
import { isSelftestOnly } from "../src/agent/changelog";
import { configureVaultDirs, pluginDataDir, vaultConfigDir } from "../src/util/vaultdirs";

const appWith = (configDir: string): never =>
  ({ vault: { configDir } }) as unknown as never;

test("configureVaultDirs：从 Vault#configDir 取目录，自定义名同样生效", () => {
  configureVaultDirs(appWith("我的配置"), "plugins/local-harness", "local-harness");
  assert.equal(vaultConfigDir(), "我的配置");
  assert.equal(pluginDataDir(), "我的配置/plugins/local-harness");
});

test("路径护栏：自定义配置目录被拦，普通笔记放行", () => {
  configureVaultDirs(appWith("我的配置"), "plugins/local-harness", "local-harness");
  assert.throws(() => toVaultPath("我的配置/app.json"), PathError);
  assert.throws(() => toVaultPath("我的配置"), PathError);
  assert.equal(toVaultPath("读书/置身事内.md"), "读书/置身事内.md");
  // 前缀相近但不是配置目录的，不能误伤
  assert.equal(toVaultPath("我的配置备份/a.md"), "我的配置备份/a.md");
});

test("路径护栏：旧默认名在没有配置时不再被当成配置目录", () => {
  configureVaultDirs(appWith("我的配置"), "plugins/local-harness", "local-harness");
  assert.equal(toVaultPath(".obsidian/notes.md"), ".obsidian/notes.md");
});

test("外溢目录：跟着插件目录走，且仍可被 read_file 读回", () => {
  configureVaultDirs(appWith("我的配置"), "plugins/local-harness", "local-harness");
  configureSpillRoot(`${pluginDataDir()}/spill`);
  assert.equal(spillDir(), "我的配置/plugins/local-harness/spill");
  assert.ok(isSpillPath("我的配置/plugins/local-harness/spill/run-1/01-search.txt"));
  assert.equal(toVaultPath("我的配置/plugins/local-harness/spill/run-1/01-search.txt"), "我的配置/plugins/local-harness/spill/run-1/01-search.txt");
  configureSpillRoot("");
  // 没显式配置时按插件目录派生，而不是退回写死的默认值
  assert.equal(spillDir(), "我的配置/plugins/local-harness/spill");
});

test("修改记录：配置目录下的改动算自检，不进用户记录", () => {
  assert.equal(isSelftestOnly(["_agent-selftest/a.md"]), true);
  assert.equal(isSelftestOnly(["我的配置/plugins/local-harness/state/a.json"], "我的配置"), true);
  assert.equal(isSelftestOnly(["读书/a.md"], "我的配置"), false);
  assert.equal(isSelftestOnly([], "我的配置"), false);
});