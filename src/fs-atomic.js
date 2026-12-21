import { open, mkdir, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

export async function syncDirectory(directory) {
  let handle
  try {
    handle = await open(directory, 'r')
    await handle.sync()
  } catch (error) {
    if (process.platform !== 'win32') throw error
  } finally {
    await handle?.close()
  }
}

export async function writeFileDurably(path, data, options = {}) {
  const handle = await open(path, options.flag ?? 'wx', options.mode ?? 0o600)
  try {
    await handle.writeFile(data)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

export async function atomicWriteFile(path, data, options = {}) {
  const directory = dirname(path)
  await mkdir(directory, { recursive: true })
  const temporaryPath = join(
    directory,
    `.${basename(path)}.${process.pid}.${randomUUID()}.tmp`,
  )

  try {
    await writeFileDurably(temporaryPath, data, { flag: 'wx', mode: options.mode ?? 0o600 })
    await rename(temporaryPath, path)
    await syncDirectory(directory)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}
