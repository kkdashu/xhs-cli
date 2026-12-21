import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { XhscliError } from './errors.js'

const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_STALE_MS = 120_000
const RETRY_MIN_MS = 10
const RETRY_JITTER_MS = 20

function errorCode(error) {
  return error && typeof error === 'object' && 'code' in error ? error.code : undefined
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function reapStaleLock(lockPath, staleMs) {
  const reaperPath = `${lockPath}.reap`
  try {
    await mkdir(reaperPath)
  } catch (error) {
    if (errorCode(error) === 'EEXIST') return
    throw error
  }

  try {
    const info = await stat(lockPath).catch(error => {
      if (errorCode(error) === 'ENOENT') return null
      throw error
    })
    if (info !== null && Date.now() - info.mtimeMs > staleMs) {
      await rm(lockPath, { recursive: true, force: true })
    }
  } finally {
    await rm(reaperPath, { recursive: true, force: true })
  }
}

export async function withFileLock(lockPath, operation, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const staleMs = options.staleMs ?? DEFAULT_STALE_MS
  const deadline = Date.now() + timeoutMs

  await mkdir(dirname(lockPath), { recursive: true })

  while (true) {
    try {
      await mkdir(lockPath)
      try {
        await writeFile(
          join(lockPath, 'owner.json'),
          `${JSON.stringify({ pid: process.pid, token: randomUUID(), acquiredAt: new Date().toISOString() }, null, 2)}\n`,
          { flag: 'wx', mode: 0o600 },
        )
      } catch (error) {
        await rm(lockPath, { recursive: true, force: true }).catch(() => undefined)
        throw error
      }
      break
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') {
        if (errorCode(error) === 'ENOENT') continue
        throw new XhscliError('STORE_LOCK_FAILED', `Could not acquire workflow lock ${lockPath}: ${error.message}`, {
          cause: error,
        })
      }
      if (Date.now() >= deadline) {
        await reapStaleLock(lockPath, staleMs)
        throw new XhscliError('STORE_LOCK_TIMEOUT', `Timed out waiting for workflow lock ${lockPath}`)
      }
      await reapStaleLock(lockPath, staleMs)
      await delay(RETRY_MIN_MS + Math.floor(Math.random() * RETRY_JITTER_MS))
    }
  }

  try {
    return await operation()
  } finally {
    await rm(lockPath, { recursive: true, force: true })
  }
}
