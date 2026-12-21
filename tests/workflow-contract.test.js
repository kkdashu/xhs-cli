import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { resolveRuntimeConfig } from '../src/config.js'

const expectedWorkflowNames = [
  'check-session',
  'get-account-profile',
  'get-post-detail',
  'search-keyword-posts-comments',
]
const searchWorkflowName = 'search-keyword-posts-comments'
const config = resolveRuntimeConfig({ cwd: resolve('.'), env: process.env })
const workflowsDirectory = join(config.storeRoot, 'sites', config.site, 'workflows')

function workflowVersionPaths(name) {
  const versionsDirectory = join(workflowsDirectory, name, 'versions')
  const versionDirectory = join(versionsDirectory, '1')
  return {
    versionsDirectory,
    versionDirectory,
    workflowPath: join(versionDirectory, 'workflow.mjs'),
    manifestPath: join(versionDirectory, 'manifest.json'),
  }
}

test('the real store contains exactly four distinct v1 read-only workflows', async t => {
  let workflowEntries
  try {
    workflowEntries = await readdir(workflowsDirectory, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip(`real Harness workflow store is unavailable: ${workflowsDirectory}`)
      return
    }
    throw error
  }

  assert.deepEqual(
    workflowEntries
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => entry.name)
      .sort(),
    expectedWorkflowNames,
  )

  const sources = {}
  const manifests = {}
  for (const name of expectedWorkflowNames) {
    const paths = workflowVersionPaths(name)
    assert.deepEqual(await readdir(paths.versionsDirectory), ['1'], `${name} must have only version 1`)
    const manifest = JSON.parse(await readFile(paths.manifestPath, 'utf8'))
    const source = await readFile(paths.workflowPath, 'utf8')
    assert.equal(manifest.name, name)
    assert.equal(manifest.version, 1)
    assert.equal(manifest.risk, 'read')
    assert.equal(typeof manifest.description, 'string')
    assert.ok(manifest.description.trim().length > 20, `${name} needs a clear description`)
    assert.ok(manifest.tags.includes('xiaohongshu'))
    assert.equal(manifest.paramsSchema?.type, 'object')
    assert.match(source, /export default async function run\(/)
    assert.doesNotMatch(source, /^import\s/m, `${name} must be one complete ES module`)
    manifests[name] = manifest
    sources[name] = source
  }

  assert.match(manifests['check-session'].description, /session|login|verification|readiness/i)
  assert.match(manifests['get-post-detail'].description, /one|post|detail|reopen/i)
  assert.match(manifests['get-account-profile'].description, /profile|recent notes|account/i)
  assert.match(manifests[searchWorkflowName].description, /search|keyword/i)

  for (const [name, schemaFile] of Object.entries({
    'check-session': 'check-session.params.schema.json',
    'get-account-profile': 'get-account-profile.params.schema.json',
    'get-post-detail': 'get-post-detail.params.schema.json',
    [searchWorkflowName]: 'xhs-weekend-script.params.schema.json',
  })) {
    const fileSchema = JSON.parse(await readFile(resolve('migrations', schemaFile), 'utf8'))
    assert.deepEqual(manifests[name].paramsSchema, fileSchema)
  }

  const searchPaths = workflowVersionPaths(searchWorkflowName)
  const searchManifest = manifests[searchWorkflowName]
  const searchLimit = searchManifest.paramsSchema?.properties?.limit
  assert.equal(searchLimit?.additionalProperties, false)
  assert.equal(Object.hasOwn(searchLimit?.properties || {}, 'media'), false)
  assert.deepEqual(searchLimit?.default, { posts: 5, comments: 10, replies: 20 })

  const searchWorkflow = await import(`${pathToFileURL(searchPaths.workflowPath).href}?contract=${Date.now()}`)
  assert.deepEqual(searchWorkflow.normalizeWorkflowLimits({}), {
    posts: 5,
    comments: 10,
    replies: 20,
  })
  assert.deepEqual(searchWorkflow.normalizeWorkflowLimits({
    limit: { posts: 2, comments: 2, replies: 2, media: 1 },
  }), {
    posts: 2,
    comments: 2,
    replies: 2,
  })

  const items = Array.from({ length: 75 }, (_, index) => ({ index }))
  const media = searchWorkflow.createMediaAccounting(items)
  assert.equal(media.returned, 75)
  assert.equal(media.total, 75)
  assert.equal(media.truncated, false)
  assert.deepEqual(media.items, items)
  assert.equal(Object.hasOwn(media, 'limit'), false)

  assert.doesNotMatch(sources[searchWorkflowName], /limits\.media/)
  assert.doesNotMatch(sources[searchWorkflowName], /mediaItems\.slice\s*\(/)
  assert.match(sources[searchWorkflowName], /const mediaItems = sortedGalleryIndexes\.map/)
  assert.match(sources[searchWorkflowName], /noteDetailMap/)
  assert.match(sources[searchWorkflowName], /masterUrl/)
  assert.match(sources[searchWorkflowName], /posterUrl/)
  assert.match(sources[searchWorkflowName], /mediaComplete:/)
})

test('new workflow modules validate and normalize parameters deterministically', async t => {
  const postPaths = workflowVersionPaths('get-post-detail')
  let postSource
  let accountSource
  try {
    postSource = await readFile(postPaths.workflowPath, 'utf8')
    accountSource = await readFile(workflowVersionPaths('get-account-profile').workflowPath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip('real Harness workflow store is unavailable')
      return
    }
    throw error
  }

  const postWorkflow = await import(`${pathToFileURL(postPaths.workflowPath).href}?contract=${Date.now()}`)
  assert.equal(typeof postWorkflow.default, 'function')
  assert.deepEqual(postWorkflow.normalizeWorkflowLimits({}), { comments: 10, replies: 20 })
  assert.deepEqual(postWorkflow.normalizeWorkflowLimits({
    limit: { comments: 2.9, replies: 500, media: 1 },
  }), {
    comments: 2,
    replies: 50,
  })

  const accountWorkflow = await import(`${pathToFileURL(workflowVersionPaths('get-account-profile').workflowPath).href}?contract=${Date.now()}`)
  assert.equal(typeof accountWorkflow.default, 'function')
  assert.equal(accountWorkflow.normalizeNoteLimit(undefined), 10)
  assert.equal(accountWorkflow.normalizeNoteLimit(3.9), 3)
  assert.equal(accountWorkflow.normalizeNoteLimit(99), 30)
  assert.deepEqual(accountWorkflow.normalizeProfileTarget('5cf08e460000000005018309'), {
    profileId: '5cf08e460000000005018309',
    profileUrl: 'https://www.xiaohongshu.com/user/profile/5cf08e460000000005018309',
    requested: '5cf08e460000000005018309',
  })
  assert.deepEqual(accountWorkflow.normalizeProfileTarget(
    'https://www.xiaohongshu.com/user/profile/5cf08e460000000005018309?xsec_token=example',
  ), {
    profileId: '5cf08e460000000005018309',
    profileUrl: 'https://www.xiaohongshu.com/user/profile/5cf08e460000000005018309',
    requested: 'https://www.xiaohongshu.com/user/profile/5cf08e460000000005018309?xsec_token=example',
  })
  assert.throws(
    () => accountWorkflow.normalizeProfileTarget('https://example.com/user/profile/abc'),
    error => error?.code === 'INVALID_PROFILE_URL',
  )

  assert.match(postSource, /AUTH_REQUIRED/)
  assert.match(postSource, /CAPTCHA_REQUIRED/)
  assert.match(postSource, /POST_NOT_FOUND/)
  assert.match(postSource, /PAGE_CHANGED/)
  assert.match(accountSource, /AUTH_REQUIRED/)
  assert.match(accountSource, /ACCOUNT_NOT_FOUND/)
  assert.match(accountSource, /CAPTCHA_REQUIRED/)
  assert.match(accountSource, /PAGE_CHANGED/)
})
