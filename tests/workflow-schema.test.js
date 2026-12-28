import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const schemaUrl = new URL('../migrations/xhs-weekend-script.params.schema.json', import.meta.url)
const authorizeSessionSchemaUrl = new URL('../migrations/authorize-session.params.schema.json', import.meta.url)
const checkSessionSchemaUrl = new URL('../migrations/check-session.params.schema.json', import.meta.url)
const postDetailSchemaUrl = new URL('../migrations/get-post-detail.params.schema.json', import.meta.url)
const accountProfileSchemaUrl = new URL('../migrations/get-account-profile.params.schema.json', import.meta.url)
const accountInfoSchemaUrl = new URL('../migrations/get-account-info.params.schema.json', import.meta.url)
const accountDashboardSchemaUrl = new URL('../migrations/get-account-dashboard.params.schema.json', import.meta.url)
const commentInboxSchemaUrl = new URL('../migrations/get-comment-inbox.params.schema.json', import.meta.url)
const listDraftSchemaUrl = new URL('../migrations/list-note-drafts.params.schema.json', import.meta.url)
const deleteNoteSchemaUrl = new URL('../migrations/delete-note.params.schema.json', import.meta.url)
const deleteDraftSchemaUrl = new URL('../migrations/delete-note-draft.params.schema.json', import.meta.url)
const saveDraftSchemaUrl = new URL('../migrations/save-note-draft.params.schema.json', import.meta.url)
const publishNoteSchemaUrl = new URL('../migrations/publish-note.params.schema.json', import.meta.url)
const editNoteSchemaUrl = new URL('../migrations/edit-note.params.schema.json', import.meta.url)
const replySchemaUrl = new URL('../migrations/reply-to-comment.params.schema.json', import.meta.url)
const readmeUrl = new URL('../README.md', import.meta.url)
const skillUrl = new URL('../skills/xhs/SKILL.md', import.meta.url)
const workflowNames = [
  'authorize-session',
  'check-session',
  'search-keyword-posts-comments',
  'get-post-detail',
  'get-account-profile',
  'get-account-info',
  'get-account-dashboard',
  'get-comment-inbox',
  'list-note-drafts',
  'delete-note',
  'delete-note-draft',
  'edit-note',
  'save-note-draft',
  'publish-note',
  'reply-to-comment',
]

test('search workflow params schema documents normalized limits and caps', async () => {
  const schema = JSON.parse(await readFile(schemaUrl, 'utf8'))
  const limit = schema.properties.limit

  assert.equal(limit.type, 'object')
  assert.deepEqual(limit.default, { posts: 5, comments: 10, replies: 20 })
  assert.deepEqual(
    Object.fromEntries(Object.entries(limit.properties).map(([key, value]) => [key, value.default])),
    { posts: 5, comments: 10, replies: 20 },
  )
  assert.deepEqual(
    Object.fromEntries(Object.entries(limit.properties).map(([key, value]) => [key, value.maximum])),
    { posts: 10, comments: 30, replies: 50 },
  )
  assert.equal(limit.additionalProperties, false)
  assert.equal(Object.hasOwn(limit.properties, 'media'), false)
  assert.equal(Object.hasOwn(limit.default, 'media'), false)
  for (const definition of Object.values(limit.properties)) {
    assert.equal(definition.type, 'integer')
    assert.equal(definition.minimum, 1)
  }
  assert.equal(Object.hasOwn(schema.properties, 'commentLimit'), false)
  assert.equal(schema.properties.expandReplies.default, true)
})

test('authorization workflow schema accepts an empty object only', async () => {
  const schema = JSON.parse(await readFile(authorizeSessionSchemaUrl, 'utf8'))
  assert.equal(schema.type, 'object')
  assert.deepEqual(schema.properties, {})
  assert.equal(schema.additionalProperties, false)
  assert.match(schema.description, /cropped QR-code PNG|Playwright CLI/i)
})

