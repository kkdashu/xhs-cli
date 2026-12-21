import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const schemaUrl = new URL('../migrations/xhs-weekend-script.params.schema.json', import.meta.url)
const readmeUrl = new URL('../README.md', import.meta.url)
const skillUrl = new URL('../skills/xhscli/SKILL.md', import.meta.url)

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

test('README and DSH skill document JSON-only output and only the supported workflow', async () => {
  const readme = await readFile(readmeUrl, 'utf8')
  const skill = await readFile(skillUrl, 'utf8')

  for (const document of [readme, skill]) {
    assert.match(document, /search-keyword-posts-comments/)
    assert.doesNotMatch(document, /popular-first-level/)
    assert.doesNotMatch(document, /--json\b/)
    assert.match(document, /error\.retryable|error\.hint|error\.details/)
  }
  assert.match(readme, /exactly one canonical JSON document|exactly one JSON document/)
  assert.match(skill, /exactly one JSON document/)
})
