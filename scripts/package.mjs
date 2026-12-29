// Builds the app for macOS (both chips) or for this computer: node scripts/package.mjs [darwin|linux|win32] [out folder]
import { packager } from '@electron/packager'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const platform = process.argv[2] || 'darwin', out = path.resolve(process.argv[3] || 'out'), pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-package-'))
fs.cpSync('dist', path.join(stage, 'dist'), { recursive: true }); fs.rmSync(path.join(stage, 'dist/core.cjs'), { force: true })
for (const f of ['LICENSE', 'THIRD-PARTY.md']) fs.copyFileSync(f, path.join(stage, f))
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, description: pkg.description, license: pkg.license, main: pkg.main }))
const made = await packager({ dir: stage, out, overwrite: true, platform, arch: platform === 'darwin' ? ['arm64', 'x64'] : [process.arch], name: pkg.productName, electronVersion: pkg.devDependencies.electron.replace('^', ''), icon: 'assets/icon', appBundleId: 'dev.orbit.agents', appCategoryType: 'public.app-category.developer-tools', appCopyright: 'MIT licence', quiet: true, prune: false })
fs.rmSync(stage, { recursive: true, force: true }); console.log(made.map((x) => path.relative(process.cwd(), x)).join('\n'))
