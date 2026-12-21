import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import {
  XhscliError,
  boundedLogs,
  errorMessage,
  sanitizeErrorDetails,
  textPreview,
  truncateText,
} from './errors.js'
import { isPlainObject } from './utils.js'

const MAX_PROCESS_OUTPUT_BYTES = 32 * 1024 * 1024
const MAX_STDERR_BYTES = 64 * 1024
const DEFAULT_TIMEOUT_GRACE_MS = 5_000
const KILL_ESCALATION_MS = 1_000
const JS_ENTRY_PATTERN = /\.(?:cjs|mjs|js)$/i
const RETRYABLE_SPAWN_CODES = new Set(['EAGAIN', 'EMFILE', 'ENFILE'])

function browserInvocation(command, cwd) {
  if (JS_ENTRY_PATTERN.test(command)) {
    const entryPath = isAbsolute(command) ? command : resolve(cwd, command)
    return { executable: process.execPath, prefixArgs: [entryPath], entryPath }
  }
  return { executable: command, prefixArgs: [] }
}

function executorContext(options, invocation, cwd) {
  return {
    command: options.browserCodeTool,
    executable: invocation.executable,
    ...(invocation.entryPath === undefined ? {} : { entryPath: invocation.entryPath }),
    cwd,
    runtime: 'playwright-cli',
    ...(options.playwrightCli === undefined ? {} : { playwrightCli: options.playwrightCli }),
    ...(options.playwrightSession === undefined ? {} : { playwrightSession: options.playwrightSession }),
    ...(options.chromeProfilePath === undefined ? {} : { chromeProfilePath: options.chromeProfilePath }),
  }
}

async function validateJavaScriptEntry(invocation, context) {
  if (invocation.entryPath === undefined) return
  let info
  try {
    info = await stat(invocation.entryPath)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new XhscliError('EXECUTOR_NOT_FOUND', 'Configured browser executor entry file was not found', {
        cause: error,
        details: { reason: 'entry_not_found', executor: context },
      })
    }
    throw new XhscliError('EXECUTOR_SPAWN_FAILED', 'Could not inspect the configured browser executor entry file', {
      cause: error,
      retryable: RETRYABLE_SPAWN_CODES.has(error?.code),
      details: { reason: 'entry_inaccessible', osCode: error?.code ?? null, executor: context },
    })
  }
  if (!info.isFile()) {
    throw new XhscliError('EXECUTOR_SPAWN_FAILED', 'Configured browser executor entry path is not a file', {
      details: { reason: 'entry_not_file', executor: context },
    })
  }
  try {
    await access(invocation.entryPath, constants.R_OK)
  } catch (error) {
    throw new XhscliError('EXECUTOR_SPAWN_FAILED', 'Configured browser executor entry file is not readable', {
      cause: error,
      retryable: RETRYABLE_SPAWN_CODES.has(error?.code),
      details: { reason: 'entry_unreadable', osCode: error?.code ?? null, executor: context },
    })
  }
}

export function buildBrowserExecutorArgs(options) {
  if (options.params !== undefined && options.paramsFile !== undefined) {
    throw new XhscliError('INVALID_PARAMS', 'Pass either params or paramsFile, not both', {
      details: { fields: ['params', 'paramsFile'], reason: 'mutually_exclusive' },
    })
  }
  const args = []
  args.push('--runtime', 'playwright-cli')
  if (options.playwrightCli !== undefined) args.push('--playwright-cli', options.playwrightCli)
  if (options.playwrightSession !== undefined) args.push('--playwright-session', options.playwrightSession)
  if (options.chromeProfilePath !== undefined) args.push('--chrome-profile', options.chromeProfilePath)
  args.push('run', options.sourcePath)
  if (options.params !== undefined) args.push('--params', options.params)
  if (options.paramsFile !== undefined) args.push('--params-file', options.paramsFile)
  if (options.timeoutMs !== undefined) args.push('--timeout-ms', String(options.timeoutMs))
  return args
}

