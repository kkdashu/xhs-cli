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

function storeIoError(message, options) {
  return new XhscliError('STORE_IO_ERROR', message, {
    cause: options.cause,
    stage: 'acquire_store_lock',
    details: {
      operation: options.operation,
      path: options.path,
      ...(errorCode(options.cause) === undefined ? {} : { osCode: errorCode(options.cause) }),
    },
  })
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

  const locksDirectory = dirname(lockPath)
  try {
    await mkdir(locksDirectory, { recursive: true })
  } catch (error) {
    throw storeIoError('Could not create the workflow locks directory', {
      operation: 'create_locks_directory',
      path: locksDirectory,
      cause: error,
    })
  }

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
        throw storeIoError('Could not acquire the workflow lock', {
          operation: 'create_lock',
          path: lockPath,
          cause: error,
        })
      }
      if (Date.now() >= deadline) {
        try {
          await reapStaleLock(lockPath, staleMs)
        } catch (reapError) {
          throw storeIoError('Could not inspect an existing workflow lock', {
            operation: 'reap_stale_lock',
            path: lockPath,
            cause: reapError,
          })
        }
        throw new XhscliError('LOCK_TIMEOUT', `Timed out after ${timeoutMs} ms waiting for the workflow lock`, {
          details: { lockPath, timeoutMs, staleMs },
        })
      }
      try {
        await reapStaleLock(lockPath, staleMs)
      } catch (reapError) {
        throw storeIoError('Could not inspect an existing workflow lock', {
          operation: 'reap_stale_lock',
          path: lockPath,
          cause: reapError,
        })
      }
      await delay(RETRY_MIN_MS + Math.floor(Math.random() * RETRY_JITTER_MS))
    }
  }

  let operationFailed = false
  try {
    return await operation()
  } catch (error) {
    operationFailed = true
    throw error
  } finally {
    try {
      await rm(lockPath, { recursive: true, force: true })
    } catch (error) {
      if (!operationFailed) {
        throw storeIoError('Could not release the workflow lock', {
          operation: 'release_lock',
          path: lockPath,
          cause: error,
        })
      }
    }
  }
}
