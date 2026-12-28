/** 单元测试：用 esbuild 打包 tests/unit/*.test.ts，再交给 Node 自带的测试运行器。 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'tests/unit');
const out = mkdtempSync(path.join(tmpdir(), 'table-studio-unit-'));

/** 纯逻辑只用到 obsidian 里的一个函数，换成一行的替身。 */
const obsidianStub = {
  name: 'obsidian-stub',
  setup(b) {
    b.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: "export const getLanguage = () => 'en';" }));
  },
};

await build({
  entryPoints: readdirSync(dir).filter((f) => f.endsWith('.test.ts')).map((f) => path.join(dir, f)),
  outdir: out,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: 'inline',
  plugins: [obsidianStub],
  logLevel: 'error',
});
const { status } = spawnSync(process.execPath, ['--enable-source-maps', '--test', ...readdirSync(out).filter((f) => f.endsWith('.mjs')).map((f) => path.join(out, f))], { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true });
process.exit(status ?? 1);