function runProcess(executable, args, options) {
  return new Promise(resolvePromise => {
    const detached = process.platform !== 'win32'
    let child
    try {
      child = spawn(executable, args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached,
      })
    } catch (error) {
      resolvePromise({
        spawnError: error,
        exitCode: null,
        signal: null,
        stdout: '',
        stderr: '',
        overflow: false,
        timedOut: false,
      })
      return
    }

    const stdoutChunks = []
    const stderrChunks = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let overflow = false
    let timedOut = false
    let spawnError
    let timeoutTimer
    let killTimer
    let settled = false

    function signalChild(signal) {
      if (child.exitCode !== null || child.signalCode !== null) return
      if (detached && child.pid !== undefined) {
        try {
          process.kill(-child.pid, signal)
          return
        } catch (error) {
          if (error?.code === 'ESRCH') return
        }
      }
      try {
        child.kill(signal)
      } catch {
        // The process can exit between the state check and signal delivery.
      }
    }

    function settle(result) {
      if (settled) return
      settled = true
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
      if (killTimer !== undefined) clearTimeout(killTimer)
      resolvePromise(result)
    }

    if (options.hardTimeoutMs !== undefined) {
      timeoutTimer = setTimeout(() => {
        timedOut = true
        signalChild('SIGTERM')
        killTimer = setTimeout(() => signalChild('SIGKILL'), KILL_ESCALATION_MS)
        killTimer.unref?.()
      }, Math.max(1, options.hardTimeoutMs))
      timeoutTimer.unref?.()
    }

    child.stdout.on('data', chunk => {
      const remaining = MAX_PROCESS_OUTPUT_BYTES - stdoutBytes
      if (remaining <= 0) {
        overflow = true
        signalChild('SIGKILL')
        return
      }
      const accepted = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk
      stdoutChunks.push(accepted)
      stdoutBytes += accepted.byteLength
      if (chunk.byteLength > remaining) {
        overflow = true
        signalChild('SIGKILL')
      }
    })
    child.stderr.on('data', chunk => {
      if (stderrBytes >= MAX_STDERR_BYTES) return
      const remaining = MAX_STDERR_BYTES - stderrBytes
      const accepted = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk
      stderrChunks.push(accepted)
      stderrBytes += accepted.byteLength
    })
    child.on('error', error => {
      spawnError = error
    })
    child.on('close', (exitCode, signal) => {
      settle({
        spawnError,
        exitCode,
        signal,
        stdout: Buffer.concat(stdoutChunks, stdoutBytes).toString('utf8'),
        stderr: Buffer.concat(stderrChunks, stderrBytes).toString('utf8'),
        stdoutBytes,
        stderrBytes,
        overflow,
        timedOut,
      })
    })
  })
}

function protocolError(message, details, cause) {
  return new XhscliError('EXECUTOR_PROTOCOL_ERROR', message, { cause, details })
}

function validateExecutionResult(value, context) {
  if (!isPlainObject(value)) {
    throw protocolError('Executor JSON output must be an object', {
      reason: 'output_not_object',
      receivedType: value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value,
      ...context,
    })
  }
  if (typeof value.ok !== 'boolean' || !Object.hasOwn(value, 'result') || !Array.isArray(value.logs)) {
    throw protocolError('Executor JSON output is missing required fields', {
      reason: 'required_fields_missing',
      required: ['ok', 'result', 'logs'],
      present: {
        ok: typeof value.ok === 'boolean',
        result: Object.hasOwn(value, 'result'),
        logs: Array.isArray(value.logs),
      },
      ...context,
    })
  }
  if (!value.logs.every(entry => typeof entry === 'string')) {
    throw protocolError('Executor JSON logs must be an array of strings', {
      reason: 'invalid_logs',
      ...context,
    })
  }
  if (!value.ok && (
    !isPlainObject(value.error) ||
    typeof value.error.code !== 'string' ||
    typeof value.error.message !== 'string'
  )) {
    throw protocolError('Executor failure JSON must contain an error with string code and message', {
      reason: 'invalid_error_object',
      ...context,
    })
  }
  if (Object.hasOwn(value, 'error') && value.error !== undefined && !isPlainObject(value.error)) {
    throw protocolError('Executor error field must be an object when present', {
      reason: 'invalid_error_object',
      ...context,
    })
  }
  if (Object.hasOwn(value, 'screenshot') && !isPlainObject(value.screenshot)) {
    throw protocolError('Executor screenshot field must be an object when present', {
      reason: 'invalid_screenshot',
      ...context,
    })
  }
  return value
}

