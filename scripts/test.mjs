/**
 * 跨平台测试执行器。
 *
 * 原先 package.json 里写的是 `esbuild ... --outdir=/tmp/oa-test && node --test /tmp/oa-test/*.test.mjs`：
 * 在 bash 下 glob 会被展开，但在 Windows（cmd / PowerShell）里 `*.test.mjs` 原样传给
 * node --test，结果一个测试文件都没跑就报 0 tests —— 看起来全绿，实际全漏。
 * 这里用 esbuild 的 JS API 统一打包到 gitignore 的 tmp/oa-test，再显式把
 * 文件清单交给 node --test，两个平台行为一致。
 */
import { build } from "esbuild";
import { readdirSync, mkdirSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const TEST_DIR = "test";
const OUT_DIR = path.resolve("tmp", "oa-test");

const entryPoints = readdirSync(TEST_DIR)
  .filter((f) => f.endsWith(".test.ts"))
  .sort()
  .map((f) => path.join(TEST_DIR, f));

if (entryPoints.length === 0) {
  console.error("没有找到 test/*.test.ts");
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
await build({
  entryPoints,
  bundle: true,
  platform: "node",
  format: "esm",
  outdir: OUT_DIR,
  outExtension: { ".js": ".mjs" },
  logLevel: "error",
  alias: { obsidian: "./test/mocks/obsidian.ts" },
});

// 只跑本次入口对应的产物，避免 tmp/oa-test 里遗留的旧 .test.mjs 混进来
const expected = new Set(entryPoints.map((f) => path.basename(f).replace(/\.ts$/, ".mjs")));
const files = readdirSync(OUT_DIR)
  .filter((f) => expected.has(f))
  .sort()
  .map((f) => path.join(OUT_DIR, f));

if (files.length !== expected.size) {
  console.error(`构建产物数量不符：期望 ${expected.size} 个，实际 ${files.length} 个`);
  process.exit(1);
}

const res = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exitCode = res.status ?? 1;
