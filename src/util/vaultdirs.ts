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
let legacyPluginDir = "";

/**
 * 插件 onload 时调用。
 *
 * `manifest.dir` 是 Obsidian 给出的 vault 相对路径（实测形如
 * `.obsidian/plugins/local-harness`，已经带 configDir 前缀）；老版本/测试里也可能
 * 只传 `plugins/local-harness`。0.4.1–0.4.6 无条件又拼了一次 configDir，
 * 把运行时数据写进了 `<configDir>/<configDir>/plugins/...`。这里两种输入都兼容，
 * 并把旧路径记下来供启动时迁移（见 legacyPluginDataDir / migrateLegacyPluginData）。
 */
export function configureVaultDirs(app: App, manifestDir: string | undefined, pluginId: string): void {
  configDir = (app.vault.configDir || "").replace(/\/+$/, "");
  const raw = (manifestDir ?? `plugins/${pluginId}`).replace(/^\/+/, "").replace(/\/+$/, "");
  const alreadyPrefixed = !!configDir && (raw === configDir || raw.startsWith(`${configDir}/`));
  pluginDir = alreadyPrefixed ? raw : configDir ? `${configDir}/${raw}` : raw;
  legacyPluginDir = alreadyPrefixed ? `${configDir}/${raw}` : "";
}

/** 当前配置目录（未初始化时为空串，调用方需容忍） */
export function vaultConfigDir(): string {
  return configDir;
}

/** 插件自身目录，如 `<configDir>/plugins/local-harness`（未初始化时为空串） */
export function pluginDataDir(): string {
  return pluginDir;
}

/**
 * 0.4.1–0.4.6 拼错的双配置目录路径（`.obsidian/.obsidian/plugins/local-harness`）。
 * 仅在 manifest.dir 已带 configDir 前缀时有值；只用于启动时的一次性迁移。
 */
export function legacyPluginDataDir(): string {
  return legacyPluginDir;
}

/** 路径是否落在配置目录里（含目录本身） */
export function isInConfigDir(path: string, dir: string = configDir): boolean {
  if (!dir) return false;
  return path === dir || path.startsWith(`${dir}/`);
}

/** 迁移只需要 DataAdapter 的这几个方法（便于单测用假实现） */
export interface LegacyMigrateAdapter {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  mkdir?(path: string): Promise<void>;
  remove?(path: string): Promise<void>;
  rmdir?(path: string, recursive: boolean): Promise<void>;
}

/**
 * 把旧版本误写进双拼目录（`<configDir>/<configDir>/plugins/<id>`）的运行时数据
 * （logs / state / spill / chat-history.json / selftest-report.json）搬到正确目录。
 *
 * 保守规则：
 * - 只搬目标不存在的东西；目标已有同名文件（更新数据）就跳过，绝不覆盖；
 * - 单个文件失败只记下、不中断其它文件；旧目录清空失败也无所谓（下次再来）；
 * - 任何一步失败都不删源文件，所以最坏情况是重复一份，不会丢数据。
 */
export async function migrateLegacyPluginData(
  adapter: LegacyMigrateAdapter,
  from: string,
  to: string,
): Promise<number> {
  if (!from || !to || from === to) return 0;
  if (!(await adapter.exists(from).catch(() => false))) return 0;
  if (!(await adapter.exists(to).catch(() => false))) {
    await adapter.mkdir?.(to).catch(() => undefined);
  }
  let moved = 0;

  const walk = async (srcDir: string, dstDir: string): Promise<boolean> => {
    let listing: { files: string[]; folders: string[] };
    try {
      listing = await adapter.list(srcDir);
    } catch {
      return false;
    }
    let allOk = true;
    for (const folder of listing.folders) {
      const name = folder.split("/").pop() ?? "";
      if (!name) continue;
      const dstFolder = `${dstDir}/${name}`;
      if (!(await adapter.exists(dstFolder).catch(() => false))) {
        await adapter.mkdir?.(dstFolder).catch(() => undefined);
      }
      const subOk = await walk(folder, dstFolder);
      if (subOk) await adapter.rmdir?.(folder, true).catch(() => undefined);
      else allOk = false;
    }
    for (const file of listing.files) {
      const name = file.split("/").pop() ?? "";
      if (!name) continue;
      const dstFile = `${dstDir}/${name}`;
      try {
        if (await adapter.exists(dstFile)) continue; // 目标已有更新数据，不覆盖
        const data = await adapter.read(file);
        await adapter.write(dstFile, data);
        await adapter.remove?.(file);
        moved++;
      } catch {
        allOk = false;
      }
    }
    return allOk;
  };

  await walk(from, to);
  // 旧根目录清空后顺手删掉；还有残留就留着，下次启动再来
  await adapter.rmdir?.(from, true).catch(() => undefined);
  return moved;
}