test('publish-note schema accepts one exact optional mini-tool attachment', async () => {
  const schema = JSON.parse(await readFile(publishNoteSchemaUrl, 'utf8'))
  const miniTool = schema.properties.miniTool

  assert.equal(miniTool.type, 'object')
  assert.deepEqual(miniTool.required, ['appId', 'expectedName'])
  assert.equal(miniTool.additionalProperties, false)
  assert.equal(miniTool.properties.appId.type, 'string')
  assert.equal(miniTool.properties.appId.pattern, '^[0-9a-fA-F]{24}$')
  assert.equal(miniTool.properties.expectedName.maxLength, 14)
  assert.equal(miniTool.properties.expectedSlogan.maxLength, 14)
  assert.match(miniTool.description, /AppID|name|slogan/i)
  assert.equal(schema.properties.verificationQrOut.type, 'string')
  assert.equal(schema.properties.verificationQrOut.maxLength, 4096)
  assert.equal(schema.properties.verificationQrOut.pattern, '^(?:/|[A-Za-z]:[\\\\/])')
  assert.match(schema.properties.verificationQrOut.description, /cropped QR PNG|full-page screenshot/i)
  assert.match(schema.properties.dryRun.description, /mini tool/i)
  assert.match(schema.properties.dryRun.description, /verification_required/)
})

test('account info workflow schema accepts an empty object only', async () => {
  const schema = JSON.parse(await readFile(accountInfoSchemaUrl, 'utf8'))
  assert.equal(schema.type, 'object')
  assert.deepEqual(schema.properties, {})
  assert.equal(schema.additionalProperties, false)
  assert.match(schema.description, /logged-in|identity/i)
})

test('dashboard and comment inbox schemas bound periods, notes, and comments', async () => {
  const dashboard = JSON.parse(await readFile(accountDashboardSchemaUrl, 'utf8'))
  const inbox = JSON.parse(await readFile(commentInboxSchemaUrl, 'utf8'))

  assert.deepEqual(dashboard.properties.period.enum, ['7d', '30d'])
  assert.equal(dashboard.properties.period.default, '7d')
  assert.deepEqual(dashboard.properties.limit.default, { notes: 1000 })
  assert.equal(dashboard.properties.limit.properties.notes.minimum, 1)
  assert.equal(dashboard.properties.limit.properties.notes.maximum, 1000)
  assert.equal(dashboard.properties.limit.additionalProperties, false)
  assert.equal(dashboard.additionalProperties, false)

  assert.deepEqual(inbox.properties.limit.default, { notes: 10, comments: 1000 })
  assert.equal(inbox.properties.limit.properties.notes.minimum, 1)
  assert.equal(inbox.properties.limit.properties.notes.maximum, 30)
  assert.equal(inbox.properties.limit.properties.comments.minimum, 1)
  assert.equal(inbox.properties.limit.properties.comments.maximum, 1000)
  assert.equal(inbox.properties.limit.additionalProperties, false)
  assert.equal(inbox.additionalProperties, false)
})

test('published-note deletion requires an exact note id and defaults to dry-run', async () => {
  const schema = JSON.parse(await readFile(deleteNoteSchemaUrl, 'utf8'))
  assert.deepEqual(schema.required, ['noteId'])
  assert.equal(schema.properties.noteId.minLength, 1)
  assert.equal(schema.properties.noteId.maxLength, 128)
  assert.match(schema.properties.noteId.pattern, /A-Za-z0-9/)
  assert.equal(schema.properties.expectedTitle.maxLength, 100)
  assert.equal(schema.properties.dryRun.default, true)
  assert.match(schema.properties.dryRun.description, /permanently deletes|--confirm-write/i)
  assert.equal(schema.additionalProperties, false)
})

