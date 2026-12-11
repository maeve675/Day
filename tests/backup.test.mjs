import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { exportBackup, prepareRestore, discardRestore, installRestore, settleRestore, commitRestore } from '../electron/backup.mjs'
import { emptyState } from '../shared/model.mjs'

async function fixture(t) {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'day-zip-test-'))
  t.after(async () => {
    const root = path.resolve(os.tmpdir()) + path.sep
    assert(path.resolve(parent).startsWith(root + 'day-zip-test-'))
    await fs.rm(parent, { recursive: true, force: true })
  })
  const directory = path.join(parent, 'Day')
  await fs.mkdir(directory)
  await fs.writeFile(path.join(directory, 'data.json'), JSON.stringify(emptyState()))
  return { parent, directory, archive: path.join(parent, 'backup.zip') }
}

test('full ZIP includes user files in subdirectories and preserves original files until commit', async t => {
  const { directory, archive } = await fixture(t)
  await fs.mkdir(path.join(directory, '子目录'))
  const nested = path.join(directory, '子目录', '数据.txt')
  await fs.writeFile(nested, '以前')
  await exportBackup(directory, archive)
  await fs.writeFile(nested, '现在')
  const staging = await prepareRestore(archive, directory)
  t.after(() => discardRestore(staging))
  installRestore(staging, directory)
  assert.equal(await fs.readFile(nested, 'utf8'), '以前')
  settleRestore(directory)
  assert.equal(await fs.readFile(nested, 'utf8'), '现在')
  const second = await prepareRestore(archive, directory)
  t.after(() => discardRestore(second))
  installRestore(second, directory)
  commitRestore(directory)
  settleRestore(directory)
  assert.equal(await fs.readFile(nested, 'utf8'), '以前')
})

test('corrupt ZIP and incompatible data cannot modify the current profile', async t => {
  const { directory, archive } = await fixture(t)
  const live = path.join(directory, 'data.json')
  const original = await fs.readFile(live)
  await fs.writeFile(archive, 'not a zip')
  await assert.rejects(prepareRestore(archive, directory))
  assert.deepEqual(await fs.readFile(live), original)
  await fs.writeFile(live, JSON.stringify({ ...emptyState(), schemaVersion: 999 }))
  await exportBackup(directory, archive)
  await fs.writeFile(live, original)
  await assert.rejects(prepareRestore(archive, directory), /data\.json/)
  assert.deepEqual(await fs.readFile(live), original)
})

test('refuses Windows path traversal or exporting into the source directory', async t => {
  const { directory, archive } = await fixture(t)
  await assert.rejects(exportBackup(directory, path.join(directory, 'output.zip')), /数据目录以外/)
  await exportBackup(directory, archive)
  const payload = await fs.readFile(archive)
  const name = Buffer.from('Day/data.json')
  for (let index = payload.indexOf(name); index !== -1; index = payload.indexOf(name, index + name.length)) {
    payload.write('Day/../a.json', index, name.length)
  }
  await fs.writeFile(archive, payload)
  await assert.rejects(prepareRestore(archive, directory), /invalid relative path|路径/i)
})

