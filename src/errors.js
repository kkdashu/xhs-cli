export const REQUIRED_ERROR_CODES = Object.freeze([
  'USAGE_ERROR',
  'INVALID_WORKFLOW_NAME',
  'INVALID_PARAMS',
  'WORKFLOW_NOT_FOUND',
  'VERSION_NOT_FOUND',
  'INVALID_WORKFLOW_SOURCE',
  'MANIFEST_INVALID',
  'SOURCE_HASH_MISMATCH',
  'BUNDLED_WORKFLOW_CONFLICT',
  'STORE_IO_ERROR',
  'LOCK_TIMEOUT',
  'EXECUTOR_NOT_FOUND',
  'EXECUTOR_SPAWN_FAILED',
  'EXECUTOR_TIMEOUT',
  'EXECUTOR_PROTOCOL_ERROR',
  'WORKFLOW_EXECUTION_FAILED',
  'APPROVAL_REQUIRED',
])

export const EXIT_CODES = Object.freeze({
  INTERNAL_ERROR: 1,
  USAGE_ERROR: 2,
  INVALID_WORKFLOW_NAME: 2,
  INVALID_PARAMS: 2,
  WORKFLOW_NOT_FOUND: 3,
  VERSION_NOT_FOUND: 3,
  INVALID_WORKFLOW_SOURCE: 4,
  MANIFEST_INVALID: 4,
  SOURCE_HASH_MISMATCH: 4,
  BUNDLED_WORKFLOW_CONFLICT: 4,
  STORE_IO_ERROR: 5,
  LOCK_TIMEOUT: 5,
  EXECUTOR_NOT_FOUND: 6,
  EXECUTOR_SPAWN_FAILED: 6,
  EXECUTOR_TIMEOUT: 6,
  EXECUTOR_PROTOCOL_ERROR: 6,
  WORKFLOW_EXECUTION_FAILED: 7,
  APPROVAL_REQUIRED: 8,
})

export const ERROR_DEFINITIONS = Object.freeze({
  INTERNAL_ERROR: Object.freeze({
    stage: 'internal',
    retryable: false,
    hint: 'Inspect the CLI implementation and retry after correcting the unexpected failure.',
  }),
  USAGE_ERROR: Object.freeze({
    stage: 'parse_cli',
    retryable: false,
    hint: 'Correct the command invocation using `xhs --help`, then retry.',
  }),
  INVALID_WORKFLOW_NAME: Object.freeze({
    stage: 'validate_input',
    retryable: false,
    hint: 'Use the lowercase slug format shown in error.details.pattern, or run `xhs list` to discover valid workflow names.',
  }),
  INVALID_PARAMS: Object.freeze({
    stage: 'validate_params',
    retryable: false,
    hint: 'Correct the input identified in error.details, then retry.',
  }),
  WORKFLOW_NOT_FOUND: Object.freeze({
    stage: 'load_workflow',
    retryable: false,
    hint: 'Run `xhs list` and retry with one of error.details.availableWorkflows.',
  }),
  VERSION_NOT_FOUND: Object.freeze({
    stage: 'load_workflow',
    retryable: false,
    hint: 'Run `xhs versions <name>` and retry with one of error.details.availableVersions.',
  }),
  INVALID_WORKFLOW_SOURCE: Object.freeze({
    stage: 'validate_workflow_source',
    retryable: false,
    hint: 'Repair the workflow JavaScript at error.details, then retry with the corrected source file.',
  }),
  MANIFEST_INVALID: Object.freeze({
    stage: 'validate_store',
    retryable: false,
    hint: 'Do not execute this workflow. Repair or restore the manifest from a trusted copy, then verify the store with `xhs show`.',
  }),
  SOURCE_HASH_MISMATCH: Object.freeze({
    stage: 'validate_store',
    retryable: false,
    hint: 'Do not execute this workflow. Repair or restore the workflow source or manifest from a trusted copy, then verify the store with `xhs show`.',
  }),
  BUNDLED_WORKFLOW_CONFLICT: Object.freeze({
    stage: 'install_bundled_workflows',
    retryable: false,
    hint: 'Inspect error.details.conflicts. Do not overwrite an existing different workflow version automatically; review the local workflow and update intentionally with `xhs replace` or `xhs save`.',
  }),
  STORE_IO_ERROR: Object.freeze({
    stage: 'access_store',
    retryable: false,
    hint: 'Check the store path, permissions, and filesystem availability in error.details, then retry the same command.',
  }),
  LOCK_TIMEOUT: Object.freeze({
    stage: 'acquire_store_lock',
    retryable: true,
    hint: 'Retry after the other workflow store writer finishes. If necessary, reduce writer concurrency; only remove a lock after verifying no active writer owns it.',
  }),
  EXECUTOR_NOT_FOUND: Object.freeze({
    stage: 'start_executor',
    retryable: false,
    hint: 'Set `--browser-code-tool` or `BROWSER_CODE_TOOL_BIN` to an existing executor, then retry.',
  }),
  EXECUTOR_SPAWN_FAILED: Object.freeze({
    stage: 'start_executor',
    retryable: false,
    hint: 'Inspect error.details.executor for the command, path, and working directory; verify it is executable and can be launched, then retry.',
  }),
  EXECUTOR_TIMEOUT: Object.freeze({
    stage: 'execute_workflow',
    retryable: true,
    hint: 'Retry with a larger `--timeout-ms` or reduce the workflow scope; inspect error.details for bounded output and timeout context.',
  }),
  EXECUTOR_PROTOCOL_ERROR: Object.freeze({
    stage: 'parse_executor_output',
    retryable: false,
    hint: 'Ensure browser-code-tool emits one JSON object containing ok, result, logs, and a valid error object on failure; inspect the bounded previews in error.details.',
  }),
  WORKFLOW_EXECUTION_FAILED: Object.freeze({
    stage: 'execute_workflow',
    retryable: false,
    hint: 'Inspect error.details.executorError, bounded logs, and screenshot context; retry if appropriate, or repair the workflow source and use `xhs replace` for this version.',
  }),
  APPROVAL_REQUIRED: Object.freeze({
    stage: 'authorize_write',
    retryable: false,
    hint: 'Show the exact workflow name, version, parameters, and target in error.details to the owner; rerun with --confirm-write only after explicit owner approval, or use params.dryRun:true for a read-only preflight.',
  }),
})