test('draft list and delete workflows document complete inventory and exact approval targets', async () => {
  const listDraft = JSON.parse(await readFile(listDraftSchemaUrl, 'utf8'))
  const deleteDraft = JSON.parse(await readFile(deleteDraftSchemaUrl, 'utf8'))

  for (const schema of [listDraft, deleteDraft]) {
    assert.equal(schema.additionalProperties, false)
  }
  assert.equal(listDraft.properties.kind.default, 'all')
  assert.deepEqual(listDraft.properties.kind.enum, ['all', 'video', 'image', 'article', 'audio'])
  assert.deepEqual(listDraft.properties.limit.default, { drafts: 1000 })
  assert.equal(listDraft.properties.limit.additionalProperties, false)
  assert.equal(listDraft.properties.limit.properties.drafts.minimum, 1)
  assert.equal(listDraft.properties.limit.properties.drafts.maximum, 1000)
  assert.equal(listDraft.properties.offset.minimum, 0)
  assert.equal(listDraft.properties.offset.maximum, 100000)
  assert.match(listDraft.properties.limit.properties.drafts.description, /Media.*complete|never capped/i)

  assert.deepEqual(deleteDraft.required, ['draftId'])
  assert.equal(deleteDraft.properties.draftId.minLength, 1)
  assert.equal(deleteDraft.properties.draftId.maxLength, 256)
  assert.deepEqual(deleteDraft.properties.kind.enum, ['video', 'image', 'article', 'audio'])
  assert.equal(deleteDraft.properties.dryRun.default, true)
  assert.match(deleteDraft.properties.dryRun.description, /explicit owner approval/)
  assert.match(deleteDraft.properties.dryRun.description, /--confirm-write/)
})

test('new read workflows document required inputs, defaults, and caps', async () => {
  const checkSession = JSON.parse(await readFile(checkSessionSchemaUrl, 'utf8'))
  const postDetail = JSON.parse(await readFile(postDetailSchemaUrl, 'utf8'))
  const accountProfile = JSON.parse(await readFile(accountProfileSchemaUrl, 'utf8'))

  assert.equal(checkSession.additionalProperties, false)
  assert.equal(checkSession.properties.expectedProfileId.type, 'string')
  assert.equal(checkSession.properties.expectedProfileId.minLength, 1)
  assert.equal(Object.hasOwn(checkSession, 'required'), false)

  assert.deepEqual([...postDetail.required].sort(), ['postId', 'searchKeyword'])
  assert.equal(postDetail.properties.postId.minLength, 1)
  assert.equal(postDetail.properties.searchKeyword.minLength, 1)
  assert.equal(postDetail.properties.title.type, 'string')
  assert.deepEqual(postDetail.properties.limit.default, { comments: 10, replies: 20 })
  assert.deepEqual(
    Object.fromEntries(Object.entries(postDetail.properties.limit.properties).map(([key, value]) => [key, value.maximum])),
    { comments: 30, replies: 50 },
  )
  assert.equal(postDetail.properties.limit.additionalProperties, false)
  assert.equal(Object.hasOwn(postDetail.properties.limit.properties, 'media'), false)
  assert.equal(postDetail.properties.expandReplies.default, true)

  assert.equal(accountProfile.properties.profileUrl.type, 'string')
  assert.equal(Object.hasOwn(accountProfile, 'required'), false)
  assert.deepEqual(accountProfile.properties.limit.default, { notes: 10 })
  assert.equal(accountProfile.properties.limit.properties.notes.minimum, 1)
  assert.equal(accountProfile.properties.limit.properties.notes.maximum, 30)
  assert.equal(accountProfile.properties.limit.additionalProperties, false)
  assert.equal(accountProfile.additionalProperties, true)
})