function workflowSummary(resolved) {
  return {
    name: resolved.name,
    version: resolved.version,
    sourceSha256: resolved.manifest.sourceSha256,
    path: resolved.path,
  }
}

function gateParams(options) {
  if (Object.hasOwn(options, 'parsedParams')) return options.parsedParams
  if (isPlainObject(options.params)) return options.params
  if (typeof options.params === 'string') {
    try {
      return JSON.parse(options.params)
    } catch {
      return undefined
    }
  }
  return undefined
}

function writeTarget(resolved, params) {
  const site = resolved.site
  if (resolved.name === 'save-note-draft' || resolved.name === 'publish-note') {
    return {
      site,
      surface: 'xiaohongshu_creator_center_image_note',
      url: 'https://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image',
    }
  }
  if (resolved.name === 'reply-to-comment') {
    const postId = isPlainObject(params) && typeof params.postId === 'string' ? params.postId.trim() : null
    const commentId = isPlainObject(params) && typeof params.commentId === 'string' ? params.commentId.trim() : null
    return {
      site,
      surface: 'xiaohongshu_comment_thread',
      postId: postId || null,
      commentId: commentId || null,
      url: postId ? `https://www.xiaohongshu.com/explore/${encodeURIComponent(postId)}` : null,
    }
  }
  if (resolved.name === 'delete-note-draft') {
    const draftId = isPlainObject(params) && typeof params.draftId === 'string' ? params.draftId.trim() : null
    const kind = isPlainObject(params) && typeof params.kind === 'string' ? params.kind.trim() : null
    return {
      site,
      surface: 'xiaohongshu_creator_center_draft_box',
      draftId: draftId || null,
      kind: kind || null,
      url: 'https://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image',
    }
  }
  return { site, surface: 'xiaohongshu_write_action' }
}

function assertWriteApproval(resolved, options) {
  if (resolved.manifest.risk !== 'write') return
  const params = gateParams(options)
  if (isPlainObject(params) && params.dryRun === true) return
  if (options.confirmWrite === true) return

  const safeParams = sanitizeErrorDetails(params === undefined ? {} : params)
  throw new XhscliError(
    'APPROVAL_REQUIRED',
    `Write workflow "${resolved.name}"@${resolved.version} requires --confirm-write for a non-dry-run execution`,
    {
      details: {
        reason: 'write_confirmation_required',
        workflow: {
          site: resolved.site,
          name: resolved.name,
          version: resolved.version,
          risk: resolved.manifest.risk,
          sourceSha256: resolved.manifest.sourceSha256,
        },
        target: writeTarget(resolved, params),
        params: safeParams,
        requiredFlag: '--confirm-write',
        dryRunRequested: false,
      },
    },
  )
}

function executionFailureDetails(resolved, execution, processResult) {
  const bounded = boundedLogs(execution.logs)
  return {
    workflow: workflowSummary(resolved),
    exitCode: processResult.exitCode,
    signal: processResult.signal,
    result: execution.result,
    logs: bounded.logs,
    logsTruncated: bounded.truncated,
    executorError: execution.error,
    ...(execution.screenshot === undefined ? {} : { screenshot: execution.screenshot }),
  }
}

