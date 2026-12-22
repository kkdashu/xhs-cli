import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { executeWorkflow } from '../src/browser-executor.js'
import {
  ERROR_DEFINITIONS,
  EXIT_CODES,
  REQUIRED_ERROR_CODES,
  XhsError,
  boundedLogs,
  exitCodeForError,
  serializeError,
} from '../src/errors.js'
import { WorkflowManager } from '../src/manager.js'

const cliPath = resolve('bin/xhs.js')
const ERROR_OBJECT_KEYS = ['code', 'message', 'stage', 'retryable', 'hint', 'details']

function runCli(args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => resolvePromise({ code, stdout, stderr }))
  })
}

function parseFailure(result, expectedCode, errorCode, command, site = 'xiaohongshu') {
  assert.equal(result.code, expectedCode)
  assert.equal(result.stderr, '')
  const envelope = JSON.parse(result.stdout)
  assert.deepEqual(Object.keys(envelope), ['ok', 'command', 'site', 'error'])
  assert.equal(envelope.ok, false)
  assert.equal(envelope.command, command)
  assert.equal(envelope.site, site)
  assert.deepEqual(Object.keys(envelope.error), ERROR_OBJECT_KEYS)
  assert.equal(envelope.error.code, errorCode)
  assert.equal(typeof envelope.error.message, 'string')
  assert.equal(typeof envelope.error.stage, 'string')
  assert.equal(typeof envelope.error.retryable, 'boolean')
  assert.equal(typeof envelope.error.hint, 'string')
  assert.equal(typeof envelope.error.details, 'object')
  return envelope
}

test('required error codes have stable metadata, serialization, redaction, and exit codes', () => {
  assert.equal(new Set(REQUIRED_ERROR_CODES).size, REQUIRED_ERROR_CODES.length)
  for (const code of REQUIRED_ERROR_CODES) {
    const definition = ERROR_DEFINITIONS[code]
    assert.ok(definition, `missing definition for ${code}`)
    assert.equal(typeof definition.stage, 'string')
    assert.equal(typeof definition.retryable, 'boolean')
    assert.equal(typeof definition.hint, 'string')
    assert.ok(definition.hint.length > 0)
    assert.equal(Number.isInteger(EXIT_CODES[code]), true)
    assert.ok(EXIT_CODES[code] > 0)
  }

  assert.equal(EXIT_CODES.USAGE_ERROR, 2)
  assert.equal(EXIT_CODES.WORKFLOW_NOT_FOUND, 3)
  assert.equal(EXIT_CODES.MANIFEST_INVALID, 4)
  assert.equal(EXIT_CODES.BUNDLED_WORKFLOW_CONFLICT, 4)
  assert.equal(EXIT_CODES.STORE_IO_ERROR, 5)
  assert.equal(EXIT_CODES.EXECUTOR_NOT_FOUND, 6)
  assert.equal(EXIT_CODES.WORKFLOW_EXECUTION_FAILED, 7)
  assert.equal(EXIT_CODES.APPROVAL_REQUIRED, 8)
  assert.equal(ERROR_DEFINITIONS.LOCK_TIMEOUT.retryable, true)
  assert.equal(ERROR_DEFINITIONS.EXECUTOR_TIMEOUT.retryable, true)
  assert.equal(ERROR_DEFINITIONS.MANIFEST_INVALID.retryable, false)
  assert.equal(ERROR_DEFINITIONS.SOURCE_HASH_MISMATCH.retryable, false)
  assert.equal(ERROR_DEFINITIONS.BUNDLED_WORKFLOW_CONFLICT.retryable, false)
  assert.equal(ERROR_DEFINITIONS.APPROVAL_REQUIRED.retryable, false)

  const error = new XhsError('MANIFEST_INVALID', 'failed with Bearer abc.def.ghi', {
    details: {
      password: 'top-secret',
      logs: ['authorization=secret-value'],
      workflow: { name: 'kept' },
    },
  })
  const serialized = serializeError(error)
  assert.deepEqual(Object.keys(serialized), ERROR_OBJECT_KEYS)
  assert.equal(serialized.retryable, false)
  assert.equal(serialized.message, 'failed with Bearer [REDACTED]')
  assert.equal(serialized.details.password, '[REDACTED]')
  assert.equal(serialized.details.logs[0], 'authorization=[REDACTED]')
  assert.equal(serialized.details.workflow.name, 'kept')
  assert.equal('stack' in serialized, false)
  assert.equal(exitCodeForError(error), 4)

  const screenshotData = 'A'.repeat(40 * 1024)
  const screenshotError = serializeError(new XhsError('WORKFLOW_EXECUTION_FAILED', 'failed', {
    details: { screenshot: { mimeType: 'image/png', data: screenshotData, bytes: 30 * 1024 } },
  }))
  assert.equal(screenshotError.details.screenshot.data, screenshotData)

  const bounded = boundedLogs(Array.from({ length: 300 }, () => 'x'.repeat(1000)))
  assert.equal(bounded.truncated, true)
  assert.ok(bounded.logs.length <= 100)
  const totalBytes = bounded.logs.reduce((sum, entry) => sum + Buffer.byteLength(entry), 0)
  assert.ok(totalBytes <= 32 * 1024)
})

