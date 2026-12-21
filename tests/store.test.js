import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { WorkflowManager } from '../src/manager.js'
import { parseVersion } from '../src/utils.js'

const managerModuleUrl = pathToFileURL(resolve('src/manager.js')).href

function source(label) {
  return `export default async function run() {\n  return ${JSON.stringify(label)}\n}\n`
}

function digest(text) {
  return createHash('sha256').update(text).digest('hex')
}

async function makeTempDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'xhscli-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

async function listTree(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const paths = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) paths.push(...await listTree(path))
    else paths.push(path)
  }
  return paths
}

function runNode(script) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '--eval', script], {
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

test('store roots and site namespaces are isolated', async t => {
  const rootA = await makeTempDirectory(t)
  const rootB = await makeTempDirectory(t)
  const xhs = new WorkflowManager({ storeRoot: rootA, site: 'xiaohongshu' })
  const otherSite = new WorkflowManager({ storeRoot: rootA, site: 'another-site' })
  const otherRoot = new WorkflowManager({ storeRoot: rootB, site: 'xiaohongshu' })

  await xhs.save('shared-name', { source: source('xhs-root-a') })
  await otherSite.save('shared-name', { source: source('other-site-root-a') })

  assert.equal((await xhs.list()).workflows.length, 1)
  assert.equal((await otherSite.list()).workflows.length, 1)
  assert.equal((await otherRoot.list()).workflows.length, 0)
  assert.equal((await xhs.show('shared-name')).source, source('xhs-root-a'))
  assert.equal((await otherSite.show('shared-name')).source, source('other-site-root-a'))
  assert.match(await xhs.workflowPath('shared-name', 1), /\/sites\/xiaohongshu\/workflows\/shared-name\//)
})

test('workflow names and versions are validated and save allocations are append-only', async t => {
  const root = await makeTempDirectory(t)
  const manager = new WorkflowManager({ storeRoot: root, site: 'xiaohongshu' })

  for (const invalidName of ['Uppercase', 'bad_name', 'bad--name', '-leading', 'trailing-', 'a/b', '..', '']) {
    await assert.rejects(
      () => manager.save(invalidName, { source: source('bad') }),
      error => error.code === 'INVALID_WORKFLOW_NAME' && error.details.field === 'workflow name',
    )
  }

  const first = await manager.save('search-notes', {
    source: source('first'),
    description: 'First version',
    risk: 'read',
    tags: ['search', 'comments', 'search'],
  })
  const second = await manager.save('search-notes', {
    source: source('second'),
    description: 'Second version',
    risk: 'write',
    tags: ['comments'],
  })

  assert.equal(first.version, 1)
  assert.equal(second.version, 2)
  assert.equal(second.version, 2)
  assert.deepEqual(first.manifest.tags, ['search', 'comments'])
  assert.equal((await manager.show('search-notes')).version, 2)
  assert.equal((await manager.show('search-notes', { version: 1 })).source, source('first'))
  assert.equal((await manager.show('search-notes', { version: 2 })).source, source('second'))
  assert.deepEqual((await manager.versions('search-notes')).map(manifest => manifest.version), [1, 2])
  assert.equal(await readFile(manager.workflowPath('search-notes', 1), 'utf8'), source('first'))

  assert.throws(() => parseVersion('0'), error => error.code === 'INVALID_PARAMS')
  assert.throws(() => parseVersion('-1'), error => error.code === 'INVALID_PARAMS')
  assert.throws(() => parseVersion('1.5'), error => error.code === 'INVALID_PARAMS')
  await assert.rejects(() => manager.show('search-notes', { version: 3 }), error => error.code === 'VERSION_NOT_FOUND')
  await assert.rejects(() => manager.save('search-notes', { source: source('x'), risk: 'admin' }), error => error.code === 'INVALID_PARAMS')
  await assert.rejects(() => manager.save('search-notes', { source: source('x'), risk: null }), error => error.code === 'INVALID_PARAMS')
  await assert.rejects(() => manager.save('search-notes', { source: source('x'), tags: [''] }), error => error.code === 'INVALID_PARAMS')
})

test('manifests and source hashes are validated on every read', async t => {
  const root = await makeTempDirectory(t)
  const manager = new WorkflowManager({ storeRoot: root, site: 'xiaohongshu' })
  const workflowSource = source('validated')
  const paramsSchema = {
    type: 'object',
    properties: { keyword: { type: 'string' } },
    required: ['keyword'],
  }
  const saved = await manager.save('checked-workflow', {
    source: workflowSource,
    description: 'Checks immutable bytes',
    risk: 'read',
    tags: ['fixture'],
    paramsSchema,
  })

  const manifestPath = manager.manifestPath('checked-workflow', 1)
  const manifestText = await readFile(manifestPath, 'utf8')
  const manifest = JSON.parse(manifestText)
  assert.deepEqual(manifest, {
    schemaVersion: 1,
    site: 'xiaohongshu',
    name: 'checked-workflow',
    version: 1,
    description: 'Checks immutable bytes',
    risk: 'read',
    tags: ['fixture'],
    paramsSchema,
    sourceSha256: digest(workflowSource),
    sourceBytes: Buffer.byteLength(workflowSource),
    createdAt: saved.manifest.createdAt,
  })
  assert.equal(saved.manifest.sourceSha256, digest(workflowSource))

  const workflowPath = manager.workflowPath('checked-workflow', 1)
  await writeFile(workflowPath, `${workflowSource}\n// tampered`)
  await assert.rejects(() => manager.show('checked-workflow'), error => error.code === 'SOURCE_HASH_MISMATCH')

  await writeFile(workflowPath, workflowSource)
  await writeFile(manifestPath, `${JSON.stringify({ ...manifest, sourceSha256: '0'.repeat(64) }, null, 2)}\n`)
  await assert.rejects(() => manager.show('checked-workflow'), error => error.code === 'SOURCE_HASH_MISMATCH')

  await writeFile(manifestPath, `${JSON.stringify({ ...manifest, site: 'other-site' }, null, 2)}\n`)
  await assert.rejects(() => manager.show('checked-workflow'), error => error.code === 'MANIFEST_INVALID')

  const metadataPath = manager.metadataPath('checked-workflow')
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'))
  await writeFile(metadataPath, `${JSON.stringify({ ...metadata, latestVersion: 2, versions: [1, 2] }, null, 2)}\n`)
  await assert.rejects(
    () => manager.show('checked-workflow'),
    error => error.code === 'MANIFEST_INVALID' && error.retryable === false,
  )

  const paths = await listTree(root)
  assert.equal(paths.some(path => path.includes('.tmp-')), false)
})

test('syntax-invalid workflow modules are rejected before publication', async t => {
  const root = await makeTempDirectory(t)
  const manager = new WorkflowManager({ storeRoot: root, site: 'xiaohongshu' })

  await assert.rejects(
    () => manager.save('broken', { source: 'export default function run( {' }),
    error => error.code === 'INVALID_WORKFLOW_SOURCE' && error.details.line === 1,
  )
  await assert.rejects(
    () => manager.save('empty', { source: '' }),
    error => error.code === 'INVALID_WORKFLOW_SOURCE' && error.details.reason === 'empty_source',
  )
  assert.equal((await manager.list()).workflows.length, 0)
})

test('replace updates one existing version in place while save stays append-only', async t => {
  const root = await makeTempDirectory(t)
  const manager = new WorkflowManager({ storeRoot: root, site: 'xiaohongshu' })
  const paramsSchema = {
    type: 'object',
    properties: { keyword: { type: 'string' } },
  }

  const first = await manager.save('iterated-workflow', {
    source: source('first'),
    description: 'First version',
    risk: 'read',
    tags: ['original'],
    paramsSchema,
  })
  const second = await manager.save('iterated-workflow', {
    source: source('second'),
    description: 'Second version',
    risk: 'read',
    tags: ['second'],
  })
  const originalSecond = await manager.show('iterated-workflow', { version: 2 })
  const originalMetadata = JSON.parse(await readFile(manager.metadataPath('iterated-workflow'), 'utf8'))
  await new Promise(resolve => setTimeout(resolve, 5))

  const replacementSource = source('first-replaced')
  const replacementSchema = {
    type: 'object',
    properties: { keyword: { type: 'string' }, commentLimit: { type: 'integer' } },
  }
  const replaced = await manager.replace('iterated-workflow', {
    version: 1,
    source: replacementSource,
    description: 'Replaced first version',
    risk: 'write',
    tags: ['replacement', 'replacement'],
    paramsSchema: replacementSchema,
  })

  assert.equal(replaced.version, 1)
  assert.equal(replaced.manifest.sourceSha256, digest(replacementSource))
  assert.equal(replaced.manifest.sourceBytes, Buffer.byteLength(replacementSource))
  assert.equal(replaced.manifest.createdAt, first.manifest.createdAt)
  assert.equal(replaced.manifest.description, 'Replaced first version')
  assert.equal(replaced.manifest.risk, 'write')
  assert.deepEqual(replaced.manifest.tags, ['replacement'])
  assert.deepEqual(replaced.manifest.paramsSchema, replacementSchema)

  const replacedFirst = await manager.show('iterated-workflow', { version: 1 })
  const unchangedSecond = await manager.show('iterated-workflow', { version: 2 })
  assert.equal(replacedFirst.source, replacementSource)
  assert.equal(replacedFirst.manifest.updatedAt, replaced.manifest.updatedAt)
  assert.equal(unchangedSecond.source, source('second'))
  assert.deepEqual(unchangedSecond.manifest, originalSecond.manifest)

  const metadataAfterReplace = JSON.parse(await readFile(manager.metadataPath('iterated-workflow'), 'utf8'))
  assert.equal(metadataAfterReplace.latestVersion, 2)
  assert.deepEqual(metadataAfterReplace.versions, [1, 2])
  assert.equal(metadataAfterReplace.createdAt, originalMetadata.createdAt)
  assert.equal(metadataAfterReplace.updatedAt, replaced.manifest.updatedAt)
  assert.notEqual(metadataAfterReplace.updatedAt, originalMetadata.updatedAt)

  await new Promise(resolve => setTimeout(resolve, 5))
  const preserved = await manager.replace('iterated-workflow', {
    version: 1,
    source: source('first-replaced-again'),
  })
  assert.equal(preserved.manifest.description, 'Replaced first version')
  assert.equal(preserved.manifest.risk, 'write')
  assert.deepEqual(preserved.manifest.tags, ['replacement'])
  assert.deepEqual(preserved.manifest.paramsSchema, replacementSchema)

  const third = await manager.save('iterated-workflow', {
    source: source('third'),
    description: 'Third version',
  })
  assert.equal(third.version, 3)
  assert.deepEqual((await manager.versions('iterated-workflow')).map(manifest => manifest.version), [1, 2, 3])
  assert.equal((await manager.show('iterated-workflow', { version: 2 })).source, source('second'))

  await assert.rejects(
    () => manager.replace('iterated-workflow', { version: 4, source: source('missing') }),
    error => error.code === 'VERSION_NOT_FOUND',
  )
  await assert.rejects(
    () => manager.replace('missing-workflow', { version: 1, source: source('missing') }),
    error => error.code === 'WORKFLOW_NOT_FOUND',
  )
  await assert.rejects(
    () => manager.replace('iterated-workflow', { version: 1, source: 'export default function run( {' }),
    error => error.code === 'INVALID_WORKFLOW_SOURCE',
  )
  assert.equal((await manager.show('iterated-workflow', { version: 1 })).source, source('first-replaced-again'))

  const secondManifestPath = manager.manifestPath('iterated-workflow', 2)
  const secondManifest = JSON.parse(await readFile(secondManifestPath, 'utf8'))
  await writeFile(secondManifestPath, `${JSON.stringify({ ...secondManifest, sourceBytes: 0 }, null, 2)}\n`)
  await assert.rejects(
    () => manager.replace('iterated-workflow', { version: 2, source: source('cannot-replace-corrupt') }),
    error => error.code === 'MANIFEST_INVALID',
  )

  const versionEntries = await readdir(join(manager.workflowDirectory('iterated-workflow'), 'versions'))
  assert.equal(versionEntries.some(entry => entry.startsWith('.tmp-') || entry.startsWith('.bak-')), false)
})

test('cross-process lock serializes concurrent version allocation', async t => {
  const root = await makeTempDirectory(t)
  const workerCount = 8
  const jobs = []

  for (let index = 0; index < workerCount; index += 1) {
    const script = `
      import { WorkflowManager } from ${JSON.stringify(managerModuleUrl)}
      const manager = new WorkflowManager({ storeRoot: ${JSON.stringify(root)}, site: 'xiaohongshu' })
      const marker = 'worker-${index}'
      const saved = await manager.save('concurrent-workflow', {
        source: 'export default async function run() { return ' + JSON.stringify(marker) + ' }\\n',
        description: marker
      })
      process.stdout.write(JSON.stringify({ marker, version: saved.version }))
    `
    jobs.push(runNode(script))
  }

  const results = await Promise.all(jobs)
  for (const result of results) {
    assert.equal(result.code, 0, result.stderr)
  }
  const allocations = results.map(result => JSON.parse(result.stdout))
  assert.deepEqual(allocations.map(item => item.version).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8])
  assert.equal(new Set(allocations.map(item => item.marker)).size, workerCount)

  const manager = new WorkflowManager({ storeRoot: root, site: 'xiaohongshu' })
  const metadataPath = manager.metadataPath('concurrent-workflow')
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'))
  assert.equal(metadata.latestVersion, workerCount)
  assert.deepEqual(metadata.versions, [1, 2, 3, 4, 5, 6, 7, 8])

  const manifests = await manager.versions('concurrent-workflow')
  assert.equal(new Set(manifests.map(manifest => manifest.sourceSha256)).size, workerCount)
  for (const manifest of manifests) {
    const resolved = await manager.show('concurrent-workflow', { version: manifest.version })
    assert.equal(manifest.sourceSha256, digest(resolved.source))
  }

  const versionEntries = await readdir(join(manager.workflowDirectory('concurrent-workflow'), 'versions'))
  assert.equal(versionEntries.some(entry => entry.startsWith('.tmp-')), false)
  const lockEntries = await readdir(join(root, 'sites', 'xiaohongshu', '.locks')).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  assert.deepEqual(lockEntries, [])
  const metadataStat = await stat(metadataPath)
  assert.equal(metadataStat.isFile(), true)
})
