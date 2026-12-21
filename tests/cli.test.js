import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

const cliPath = resolve('bin/xhscli.js')
const SUCCESS_KEYS = ['ok', 'command', 'site', 'data', 'warnings']
const ERROR_KEYS = ['ok', 'command', 'site', 'error']
const ERROR_OBJECT_KEYS = ['code', 'message', 'stage', 'retryable', 'hint', 'details']

function runCli(args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: options.cwd ?? process.cwd(),
      env: options.env ?? process.env,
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

function parseJsonResult(result) {
  assert.equal(result.stderr, '')
  return JSON.parse(result.stdout)
}

function parseSuccess(result, command, expectedCode = 0) {
  assert.equal(result.code, expectedCode)
  const envelope = parseJsonResult(result)
  assert.deepEqual(Object.keys(envelope), SUCCESS_KEYS)
  assert.equal(envelope.ok, true)
  assert.equal(envelope.command, command)
  assert.equal(envelope.site, 'xiaohongshu')
  assert.deepEqual(envelope.warnings, [])
  return envelope
}

function parseFailure(result, command, expectedCode, expectedErrorCode) {
  assert.equal(result.code, expectedCode)
  const envelope = parseJsonResult(result)
  assert.deepEqual(Object.keys(envelope), ERROR_KEYS)
  assert.equal(envelope.ok, false)
  assert.equal(envelope.command, command)
  assert.equal(envelope.site, 'xiaohongshu')
  assert.deepEqual(Object.keys(envelope.error), ERROR_OBJECT_KEYS)
  assert.equal(typeof envelope.error.message, 'string')
  assert.equal(typeof envelope.error.stage, 'string')
  assert.equal(typeof envelope.error.retryable, 'boolean')
  assert.equal(typeof envelope.error.hint, 'string')
  assert.equal(typeof envelope.error.details, 'object')
  assert.equal(envelope.error.code, expectedErrorCode)
  return envelope
}

const fakeExecutor = `import { readFile } from 'node:fs/promises'

const args = process.argv.slice(2)
const runIndex = args.indexOf('run')
if (runIndex < 0) {
  process.stdout.write(JSON.stringify({ ok: false, result: null, logs: [], error: { code: 'NO_RUN', message: 'run missing' } }))
  process.exit(1)
}
const sourcePath = args[runIndex + 1]
const paramsIndex = args.indexOf('--params')
const paramsFileIndex = args.indexOf('--params-file')
const params = paramsIndex >= 0
  ? JSON.parse(args[paramsIndex + 1])
  : paramsFileIndex >= 0
    ? JSON.parse(await readFile(args[paramsFileIndex + 1], 'utf8'))
    : null
const source = await readFile(sourcePath, 'utf8')

if (params?.mode === 'fail') {
  process.stdout.write(JSON.stringify({
    ok: false,
    result: null,
    logs: ['about to fail'],
    screenshot: { mimeType: 'image/png', data: 'ZmFrZS1wbmc=', bytes: 9 },
    error: {
      code: 'FAKE_FAILURE',
      message: 'intentional failure with Bearer secret-token-value',
      password: 'super-secret',
      details: { cookie: 'session=secret-cookie' }
    }
  }))
  process.exit(1)
}
if (params?.mode === 'timeout') {
  process.stdout.write(JSON.stringify({
    ok: false,
    result: null,
    logs: ['waiting until timeout'],
    error: { code: 'RUN_TIMEOUT', message: 'intentional timeout' }
  }))
  process.exit(1)
}
if (params?.mode === 'exit-mismatch') {
  process.stdout.write(JSON.stringify({ ok: true, result: { mismatch: true }, logs: ['reported success'] }))
  process.exit(1)
}

process.stdout.write(JSON.stringify({
  ok: true,
  result: { argv: args, source, params },
  logs: ['fake executed', 'argc=' + args.length]
}))
`

test('CLI returns one success envelope for save, list, versions, show, and run', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhscli-cli-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  const storeRoot = join(directory, 'store')
  const sourcePath = join(directory, 'workflow.mjs')
  const secondSourcePath = join(directory, 'workflow-v2.mjs')
  const schemaPath = join(directory, 'params.schema.json')
  const paramsPath = join(directory, 'params.json')
  const executorPath = join(directory, 'fake-browser-code-tool.mjs')
  const firstSource = `export default async function run({ params }) {\n  return { keyword: params?.keyword ?? 'popular' }\n}\n`
  const secondSource = `export default async function run({ params }) {\n  return { version: 2, keyword: params?.keyword ?? 'popular' }\n}\n`
  const schema = {
    type: 'object',
    properties: { keyword: { type: 'string' } },
  }
  const paramsFileValue = { mode: 'from-file', keyword: 'weekend' }

  await writeFile(sourcePath, firstSource)
  await writeFile(secondSourcePath, secondSource)
  await writeFile(schemaPath, `${JSON.stringify(schema, null, 2)}\n`)
  await writeFile(paramsPath, `${JSON.stringify(paramsFileValue, null, 2)}\n`)
  await writeFile(executorPath, fakeExecutor)

  const savedFirstResult = await runCli([
    'save', 'search-workflow',
    '--store-root', storeRoot,
    '--file', sourcePath,
    '--description', 'First fake workflow',
    '--risk', 'read',
    '--tag', 'search',
    '--tag', 'comments',
    '--params-schema', schemaPath,
  ])
  const savedFirstEnvelope = parseSuccess(savedFirstResult, 'save')
  const savedFirst = savedFirstEnvelope.data
  assert.equal(savedFirst.name, 'search-workflow')
  assert.equal(savedFirst.version, 1)
  assert.equal(savedFirst.manifest.description, 'First fake workflow')
  assert.equal(savedFirst.manifest.risk, 'read')
  assert.deepEqual(savedFirst.manifest.tags, ['search', 'comments'])
  assert.deepEqual(savedFirst.manifest.paramsSchema, schema)

  const savedSecondResult = await runCli([
    'save', 'search-workflow',
    '--store-root', storeRoot,
    '--file', secondSourcePath,
    '--description', 'Second fake workflow',
    '--risk', 'write',
    '--tag', 'comments',
  ])
  const savedSecond = parseSuccess(savedSecondResult, 'save').data
  assert.equal(savedSecond.version, 2)
  assert.equal(savedSecond.manifest.risk, 'write')

  const listResult = await runCli(['list', '--store-root', storeRoot])
  assert.equal(listResult.code, 0, listResult.stderr)
  const listed = parseSuccess(listResult, 'list').data
  assert.equal(listed.storeRoot, resolve(storeRoot))
  assert.equal(listed.workflows.length, 1)
  assert.equal(listed.workflows[0].name, 'search-workflow')
  assert.equal(listed.workflows[0].version, 2)

  const versionsResult = await runCli(['versions', 'search-workflow', '--store-root', storeRoot])
  assert.equal(versionsResult.code, 0, versionsResult.stderr)
  const versions = parseSuccess(versionsResult, 'versions').data
  assert.equal(versions.name, 'search-workflow')
  assert.deepEqual(versions.versions.map(manifest => manifest.version), [1, 2])

  const showResult = await runCli([
    'show', 'search-workflow',
    '--store-root', storeRoot,
    '--version', '1',
  ])
  assert.equal(showResult.code, 0, showResult.stderr)
  const shown = parseSuccess(showResult, 'show').data
  assert.equal(shown.version, 1)
  assert.equal(shown.source, firstSource)
  assert.equal(shown.path, savedFirst.path)

  const expectedPlaywrightCli = '/opt/custom/playwright-cli'
  const expectedSession = 'xhs-test'
  const expectedProfilePath = '/tmp/xhs-chrome-profile'
  const rawParams = '{"mode":"probe","n":1}'
  const runResult = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--playwright-cli', expectedPlaywrightCli,
    '--playwright-session', expectedSession,
    '--chrome-profile', expectedProfilePath,
    '--version', '1',
    '--params', rawParams,
    '--timeout-ms', '2500',
  ])
  assert.equal(runResult.code, 0, runResult.stderr)
  const executed = parseSuccess(runResult, 'run').data
  assert.equal(executed.name, 'search-workflow')
  assert.equal(executed.version, 1)
  assert.equal(executed.sourceSha256, savedFirst.manifest.sourceSha256)
  assert.deepEqual(executed.logs, ['fake executed', 'argc=14'])
  assert.equal(executed.result.source, firstSource)
  assert.deepEqual(executed.result.params, { mode: 'probe', n: 1 })
  assert.deepEqual(executed.result.argv, [
    '--runtime', 'playwright-cli',
    '--playwright-cli', expectedPlaywrightCli,
    '--playwright-session', expectedSession,
    '--chrome-profile', expectedProfilePath,
    'run', savedFirst.path,
    '--params', rawParams,
    '--timeout-ms', '2500',
  ])

  const paramsFileResult = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params-file', paramsPath,
    '--confirm-write',
  ])
  assert.equal(paramsFileResult.code, 0, paramsFileResult.stderr)
  const paramsFileExecuted = parseSuccess(paramsFileResult, 'run').data
  assert.equal(paramsFileExecuted.version, 2)
  assert.deepEqual(paramsFileExecuted.result.params, paramsFileValue)
  assert.deepEqual(paramsFileExecuted.result.argv.slice(-2), ['--params-file', paramsPath])

  const invalidParams = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{bad-json}',
  ])
  const invalidParamsJson = parseFailure(invalidParams, 'run', 2, 'INVALID_PARAMS')
  assert.equal(invalidParamsJson.error.details.option, '--params')
  assert.equal(invalidParamsJson.error.details.reason, 'invalid_json')

  const obsoleteJsonFlag = await runCli(['list', '--store-root', storeRoot, '--json'])
  const obsoleteFlagJson = parseFailure(obsoleteJsonFlag, 'list', 2, 'USAGE_ERROR')
  assert.match(obsoleteFlagJson.error.details.parseMessage, /--json/)

  assert.equal(await readFile(savedFirst.path, 'utf8'), firstSource)
})

