import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { resolveRuntimeConfig } from '../src/config.js'

const expectedWorkflowRisks = {
  'authorize-session': 'read',
  'check-session': 'read',
  'get-account-dashboard': 'read',
  'get-account-info': 'read',
  'get-account-profile': 'read',
  'get-comment-inbox': 'read',
  'get-post-detail': 'read',
  'list-note-drafts': 'read',
  'delete-note': 'write',
  'delete-note-draft': 'write',
  'edit-note': 'write',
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

test('the real store contains exactly fifteen unique v1 read and write workflows', async t => {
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
    assert.doesNotMatch(source, /\bego(?:-browser|\s+lite)?\b/i, `${name} must not reference the retired ego runtime`)
    assert.match(source, /randomInteger/, `${name} must use jittered interaction timing`)
    assert.match(source, /humanPause/, `${name} must pause between browser actions`)
    assert.match(source, /humanGoto/, `${name} must use paced navigation`)
    assert.doesNotMatch(source, /window\.scrollTo\(/, `${name} must scroll incrementally instead of jumping`)
    assert.doesNotMatch(source, /page\.click\(/, `${name} must use paced click interaction`)
    assert.doesNotMatch(source, /page\.fill\(/, `${name} must use paced text entry`)
    manifests[name] = manifest
    sources[name] = source
  }

  assert.match(manifests['check-session'].description, /session|login|verification|readiness/i)
  assert.match(manifests['authorize-session'].description, /authorization|QR|Playwright CLI/i)
  assert.match(manifests['get-account-dashboard'].description, /dashboard|creator|note metrics/i)
  assert.match(manifests['get-account-info'].description, /identity|account|nickname|bio/i)
  assert.match(manifests['get-post-detail'].description, /one|post|detail|reopen/i)
  assert.match(manifests['get-account-profile'].description, /profile|recent notes|account/i)
  assert.match(manifests['get-comment-inbox'].description, /comments|comment manager|reply|comment ids/i)
  assert.match(manifests['list-note-drafts'].description, /list|draft|media|limit/i)
  assert.match(manifests['delete-note'].description, /delete|published|noteId|dryRun/i)
  assert.match(manifests['delete-note-draft'].description, /delete|draftId|dryRun|confirm-write/i)
  assert.match(manifests[searchWorkflowName].description, /search|keyword/i)
  assert.match(manifests['save-note-draft'].description, /draft|never publishes|dryRun/i)
  assert.match(manifests['edit-note'].description, /edit|update|noteId|dryRun/i)
  assert.match(manifests['publish-note'].description, /immediately publish|dryRun|do not use/i)
  assert.match(manifests['reply-to-comment'].description, /reply|commentId|dryRun|do not use/i)

  for (const [name, schemaFile] of Object.entries({
    'authorize-session': 'authorize-session.params.schema.json',
    'check-session': 'check-session.params.schema.json',
    'get-account-dashboard': 'get-account-dashboard.params.schema.json',
    'get-account-info': 'get-account-info.params.schema.json',
    'get-account-profile': 'get-account-profile.params.schema.json',
    'get-comment-inbox': 'get-comment-inbox.params.schema.json',
    'get-post-detail': 'get-post-detail.params.schema.json',
    'list-note-drafts': 'list-note-drafts.params.schema.json',
    'delete-note': 'delete-note.params.schema.json',
    'delete-note-draft': 'delete-note-draft.params.schema.json',
    'edit-note': 'edit-note.params.schema.json',
    'publish-note': 'publish-note.params.schema.json',
    'reply-to-comment': 'reply-to-comment.params.schema.json',
    'save-note-draft': 'save-note-draft.params.schema.json',
    [searchWorkflowName]: 'xhs-weekend-script.params.schema.json',
  })) {
    const fileSchema = JSON.parse(await readFile(resolve('migrations', schemaFile), 'utf8'))
    assert.deepEqual(manifests[name].paramsSchema, fileSchema)
  }

  const bundle = JSON.parse(await readFile(resolve('workflows/bundle.json'), 'utf8'))
  assert.equal(bundle.schemaVersion, 1)
  assert.equal(bundle.site, 'xiaohongshu')
  assert.deepEqual(bundle.workflows.map(workflow => workflow.name).sort(), expectedWorkflowNames)
  for (const workflow of bundle.workflows) {
    const paths = workflowVersionPaths(workflow.name)
    const bundledSource = await readFile(resolve(workflow.source))
    const installedSource = await readFile(paths.workflowPath)
    assert.equal(bundledSource.equals(installedSource), true, `${workflow.name} bundled source must match the installed baseline`)
    assert.equal(workflow.version, manifests[workflow.name].version)
    assert.equal(workflow.description, manifests[workflow.name].description)
    assert.equal(workflow.risk, manifests[workflow.name].risk)
    assert.deepEqual(workflow.tags, manifests[workflow.name].tags)
    assert.deepEqual(
      JSON.parse(await readFile(resolve(workflow.paramsSchema), 'utf8')),
      manifests[workflow.name].paramsSchema,
    )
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

test('authorization workflow returns only a cropped QR image and preserves the Playwright CLI page', async t => {
  const paths = workflowVersionPaths('authorize-session')
  let source
  try {
    source = await readFile(paths.workflowPath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip('real Harness workflow store is unavailable')
      return
    }
    throw error
  }
  const workflow = await import(`${pathToFileURL(paths.workflowPath).href}?auth-contract=${Date.now()}`)
  assert.equal(typeof workflow.default, 'function')
  assert.equal(workflow.pageMode, 'existing')
  assert.deepEqual(workflow.normalizeAuthorizeSessionParams(undefined), {})
  assert.deepEqual(workflow.normalizeAuthorizeSessionParams({}), {})
  assert.throws(
    () => workflow.normalizeAuthorizeSessionParams({ qrPath: '/tmp/qr.png' }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.match(source, /status: 'authorization_required'/)
  assert.match(source, /actionRequired: 'scan_qr'/)
  assert.match(source, /qrCode:/)
  assert.match(source, /dataUrl: 'data:image\/png;base64,'/)
  assert.match(source, /page\.locator\('img, canvas'\)\.nth\(qr\.qrIndex\)/)
  assert.match(source, /qrLocator\.screenshot\(\{ type: 'png'/)
  assert.doesNotMatch(source, /page\.screenshot/)
  assert.match(source, /status: 'authorized'/)
  assert.match(source, /CAPTCHA_REQUIRED/)
  assert.match(source, /CREATOR_ACCESS_REQUIRED/)
})

test('draft inventory and deletion workflows are complete, exact, and agent-safe', async t => {
  const listPaths = workflowVersionPaths('list-note-drafts')
  const deletePaths = workflowVersionPaths('delete-note-draft')
  let listSource
  let deleteSource
  try {
    [listSource, deleteSource] = await Promise.all([
      readFile(listPaths.workflowPath, 'utf8'),
      readFile(deletePaths.workflowPath, 'utf8'),
    ])
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip('real Harness workflow store is unavailable')
      return
    }
    throw error
  }
  const [listWorkflow, deleteWorkflow] = await Promise.all([
    import(`${pathToFileURL(listPaths.workflowPath).href}?draft-contract=${Date.now()}`),
    import(`${pathToFileURL(deletePaths.workflowPath).href}?draft-contract=${Date.now()}`),
  ])

  assert.deepEqual(listWorkflow.normalizeListDraftParams({}), {
    kind: 'all',
    limit: { drafts: 1000 },
    offset: 0,
  })
  assert.deepEqual(listWorkflow.normalizeListDraftParams({
    kind: 'image',
    limit: { drafts: 2.9 },
    offset: 3.8,
  }), {
    kind: 'image',
    limit: { drafts: 2 },
    offset: 3,
  })
  assert.deepEqual(listWorkflow.normalizeListDraftParams({
    kind: 'article',
    limit: { drafts: 5000 },
    offset: 500000,
  }), {
    kind: 'article',
    limit: { drafts: 1000 },
    offset: 100000,
  })
  assert.throws(
    () => listWorkflow.normalizeListDraftParams({ kind: 'comments' }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.throws(
    () => listWorkflow.normalizeListDraftParams({ limit: { drafts: 0 } }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.throws(
    () => listWorkflow.normalizeListDraftParams({ extra: true }),
    error => error?.code === 'INVALID_PARAMS',
  )

  assert.deepEqual(deleteWorkflow.normalizeDeleteDraftParams({
    draftId: ' draft-123 ',
    kind: 'image',
  }), {
    draftId: 'draft-123',
    kind: 'image',
    dryRun: true,
  })
  assert.deepEqual(deleteWorkflow.normalizeDeleteDraftParams({
    draftId: 'draft-123',
    dryRun: false,
  }), {
    draftId: 'draft-123',
    dryRun: false,
  })
  assert.throws(
    () => deleteWorkflow.normalizeDeleteDraftParams({}),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.throws(
    () => deleteWorkflow.normalizeDeleteDraftParams({ draftId: '../draft' }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.throws(
    () => deleteWorkflow.normalizeDeleteDraftParams({ draftId: 'draft-1', kind: 'all' }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.throws(
    () => deleteWorkflow.normalizeDeleteDraftParams({ draftId: 'draft-1', dryRun: 'false' }),
    error => error?.code === 'INVALID_PARAMS',
  )

  assert.match(listSource, /definitions|databases|database/i)
  assert.match(listSource, /new-article-drafts/)
  assert.match(listSource, /image-draft/)
  assert.match(listSource, /video-draft/)
  assert.match(listSource, /article-draft/)
  assert.match(listSource, /audio-draft/)
  assert.match(listSource, /DRAFT_READ_FAILED/)
  assert.match(listSource, /DRAFT_STORAGE_UNAVAILABLE/)
  assert.match(listSource, /media\.images|images/)
  assert.doesNotMatch(listSource, /slice\s*\([^)]*media/i)

  assert.match(deleteSource, /dryRun: params\.dryRun !== false/)
  assert.match(deleteSource, /DRAFT_NOT_FOUND/)
  assert.match(deleteSource, /DRAFT_TARGET_AMBIGUOUS/)
  assert.match(deleteSource, /DRAFT_DELETE_UNAVAILABLE/)
  assert.match(deleteSource, /DRAFT_DELETE_FAILED/)
  assert.match(deleteSource, /DRAFT_DELETE_REAPPEARED/)
  assert.match(deleteSource, /draft-delete-popconfirm-btn-footer-confirm/)
  assert.match(deleteSource, /草稿删除后不可找回/)
  assert.match(deleteSource, /recordAbsent: true/)
  assert.match(deleteSource, /uiItemAbsent: true/)
  assert.match(deleteSource, /remainedAbsentForMs/)
  assert.doesNotMatch(deleteSource, /dispatchEvent\(new CustomEvent\('publish'/)
  assert.doesNotMatch(deleteSource, /save-note-draft/)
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

test('logged-in account info workflow is self-only, secret-free, and normalizes identity fields', async t => {
  const paths = workflowVersionPaths('get-account-info')
  let source
  try {
    source = await readFile(paths.workflowPath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip('real Harness workflow store is unavailable')
      return
    }
    throw error
  }

  const workflow = await import(`${pathToFileURL(paths.workflowPath).href}?account-info=${Date.now()}`)
  assert.equal(typeof workflow.default, 'function')
  assert.deepEqual(workflow.normalizeAccountInfoParams(undefined), {})
  assert.deepEqual(workflow.normalizeAccountInfoParams({}), {})
  assert.throws(
    () => workflow.normalizeAccountInfoParams({ profileUrl: 'https://www.xiaohongshu.com/user/profile/123' }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.equal(workflow.normalizeBio('还没有简介'), null)
  assert.equal(workflow.normalizeBio('  个人简介  '), '个人简介')
  assert.deepEqual(workflow.normalizeGender(0), { code: 0, label: 'male' })
  assert.deepEqual(workflow.normalizeGender(1), { code: 1, label: 'female' })
  assert.deepEqual(workflow.normalizeGender(2), { code: 2, label: 'unknown' })
  assert.deepEqual(workflow.normalizeGender(null), { code: null, label: 'unknown' })

  assert.match(source, /AUTH_REQUIRED/)
  assert.match(source, /CAPTCHA_REQUIRED/)
  assert.match(source, /ACCOUNT_NOT_FOUND/)
  assert.match(source, /PAGE_CHANGED/)
  assert.match(source, /logged_in_self/)
  assert.match(source, /avatarUrl/)
  assert.match(source, /thumbnailUrl/)
  assert.match(source, /ipLocation/)
  assert.match(source, /bioDisplay/)
  assert.match(source, /secretFieldsOmitted/)
  assert.doesNotMatch(source, /xsec_token/)
  assert.doesNotMatch(source, /document\.cookie/)
})

test('account dashboard and comment inbox workflows expose bounded creator operations data', async t => {
  const dashboardPaths = workflowVersionPaths('get-account-dashboard')
  const inboxPaths = workflowVersionPaths('get-comment-inbox')
  let dashboardSource
  let inboxSource
  try {
    [dashboardSource, inboxSource] = await Promise.all([
      readFile(dashboardPaths.workflowPath, 'utf8'),
      readFile(inboxPaths.workflowPath, 'utf8'),
    ])
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip('real Harness workflow store is unavailable')
      return
    }
    throw error
  }

  const [dashboardWorkflow, inboxWorkflow] = await Promise.all([
    import(`${pathToFileURL(dashboardPaths.workflowPath).href}?dashboard-contract=${Date.now()}`),
    import(`${pathToFileURL(inboxPaths.workflowPath).href}?inbox-contract=${Date.now()}`),
  ])

  assert.deepEqual(dashboardWorkflow.normalizeDashboardParams(undefined), {
    period: '7d',
    limit: { notes: 1000 },
  })
  assert.deepEqual(dashboardWorkflow.normalizeDashboardParams({ period: '30d', limit: { notes: 2.9 } }), {
    period: '30d',
    limit: { notes: 2 },
  })
  assert.throws(
    () => dashboardWorkflow.normalizeDashboardParams({ period: '14d' }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.equal(dashboardWorkflow.parseDashboardNumber('1.2万'), 12000)
  assert.equal(dashboardWorkflow.parseDashboardNumber('0%'), 0)
  assert.deepEqual(dashboardWorkflow.parseDashboardPeriodRange('统计周期：12-16 至 12-22'), {
    rangeText: '统计周期：12-16 至 12-22',
    startDateText: '12-16',
    endDateText: '12-22',
  })
  assert.deepEqual(dashboardWorkflow.parseDashboardPeriodRange('统计周期时间：2026/1/6 到 2026/1/12'), {
    rangeText: '统计周期时间：2026/1/6 到 2026/1/12',
    startDateText: '2026-01-06',
    endDateText: '2026-01-12',
  })
  assert.deepEqual(dashboardWorkflow.parseDashboardPeriodRange('统计周期 12月6日～12月12日'), {
    rangeText: '统计周期 12月6日～12月12日',
    startDateText: '12-06',
    endDateText: '12-12',
  })
  assert.equal(dashboardWorkflow.parseDashboardPeriodRange('发布于 12-16 至 12-22'), null)

  assert.deepEqual(inboxWorkflow.normalizeCommentInboxParams(undefined), {
    limit: { notes: 10, comments: 1000 },
  })
  assert.deepEqual(inboxWorkflow.normalizeCommentInboxParams({ limit: { notes: 3.9, comments: 200 } }), {
    limit: { notes: 3, comments: 200 },
  })
  assert.throws(
    () => inboxWorkflow.normalizeCommentInboxParams({ limit: { comments: 0 } }),
    error => error?.code === 'INVALID_PARAMS',
  )
  assert.equal(inboxWorkflow.parseCommentMetricNumber('2'), 2)

  assert.match(dashboardSource, /AUTH_REQUIRED/)
  assert.match(dashboardSource, /CREATOR_ACCESS_REQUIRED/)
  assert.match(dashboardSource, /PAGE_CHANGED/)
  assert.match(dashboardSource, /grouped-note-data-group/)
  assert.match(dashboardSource, /note-card__stat/)
  assert.match(dashboardSource, /netFollowerGain/)
  assert.match(dashboardSource, /coverClickRatePercent/)
  assert.match(dashboardSource, /humanClick/)
  assert.match(dashboardSource, /mouse\.wheel/)
  assert.match(dashboardSource, /waitForHomeMetrics/)

  assert.match(inboxSource, /AUTH_REQUIRED/)
  assert.match(inboxSource, /CREATOR_ACCESS_REQUIRED/)
  assert.match(inboxSource, /PAGE_CHANGED/)
  assert.match(inboxSource, /comment-manager__reply/)
  assert.match(inboxSource, /data-comment-id/)
  assert.match(inboxSource, /repliedByOwner/)
  assert.match(inboxSource, /unreplied/)
  assert.match(inboxSource, /展开\.\*回复/)
  assert.match(inboxSource, /humanClick/)
  assert.match(inboxSource, /mouse\.wheel/)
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

  const [savePaths, publishPaths, replyPaths, deleteNotePaths] = [
    workflowVersionPaths('save-note-draft'),
    workflowVersionPaths('publish-note'),
    workflowVersionPaths('reply-to-comment'),
    workflowVersionPaths('delete-note'),
  ]
  const [saveSource, publishSource, replySource, deleteNoteSource] = await Promise.all([
    readFile(savePaths.workflowPath, 'utf8'),
    readFile(publishPaths.workflowPath, 'utf8'),
    readFile(replyPaths.workflowPath, 'utf8'),
    readFile(deleteNotePaths.workflowPath, 'utf8'),
  ])
  const [saveWorkflow, publishWorkflow, replyWorkflow, deleteNoteWorkflow] = await Promise.all([
    import(`${pathToFileURL(savePaths.workflowPath).href}?write-contract=${Date.now()}`),
    import(`${pathToFileURL(publishPaths.workflowPath).href}?write-contract=${Date.now()}`),
    import(`${pathToFileURL(replyPaths.workflowPath).href}?write-contract=${Date.now()}`),
    import(`${pathToFileURL(deleteNotePaths.workflowPath).href}?write-contract=${Date.now()}`),
  ])
  const editPaths = workflowVersionPaths('edit-note')
  const [editSource, editWorkflow] = await Promise.all([
    readFile(editPaths.workflowPath, 'utf8'),
    import(`${pathToFileURL(editPaths.workflowPath).href}?write-contract=${Date.now()}`),
  ])

  assert.equal(typeof saveWorkflow.default, 'function')
  assert.equal(typeof publishWorkflow.default, 'function')
  assert.equal(typeof replyWorkflow.default, 'function')
  assert.equal(typeof deleteNoteWorkflow.default, 'function')
  assert.equal(typeof editWorkflow.default, 'function')
  assert.equal(saveWorkflow.mediaUploadName(0, 'png'), 'xhs-media-01.png')
  assert.equal(saveWorkflow.mediaUploadName(1, 'png'), 'xhs-media-02.png')
  assert.equal(publishWorkflow.mediaUploadName(0, 'png'), 'xhs-media-01.png')
  assert.equal(publishWorkflow.mediaUploadName(1, 'jpeg'), 'xhs-media-02.jpg')
  assert.equal(
    publishWorkflow.normalizeEditableText('\u00a0第一段\u200b  \r\n\r\n第二段\t'),
    '第一段\n\n第二段',
  )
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
  assert.deepEqual(publishWorkflow.normalizeNoteWriteParams({
    title: 't',
    content: 'c',
    media: ['/tmp/a.png'],
    miniTool: {
      appId: ' 6B2A1A2CBDB45500156010E0 ',
      expectedName: ' 转转护盾 ',
      expectedSlogan: ' 转手机，守住中心 ',
    },
    verificationQrOut: '/tmp/publish-note-verification.png',
  }).miniTool, {
    appId: '6b2a1a2cbdb45500156010e0',
    expectedName: '转转护盾',
    expectedSlogan: '转手机，守住中心',
  })
  assert.equal(publishWorkflow.normalizeNoteWriteParams({
    title: 't',
    content: 'c',
    media: ['/tmp/a.png'],
    verificationQrOut: '/tmp/publish-note-verification.png',
  }).verificationQrOut, '/tmp/publish-note-verification.png')
  assert.throws(
    () => publishWorkflow.normalizeNoteWriteParams({
      title: 't',
      content: 'c',
      media: ['/tmp/a.png'],
      verificationQrOut: 'relative-qr.png',
    }),
    error => error?.code === 'INVALID_PARAMS' && error?.details?.field === 'verificationQrOut',
  )
  assert.equal(publishWorkflow.normalizeNoteWriteParams({
    title: 't',
    content: 'c',
    media: ['/tmp/a.png'],
  }).miniTool, null)
  assert.throws(
    () => publishWorkflow.normalizeNoteWriteParams({
      title: 't',
      content: 'c',
      media: ['/tmp/a.png'],
      miniTool: { appId: 'not-an-app-id', expectedName: '转转护盾' },
    }),
    error => error?.code === 'INVALID_PARAMS' && error?.details?.field === 'miniTool.appId',
  )
  assert.throws(
    () => publishWorkflow.normalizeNoteWriteParams({
      title: 't',
      content: 'c',
      media: ['/tmp/a.png'],
      miniTool: { appId: '6b2a1a2cbdb45500156010e0', expectedName: '转转护盾', unexpected: true },
    }),
    error => error?.code === 'INVALID_PARAMS' && /unsupported field/.test(error.message),
  )
  assert.deepEqual(editWorkflow.normalizeEditNoteParams({
    noteId: ' 6b29b8f3000000002801244f ',
    title: ' 新标题 ',
    content: '完整正文',
    tags: ['AI', '科技新闻'],
  }), {
    noteId: '6b29b8f3000000002801244f',
    title: '新标题',
    content: '完整正文',
    tags: ['AI', '科技新闻'],
    dryRun: true,
  })
  assert.throws(
    () => editWorkflow.normalizeEditNoteParams({
      noteId: 'https://www.xiaohongshu.com/explore/6b29b8f3000000002801244f',
      title: 't',
      content: 'c',
    }),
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
  assert.deepEqual(deleteNoteWorkflow.normalizeDeleteNoteParams({
    noteId: ' 6b29e5a4000000000d005c71 ',
    expectedTitle: ' 测试标题 ',
  }), {
    noteId: '6b29e5a4000000000d005c71',
    expectedTitle: '测试标题',
    dryRun: true,
  })
  assert.throws(
    () => deleteNoteWorkflow.normalizeDeleteNoteParams({ noteId: '../note' }),
    error => error?.code === 'INVALID_PARAMS',
  )

  assert.match(saveSource, /dryRun: params\.dryRun !== false/)
  assert.match(publishSource, /dryRun: params\.dryRun !== false/)
  assert.match(replySource, /dryRun: params\.dryRun !== false/)
  assert.match(saveSource, /DRAFT_SAVE_FAILED/)
  assert.match(saveSource, /moveEditorCaretToEnd\(page\)/)
  assert.match(saveSource, /Meta\+A/)
  assert.match(saveSource, /ArrowRight/)
  assert.match(saveSource, /tagsAtEnd/)
  assert.match(saveSource, /previous\.textContent\.endsWith\('\\u00a0'\)/)
  assert.match(saveSource, /dispatchEvent\(new CustomEvent\('save'/)
  assert.match(saveSource, /prepareMediaUploads/)
  assert.match(saveSource, /setInputFiles\('input\.upload-input', uploads\)/)
  assert.doesNotMatch(saveSource, /setInputFiles\('input\.upload-input', normalized\.media\)/)
  assert.doesNotMatch(saveSource, /dispatchEvent\(new CustomEvent\('publish'/)
  assert.match(publishSource, /PUBLISH_FAILED/)
  assert.match(publishSource, /Array\.from\(editor\?\.children \|\| \[\]\)/)
  assert.match(publishSource, /\.join\('\\n'\)/)
  assert.match(publishSource, /moveEditorCaretToEnd\(page\)/)
  assert.match(publishSource, /Meta\+A/)
  assert.match(publishSource, /ArrowRight/)
  assert.match(publishSource, /tagsAtEnd/)
  assert.match(publishSource, /previous\.textContent\.endsWith\('\\u00a0'\)/)
  assert.match(publishSource, /dispatchEvent\(new CustomEvent\('publish'/)
  assert.match(publishSource, /prepareMediaUploads/)
  assert.match(publishSource, /setInputFiles\('input\.upload-input', uploads\)/)
  assert.match(publishSource, /createMiniToolListCollector/)
  assert.match(publishSource, /MINI_TOOL_LIST_PATH/)
  assert.match(publishSource, /MINI_TOOL_NOT_FOUND/)
  assert.match(publishSource, /MINI_TOOL_TARGET_MISMATCH/)
  assert.match(publishSource, /MINI_TOOL_SELECTION_FAILED/)
  assert.match(publishSource, /apps-card-select/)
  assert.match(publishSource, /cmts-capsules \.redapp-card/)
  assert.match(publishSource, /attachMiniTool\(page, normalized\.miniTool, miniToolCollector, log\)/)
  assert.match(publishSource, /miniTool: miniToolAttachment/)
  assert.doesNotMatch(publishSource, /setInputFiles\('input\.upload-input', normalized\.media\)/)
  assert.doesNotMatch(publishSource, /String\(editor\?\.innerText/)
  assert.doesNotMatch(publishSource, /dispatchEvent\(new CustomEvent\('save'/)
  assert.doesNotMatch(publishSource, /save-note-draft/)
  assert.match(editSource, /dryRun: params\.dryRun !== false/)
  assert.match(editSource, /NOTE_NOT_FOUND/)
  assert.match(editSource, /NOTE_UPDATE_FAILED/)
  assert.match(editSource, /NOTE_UPDATE_VERIFY_FAILED/)
  assert.match(editSource, /moveEditorCaretToEnd\(page\)/)
  assert.match(editSource, /Meta\+A/)
  assert.match(editSource, /ArrowRight/)
  assert.match(editSource, /tagsAtEnd/)
  assert.match(editSource, /editor\?\.querySelectorAll\('\.tiptap-topic'\)/)
  assert.match(editSource, /dispatchEvent\(new CustomEvent\('publish'/)
  assert.doesNotMatch(editSource, /dispatchEvent\(new CustomEvent\('save'/)
  assert.doesNotMatch(editSource, /save-note-draft/)
  assert.doesNotMatch(editSource, /String\(editor\?\.innerText/)
  assert.match(replySource, /COMMENT_NOT_FOUND/)
  assert.match(replySource, /REPLY_FAILED/)
  assert.match(replySource, /get-post-detail --version 1/)
  assert.match(deleteNoteSource, /NOTE_NOT_FOUND/)
  assert.match(deleteNoteSource, /NOTE_TARGET_MISMATCH/)
  assert.match(deleteNoteSource, /NOTE_DELETE_FAILED/)
  assert.match(deleteNoteSource, /note-card__action-btn--del/)
  assert.match(deleteNoteSource, /tooltip/i)
  assert.match(deleteNoteSource, /creator_note_manager_card_absence/)
})
