/**
 * 构建：src/main.ts → main.js，src/styles/*.css → styles.css（放在仓库根目录，和 manifest.json 一起就是可安装的插件）。
 *
 *   node scripts/build.mjs           正式构建
 *   node scripts/build.mjs --watch   改动后自动重建，带 source map
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { context, build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const { version } = JSON.parse(read('manifest.json'));

/** 顺序就是层叠顺序：后面的规则覆盖前面的。 */
const STYLES = ['tokens', 'overlays', 'color-popover', 'eyedropper', 'widths', 'freeze', 'headers', 'presets', 'spacing', 'cells', 'merge', 'diagonal', 'placement', 'print'];

export function buildStyles() {
  const parts = STYLES.map((name) => read(`src/styles/${name}.css`).trim());
  return `/* Table Studio ${version} — https://github.com/pupu31415926-ux/obsidian-table-studio */\n\n${parts.join('\n\n')}\n`;
}

export const options = {
  absWorkingDir: root,
  entryPoints: ['src/main.ts'],
  outfile: 'main.js',
  bundle: true,
  format: 'cjs',
  target: 'es2020',
  charset: 'utf8',
  external: ['obsidian', '@codemirror/state', '@codemirror/view'],
  banner: { js: `/* Table Studio ${version} | MIT | https://github.com/pupu31415926-ux/obsidian-table-studio */` },
  legalComments: 'none',
  logLevel: 'info',
};

async function main() {
  const emitStyles = () => writeFileSync(path.join(root, 'styles.css'), buildStyles());
  if (!process.argv.includes('--watch')) {
    await build({ ...options, minify: true });
    emitStyles();
    return;
  }
  const styles = { name: 'styles', setup: (b) => { b.onEnd(emitStyles); } };
  const ctx = await context({ ...options, sourcemap: 'inline', plugins: [styles] });
  await ctx.watch();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
