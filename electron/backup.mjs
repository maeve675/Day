import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { crc32 } from 'node:zlib'
import { randomUUID } from 'node:crypto'
import yauzl from 'yauzl'
import yazl from 'yazl'
import { normalizeState } from '../shared/model.mjs'
import { normalizeHolidayData } from '../shared/work-calendar.mjs'

const MAX_BYTES = 2 * 1024 ** 3
const MAX_ENTRIES = 20_000
const ARCHIVE_PREFIX = 'Day/'
const isWithin = (base, target) => {
  const relative = path.relative(base, target)
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
}

async function entries(directory, prefix = '') {
  const files = []
  for (const entry of await fsp.readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name)
    const name = prefix + entry.name
    if (entry.isDirectory()) {
      files.push({ filename, name: name + '/', size: 0 }, ...await entries(filename, name + '/'))
    } else if (entry.isFile()) {
      files.push({ filename, name, size: (await fsp.stat(filename)).size })
    } else {
      throw new Error('数据目录包含无法备份的链接或特殊文件。')
    }
  }
  return files
}

export async function exportBackup(directory, destination) {
  const source = await fsp.realpath(directory)
  const parent = await fsp.realpath(path.dirname(destination))
  if (isWithin(source, path.join(parent, path.basename(destination)))) throw new Error('请选择 Day 数据目录以外的保存位置。')
  const files = await entries(source)
  if (files.length >= MAX_ENTRIES || files.reduce((sum, file) => sum + file.size, 0) > MAX_BYTES) {
    throw new Error('数据目录超过 ZIP 备份支持的 2 GB 或 20,000 个条目。')
  }

  const temporary = path.join(parent, '.' + randomUUID() + '.tmp')
  const zip = new yazl.ZipFile()
  const output = fs.createWriteStream(temporary, { flags: 'wx' })
  const writing = pipeline(zip.outputStream, output)
  zip.on('error', error => zip.outputStream.destroy(error))
  try {
    zip.addEmptyDirectory(ARCHIVE_PREFIX)
    for (const { filename, name } of files) {
      archiveParts(ARCHIVE_PREFIX + name)
      if (name.endsWith('/')) zip.addEmptyDirectory(ARCHIVE_PREFIX + name)
      else zip.addFile(filename, ARCHIVE_PREFIX + name)
    }
    zip.end()
    await writing
    const handle = await fsp.open(temporary, 'r+')
    try { await handle.sync() } finally { await handle.close() }
    await fsp.rename(temporary, destination)
  } catch (error) {
    zip.outputStream.destroy()
    await writing.catch(() => {})
    throw error
  } finally {
    await fsp.rm(temporary, { force: true })
  }
}

function archiveParts(name) {
  if (!name.startsWith(ARCHIVE_PREFIX)) throw new Error('请选择由 Day 导出的备份 ZIP。')
  const relative = name.slice(ARCHIVE_PREFIX.length).replace(/\/$/, '')
  if (!relative) {
    if (name === ARCHIVE_PREFIX) return []
    throw new Error('ZIP 内的路径无效。')
  }
  const parts = relative.split('/')
  for (const part of parts) {
    if (!part || /^\.+$/.test(part) || /[. ]$/.test(part) || /[<>:"\\|?*\u0000-\u001f]/.test(part) ||
      /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)) {
      throw new Error('ZIP 内含无效的 Windows 文件路径。')
    }
  }
  return parts
}

function openZip(archive) {
  return new Promise((resolve, reject) => yauzl.open(archive, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true }, (error, zip) => {
    if (error) reject(error)
    else resolve(zip)
  }))
}