test('CLI reports usage, validation, and not-found errors with actionable context', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-input-errors-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const storeRoot = join(directory, 'store')
  const sourcePath = join(directory, 'workflow.mjs')
  await writeFile(sourcePath, `export default async function run() {\n  return 'ok'\n}\n`)

  const saved = await runCli([
    'save', 'contract-workflow', '--store-root', storeRoot, '--file', sourcePath,
  ])
  assert.equal(saved.code, 0, saved.stderr)
  assert.equal(JSON.parse(saved.stdout).ok, true)

  parseFailure(
    await runCli([]),
    2,
    'USAGE_ERROR',
    'xhs',
  )
  parseFailure(
    await runCli(['not-a-command']),
    2,
    'USAGE_ERROR',
    'not-a-command',
  )

  const invalidName = parseFailure(
    await runCli(['show', 'Bad_Name', '--store-root', storeRoot]),
    2,
    'INVALID_WORKFLOW_NAME',
    'show',
  )
  assert.equal(invalidName.error.details.field, 'workflow name')
  assert.equal(typeof invalidName.error.details.pattern, 'string')

  const invalidParams = parseFailure(
    await runCli([
      'run', 'contract-workflow',
      '--store-root', storeRoot,
      '--params', '{"keyword":',
    ]),
    2,
    'INVALID_PARAMS',
    'run',
  )
  assert.equal(invalidParams.error.details.option, '--params')
  assert.equal(invalidParams.error.details.reason, 'invalid_json')

  const missingParamsFile = parseFailure(
    await runCli([
      'run', 'contract-workflow',
      '--store-root', storeRoot,
      '--params-file', join(directory, 'missing-params.json'),
    ]),
    2,
    'INVALID_PARAMS',
    'run',
  )
  assert.equal(missingParamsFile.error.details.option, '--params-file')
  assert.equal(missingParamsFile.error.details.reason, 'input_unreadable')

  const missingWorkflow = parseFailure(
    await runCli(['show', 'missing-workflow', '--store-root', storeRoot]),
    3,
    'WORKFLOW_NOT_FOUND',
    'show',
  )
  assert.equal(missingWorkflow.error.details.requestedName, 'missing-workflow')
  assert.deepEqual(missingWorkflow.error.details.availableWorkflows, ['contract-workflow'])
  assert.match(missingWorkflow.error.hint, /xhs list/)

  const missingVersion = parseFailure(
    await runCli([
      'show', 'contract-workflow',
      '--store-root', storeRoot,
      '--version', '9',
    ]),
    3,
    'VERSION_NOT_FOUND',
    'show',
  )
  assert.equal(missingVersion.error.details.requestedVersion, 9)
  assert.deepEqual(missingVersion.error.details.availableVersions, [1])
  assert.match(missingVersion.error.hint, /xhs versions/)
})

