import { createHash } from 'node:crypto'
import { XhscliError } from './errors.js'

export const SAFE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const MAX_SOURCE_BYTES = 1024 * 1024

export function assertSafeSlug(value, label) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100 || !SAFE_SLUG_PATTERN.test(value)) {
    throw new XhscliError(
      'INVALID_NAME',
      `${label} must be a safe slug containing lowercase letters, digits, and single hyphens`,
    )
  }
  return value
}

export function parseVersion(value, label = 'version') {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new XhscliError('INVALID_VERSION', `${label} must be a positive integer`)
    }
    return value
  }
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw new XhscliError('INVALID_VERSION', `${label} must be a positive integer`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) {
    throw new XhscliError('INVALID_VERSION', `${label} is outside the safe integer range`)
  }
  return parsed
}

export function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

export function normalizeTags(tags) {
  if (!Array.isArray(tags)) {
    throw new XhscliError('INVALID_TAGS', 'tags must be an array of strings')
  }
  const normalized = []
  const seen = new Set()
  for (const raw of tags) {
    if (typeof raw !== 'string') {
      throw new XhscliError('INVALID_TAGS', 'each tag must be a string')
    }
    const tag = raw.trim()
    if (!tag || tag.length > 64) {
      throw new XhscliError('INVALID_TAGS', 'each tag must contain 1 to 64 characters')
    }
    if (!seen.has(tag)) {
      seen.add(tag)
      normalized.push(tag)
    }
  }
  return normalized
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function toSourceBuffer(source) {
  if (Buffer.isBuffer(source)) return Buffer.from(source)
  if (source instanceof Uint8Array) return Buffer.from(source)
  if (typeof source === 'string') return Buffer.from(source, 'utf8')
  throw new XhscliError('INVALID_SOURCE', 'workflow source must be a string, Buffer, or Uint8Array')
}

export function assertIsoTimestamp(value, label) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new XhscliError('STORE_CORRUPTION', `${label} must be an ISO timestamp`)
  }
  return value
}