async function extract(archive, staging) {
  const zip = await openZip(archive)
  try {
    if (!zip.entryCount || zip.entryCount > MAX_ENTRIES) throw new Error('ZIP 条目数无效。')
    const paths = new Set()
    let total = 0
    for await (const entry of zip.eachEntry()) {
      const parts = archiveParts(entry.fileName)
      const directory = entry.fileName.endsWith('/')
      const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000
      if (unixMode !== 0 && unixMode !== (directory ? 0o040000 : 0o100000)) throw new Error('ZIP 内含链接或特殊文件。')
      const key = parts.join('/').normalize('NFC').toLowerCase()
      if (paths.has(key)) throw new Error('ZIP 内有重名条目。')
      paths.add(key)
      total += entry.uncompressedSize
      if (total > MAX_BYTES) throw new Error('ZIP 解压后超过 2 GB。')

      const destination = path.join(staging, ...parts)
      if (!isWithin(staging, destination)) throw new Error('ZIP 内含越界路径。')
      if (directory) {
        if (entry.uncompressedSize !== 0) throw new Error('ZIP 目录条目无效。')
        await fsp.mkdir(destination, { recursive: true })
        continue
      }

      await fsp.mkdir(path.dirname(destination), { recursive: true })
      const stream = await zip.openReadStreamPromise(entry)
      let checksum = 0
      await pipeline(stream, new Transform({
        transform(chunk, _encoding, done) {
          checksum = crc32(chunk, checksum)
          done(null, chunk)
        },
      }), fs.createWriteStream(destination, { flags: 'wx' }))
      if (checksum !== entry.crc32) throw new Error('ZIP 文件校验失败。')
    }
    if (!paths.has('')) throw new Error('ZIP 缺少 Day 备份目录。')
  } finally { zip.close() }
}

async function checkedJson(directory, filename, validate) {
  const file = path.join(directory, filename)
  try {
    const info = await fsp.stat(file)
    if (!info.isFile() || info.size > 50 * 1024 ** 2) throw new Error()
    validate(JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, '')))
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('备份内的 ' + filename + ' 损坏或与当前版本不兼容。')
  }
}

export async function prepareRestore(archive, directory) {
  const staging = await fsp.mkdtemp(path.join(path.dirname(directory), 'Day-restore-'))
  try {
    await extract(archive, staging)
    await checkedJson(staging, 'data.json', normalizeState)
    if (!fs.existsSync(path.join(staging, 'data.json'))) await checkedJson(staging, 'data.json.bak', normalizeState)
    await checkedJson(staging, 'holidays.json', normalizeHolidayData)
    await checkedJson(staging, 'window.json', bounds => {
      if (!bounds || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(bounds[key]))) throw new Error()
    })
    return staging
  } catch (error) {
    await discardRestore(staging)
    throw error
  }
}

export const discardRestore = staging => fsp.rm(staging, { recursive: true, force: true })
const previousDirectory = directory => directory + '.restore-previous'

function removeTransaction(directory, transaction) {
  if (path.resolve(transaction) !== path.resolve(previousDirectory(directory)) ||
    !fs.lstatSync(transaction).isDirectory()) throw new Error('恢复事务目录无效。')
  fs.rmSync(transaction, { recursive: true, force: true })
}

function moveChildren(source, destination) {
  for (const name of fs.readdirSync(source)) {
    // Chromium owns this empty single-instance marker while Day is running.
    if (name.toLowerCase() === 'lockfile') continue
    const target = path.join(destination, name)
    if (fs.existsSync(target)) throw new Error('恢复目录在操作期间发生变化。')
    fs.renameSync(path.join(source, name), target)
  }
}

export function settleRestore(directory) {
  const transaction = previousDirectory(directory)
  if (!fs.existsSync(transaction)) return
  if (!fs.lstatSync(transaction).isDirectory()) throw new Error('恢复事务目录无效。')
  const saved = path.join(transaction, 'saved')
  const discarded = path.join(transaction, 'discarded')
  if (!fs.existsSync(path.join(transaction, 'committed')) && fs.existsSync(saved)) {
    if (fs.existsSync(path.join(transaction, 'receiving'))) {
      fs.mkdirSync(discarded, { recursive: true })
      moveChildren(directory, discarded)
      fs.unlinkSync(path.join(transaction, 'receiving'))
    }
    moveChildren(saved, directory)
  }
  removeTransaction(directory, transaction)
}

export function installRestore(staging, directory) {
  const transaction = previousDirectory(directory)
  const saved = path.join(transaction, 'saved')
  fs.mkdirSync(transaction)
  try {
    fs.mkdirSync(saved)
    moveChildren(directory, saved)
    fs.writeFileSync(path.join(transaction, 'receiving'), '', { flag: 'wx', flush: true })
    moveChildren(staging, directory)
  } catch (error) {
    settleRestore(directory)
    throw error
  }
}

export function commitRestore(directory) {
  fs.writeFileSync(path.join(previousDirectory(directory), 'committed'), '', { flag: 'wx', flush: true })
}
