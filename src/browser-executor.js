import { spawn } from 'node:child_process'
import { isAbsolute, resolve } from 'node:path'
import { XhscliError, errorMessage } from './errors.js'
import { isPlainObject } from './utils.js'

const MAX_PROCESS_OUTPUT_BYTES = 32 * 1024 * 1024
const JS_ENTRY_PATTERN = /\.(?:cjs|mjs|js)$/i

function browserInvocation(command, cwd) {
  if (JS_ENTRY_PATTERN.test(command)) {
    const entryPath = isAbsolute(command) ? command : resolve(cwd, command)
    return { executable: process.execPath, prefixArgs: [entryPath] }
  }
  return { executable: command, prefixArgs: [] }
}

export function buildBrowserExecutorArgs(options) {
  if (options.params !== undefined && options.paramsFile !== undefined) {
    throw new XhscliError('INVALID_ARGUMENT', 'Pass either params or paramsFile, not both')
  }
  const args = []
  if (options.egoBrowserPath !== undefined) args.push('--ego-browser', options.egoBrowserPath)
  if (options.profileId !== undefined) args.push('--profile-id', options.profileId)
  args.push('run', options.sourcePath)
  if (options.params !== undefined) args.push('--params', options.params)
  if (options.paramsFile !== undefined) args.push('--params-file', options.paramsFile)
  if (options.timeoutMs !== undefined) args.push('--timeout-ms', String(options.timeoutMs))
  return args
}

function runProcess(executable, args, options) {
  return new Promise(resolvePromise => {
    let child
    try {
      child = spawn(executable, args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      resolvePromise({ spawnError: error, exitCode: null, signal: null, stdout: '', stderr: '', overflow: false })
      return
    }

    const stdoutChunks = []
    const stderrChunks = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let overflow = false
    let spawnError

    child.stdout.on('data', chunk => {
      const remaining = MAX_PROCESS_OUTPUT_BYTES - stdoutBytes
      if (remaining <= 0) {
        overflow = true
        child.kill('SIGKILL')
        return
      }
      const accepted = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk
      stdoutChunks.push(accepted)
      stdoutBytes += accepted.byteLength
      if (chunk.byteLength > remaining) {
        overflow = true
        child.kill('SIGKILL')
      }
    })
    child.stderr.on('data', chunk => {
      if (stderrBytes >= 64 * 1024) return
      const remaining = 64 * 1024 - stderrBytes
      const accepted = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk
      stderrChunks.push(accepted)
      stderrBytes += accepted.byteLength
    })
    child.on('error', error => {
      spawnError = error
    })
    child.on('close', (exitCode, signal) => {
      resolvePromise({
        spawnError,
        exitCode,
        signal,
        stdout: Buffer.concat(stdoutChunks, stdoutBytes).toString('utf8'),
        stderr: Buffer.concat(stderrChunks, stderrBytes).toString('utf8'),
        overflow,
      })
    })
  })
}

function validateExecutionResult(value) {
  if (!isPlainObject(value)) {
    throw new XhscliError('EXECUTOR_OUTPUT_INVALID', 'browser-code-tool output must be a JSON object')
  }
  if (typeof value.ok !== 'boolean' || !Object.hasOwn(value, 'result') || !Array.isArray(value.logs)) {
    throw new XhscliError('EXECUTOR_OUTPUT_INVALID', 'browser-code-tool output must contain ok, result, and logs')
  }
  if (!value.logs.every(entry => typeof entry === 'string')) {
    throw new XhscliError('EXECUTOR_OUTPUT_INVALID', 'browser-code-tool logs must be strings')
  }
  if (!value.ok && !isPlainObject(value.error)) {
    throw new XhscliError('EXECUTOR_OUTPUT_INVALID', 'failed browser-code-tool output must contain an error object')
  }
  return value
}

export async function executeWorkflow(options) {
  const resolved = await options.manager.show(options.name, { version: options.version })
  const args = buildBrowserExecutorArgs({
    sourcePath: resolved.path,
    params: options.params,
    paramsFile: options.paramsFile,
    timeoutMs: options.timeoutMs,
    egoBrowserPath: options.egoBrowserPath,
    profileId: options.profileId,
  })
  const cwd = resolve(options.cwd ?? process.cwd())
  const invocation = browserInvocation(options.browserCodeTool, cwd)
  const processResult = await runProcess(
    invocation.executable,
    [...invocation.prefixArgs, ...args],
    { cwd, env: options.env ?? process.env },
  )

  if (processResult.spawnError) {
    const missing = processResult.spawnError?.code === 'ENOENT'
    throw new XhscliError(
      missing ? 'BROWSER_CODE_TOOL_NOT_FOUND' : 'BROWSER_CODE_TOOL_SPAWN_FAILED',
      missing
        ? `Could not find browser-code-tool executable: ${options.browserCodeTool}`
        : `Could not launch browser-code-tool: ${errorMessage(processResult.spawnError)}`,
      { cause: processResult.spawnError },
    )
  }
  if (processResult.overflow) {
    throw new XhscliError('EXECUTOR_OUTPUT_TOO_LARGE', 'browser-code-tool output exceeded the 32 MiB limit')
  }

  let parsed
  try {
    parsed = JSON.parse(processResult.stdout)
  } catch (error) {
    throw new XhscliError(
      'EXECUTOR_OUTPUT_INVALID',
      `browser-code-tool did not return valid JSON (exit ${processResult.exitCode ?? 'signal'}): ${errorMessage(error)}`,
      { cause: error },
    )
  }
  let execution = validateExecutionResult(parsed)

  if (execution.ok && processResult.exitCode !== 0) {
    execution = {
      ok: false,
      result: execution.result,
      logs: execution.logs,
      error: {
        code: 'EXECUTOR_EXIT_MISMATCH',
        message: `browser-code-tool reported success but exited with status ${processResult.exitCode ?? processResult.signal}`,
      },
    }
  }

  return {
    ok: execution.ok && processResult.exitCode === 0,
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