const SECRET_KEY_PATTERN = /^(?:authorization|proxy-authorization|cookie|set-cookie|password|passwd|secret|token|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|credential|credentials)$/i
const MAX_ERROR_MESSAGE_BYTES = 16 * 1024
const MAX_DETAIL_STRING_BYTES = 32 * 1024
const MAX_DETAIL_ARRAY_ITEMS = 200
const MAX_DETAIL_OBJECT_KEYS = 200
const MAX_ERROR_LOG_ENTRIES = 100
const MAX_ERROR_LOG_BYTES = 32 * 1024

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitizeScreenshot(value, state) {
  if (state.seen.has(value)) return '[circular reference]'
  state.seen.add(value)
  state.depth += 1
  try {
    const output = {}
    for (const [entryKey, entryValue] of Object.entries(value).slice(0, 50)) {
      if (entryKey === 'data' && typeof entryValue === 'string') {
        output.data = entryValue
        continue
      }
      const sanitized = sanitizeValue(entryValue, state, entryKey)
      if (sanitized !== undefined) output[entryKey] = sanitized
    }
    return output
  } finally {
    state.seen.delete(value)
    state.depth -= 1
  }
}

export function truncateText(value, maxBytes) {
  const text = String(value ?? '')
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text

  const suffix = '\n...[truncated]'
  const suffixBytes = Buffer.byteLength(suffix, 'utf8')
  if (maxBytes <= suffixBytes) return suffix.slice(0, Math.max(0, maxBytes))

  let low = 0
  let high = text.length
  const target = maxBytes - suffixBytes
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (Buffer.byteLength(text.slice(0, middle), 'utf8') <= target) low = middle
    else high = middle - 1
  }
  return `${text.slice(0, low)}${suffix}`
}

