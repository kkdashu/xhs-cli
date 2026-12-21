import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

const cliPath = resolve('bin/xhscli.js')

function runCli(args, env = process.env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      env,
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

function parseJson(result) {
  assert.equal(result.stderr, '')
  return JSON.parse(result.stdout)
}

async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

const fakeExecutor = `import { writeFile } from 'node:fs/promises'

const args = process.argv.slice(2)
const paramsIndex = args.indexOf('--params')
const paramsFileIndex = args.indexOf('--params-file')
const params = paramsIndex >= 0
  ? JSON.parse(args[paramsIndex + 1])
  : paramsFileIndex >= 0
    ? JSON.parse(await (await import('node:fs/promises')).readFile(args[paramsFileIndex + 1], 'utf8'))
    : null
if (process.env.XHSCLI_TEST_SENTINEL) await writeFile(process.env.XHSCLI_TEST_SENTINEL, 'invoked')
process.stdout.write(JSON.stringify({ ok: true, result: { params }, logs: ['executed'] }))
`

test('--confirm-write gates non-dry-run write workflows before executor invocation', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'xhscli-write-gate-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const storeRoot = join(directory, 'store')
  const sourcePath = join(directory, 'workflow.mjs')
  const executorPath = join(directory, 'fake-executor.mjs')
  const sentinel = join(directory, 'executed.txt')
  const paramsPath = join(directory, 'params.json')
  const env = { ...process.env, XHSCLI_TEST_SENTINEL: sentinel }

  await writeFile(sourcePath, `export default async function run({ params }) {\n  return { dryRun: params?.dryRun !== false }\n}\n`)
  await writeFile(executorPath, fakeExecutor)
  await writeFile(paramsPath, JSON.stringify({ dryRun: false }))

  for (const [name, risk] of [
    ['read-workflow', 'read'],
    ['save-note-draft', 'write'],
    ['delete-note-draft', 'write'],
  ]) {
    const saved = await runCli([
      'save', name,
      '--store-root', storeRoot,
      '--file', sourcePath,
      '--risk', risk,
    ])
    assert.equal(saved.code, 0, saved.stderr)
  }

  const noDryRun = await runCli([
    'run', 'save-note-draft',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"title":"exact owner review"}',
  ], env)
  assert.equal(noDryRun.code, 8)
  const denied = parseJson(noDryRun)
  assert.equal(denied.ok, false)
  assert.equal(denied.error.code, 'APPROVAL_REQUIRED')
  assert.equal(denied.error.stage, 'authorize_write')
  assert.equal(denied.error.retryable, false)
  assert.match(denied.error.hint, /exact workflow name, version, parameters, and target/i)
  assert.match(denied.error.hint, /--confirm-write/)
  assert.deepEqual(denied.error.details.workflow, {
    site: 'xiaohongshu',
    name: 'save-note-draft',
    version: 1,
    risk: 'write',
    sourceSha256: denied.error.details.workflow.sourceSha256,
  })
  assert.equal(denied.error.details.target.surface, 'xiaohongshu_creator_center_image_note')
  assert.deepEqual(denied.error.details.params, { title: 'exact owner review' })
  assert.equal(denied.error.details.requiredFlag, '--confirm-write')
  assert.equal(await exists(sentinel), false, 'executor must not run before authorization')

  const explicitNo = await runCli([
    'run', 'save-note-draft',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"dryRun":false}',
  ], env)
  assert.equal(explicitNo.code, 8)
  assert.equal(parseJson(explicitNo).error.code, 'APPROVAL_REQUIRED')
  assert.equal(await exists(sentinel), false)

  const deleteNoConfirm = await runCli([
    'run', 'delete-note-draft',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"draftId":"draft-123","kind":"image","dryRun":false}',
  ], env)
  assert.equal(deleteNoConfirm.code, 8)
  const deniedDelete = parseJson(deleteNoConfirm)
  assert.equal(deniedDelete.ok, false)
  assert.equal(deniedDelete.error.code, 'APPROVAL_REQUIRED')
  assert.deepEqual(deniedDelete.error.details.target, {
    site: 'xiaohongshu',
    surface: 'xiaohongshu_creator_center_draft_box',
    draftId: 'draft-123',
    kind: 'image',
    url: 'https://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image',
  })
  assert.equal(deniedDelete.error.details.params.draftId, 'draft-123')
  assert.equal(deniedDelete.error.details.params.dryRun, false)
  assert.equal(await exists(sentinel), false)

  const deleteDryRun = await runCli([
    'run', 'delete-note-draft',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"draftId":"draft-123","kind":"image","dryRun":true}',
  ], env)
  assert.equal(deleteDryRun.code, 0, deleteDryRun.stdout)
  assert.equal(parseJson(deleteDryRun).data.result.params.dryRun, true)
  assert.equal(await exists(sentinel), true)
  await rm(sentinel, { force: true })

  const dryRun = await runCli([
    'run', 'save-note-draft',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"dryRun":true}',
  ], env)
  assert.equal(dryRun.code, 0, dryRun.stdout)
  assert.equal(parseJson(dryRun).data.result.params.dryRun, true)
  assert.equal(await exists(sentinel), true)

  await rm(sentinel, { force: true })
  const confirmed = await runCli([
    'run', 'save-note-draft',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params-file', paramsPath,
    '--confirm-write',
  ], env)
  assert.equal(confirmed.code, 0, confirmed.stdout)
  assert.equal(parseJson(confirmed).data.result.params.dryRun, false)
  assert.equal(await exists(sentinel), true)

  await rm(sentinel, { force: true })
  const readOnly = await runCli([
    'run', 'read-workflow',
    '--store-root', storeRoot,
    '--browser-code-tool', executorPath,
    '--params', '{"mode":"read"}',
  ], env)
  assert.equal(readOnly.code, 0, readOnly.stdout)
  assert.equal(await exists(sentinel), true)
})
