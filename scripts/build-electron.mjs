import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'dist-electron');

async function main() {
  fs.mkdirSync(outDir, { recursive: true });

  await Promise.all([
    build({
      entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
      outfile: path.join(outDir, 'main.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      sourcemap: process.env.NODE_ENV === 'development',
      external: ['electron', 'electron-updater'],
      logLevel: 'info',
    }),
    build({
      entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
      outfile: path.join(outDir, 'preload.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      sourcemap: process.env.NODE_ENV === 'development',
      external: ['electron'],
      logLevel: 'info',
    }),
  ]);
}

main().catch((err) => {
  console.error('Failed to build Electron main/preload:', err);
  process.exit(1);
});