export function redactText(value) {
  return String(value ?? '')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(https?:\/\/)[^/\s:@]+:[^/\s@]*@/gi, '$1[REDACTED]@')
    .replace(/([?&](?:access_token|refresh_token|id_token|api_key|apikey|token|secret|password|authorization)=)[^&#\s]+/gi, '$1[REDACTED]')
    .replace(/((?:authorization|proxy-authorization|cookie|set-cookie|password|passwd|secret|token|api[_-]?key|credential)\s*["']?\s*[:=]\s*["']?)([^"'&#,;\s}]+)/gi, '$1[REDACTED]')
}

export function textPreview(value, maxBytes = 4 * 1024) {
  return truncateText(redactText(value), maxBytes)
}

function sanitizeValue(value, state, key) {
  if (key !== undefined && SECRET_KEY_PATTERN.test(key)) return '[REDACTED]'
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'string') return truncateText(redactText(value), MAX_DETAIL_STRING_BYTES)
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') return undefined
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (value instanceof Error) {
    return sanitizeValue({
      name: value.name,
      message: value.message,
      code: value.code,
      stage: value.stage,
      retryable: value.retryable,
      hint: value.hint,
      details: value.details,
    }, state, key)
  }
  if (key === 'screenshot' && isRecord(value)) return sanitizeScreenshot(value, state)
  if (state.depth >= 8) return '[depth limit reached]'
  if (typeof value !== 'object') return textPreview(value)

  if (state.seen.has(value)) return '[circular reference]'
  state.seen.add(value)
  state.depth += 1
  try {
    if (Array.isArray(value)) {
      const items = []
      const count = Math.min(value.length, MAX_DETAIL_ARRAY_ITEMS)
      for (let index = 0; index < count; index += 1) {
        const sanitized = sanitizeValue(value[index], state, undefined)
        if (sanitized !== undefined) items.push(sanitized)
      }
      if (value.length > count) items.push(`[${value.length - count} items omitted]`)
      return items
    }

    const output = {}
    const entries = Object.entries(value)
    for (const [entryKey, entryValue] of entries.slice(0, MAX_DETAIL_OBJECT_KEYS)) {
      const sanitized = sanitizeValue(entryValue, state, entryKey)
      if (sanitized !== undefined) output[entryKey] = sanitized
    }
    if (entries.length > MAX_DETAIL_OBJECT_KEYS) {
      output.omittedKeys = entries.length - MAX_DETAIL_OBJECT_KEYS
    }
    return output
  } finally {
    state.seen.delete(value)
    state.depth -= 1
  }
}

export function sanitizeErrorDetails(details) {
  if (details === undefined) return {}
  const sanitized = sanitizeValue(details, { depth: 0, seen: new Set() }, undefined)
  return isRecord(sanitized) ? sanitized : { value: sanitized }
}

export function boundedLogs(logs, options = {}) {
  const maxEntries = options.maxEntries ?? MAX_ERROR_LOG_ENTRIES
  const maxBytes = options.maxBytes ?? MAX_ERROR_LOG_BYTES
  if (!Array.isArray(logs)) return { logs: [], truncated: logs !== undefined }

  const output = []
  let usedBytes = 0
  let truncated = logs.length > maxEntries
  for (const entry of logs.slice(0, maxEntries)) {
    const redacted = redactText(entry)
    const entryBytes = Buffer.byteLength(redacted, 'utf8')
    const remaining = maxBytes - usedBytes
    if (remaining <= 0) {
      truncated = true
      break
    }
    if (entryBytes > remaining) {
      const bounded = truncateText(redacted, remaining)
      output.push(bounded)
      usedBytes += Buffer.byteLength(bounded, 'utf8')
      truncated = true
      break
    }
    output.push(redacted)
    usedBytes += entryBytes
  }
  return { logs: output, truncated }
}

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

export class XhsError extends Error {
  constructor(code, message, options = {}) {
    const normalizedCode = Object.hasOwn(ERROR_DEFINITIONS, code) ? code : 'INTERNAL_ERROR'
    const definition = ERROR_DEFINITIONS[normalizedCode]
    const safeMessage = truncateText(redactText(message), MAX_ERROR_MESSAGE_BYTES)
    super(safeMessage, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'XhsError'
    this.code = normalizedCode
    this.stage = options.stage ?? definition.stage
    this.retryable = typeof options.retryable === 'boolean' ? options.retryable : definition.retryable
    this.hint = redactText(options.hint ?? definition.hint)
    this.details = options.details ?? {}
  }
}

export function serializeError(error) {
  if (error instanceof XhsError) {
    return {
      code: error.code,
      message: truncateText(redactText(error.message), MAX_ERROR_MESSAGE_BYTES),
      stage: error.stage,
      retryable: error.retryable,
      hint: redactText(error.hint),
      details: sanitizeErrorDetails(error.details),
    }
  }

  const internalError = new XhsError(
    'INTERNAL_ERROR',
    errorMessage(error),
    { details: { errorName: error instanceof Error ? error.name : typeof error } },
  )
  return serializeError(internalError)
}

export function createSuccessEnvelope(command, site, data, warnings = []) {
  return {
    ok: true,
    command,
    site,
    data,
    warnings: Array.isArray(warnings) ? warnings : [],
  }
}

export function createErrorEnvelope(command, site, error) {
  return {
    ok: false,
    command,
    site,
    error: serializeError(error),
  }
}

export function exitCodeForError(error) {
  if (error instanceof XhsError) return EXIT_CODES[error.code] ?? 1
  return 1
}
