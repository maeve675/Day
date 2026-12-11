import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const root = path.resolve(import.meta.dirname, '..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const installer = path.join(root, 'release', `Day-Setup-${manifest.version}.exe`)
assert.equal(manifest.build.win.target, 'nsis')
assert.equal(manifest.build.nsis.oneClick, true)
assert.equal(manifest.build.nsis.perMachine, false)
assert.equal(manifest.build.nsis.deleteAppDataOnUninstall, false)
assert.equal(fs.readFileSync(installer).subarray(0, 2).toString(), 'MZ')
const cache = path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache')
const versions = fs.readdirSync(cache).filter(name => name.startsWith('7zip@'))
const binaries = versions.flatMap(name => fs.readdirSync(path.join(cache, name), { recursive: true }).filter(file => path.basename(file) === '7za.exe').map(file => path.join(cache, name, file)))
assert.ok(binaries.length, 'Build tool 7za.exe must be available after npm run dist')
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'day-installer-payload-'))
execFileSync(binaries[0], ['x', '-y', `-o${directory}`, installer, 'Day.exe', path.join('resources', 'app.asar')], { windowsHide: true, stdio: 'pipe' })
const digest = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex')
for (const file of ['Day.exe', path.join('resources', 'app.asar')]) {
  assert.equal(digest(path.join(directory, file)), digest(path.join(root, 'release', 'win-unpacked', file)), `${file} payload differs`)
}
const report = { checkedAt: new Date().toISOString(), version: manifest.version, installer, size: fs.statSync(installer).size, sha256: digest(installer), payloadMatchesTestedApplication: true, oneClick: true, perUser: true, preservesAppData: true, actualInstallationPerformed: false }
fs.mkdirSync(path.join(root, 'output/playwright'), { recursive: true })
fs.writeFileSync(path.join(root, 'output/playwright/installer-check.json'), JSON.stringify(report, null, 2))
console.log('PASS Windows installer executable, NSIS configuration, and extracted application payload match the tested package')
