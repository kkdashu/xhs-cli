import { createHash } from 'node:crypto'
import { XhscliError, truncateText } from './errors.js'

export const SAFE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const MAX_SOURCE_BYTES = 1024 * 1024

function inputValue(value) {
  if (typeof value === 'string') return truncateText(value, 200)
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  return { type: typeof value }
}

export function assertSafeSlug(value, label, code = 'INVALID_PARAMS') {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100 || !SAFE_SLUG_PATTERN.test(value)) {
    throw new XhscliError(
      code,
      `${label} must be a safe slug containing lowercase letters, digits, and single hyphens`,
      {
        stage: 'validate_input',
        details: {
          field: label,
          value: inputValue(value),
          pattern: SAFE_SLUG_PATTERN.source,
          maxLength: 100,
        },
      },
    )
  }
  return value
}

export function parseVersion(value, label = 'version') {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new XhscliError('INVALID_PARAMS', `${label} must be a positive integer`, {
        stage: 'validate_input',
        details: { field: label, value, reason: 'positive_integer_required' },
      })
    }
    return value
  }
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw new XhscliError('INVALID_PARAMS', `${label} must be a positive integer`, {
      stage: 'validate_input',
      details: { field: label, value: inputValue(value), reason: 'positive_integer_required' },
    })
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) {
    throw new XhscliError('INVALID_PARAMS', `${label} is outside the safe integer range`, {
      stage: 'validate_input',
      details: { field: label, value: inputValue(value), reason: 'safe_integer_required' },
    })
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
    throw new XhscliError('INVALID_PARAMS', 'tags must be an array of strings', {
      stage: 'validate_input',
      details: { field: 'tags', reason: 'array_required' },
    })
  }
  const normalized = []
  const seen = new Set()
  for (let index = 0; index < tags.length; index += 1) {
    const raw = tags[index]
    if (typeof raw !== 'string') {
      throw new XhscliError('INVALID_PARAMS', 'each tag must be a string', {
        stage: 'validate_input',
        details: { field: 'tags', index, reason: 'string_required' },
      })
    }
    const tag = raw.trim()
    if (!tag || tag.length > 64) {
      throw new XhscliError('INVALID_PARAMS', 'each tag must contain 1 to 64 characters', {
        stage: 'validate_input',
        details: { field: 'tags', index, reason: 'length_1_to_64_required' },
      })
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
  throw new XhscliError('INVALID_WORKFLOW_SOURCE', 'workflow source must be a string, Buffer, or Uint8Array', {
    details: { reason: 'source_type_invalid', receivedType: typeof source },
  })
}

export function assertIsoTimestamp(value, label) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new XhscliError('MANIFEST_INVALID', `${label} must be an ISO timestamp`, {
      details: { field: label, reason: 'iso_timestamp_required' },
    })
  }
  return value
}
