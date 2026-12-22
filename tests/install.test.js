import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { installBundledWorkflows } from '../src/bundled-workflows.js'
import { WorkflowManager } from '../src/manager.js'

const cliPath = resolve('bin/xhs.js')
const bundlePath = resolve('workflows/bundle.json')
const expectedWorkflowNames = [
  'authorize-session',
  'check-session',
  'delete-note',
  'delete-note-draft',
  'edit-note',
  'get-account-dashboard',
  'get-account-info',
  'get-account-profile',
  'get-comment-inbox',
  'get-post-detail',
  'list-note-drafts',
  'publish-note',
  'reply-to-comment',
  'save-note-draft',
  'search-keyword-posts-comments',
].sort()

function runCli(args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', reject)
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }))
  })
}

test('bundled Xiaohongshu workflows are complete and install idempotently', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-cli-bundle-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  const bundle = JSON.parse(await readFile(bundlePath, 'utf8'))
  assert.equal(bundle.schemaVersion, 1)
  assert.equal(bundle.site, 'xiaohongshu')
  assert.deepEqual(bundle.workflows.map((workflow) => workflow.name).sort(), expectedWorkflowNames)
  for (const workflow of bundle.workflows) {
    assert.equal(workflow.version, 1)
    await access(resolve(workflow.source))
    await access(resolve(workflow.paramsSchema))
  }

  const manager = new WorkflowManager({ storeRoot: join(directory, 'store'), site: 'xiaohongshu' })
  const first = await installBundledWorkflows(manager)
  assert.deepEqual(first.summary, { total: 15, installed: 15, skipped: 0 })
  assert.equal(first.workflows.every((workflow) => workflow.status === 'installed'), true)

  const listed = await manager.list()
  assert.deepEqual(listed.workflows.map((workflow) => workflow.name).sort(), expectedWorkflowNames)
  assert.equal(listed.workflows.every((workflow) => workflow.version === 1), true)

  const second = await installBundledWorkflows(manager)
  assert.deepEqual(second.summary, { total: 15, installed: 0, skipped: 15 })
  assert.equal(second.workflows.every((workflow) => workflow.status === 'already_installed'), true)
})

test('bundled workflow conflicts fail before any missing workflow is installed', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-cli-bundle-conflict-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const manager = new WorkflowManager({ storeRoot: join(directory, 'store'), site: 'xiaohongshu' })

  await manager.save('check-session', {
    source: 'export default async function run() { return { status: "local-override" } }',
    description: 'Local conflict fixture',
    risk: 'read',
    tags: ['xiaohongshu'],
    paramsSchema: { type: 'object' },
  })

  await assert.rejects(
    installBundledWorkflows(manager),
    (error) => error?.code === 'BUNDLED_WORKFLOW_CONFLICT'
      && error.details?.conflicts?.some((conflict) => conflict.name === 'check-session'),
  )
  const listed = await manager.list()
  assert.deepEqual(listed.workflows.map((workflow) => workflow.name), ['check-session'])
})

test('xhs install is exposed as a JSON CLI command without workflow positionals', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-cli-install-cli-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const storeRoot = join(directory, 'store')

  const installed = await runCli(['--store-root', storeRoot, 'install'])
  assert.equal(installed.code, 0)
  assert.equal(installed.stderr, '')
  const envelope = JSON.parse(installed.stdout)
  assert.equal(envelope.ok, true)
  assert.equal(envelope.command, 'install')
  assert.equal(envelope.site, 'xiaohongshu')
  assert.deepEqual(envelope.data.summary, { total: 15, installed: 15, skipped: 0 })

  const repeated = await runCli(['--store-root', storeRoot, 'install'])
  assert.equal(repeated.code, 0)
  assert.deepEqual(JSON.parse(repeated.stdout).data.summary, { total: 15, installed: 0, skipped: 15 })

  const invalid = await runCli(['--store-root', storeRoot, 'install', 'extra'])
  assert.equal(invalid.code, 2)
  assert.equal(invalid.stderr, '')
  assert.equal(JSON.parse(invalid.stdout).error.code, 'USAGE_ERROR')
})
