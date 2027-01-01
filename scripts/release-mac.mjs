// Makes what people download for macOS: a disk image to drag from, and an installer package.
// It also makes a zip of the app. Nobody opens that one by hand: Orbit fetches it when it updates itself.
// Usage: npm run release:mac. Reads the same ORBIT_SIGN_ID and ORBIT_NOTARY_PROFILE as package.mjs,
// and ORBIT_INSTALLER_ID ("Developer ID Installer: …") to sign the package.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
if (process.platform !== 'darwin') { console.error('This runs on a Mac.'); process.exit(1) }
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')), name = pkg.productName, v = pkg.version, out = path.resolve('out'), run = (c, a) => execFileSync(c, a, { stdio: ['ignore', 'ignore', 'inherit'] })
const sign = process.env.ORBIT_SIGN_ID || '', installer = process.env.ORBIT_INSTALLER_ID || '', notary = process.env.ORBIT_NOTARY_PROFILE || ''
execFileSync(process.execPath, ['scripts/package.mjs', 'darwin', out], { stdio: 'inherit' })
const app = path.join(out, `${name}-darwin-universal`, `${name}.app`); if (!fs.existsSync(app)) throw new Error(`No app at ${app}`)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-release-')), dmg = path.join(out, `${name}-${v}-mac.dmg`), pk = path.join(out, `${name}-${v}-mac.pkg`), zip = path.join(out, `${name}-${v}-mac.zip`)
try {
  // The zip for updates, made from the app as it was signed and notarized.
  fs.rmSync(zip, { force: true }); run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip])
  // The disk image: the app beside a shortcut to Applications.
  const disk = path.join(tmp, 'disk'); fs.mkdirSync(disk); run('/bin/cp', ['-R', app, disk]); fs.symlinkSync('/Applications', path.join(disk, 'Applications'))
  fs.rmSync(dmg, { force: true }); run('/usr/bin/hdiutil', ['create', '-volname', name, '-srcfolder', disk, '-fs', 'HFS+', '-format', 'UDZO', '-ov', dmg])
  if (sign) run('/usr/bin/codesign', ['--sign', sign, '--timestamp', dmg])
  // The package: puts the app in Applications, and only there, never over a copy somewhere else.
  const root = path.join(tmp, 'root'), plist = path.join(tmp, 'parts.plist'); fs.mkdirSync(root); run('/bin/cp', ['-R', app, root])
  run('/usr/bin/pkgbuild', ['--analyze', '--root', root, plist]); run('/usr/bin/plutil', ['-replace', '0.BundleIsRelocatable', '-bool', 'NO', plist])
  fs.rmSync(pk, { force: true }); run('/usr/bin/pkgbuild', ['--root', root, '--component-plist', plist, '--install-location', '/Applications', '--identifier', 'dev.orbit.agents', '--version', v.replace(/[^\d.].*$/, ''), ...(installer ? ['--sign', installer, '--timestamp'] : []), pk])
  if (notary) for (const f of [dmg, ...(installer ? [pk] : [])]) { run('/usr/bin/xcrun', ['notarytool', 'submit', f, '--keychain-profile', notary, '--wait']); run('/usr/bin/xcrun', ['stapler', 'staple', f]) }
} finally { fs.rmSync(tmp, { recursive: true, force: true }) }
const mb = (f) => `${(fs.statSync(f).size / 1e6).toFixed(0)} MB`
console.log(`${path.relative(process.cwd(), dmg)}  ${mb(dmg)}\n${path.relative(process.cwd(), pk)}  ${mb(pk)}\n${path.relative(process.cwd(), zip)}  ${mb(zip)}  (for updates: attach it to the release too)\n${sign ? (notary ? 'Signed and notarized.' : 'Signed, not notarized: other Macs still warn.') : 'Not signed with a Developer ID: other Macs warn before opening it.'}`)