test('CLI reports source, manifest, hash, and store I/O failures without stack traces', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-integrity-errors-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const storeRoot = join(directory, 'store')
  const invalidSourcePath = join(directory, 'invalid.mjs')
  const validSourcePath = join(directory, 'valid.mjs')
  await writeFile(invalidSourcePath, 'export default function run( {\n')
  await writeFile(validSourcePath, `export default async function run() {\n  return 'valid'\n}\n`)

  const invalidSource = parseFailure(
    await runCli([
      'save', 'invalid-source',
      '--store-root', storeRoot,
      '--file', invalidSourcePath,
    ]),
    4,
    'INVALID_WORKFLOW_SOURCE',
    'save',
  )
  assert.equal(invalidSource.error.details.reason, 'syntax_error')
  assert.equal(invalidSource.error.details.line, 2)
  assert.match(invalidSource.error.details.diagnostic, /workflow\.mjs:2/)

  const saved = await runCli([
    'save', 'integrity-workflow',
    '--store-root', storeRoot,
    '--file', validSourcePath,
  ])
  assert.equal(saved.code, 0, saved.stderr)
  const savedData = JSON.parse(saved.stdout).data
  const originalSource = await readFile(savedData.path, 'utf8')
  await writeFile(savedData.path, `${originalSource}\n// tampered`)

  const mismatch = parseFailure(
    await runCli(['show', 'integrity-workflow', '--store-root', storeRoot]),
    4,
    'SOURCE_HASH_MISMATCH',
    'show',
  )
  assert.equal(mismatch.error.retryable, false)
  assert.match(mismatch.error.hint, /Do not execute/)
  assert.equal(mismatch.error.details.expectedSha256, savedData.manifest.sourceSha256)
  assert.notEqual(mismatch.error.details.actualSha256, savedData.manifest.sourceSha256)

  await writeFile(savedData.path, originalSource)
  await writeFile(savedData.manifestPath, '{bad-json')
  const badManifest = parseFailure(
    await runCli(['show', 'integrity-workflow', '--store-root', storeRoot]),
    4,
    'MANIFEST_INVALID',
    'show',
  )
  assert.equal(badManifest.error.retryable, false)
  assert.match(badManifest.error.hint, /Do not execute/)
  assert.equal(badManifest.error.details.artifact, 'manifest.json')

  const ioStore = join(directory, 'io-store')
  const ioWorkflows = join(ioStore, 'sites', 'xiaohongshu', 'workflows')
  await mkdir(join(ioStore, 'sites', 'xiaohongshu'), { recursive: true })
  await writeFile(ioWorkflows, 'not a directory')
  const ioError = parseFailure(
    await runCli(['list', '--store-root', ioStore]),
    5,
    'STORE_IO_ERROR',
    'list',
  )
  assert.equal(ioError.error.details.operation, 'list_workflows')
  assert.equal(ioError.error.details.path, ioWorkflows)
  assert.equal(ioError.error.details.osCode, 'ENOTDIR')
})

test('lock contention returns the retryable LOCK_TIMEOUT contract', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-lock-timeout-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const manager = new WorkflowManager({
    storeRoot: directory,
    site: 'xiaohongshu',
    lockTimeoutMs: 25,
    lockStaleMs: 60_000,
  })
  const lockPath = join(manager.locksDirectory, 'locked-workflow.lock')
  await mkdir(lockPath, { recursive: true })

  await assert.rejects(
    () => manager.save('locked-workflow', {
      source: `export default async function run() {\n  return 'blocked'\n}\n`,
    }),
    error => {
      assert.equal(error.code, 'LOCK_TIMEOUT')
      assert.equal(error.stage, 'acquire_store_lock')
      assert.equal(error.retryable, true)
      assert.equal(error.details.timeoutMs, 25)
      assert.equal(error.details.lockPath, lockPath)
      assert.equal(exitCodeForError(error), 5)
      return true
    },
  )
})

