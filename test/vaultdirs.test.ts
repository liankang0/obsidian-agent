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
import { configureVaultDirs, legacyPluginDataDir, migrateLegacyPluginData, pluginDataDir, vaultConfigDir } from "../src/util/vaultdirs";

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

// ── manifest.dir 已带 configDir 前缀：不能重复拼出 .obsidian/.obsidian ──────────

test("configureVaultDirs：manifest.dir 自带 configDir 前缀时不再重复拼", () => {
  configureVaultDirs(appWith(".obsidian"), ".obsidian/plugins/local-harness", "local-harness");
  assert.equal(pluginDataDir(), ".obsidian/plugins/local-harness");
  assert.equal(legacyPluginDataDir(), ".obsidian/.obsidian/plugins/local-harness");

  configureVaultDirs(appWith("我的配置"), "我的配置/plugins/local-harness", "local-harness");
  assert.equal(pluginDataDir(), "我的配置/plugins/local-harness");
  assert.equal(legacyPluginDataDir(), "我的配置/我的配置/plugins/local-harness");

  // 只传 plugins/<id> 的老输入仍按原逻辑拼，且没有旧路径要迁移
  configureVaultDirs(appWith(".obsidian"), "plugins/local-harness", "local-harness");
  assert.equal(pluginDataDir(), ".obsidian/plugins/local-harness");
  assert.equal(legacyPluginDataDir(), "");
});

test("migrateLegacyPluginData：只搬目标没有的文件，不覆盖更新数据，旧目录随之清理", async () => {
  const from = ".obsidian/.obsidian/plugins/local-harness";
  const to = ".obsidian/plugins/local-harness";
  const files = new Map<string, string>([
    [`${from}/chat-history.json`, "old-history"],
    [`${from}/state/r1.json`, "state-1"],
    [`${from}/logs/a.log`, "log-a"],
    [`${from}/logs/b.log`, "log-b"],
    [`${to}/logs/b.log`, "keep-newer"],
  ]);
  const dirs = new Set([from, `${from}/state`, `${from}/logs`, to, `${to}/logs`]);
  const adapter = {
    async exists(p: string) {
      return files.has(p) || dirs.has(p);
    },
    async read(p: string) {
      const v = files.get(p);
      if (v === undefined) throw new Error(`ENOENT ${p}`);
      return v;
    },
    async write(p: string, d: string) {
      files.set(p, d);
    },
    async remove(p: string) {
      files.delete(p);
    },
    async mkdir(p: string) {
      dirs.add(p);
    },
    async rmdir(p: string) {
      const pref = `${p}/`;
      for (const k of [...files.keys()]) if (k.startsWith(pref)) files.delete(k);
      for (const k of [...dirs]) if (k === p || k.startsWith(pref)) dirs.delete(k);
    },
    async list(p: string) {
      const pref = `${p}/`;
      const outFiles: string[] = [];
      const outFolders: string[] = [];
      for (const k of files.keys()) {
        if (k.startsWith(pref) && !k.slice(pref.length).includes("/")) outFiles.push(k);
      }
      for (const k of dirs) {
        if (k.startsWith(pref) && !k.slice(pref.length).includes("/")) outFolders.push(k);
      }
      return { files: outFiles, folders: outFolders };
    },
  };

  const moved = await migrateLegacyPluginData(adapter, from, to);
  assert.equal(moved, 3, "chat-history + state/r1 + logs/a 三个文件应搬走；logs/b 目标已有应跳过");
  assert.equal(files.get(`${to}/chat-history.json`), "old-history");
  assert.equal(files.get(`${to}/state/r1.json`), "state-1");
  assert.equal(files.get(`${to}/logs/a.log`), "log-a");
  assert.equal(files.get(`${to}/logs/b.log`), "keep-newer", "目标已有同名文件不能被旧数据覆盖");
  assert.equal(files.has(`${from}/chat-history.json`), false);
  assert.equal(files.has(`${from}/state/r1.json`), false);

  // 旧目录已清空：再跑一次无事可做
  assert.equal(await migrateLegacyPluginData(adapter, from, to), 0);
  // 旧路径不存在时直接 0，不报错
  assert.equal(await migrateLegacyPluginData(adapter, ".obsidian/.obsidian/plugins/gone", to), 0);
});