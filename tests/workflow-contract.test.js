import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { resolveRuntimeConfig } from '../src/config.js'

const expectedWorkflowRisks = {
  'check-session': 'read',
  'get-account-profile': 'read',
  'get-post-detail': 'read',
  'publish-note': 'write',
  'reply-to-comment': 'write',
  'save-note-draft': 'write',
  'search-keyword-posts-comments': 'read',
}
const expectedWorkflowNames = Object.keys(expectedWorkflowRisks).sort()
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

test('the real store contains exactly seven unique v1 read and write workflows', async t => {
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
    assert.equal(manifest.risk, expectedWorkflowRisks[name])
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
  assert.match(manifests['save-note-draft'].description, /draft|never publishes|dryRun/i)
  assert.match(manifests['publish-note'].description, /immediately publish|dryRun|do not use/i)
  assert.match(manifests['reply-to-comment'].description, /reply|commentId|dryRun|do not use/i)

  for (const [name, schemaFile] of Object.entries({
    'check-session': 'check-session.params.schema.json',
    'get-account-profile': 'get-account-profile.params.schema.json',
    'get-post-detail': 'get-post-detail.params.schema.json',
    'publish-note': 'publish-note.params.schema.json',
    'reply-to-comment': 'reply-to-comment.params.schema.json',
    'save-note-draft': 'save-note-draft.params.schema.json',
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

test('write workflow modules are standalone, gated, and exact about their effects', async t => {
  try {
    await readFile(workflowVersionPaths('save-note-draft').workflowPath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip('real Harness workflow store is unavailable')
      return
    }
    throw error
  }

  const [savePaths, publishPaths, replyPaths] = [
    workflowVersionPaths('save-note-draft'),
    workflowVersionPaths('publish-note'),
    workflowVersionPaths('reply-to-comment'),
  ]
  const [saveSource, publishSource, replySource] = await Promise.all([
    readFile(savePaths.workflowPath, 'utf8'),
    readFile(publishPaths.workflowPath, 'utf8'),
    readFile(replyPaths.workflowPath, 'utf8'),
  ])
  const [saveWorkflow, publishWorkflow, replyWorkflow] = await Promise.all([
    import(`${pathToFileURL(savePaths.workflowPath).href}?write-contract=${Date.now()}`),
    import(`${pathToFileURL(publishPaths.workflowPath).href}?write-contract=${Date.now()}`),
    import(`${pathToFileURL(replyPaths.workflowPath).href}?write-contract=${Date.now()}`),
  ])

  assert.equal(typeof saveWorkflow.default, 'function')
  assert.equal(typeof publishWorkflow.default, 'function')
  assert.equal(typeof replyWorkflow.default, 'function')
  assert.throws(
    () => saveWorkflow.normalizeNoteWriteParams({ title: 't', content: 'c', media: [] }),
    error => error?.code === 'MEDIA_REQUIRED',
  )
  assert.throws(
    () => publishWorkflow.normalizeNoteWriteParams({ title: 't', content: 'c', media: ['relative.png'] }),
    error => error?.code === 'INVALID_MEDIA_PATH',
  )
  assert.throws(
    () => publishWorkflow.normalizeNoteWriteParams({ title: 'x'.repeat(21), content: 'c', media: ['/tmp/a.png'] }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.deepEqual(replyWorkflow.normalizeReplyParams({
    postId: ' post ',
    searchKeyword: ' keyword ',
    commentId: ' comment-id ',
    replyText: ' reply ',
  }), {
    postId: 'post',
    searchKeyword: 'keyword',
    commentId: 'comment-id',
    replyText: 'reply',
    dryRun: true,
  })

  assert.match(saveSource, /dryRun: params\.dryRun !== false/)
  assert.match(publishSource, /dryRun: params\.dryRun !== false/)
  assert.match(replySource, /dryRun: params\.dryRun !== false/)
  assert.match(saveSource, /DRAFT_SAVE_FAILED/)
  assert.match(saveSource, /dispatchEvent\(new CustomEvent\('save'/)
  assert.doesNotMatch(saveSource, /dispatchEvent\(new CustomEvent\('publish'/)
  assert.match(publishSource, /PUBLISH_FAILED/)
  assert.match(publishSource, /dispatchEvent\(new CustomEvent\('publish'/)
  assert.doesNotMatch(publishSource, /dispatchEvent\(new CustomEvent\('save'/)
  assert.doesNotMatch(publishSource, /save-note-draft/)
  assert.match(replySource, /COMMENT_NOT_FOUND/)
  assert.match(replySource, /REPLY_FAILED/)
  assert.match(replySource, /get-post-detail --version 1/)
})
