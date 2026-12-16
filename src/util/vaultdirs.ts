import type { App } from "obsidian";

/**
 * Vault 的关键目录。
 *
 * 配置目录不一定叫 `.obsidian`——用户可以在「设置 → 文件与链接 → 配置文件夹」
 * 里改掉，同步/多库场景很常见。所以任何地方都不能写死这个名字，
 * 只能在插件加载时从 `Vault#configDir` 取一次，之后全插件共用。
 */
let configDir = "";
let pluginDir = "";

/**
 * 插件 onload 时调用。`manifestDir` 是 Obsidian 给出的插件相对路径
 * （形如 `plugins/local-harness`）；没有时按 id 拼一个。
 */
export function configureVaultDirs(app: App, manifestDir: string | undefined, pluginId: string): void {
  configDir = (app.vault.configDir || "").replace(/\/+$/, "");
  const rel = (manifestDir ?? `plugins/${pluginId}`).replace(/^\/+/, "").replace(/\/+$/, "");
  pluginDir = configDir ? `${configDir}/${rel}` : rel;
}

/** 当前配置目录（未初始化时为空串，调用方需容忍） */
export function vaultConfigDir(): string {
  return configDir;
}

/** 插件自身目录，如 `<configDir>/plugins/local-harness`（未初始化时为空串） */
export function pluginDataDir(): string {
  return pluginDir;
}

/** 路径是否落在配置目录里（含目录本身） */
export function isInConfigDir(path: string, dir: string = configDir): boolean {
  if (!dir) return false;
  return path === dir || path.startsWith(`${dir}/`);
}