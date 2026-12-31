// Builds the app for macOS (one app for both chips) or for this computer: node scripts/package.mjs [darwin|linux|win32] [out folder]
// Signing for macOS: set ORBIT_SIGN_ID to a "Developer ID Application: …" identity from the keychain. Without it the app
// is signed for this computer only, and other Macs warn before opening it.
// Notarizing: also set ORBIT_NOTARY_PROFILE to a profile saved with `xcrun notarytool store-credentials`.
import { packager } from '@electron/packager'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
const platform = process.argv[2] || 'darwin', out = path.resolve(process.argv[3] || 'out'), pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')), mac = platform === 'darwin'
const sign = process.env.ORBIT_SIGN_ID || '', notary = process.env.ORBIT_NOTARY_PROFILE || ''
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-package-'))
fs.cpSync('dist', path.join(stage, 'dist'), { recursive: true }); fs.rmSync(path.join(stage, 'dist/core.cjs'), { force: true })
for (const f of ['LICENSE', 'THIRD-PARTY.md']) fs.copyFileSync(f, path.join(stage, f))
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, description: pkg.description, license: pkg.license, main: pkg.main }))
const made = await packager({
  dir: stage, out, overwrite: true, platform, arch: mac ? 'universal' : [process.arch], name: pkg.productName, electronVersion: pkg.devDependencies.electron.replace('^', ''), icon: 'assets/icon', quiet: true, prune: false,
  appBundleId: 'dev.orbit.agents', appCategoryType: 'public.app-category.developer-tools', appCopyright: 'MIT licence', appVersion: pkg.version, buildVersion: pkg.version.replace(/[^\d.].*$/, ''),
  // macOS shows this the first time typing by voice asks for the microphone.
  extendInfo: { NSMicrophoneUsageDescription: 'Orbit listens only while you dictate a message. Your voice is turned into text on this Mac and goes nowhere else.', LSMinimumSystemVersion: '12.0' },
  ...(mac && sign ? { osxSign: { identity: sign, optionsForFile: () => ({ hardenedRuntime: true, entitlements: 'scripts/entitlements.plist' }) }, ...(notary ? { osxNotarize: { keychainProfile: notary } } : {}) } : {})
})
fs.rmSync(stage, { recursive: true, force: true })
// Without a Developer ID the changed app still needs a signature of some kind, or an Apple chip refuses to start it.
if (mac && !sign && process.platform === 'darwin') for (const d of made) execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', path.join(d, `${pkg.productName}.app`)], { stdio: 'inherit' })
console.log(made.map((x) => path.relative(process.cwd(), x)).join('\n'))