test('CLI preserves executor failures as redacted bounded error context', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhscli-cli-executor-errors-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  const storeRoot = join(directory, 'store')
  const sourcePath = join(directory, 'workflow.mjs')
  const executorPath = join(directory, 'fake-browser-code-tool.mjs')
  const source = `export default async function run() {\n  return 'ok'\n}\n`
  await writeFile(sourcePath, source)
  await writeFile(executorPath, fakeExecutor)
  await runCli(['save', 'failure-workflow', '--store-root', storeRoot, '--file', sourcePath])

  const failureResult = await runCli([
    'run', 'failure-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"mode":"fail"}',
  ])
  const failure = parseFailure(failureResult, 'run', 7, 'WORKFLOW_EXECUTION_FAILED')
  assert.equal(failure.error.retryable, false)
  assert.equal(failure.error.details.result, null)
  assert.deepEqual(failure.error.details.logs, ['about to fail'])
  assert.equal(failure.error.details.logsTruncated, false)
  assert.deepEqual(failure.error.details.screenshot, {
    mimeType: 'image/png',
    data: 'ZmFrZS1wbmc=',
    bytes: 9,
  })
  assert.equal(failure.error.details.executorError.code, 'FAKE_FAILURE')
  assert.equal(failure.error.details.executorError.password, '[REDACTED]')
  assert.equal(failure.error.details.executorError.details.cookie, '[REDACTED]')
  assert.match(failure.error.details.executorError.message, /Bearer \[REDACTED\]/)
  assert.doesNotMatch(failureResult.stdout, /secret-token-value|super-secret|secret-cookie/)

  const mismatchResult = await runCli([
    'run', 'failure-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"mode":"exit-mismatch"}',
  ])
  const mismatch = parseFailure(mismatchResult, 'run', 7, 'WORKFLOW_EXECUTION_FAILED')
  assert.deepEqual(mismatch.error.details.result, { mismatch: true })
  assert.equal(mismatch.error.details.executorError.code, 'EXECUTOR_EXIT_MISMATCH')

  const timeoutResult = await runCli([
    'run', 'failure-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"mode":"timeout"}',
  ])
  const timeout = parseFailure(timeoutResult, 'run', 6, 'EXECUTOR_TIMEOUT')
  assert.equal(timeout.error.retryable, true)
  assert.equal(timeout.error.details.executorError.code, 'RUN_TIMEOUT')
  assert.deepEqual(timeout.error.details.logs, ['waiting until timeout'])
  assert.equal(timeout.error.details.workflow.name, 'failure-workflow')
})