export async function executeWorkflow(options) {
  const resolved = await options.manager.show(options.name, { version: options.version })
  assertWriteApproval(resolved, options)
  const args = buildBrowserExecutorArgs({
    sourcePath: resolved.path,
    params: options.params,
    paramsFile: options.paramsFile,
    timeoutMs: options.timeoutMs,
    playwrightCli: options.playwrightCli,
    playwrightSession: options.playwrightSession,
    chromeProfilePath: options.chromeProfilePath,
  })
  const cwd = resolve(options.cwd ?? process.cwd())
  const invocation = browserInvocation(options.browserCodeTool, cwd)
  const executor = executorContext(options, invocation, cwd)
  await validateJavaScriptEntry(invocation, executor)

  const timeoutGraceMs = options.timeoutGraceMs ?? DEFAULT_TIMEOUT_GRACE_MS
  const hardTimeoutMs = options.hardTimeoutMs ?? (
    options.timeoutMs === undefined ? undefined : options.timeoutMs + timeoutGraceMs
  )
  const processResult = await runProcess(
    invocation.executable,
    [...invocation.prefixArgs, ...args],
    { cwd, env: options.env ?? process.env, hardTimeoutMs },
  )

  if (processResult.spawnError) {
    const missing = processResult.spawnError?.code === 'ENOENT'
    const retryable = RETRYABLE_SPAWN_CODES.has(processResult.spawnError?.code)
    throw new XhscliError(
      missing ? 'EXECUTOR_NOT_FOUND' : 'EXECUTOR_SPAWN_FAILED',
      missing ? 'Configured browser executor was not found' : 'Could not start the browser executor',
      {
        cause: processResult.spawnError,
        retryable,
        details: {
          reason: missing ? 'executable_not_found' : 'spawn_failed',
          osCode: processResult.spawnError?.code ?? null,
          executor,
        },
      },
    )
  }
  if (processResult.overflow) {
    throw protocolError('Executor output exceeded the 32 MiB limit', {
      reason: 'output_too_large',
      maxStdoutBytes: MAX_PROCESS_OUTPUT_BYTES,
      stdoutBytes: processResult.stdoutBytes,
      stderrBytes: processResult.stderrBytes,
      exitCode: processResult.exitCode,
      signal: processResult.signal,
      executor,
    })
  }
  if (processResult.timedOut) {
    throw new XhscliError('EXECUTOR_TIMEOUT', 'Browser executor exceeded the hard timeout', {
      details: {
        reason: 'hard_timeout',
        workflow: workflowSummary(resolved),
        timeoutMs: options.timeoutMs ?? null,
        hardTimeoutMs,
        exitCode: processResult.exitCode,
        signal: processResult.signal,
        stdoutBytes: processResult.stdoutBytes,
        stderrBytes: processResult.stderrBytes,
        stdoutPreview: textPreview(processResult.stdout, 4096),
        stderrPreview: textPreview(processResult.stderr, 4096),
        executor,
      },
    })
  }

  const protocolContext = {
    executor,
    exitCode: processResult.exitCode,
    signal: processResult.signal,
    stdoutBytes: processResult.stdoutBytes,
    stderrBytes: processResult.stderrBytes,
    stdoutPreview: textPreview(processResult.stdout, 2048),
    stderrPreview: textPreview(processResult.stderr, 4096),
  }
  let parsed
  try {
    parsed = JSON.parse(processResult.stdout)
  } catch (error) {
    throw protocolError('Executor did not return valid JSON', {
      reason: processResult.stdout.length === 0 ? 'empty_output' : 'invalid_json',
      parseMessage: truncateText(errorMessage(error), 512),
      ...protocolContext,
    }, error)
  }
  let execution = validateExecutionResult(parsed, protocolContext)

  if (execution.ok && processResult.exitCode !== 0) {
    execution = {
      ok: false,
      result: execution.result,
      logs: execution.logs,
      ...(execution.screenshot === undefined ? {} : { screenshot: execution.screenshot }),
      error: {
        code: 'EXECUTOR_EXIT_MISMATCH',
        message: `browser-code-tool reported success but exited with status ${processResult.exitCode ?? processResult.signal}`,
      },
    }
  }

  if (!execution.ok || processResult.exitCode !== 0) {
    const timeout = execution.error?.code === 'RUN_TIMEOUT'
    const retryable = timeout || execution.error?.retryable === true
    throw new XhscliError(
      timeout ? 'EXECUTOR_TIMEOUT' : 'WORKFLOW_EXECUTION_FAILED',
      timeout ? 'Workflow execution timed out' : 'Workflow execution failed',
      { retryable, details: executionFailureDetails(resolved, execution, processResult) },
    )
  }

  return {
    ok: true,
    workflow: {
      site: resolved.site,
      name: resolved.name,
      version: resolved.version,
      manifest: resolved.manifest,
      path: resolved.path,
    },
    execution,
    exitCode: processResult.exitCode,
  }
}