test('write workflows require complete note content or exact reply targets and default to dry-run', async () => {
  const saveDraft = JSON.parse(await readFile(saveDraftSchemaUrl, 'utf8'))
  const publishNote = JSON.parse(await readFile(publishNoteSchemaUrl, 'utf8'))
  const editNote = JSON.parse(await readFile(editNoteSchemaUrl, 'utf8'))
  const reply = JSON.parse(await readFile(replySchemaUrl, 'utf8'))

  for (const schema of [saveDraft, publishNote]) {
    assert.deepEqual([...schema.required].sort(), ['content', 'media', 'title'])
    assert.equal(schema.properties.title.minLength, 1)
    assert.equal(schema.properties.title.maxLength, 20)
    assert.equal(schema.properties.content.minLength, 1)
    assert.equal(schema.properties.content.maxLength, 1000)
    assert.equal(schema.properties.tags.maxItems, 10)
    assert.equal(schema.properties.tags.uniqueItems, true)
    assert.equal(schema.properties.tags.items.maxLength, 30)
    assert.equal(schema.properties.media.minItems, 1)
    assert.equal(schema.properties.media.maxItems, 18)
    assert.match(schema.properties.media.items.pattern, /A-Za-z/)
    assert.match(schema.properties.media.description, /32 MiB/)
    assert.equal(schema.properties.dryRun.default, true)
    assert.equal(schema.additionalProperties, false)
  }

  assert.deepEqual([...editNote.required].sort(), ['content', 'noteId', 'title'])
  assert.equal(editNote.properties.noteId.minLength, 1)
  assert.equal(editNote.properties.noteId.maxLength, 128)
  assert.match(editNote.properties.noteId.pattern, /A-Za-z0-9/)
  assert.equal(editNote.properties.title.maxLength, 20)
  assert.equal(editNote.properties.content.maxLength, 1000)
  assert.equal(editNote.properties.tags.maxItems, 10)
  assert.equal(editNote.properties.tags.uniqueItems, true)
  assert.equal(Object.hasOwn(editNote.properties, 'media'), false)
  assert.equal(editNote.properties.dryRun.default, true)
  assert.match(editNote.properties.dryRun.description, /preserv|--confirm-write/i)
  assert.equal(editNote.additionalProperties, false)

  assert.deepEqual([...reply.required].sort(), ['commentId', 'postId', 'replyText', 'searchKeyword'])
  assert.equal(reply.properties.postId.maxLength, 128)
  assert.equal(reply.properties.searchKeyword.maxLength, 500)
  assert.equal(reply.properties.commentId.maxLength, 256)
  assert.match(reply.properties.commentId.description, /DOM id|returned by get-post-detail/)
  assert.equal(reply.properties.replyText.maxLength, 1000)
  assert.equal(reply.properties.dryRun.default, true)
  assert.equal(reply.additionalProperties, false)
})

test('README and DSH skill document all fifteen workflows, write approval, JSON output, and errors', async () => {
  const readme = await readFile(readmeUrl, 'utf8')
  const skill = await readFile(skillUrl, 'utf8')

  for (const document of [readme, skill]) {
    for (const workflowName of workflowNames) {
      assert.match(document, new RegExp(workflowName))
    }
    assert.doesNotMatch(document, /popular-first-level/)
    assert.doesNotMatch(document, /--json\b/)
    assert.match(document, /xhs list/)
    assert.match(document, /xhs install/)
    assert.match(document, /error\.retryable|error\.hint|error\.details/)
    assert.match(document, /AUTH_REQUIRED/)
    assert.match(document, /CAPTCHA_REQUIRED/)
    assert.match(document, /POST_NOT_FOUND/)
    assert.match(document, /ACCOUNT_NOT_FOUND/)
    assert.match(document, /PAGE_CHANGED/)
    assert.match(document, /BUNDLED_WORKFLOW_CONFLICT/)
    assert.match(document, /JSON/)
    assert.match(document, /duplicate|alias/i)
    assert.match(document, /--confirm-write/)
    assert.match(document, /APPROVAL_REQUIRED/)
    assert.match(document, /dryRun/)
  }
  assert.match(readme, /exactly one canonical JSON document|exactly one JSON document/)
  assert.match(skill, /exactly one JSON document/)
})