test('CLI replace updates only the requested version while save remains append-only', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhscli-cli-replace-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  const storeRoot = join(directory, 'store')
  const firstPath = join(directory, 'first.mjs')
  const secondPath = join(directory, 'second.mjs')
  const replacementPath = join(directory, 'replacement.mjs')
  const thirdPath = join(directory, 'third.mjs')
  const schemaPath = join(directory, 'replace.schema.json')
  const firstSource = `export default async function run() {\n  return 'first'\n}\n`
  const secondSource = `export default async function run() {\n  return 'second'\n}\n`
  const replacementSource = `export default async function run() {\n  return 'replacement'\n}\n`
  const thirdSource = `export default async function run() {\n  return 'third'\n}\n`
  const replacementSchema = {
    type: 'object',
    properties: { keyword: { type: 'string' }, commentLimit: { type: 'integer' } },
  }
  await writeFile(firstPath, firstSource)
  await writeFile(secondPath, secondSource)
  await writeFile(replacementPath, replacementSource)
  await writeFile(thirdPath, thirdSource)
  await writeFile(schemaPath, `${JSON.stringify(replacementSchema, null, 2)}\n`)

  const savedOne = parseSuccess(await runCli([
    'save', 'iterated-cli', '--store-root', storeRoot, '--file', firstPath,
  ]), 'save').data
  const savedTwo = parseSuccess(await runCli([
    'save', 'iterated-cli', '--store-root', storeRoot, '--file', secondPath,
  ]), 'save').data
  assert.equal(savedOne.version, 1)
  assert.equal(savedTwo.version, 2)

  const replaceResult = await runCli([
    'replace', 'iterated-cli',
    '--store-root', storeRoot,
    '--version', '1',
    '--file', replacementPath,
    '--description', 'Explicit development replacement',
    '--risk', 'write',
    '--tag', 'iterated',
    '--tag', 'iterated',
    '--params-schema', schemaPath,
  ])
  assert.equal(replaceResult.code, 0, replaceResult.stderr)
  const replaced = parseSuccess(replaceResult, 'replace').data
  assert.equal(replaced.version, 1)
  assert.equal(replaced.manifest.description, 'Explicit development replacement')
  assert.equal(replaced.manifest.risk, 'write')
  assert.deepEqual(replaced.manifest.tags, ['iterated'])
  assert.deepEqual(replaced.manifest.paramsSchema, replacementSchema)
  assert.equal(replaced.manifest.sourceBytes, Buffer.byteLength(replacementSource))

  const preservedResult = await runCli([
    'replace', 'iterated-cli',
    '--store-root', storeRoot,
    '--version', '1',
    '--file', firstPath,
  ])
  const preserved = parseSuccess(preservedResult, 'replace').data
  assert.equal(preserved.manifest.description, 'Explicit development replacement')
  assert.equal(preserved.manifest.risk, 'write')
  assert.deepEqual(preserved.manifest.tags, ['iterated'])
  assert.deepEqual(preserved.manifest.paramsSchema, replacementSchema)

  const shownFirst = parseSuccess(await runCli([
    'show', 'iterated-cli', '--store-root', storeRoot, '--version', '1',
  ]), 'show').data
  const shownSecond = parseSuccess(await runCli([
    'show', 'iterated-cli', '--store-root', storeRoot, '--version', '2',
  ]), 'show').data
  assert.equal(shownFirst.source, firstSource)
  assert.equal(shownFirst.manifest.sourceSha256, preserved.manifest.sourceSha256)
  assert.equal(shownSecond.source, secondSource)
  assert.equal(shownSecond.manifest.createdAt, savedTwo.manifest.createdAt)

  const versionsAfterReplace = parseSuccess(await runCli([
    'versions', 'iterated-cli', '--store-root', storeRoot,
  ]), 'versions').data
  assert.deepEqual(versionsAfterReplace.versions.map(manifest => manifest.version), [1, 2])

  const savedThree = parseSuccess(await runCli([
    'save', 'iterated-cli', '--store-root', storeRoot, '--file', thirdPath,
  ]), 'save').data
  assert.equal(savedThree.version, 3)
  const versionsAfterSave = parseSuccess(await runCli([
    'versions', 'iterated-cli', '--store-root', storeRoot,
  ]), 'versions').data
  assert.deepEqual(versionsAfterSave.versions.map(manifest => manifest.version), [1, 2, 3])

  const missingVersionResult = await runCli([
    'replace', 'iterated-cli',
    '--store-root', storeRoot,
    '--version', '9',
    '--file', replacementPath,
  ])
  const missingVersion = parseFailure(missingVersionResult, 'replace', 3, 'VERSION_NOT_FOUND')
  assert.equal(missingVersion.error.details.requestedVersion, 9)
  assert.deepEqual(missingVersion.error.details.availableVersions, [1, 2, 3])

  const missingVersionOptionResult = await runCli([
    'replace', 'iterated-cli',
    '--store-root', storeRoot,
    '--file', replacementPath,
  ])
  const missingVersionOption = parseFailure(
    missingVersionOptionResult,
    'replace',
    2,
    'INVALID_PARAMS',
  )
  assert.equal(missingVersionOption.error.details.field, '--version')
  assert.equal(missingVersionOption.error.details.reason, 'required')
})
