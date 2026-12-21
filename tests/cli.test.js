import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

const cliPath = resolve('bin/xhscli.js')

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
    error: { code: 'FAKE_FAILURE', message: 'intentional failure' }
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

test('CLI covers save, list, versions, show, run, params, and executor failures', async t => {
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
    '--json',
  ])
  assert.equal(savedFirstResult.code, 0, savedFirstResult.stderr)
  const savedFirst = parseJsonResult(savedFirstResult)
  assert.equal(savedFirst.ok, true)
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
    '--json',
  ])
  assert.equal(savedSecondResult.code, 0, savedSecondResult.stderr)
  const savedSecond = parseJsonResult(savedSecondResult)
  assert.equal(savedSecond.version, 2)
  assert.equal(savedSecond.manifest.risk, 'write')

  const listResult = await runCli(['list', '--store-root', storeRoot, '--json'])
  assert.equal(listResult.code, 0, listResult.stderr)
  const listed = parseJsonResult(listResult)
  assert.equal(listed.ok, true)
  assert.equal(listed.site, 'xiaohongshu')
  assert.equal(listed.storeRoot, resolve(storeRoot))
  assert.equal(listed.workflows.length, 1)
  assert.equal(listed.workflows[0].name, 'search-workflow')
  assert.equal(listed.workflows[0].version, 2)

  const versionsResult = await runCli(['versions', 'search-workflow', '--store-root', storeRoot, '--json'])
  assert.equal(versionsResult.code, 0, versionsResult.stderr)
  const versions = parseJsonResult(versionsResult)
  assert.deepEqual(versions.versions.map(manifest => manifest.version), [1, 2])

  const showResult = await runCli([
    'show', 'search-workflow',
    '--store-root', storeRoot,
    '--version', '1',
    '--json',
  ])
  assert.equal(showResult.code, 0, showResult.stderr)
  const shown = parseJsonResult(showResult)
  assert.equal(shown.ok, true)
  assert.equal(shown.version, 1)
  assert.equal(shown.source, firstSource)
  assert.equal(shown.path, savedFirst.path)

  const expectedEgoPath = '/opt/custom/ego-browser'
  const expectedProfile = 'profile-7'
  const rawParams = '{"mode":"probe","n":1}'
  const runResult = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--ego-browser', expectedEgoPath,
    '--profile-id', expectedProfile,
    '--version', '1',
    '--params', rawParams,
    '--timeout-ms', '2500',
    '--json',
  ])
  assert.equal(runResult.code, 0, runResult.stderr)
  const executed = parseJsonResult(runResult)
  assert.equal(executed.ok, true)
  assert.equal(executed.version, 1)
  assert.equal(executed.sourceSha256, savedFirst.manifest.sourceSha256)
  assert.deepEqual(executed.logs, ['fake executed', 'argc=10'])
  assert.equal(executed.result.source, firstSource)
  assert.deepEqual(executed.result.params, { mode: 'probe', n: 1 })
  assert.deepEqual(executed.result.argv, [
    '--ego-browser', expectedEgoPath,
    '--profile-id', expectedProfile,
    'run', savedFirst.path,
    '--params', rawParams,
    '--timeout-ms', '2500',
  ])

  const paramsFileResult = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params-file', paramsPath,
    '--json',
  ])
  assert.equal(paramsFileResult.code, 0, paramsFileResult.stderr)
  const paramsFileExecuted = parseJsonResult(paramsFileResult)
  assert.equal(paramsFileExecuted.version, 2)
  assert.deepEqual(paramsFileExecuted.result.params, paramsFileValue)
  assert.deepEqual(paramsFileExecuted.result.argv.slice(-2), ['--params-file', paramsPath])

  const failureResult = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"mode":"fail"}',
    '--json',
  ])
  assert.equal(failureResult.code, 1)
  const failed = parseJsonResult(failureResult)
  assert.equal(failed.ok, false)
  assert.equal(failed.result, null)
  assert.deepEqual(failed.logs, ['about to fail'])
  assert.deepEqual(failed.error, { code: 'FAKE_FAILURE', message: 'intentional failure' })

  const mismatchResult = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"mode":"exit-mismatch"}',
    '--json',
  ])
  assert.equal(mismatchResult.code, 1)
  const mismatch = parseJsonResult(mismatchResult)
  assert.equal(mismatch.ok, false)
  assert.deepEqual(mismatch.result, { mismatch: true })
  assert.equal(mismatch.error.code, 'EXECUTOR_EXIT_MISMATCH')

  const invalidParams = await runCli([
    'run', 'search-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{bad-json}',
    '--json',
  ])
  assert.equal(invalidParams.code, 1)
  const invalidParamsJson = parseJsonResult(invalidParams)
  assert.equal(invalidParamsJson.ok, false)
  assert.equal(invalidParamsJson.error.code, 'INVALID_PARAMS')

  const humanList = await runCli(['list', '--store-root', storeRoot])
  assert.equal(humanList.code, 0, humanList.stderr)
  assert.match(humanList.stdout, /search-workflow\s+v2\s+write/)
  assert.equal(await readFile(savedFirst.path, 'utf8'), firstSource)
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

  const savedOne = parseJsonResult(await runCli([
    'save', 'iterated-cli', '--store-root', storeRoot, '--file', firstPath, '--json',
  ]))
  const savedTwo = parseJsonResult(await runCli([
    'save', 'iterated-cli', '--store-root', storeRoot, '--file', secondPath, '--json',
  ]))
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
    '--json',
  ])
  assert.equal(replaceResult.code, 0, replaceResult.stderr)
  const replaced = parseJsonResult(replaceResult)
  assert.equal(replaced.ok, true)
  assert.equal(replaced.version, 1)
  assert.equal(replaced.manifest.description, 'Explicit development replacement')
  assert.equal(replaced.manifest.risk, 'write')
  assert.deepEqual(replaced.manifest.tags, ['iterated'])
  assert.deepEqual(replaced.manifest.paramsSchema, replacementSchema)
  assert.equal(replaced.manifest.sourceBytes, Buffer.byteLength(replacementSource))

  const shownFirst = parseJsonResult(await runCli([
    'show', 'iterated-cli', '--store-root', storeRoot, '--version', '1', '--json',
  ]))
  const shownSecond = parseJsonResult(await runCli([
    'show', 'iterated-cli', '--store-root', storeRoot, '--version', '2', '--json',
  ]))
  assert.equal(shownFirst.source, replacementSource)
  assert.equal(shownFirst.manifest.sourceSha256, replaced.manifest.sourceSha256)
  assert.equal(shownSecond.source, secondSource)
  assert.equal(shownSecond.manifest.createdAt, savedTwo.manifest.createdAt)

  const versionsAfterReplace = parseJsonResult(await runCli([
    'versions', 'iterated-cli', '--store-root', storeRoot, '--json',
  ]))
  assert.deepEqual(versionsAfterReplace.versions.map(manifest => manifest.version), [1, 2])

  const savedThree = parseJsonResult(await runCli([
    'save', 'iterated-cli', '--store-root', storeRoot, '--file', thirdPath, '--json',
  ]))
  assert.equal(savedThree.version, 3)
  const versionsAfterSave = parseJsonResult(await runCli([
    'versions', 'iterated-cli', '--store-root', storeRoot, '--json',
  ]))
  assert.deepEqual(versionsAfterSave.versions.map(manifest => manifest.version), [1, 2, 3])

  const missingVersionResult = await runCli([
    'replace', 'iterated-cli',
    '--store-root', storeRoot,
    '--version', '9',
    '--file', replacementPath,
    '--json',
  ])
  assert.equal(missingVersionResult.code, 1)
  assert.equal(parseJsonResult(missingVersionResult).error.code, 'VERSION_NOT_FOUND')

  const missingVersionOptionResult = await runCli([
    'replace', 'iterated-cli',
    '--store-root', storeRoot,
    '--file', replacementPath,
    '--json',
  ])
  assert.equal(missingVersionOptionResult.code, 1)
  assert.equal(parseJsonResult(missingVersionOptionResult).error.code, 'INVALID_ARGUMENT')
})
