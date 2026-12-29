import { build } from 'esbuild'
import fs from 'node:fs'
fs.rmSync('dist', { recursive: true, force: true })
const node = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], logLevel: 'warning', outExtension: { '.js': '.cjs' }, outdir: 'dist' }
const has = (f) => fs.existsSync(f)
await build({ ...node, entryPoints: { bridge: 'src/bridge.ts', core: 'src/main/core.ts', ...(has('src/main/main.ts') ? { main: 'src/main/main.ts', preload: 'src/preload.ts' } : {}) } })
if (has('src/renderer/app.tsx')) {
  await build({ bundle: true, platform: 'browser', format: 'iife', target: 'chrome140', jsx: 'automatic', jsxImportSource: 'preact', minify: true, legalComments: 'none', logLevel: 'warning', entryPoints: { app: 'src/renderer/app.tsx', style: 'src/renderer/style.css' }, loader: { '.woff2': 'file', '.webp': 'file' }, assetNames: '[name]', outdir: 'dist' })
  fs.copyFileSync('src/renderer/index.html', 'dist/index.html')
}