test('executor missing, spawn, timeout, and protocol failures are structured', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-executor-errors-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const storeRoot = join(directory, 'store')
  const sourcePath = join(directory, 'workflow.mjs')
  await writeFile(sourcePath, `export default async function run() {\n  return 'ok'\n}\n`)
  const saved = await runCli([
    'save', 'executor-workflow', '--store-root', storeRoot, '--file', sourcePath,
  ])
  assert.equal(saved.code, 0, saved.stderr)

  const missingExecutorPath = join(directory, 'missing-executor.mjs')
  const missingResult = await runCli([
    'run', 'executor-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', missingExecutorPath,
    '--params', '{"password":"super-secret"}',
  ])
  const missing = parseFailure(missingResult, 6, 'EXECUTOR_NOT_FOUND', 'run')
  assert.equal(missing.error.details.executor.entryPath, missingExecutorPath)
  assert.doesNotMatch(missingResult.stdout, /super-secret/)

  const directoryExecutor = join(directory, 'executor-directory')
  await mkdir(directoryExecutor)
  const spawnError = parseFailure(
    await runCli([
      'run', 'executor-workflow',
      '--store-root', storeRoot,
      '--browser-code-tool', directoryExecutor,
    ]),
    6,
    'EXECUTOR_SPAWN_FAILED',
    'run',
  )
  assert.equal(spawnError.error.details.executor.executable, directoryExecutor)

  const timeoutPath = join(directory, 'timeout-executor.mjs')
  await writeFile(timeoutPath, `process.stdout.write(JSON.stringify({
    ok: false,
    result: null,
    logs: ['waiting until timeout'],
    error: { code: 'RUN_TIMEOUT', message: 'timed out' }
  }))\nprocess.exit(1)\n`)
  const timeout = parseFailure(
    await runCli([
      'run', 'executor-workflow',
      '--store-root', storeRoot,
      '--browser-code-tool', timeoutPath,
    ]),
    6,
    'EXECUTOR_TIMEOUT',
    'run',
  )
  assert.equal(timeout.error.retryable, true)
  assert.deepEqual(timeout.error.details.logs, ['waiting until timeout'])

  const protocolPath = join(directory, 'protocol-executor.mjs')
  await writeFile(protocolPath, `process.stdout.write('not-json-' + 'x'.repeat(10000))\n`)
  const protocol = parseFailure(
    await runCli([
      'run', 'executor-workflow',
      '--store-root', storeRoot,
      '--browser-code-tool', protocolPath,
    ]),
    6,
    'EXECUTOR_PROTOCOL_ERROR',
    'run',
  )
  assert.equal(protocol.error.details.reason, 'invalid_json')
  assert.ok(protocol.error.details.stdoutPreview.length < 4200)
  assert.match(protocol.error.details.stdoutPreview, /truncated/)

  const shapePath = join(directory, 'shape-executor.mjs')
  await writeFile(shapePath, `process.stdout.write(JSON.stringify({ ok: true, result: null }))\n`)
  const shape = parseFailure(
    await runCli([
      'run', 'executor-workflow',
      '--store-root', storeRoot,
      '--browser-code-tool', shapePath,
    ]),
    6,
    'EXECUTOR_PROTOCOL_ERROR',
    'run',
  )
  assert.equal(shape.error.details.reason, 'required_fields_missing')

  const hangingPath = join(directory, 'hanging-executor.mjs')
  await writeFile(hangingPath, `setInterval(() => {}, 1000)\n`)
  const manager = new WorkflowManager({ storeRoot, site: 'xiaohongshu' })
  await assert.rejects(
    () => executeWorkflow({
      manager,
      name: 'executor-workflow',
      browserCodeTool: hangingPath,
      timeoutMs: 100,
      timeoutGraceMs: 20,
      cwd: directory,
    }),
    error => {
      assert.equal(error.code, 'EXECUTOR_TIMEOUT')
      assert.equal(error.retryable, true)
      assert.equal(error.details.reason, 'hard_timeout')
      assert.equal(error.details.hardTimeoutMs, 120)
      return true
    },
  )
})
