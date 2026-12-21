import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const schemaUrl = new URL('../migrations/xhs-weekend-script.params.schema.json', import.meta.url)
const checkSessionSchemaUrl = new URL('../migrations/check-session.params.schema.json', import.meta.url)
const postDetailSchemaUrl = new URL('../migrations/get-post-detail.params.schema.json', import.meta.url)
const accountProfileSchemaUrl = new URL('../migrations/get-account-profile.params.schema.json', import.meta.url)
const readmeUrl = new URL('../README.md', import.meta.url)
const skillUrl = new URL('../skills/xhscli/SKILL.md', import.meta.url)
const workflowNames = [
  'check-session',
  'search-keyword-posts-comments',
  'get-post-detail',
  'get-account-profile',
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

test('README and DSH skill document all four workflows, JSON output, and actionable errors', async () => {
  const readme = await readFile(readmeUrl, 'utf8')
  const skill = await readFile(skillUrl, 'utf8')

  for (const document of [readme, skill]) {
    for (const workflowName of workflowNames) {
      assert.match(document, new RegExp(workflowName))
    }
    assert.doesNotMatch(document, /popular-first-level/)
    assert.doesNotMatch(document, /--json\b/)
    assert.match(document, /xhscli list/)
    assert.match(document, /error\.retryable|error\.hint|error\.details/)
    assert.match(document, /AUTH_REQUIRED/)
    assert.match(document, /CAPTCHA_REQUIRED/)
    assert.match(document, /POST_NOT_FOUND/)
    assert.match(document, /ACCOUNT_NOT_FOUND/)
    assert.match(document, /PAGE_CHANGED/)
    assert.match(document, /JSON/)
    assert.match(document, /duplicate|alias/i)
  }
  assert.match(readme, /exactly one canonical JSON document|exactly one JSON document/)
  assert.match(skill, /exactly one JSON document/)
})
