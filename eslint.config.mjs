// 官方规则集：eslint-plugin-obsidianmd（Obsidian 社区插件审核用的同一套规则）
// 与 Obsidian 社区目录的自动审核口径一致；CI 与本地的 `npm run lint` 共用。
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores([
    "node_modules",
    "main.js",
    "tmp/**",
    "test/**",
    "scripts/**",
    "esbuild.config.mjs",
    "eslint.config.*",
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.*"],
        },
      },
    },
  },
]);
