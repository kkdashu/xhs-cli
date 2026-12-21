import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { resolveRuntimeConfig } from '../src/config.js'

const workflowName = 'search-keyword-posts-comments'
const config = resolveRuntimeConfig({ cwd: resolve('.'), env: process.env })
const workflowsDirectory = join(config.storeRoot, 'sites', config.site, 'workflows')
const workflowDirectory = join(config.storeRoot, 'sites', config.site, 'workflows', workflowName)
const versionsDirectory = join(workflowDirectory, 'versions')
const workflowPath = join(versionsDirectory, '1', 'workflow.mjs')
const manifestPath = join(versionsDirectory, '1', 'manifest.json')

test('the real store contains only search-keyword-posts-comments@1 with complete media support', async t => {
  let workflowEntries
  let source
  try {
    workflowEntries = await readdir(workflowsDirectory, { withFileTypes: true })
    source = await readFile(workflowPath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      t.skip(`real Harness workflow store is unavailable: ${workflowPath}`)
      return
    }
    throw error
  }

  assert.deepEqual(
    workflowEntries
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => entry.name)
      .sort(),
    [workflowName],
  )
  assert.deepEqual(await readdir(versionsDirectory), ['1'])
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const mediaLimit = manifest.paramsSchema?.properties?.limit
  assert.equal(mediaLimit?.additionalProperties, false)
  assert.equal(Object.hasOwn(mediaLimit?.properties || {}, 'media'), false)
  assert.deepEqual(mediaLimit?.default, { posts: 5, comments: 10, replies: 20 })

  const workflow = await import(`${pathToFileURL(workflowPath).href}?contract=${Date.now()}`)

  assert.deepEqual(workflow.normalizeWorkflowLimits({}), {
    posts: 5,
    comments: 10,
    replies: 20,
  })
  assert.deepEqual(workflow.normalizeWorkflowLimits({
    limit: { posts: 2, comments: 2, replies: 2, media: 1 },
  }), {
    posts: 2,
    comments: 2,
    replies: 2,
  })

  const items = Array.from({ length: 75 }, (_, index) => ({ index }))
  const media = workflow.createMediaAccounting(items)
  assert.equal(media.returned, 75)
  assert.equal(media.total, 75)
  assert.equal(media.truncated, false)
  assert.deepEqual(media.items, items)
  assert.equal(Object.hasOwn(media, 'limit'), false)

  assert.doesNotMatch(source, /limits\.media/)
  assert.doesNotMatch(source, /mediaItems\.slice\s*\(/)
  assert.match(source, /const mediaItems = sortedGalleryIndexes\.map/)
  assert.match(source, /noteDetailMap/)
  assert.match(source, /masterUrl/)
  assert.match(source, /posterUrl/)
  assert.match(source, /mediaComplete:/)
})
