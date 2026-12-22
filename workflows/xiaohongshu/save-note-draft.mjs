const PUBLISH_IMAGE_URL = 'https://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image'
const PUBLISH_IMAGE_ENTRY_URL = 'http://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image'
const DRAFT_DATABASE = 'draft-database-v1'
const DRAFT_STORE = 'image-draft'
const MAX_TITLE_CHARS = 20
const MAX_CONTENT_CHARS = 1000
const MAX_TAGS = 10
const MAX_TAG_CHARS = 30
const MAX_MEDIA_FILES = 18
const MAX_MEDIA_BYTES = 32 * 1024 * 1024
const MEDIA_FORMATS = Object.freeze({
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.png': 'png',
  '.webp': 'webp',
})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1))
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum))

const humanClickPoint = async (page, point) => {
  const targetX = point.x + (Math.random() - 0.5) * 4
  const targetY = point.y + (Math.random() - 0.5) * 4
  const startX = Math.max(1, targetX - randomInteger(28, 76))
  const startY = Math.max(1, targetY - randomInteger(14, 46))
  const steps = randomInteger(6, 10)
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps
    await page.cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: startX + (targetX - startX) * progress,
      y: startY + (targetY - startY) * progress + Math.sin(progress * Math.PI) * randomInteger(-8, 8),
    })
    await humanPause(35, 75)
  }
  await humanPause(90, 210)
  await page.cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: targetX, y: targetY, button: 'left', clickCount: 1,
  })
  await humanPause(70, 140)
  await page.cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: targetX, y: targetY, button: 'left', clickCount: 1,
  })
  await humanPause(220, 480)
}

const humanClick = async (page, target) => {
  const locator = typeof target === 'string' ? page.locator(target).first() : target
  await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined)
  await humanPause(250, 550)
  const box = await locator.boundingBox().catch(() => null)
  if (box) {
    await humanClickPoint(page, {
      x: box.x + box.width * (0.35 + Math.random() * 0.3),
      y: box.y + box.height * (0.35 + Math.random() * 0.3),
    })
    return
  }
  await locator.click({ delay: randomInteger(70, 140) })
  await humanPause(260, 520)
}

const humanFill = async (page, selector, value) => {
  const target = page.locator(selector).first()
  await humanClick(page, target)
  await target.fill('')
  await humanPause(90, 190)
  await target.fill(value)
  await humanPause(220, 460)
}

const humanGoto = async (page, url) => {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await humanPause(750, 1350)
  return response
}

async function denyGeolocationPermission(page) {
  const { targetInfo } = await page.cdp('Target.getTargetInfo')
  await page.cdp('Browser.setPermission', {
    permission: { name: 'geolocation' },
    setting: 'denied',
    origin: 'https://creator.xiaohongshu.com',
    browserContextId: targetInfo.browserContextId,
  })
}

async function openCreatorImageEditor(page, phase) {
  try {
    // The official HTTP entry redirects to HTTPS and avoids a fresh browser tab stalling on direct HTTPS.
    await humanGoto(page, PUBLISH_IMAGE_ENTRY_URL)
  } catch (error) {
    throw codedError(
      'CREATOR_NAVIGATION_FAILED',
      'Could not open the Xiaohongshu creator center during ' + phase + '; check Playwright CLI Chrome connectivity and retry before saving any draft.',
      { phase, cause: error?.name || 'navigation_error' },
    )
  }
}

const isAbsolutePath = (value) => value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)
const extensionOf = (value) => {
  const slash = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'))
  const name = value.slice(slash + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

const codedError = (code, message, details = {}) => {
  const error = new Error(message)
  error.name = 'XiaohongshuWorkflowError'
  error.code = code
  error.details = details
  return error
}

export function normalizeNoteWriteParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with title, content, media, optional tags, and dryRun.')
  }
  if (params.dryRun !== undefined && typeof params.dryRun !== 'boolean') {
    throw codedError('INVALID_PARAMS', 'dryRun must be a boolean when provided; omit it or pass true for a read-only preflight.')
  }
  if (typeof params.title !== 'string' || !params.title.trim()) {
    throw codedError('INVALID_PARAMS', 'title must be a non-empty string of at most 20 characters.')
  }
  const title = params.title.trim()
  if (title.length > MAX_TITLE_CHARS) {
    throw codedError('INVALID_PARAMS', 'title must be at most 20 characters; shorten it and retry.')
  }
  if (typeof params.content !== 'string' || !params.content.trim()) {
    throw codedError('INVALID_PARAMS', 'content must be a non-empty complete note body of at most 1000 characters.')
  }
  if (params.content.length > MAX_CONTENT_CHARS) {
    throw codedError('INVALID_PARAMS', 'content must be at most 1000 characters; shorten it and retry.')
  }

  let tags = []
  if (params.tags !== undefined) {
    if (!Array.isArray(params.tags) || params.tags.length > MAX_TAGS) {
      throw codedError('INVALID_PARAMS', 'tags must be an array of at most 10 topic strings without a leading #.')
    }
    const seen = new Set()
    tags = params.tags.map((rawTag, index) => {
      if (typeof rawTag !== 'string') {
        throw codedError('INVALID_PARAMS', 'tags[' + index + '] must be a non-empty string without a leading #.')
      }
      const tag = rawTag.trim()
      if (!tag || tag.startsWith('#') || /[\r\n]/.test(tag) || tag.length > MAX_TAG_CHARS) {
        throw codedError('INVALID_PARAMS', 'tags[' + index + '] must be 1-30 characters, contain no line break, and omit the leading #.')
      }
      if (seen.has(tag)) {
        throw codedError('INVALID_PARAMS', 'tags must be unique; remove duplicate topic "' + tag + '".')
      }
      seen.add(tag)
      return tag
    })
  }

  if (!Array.isArray(params.media) || params.media.length === 0) {
    throw codedError('MEDIA_REQUIRED', 'media must contain at least one absolute local JPG, JPEG, PNG, or WebP path; no draft was saved.')
  }
  if (params.media.length > MAX_MEDIA_FILES) {
    throw codedError('INVALID_MEDIA_PATH', 'media may contain at most 18 images; reduce the list and retry.')
  }
  const media = params.media.map((path, index) => {
    if (typeof path !== 'string' || !path.trim() || !isAbsolutePath(path)) {
      throw codedError('INVALID_MEDIA_PATH', 'media[' + index + '] must be an absolute local file path; no draft was saved.')
    }
    return path
  })

  return {
    title,
    content: params.content,
    tags,
    media,
    dryRun: params.dryRun !== false,
  }
}

const hasValidSignature = (format, bytes) => {
  if (format === 'jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (format === 'png') {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    return bytes.length >= png.length && png.every((value, index) => bytes[index] === value)
  }
  if (format === 'webp') {
    return bytes.length >= 12
      && bytes.subarray(0, 4).toString('ascii') === 'RIFF'
      && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  return false
}

export async function validateLocalMedia(media) {
  const { open, stat } = await import('node:fs/promises')
  const files = []
  for (let index = 0; index < media.length; index += 1) {
    const path = media[index]
    const format = MEDIA_FORMATS[extensionOf(path)]
    if (!format) {
      throw codedError('INVALID_MEDIA_PATH', 'media[' + index + '] must use .jpg, .jpeg, .png, or .webp: ' + path, { path, reason: 'unsupported_format' })
    }
    let info
    try {
      info = await stat(path)
    } catch (error) {
      const reason = error?.code === 'ENOENT' ? 'file_not_found' : 'file_inaccessible'
      throw codedError('INVALID_MEDIA_PATH', 'Cannot read media[' + index + '] at ' + path + ' (' + reason + '); pass an existing readable absolute file path.', { path, reason })
    }
    if (!info.isFile()) {
      throw codedError('INVALID_MEDIA_PATH', 'media[' + index + '] is not a regular file: ' + path, { path, reason: 'not_file' })
    }
    if (info.size <= 0 || info.size > MAX_MEDIA_BYTES) {
      throw codedError('INVALID_MEDIA_PATH', 'media[' + index + '] must be nonzero and at most 32 MiB: ' + path, { path, bytes: info.size, maxBytes: MAX_MEDIA_BYTES, reason: 'invalid_size' })
    }
    let handle
    try {
      handle = await open(path, 'r')
      const buffer = Buffer.alloc(12)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      if (!hasValidSignature(format, buffer.subarray(0, bytesRead))) {
        throw codedError('INVALID_MEDIA_PATH', 'media[' + index + '] does not contain valid ' + format.toUpperCase() + ' image bytes: ' + path, { path, reason: 'invalid_signature' })
      }
    } catch (error) {
      if (error?.code === 'INVALID_MEDIA_PATH') throw error
      throw codedError('INVALID_MEDIA_PATH', 'Could not validate media[' + index + '] at ' + path + '; verify it is a readable image file.', { path, reason: 'read_failed' })
    } finally {
      await handle?.close().catch(() => undefined)
    }
    files.push({ index, path, format, bytes: info.size })
  }
  return files
}

const MEDIA_MIME_TYPES = Object.freeze({
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
})

export function mediaUploadName(index, format) {
  const extension = format === 'jpeg' ? 'jpg' : format
  return 'xhs-media-' + String(index + 1).padStart(2, '0') + '.' + extension
}

const prepareMediaUploads = async (files) => {
  const { readFile } = await import('node:fs/promises')
  const uploads = []
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]
    let buffer
    try {
      buffer = await readFile(file.path)
    } catch (error) {
      throw codedError('INVALID_MEDIA_PATH', 'Could not read media[' + index + '] for upload: ' + file.path, {
        path: file.path,
        reason: error?.code === 'ENOENT' ? 'file_not_found' : 'read_failed',
      })
    }
    uploads.push({
      name: mediaUploadName(index, file.format),
      mimeType: MEDIA_MIME_TYPES[file.format],
      buffer,
    })
  }
  return uploads
}

const inspectCreatorSurface = (page) => page.evaluate(() => {
  const text = String(document.body?.innerText || '')
  const verificationText = (text.match(/请完成安全验证|拖动滑块完成验证|人机验证|安全验证/) || [])[0] || null
  const accessText = (text.match(/无权限|暂无权限|没有权限|请先开通创作者|申请成为创作者|账号.*受限/) || [])[0] || null
  const loginText = (text.match(/扫码登录|手机号登录|请登录后继续|登录后发布/) || [])[0] || null
  const input = document.querySelector('input.upload-input[type="file"]')
  const accept = input?.getAttribute('accept') || ''
  const draftMatch = text.match(/草稿箱\((\d+)\)/)
  return {
    url: location.href,
    title: document.title || '',
    host: location.hostname,
    pathname: location.pathname,
    verificationText,
    accessText,
    loginText,
    loginUrl: /\/(?:login|signin|passport)(?:\/|$)/i.test(location.pathname),
    hasImageUpload: !!input && /jpg|jpeg|png|webp/i.test(accept),
    uploadMultiple: input?.hasAttribute('multiple') === true,
    hasImageTab: /target=image/.test(location.search) || text.includes('上传图文'),
    hasDraftBox: !!document.querySelector('.draft-title-box'),
    draftCount: draftMatch ? Number(draftMatch[1]) : null,
    bodyLength: text.length,
  }
})

const waitForCreatorSurface = async (page) => {
  let state = null
  for (let attempt = 0; attempt < 60; attempt += 1) {
    state = await inspectCreatorSurface(page)
    if (state.verificationText || state.accessText || state.loginText || state.loginUrl || state.hasImageUpload) return state
    await sleep(500)
  }
  return state
}

const assertCreatorReady = async (page, phase) => {
  const state = await waitForCreatorSurface(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry the workflow.')
  }
  if (state.loginUrl || state.loginText) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry the workflow during ' + phase + '.')
  }
  if (state.accessText || (state.host !== 'creator.xiaohongshu.com' && state.bodyLength > 0)) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot open the creator-center image-note workflow; verify creator access in Playwright CLI Chrome before retrying.')
  }
  if (!state.hasImageUpload || !state.hasImageTab || !state.hasDraftBox) {
    throw codedError('PAGE_CHANGED', 'The creator-center upload tab or draft box was not available during ' + phase + '; inspect the Xiaohongshu UI and repair save-note-draft@1 before retrying.')
  }
  return state
}

const readImageDrafts = (page) => page.evaluate(async ({ databaseName, storeName }) => {
  if (!('indexedDB' in window)) return { available: false, records: [] }
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    if (!database.objectStoreNames.contains(storeName)) return { available: false, records: [] }
    const records = await new Promise((resolve, reject) => {
      const request = database.transaction(storeName, 'readonly').objectStore(storeName).getAll()
      request.onsuccess = () => resolve(request.result || [])
      request.onerror = () => reject(request.error)
    })
    return {
      available: true,
      records: records.map((record) => {
        let content = record?.content
        if (typeof content === 'string') {
          try { content = JSON.parse(content) } catch { content = null }
        }
        const draftStore = content?.draftStore || content || {}
        const imageList = Array.isArray(draftStore.imgList) ? draftStore.imgList : []
        const hashTags = Array.isArray(draftStore.hashTag) ? draftStore.hashTag : []
        return {
          draftId: typeof record?.draftId === 'string' ? record.draftId : null,
          timeStamp: Number.isFinite(record?.timeStamp) ? record.timeStamp : null,
          title: typeof draftStore.title === 'string' ? draftStore.title : null,
          desc: typeof draftStore.desc === 'string' ? draftStore.desc : null,
          uploadedMedia: imageList.filter((item) => item && typeof item.fileId === 'string' && item.fileId.trim()).length,
          mediaEntries: imageList.length,
          tags: hashTags.map((item) => typeof item?.name === 'string' ? item.name : null).filter(Boolean),
        }
      }),
    }
  } finally {
    database.close()
  }
}, { databaseName: DRAFT_DATABASE, storeName: DRAFT_STORE })

const waitForEditor = async (page) => {
  let state = null
  for (let attempt = 0; attempt < 120; attempt += 1) {
    state = await page.evaluate(() => {
      const title = document.querySelector('input[placeholder="填写标题会有更多赞哦"]')
      const editor = document.querySelector('.tiptap-container .ProseMirror[contenteditable="true"]')
      const host = document.querySelector('xhs-publish-btn')
      const text = String(document.body?.innerText || '')
      const enabled = (name) => !host?.hasAttribute(name) || host.getAttribute(name) !== 'false'
      const disabled = (name) => !!host?.hasAttribute(name) && host.getAttribute(name) !== 'false'
      return {
        hasTitle: !!title,
        hasEditor: !!editor,
        hasActionHost: !!host,
        saveEnabled: !!host && enabled('is-save-draft') && !disabled('save-disabled'),
        uploadBusy: /上传中|正在上传|处理中/.test(text),
        uploadFailed: /图片上传失败|图片处理失败/.test(text),
      }
    })
    if (state.uploadFailed) {
      throw codedError('DRAFT_SAVE_FAILED', 'The creator center reported an image upload failure; verify the local media and retry save-note-draft only after approval.')
    }
    if (state.hasTitle && state.hasEditor && state.hasActionHost && state.saveEnabled && !state.uploadBusy) return state
    await sleep(500)
  }
  throw codedError('PAGE_CHANGED', 'The image-note editor did not mount after media selection; inspect the creator-center UI and repair save-note-draft@1 before retrying.')
}

const waitForTopicSelection = async (page, tag) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const position = await page.evaluate((expected) => {
      const root = document.getElementById('creator-editor-topic-container')
      if (!root) return null
      const target = Array.from(root.querySelectorAll('.item')).find((item) => {
        return Array.from(item.querySelectorAll('span')).some((span) => (span.textContent || '').trim() === '#' + expected)
      })
      if (!target) return null
      target.scrollIntoView({ block: 'nearest' })
      const rect = target.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }, tag)
    if (position) return position
    await sleep(250)
  }
  return null
}

const insertTags = async (page, tags) => {
  for (const tag of tags) {
    await humanClick(page, '#topicBtn')
    await page.keyboard.type(tag, { delay: randomInteger(55, 115) })
    await humanPause(180, 360)
    const position = await waitForTopicSelection(page, tag)
    if (!position) {
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" was not selectable in Xiaohongshu topic suggestions; use an existing exact topic or remove it before retrying.')
    }
    await humanClickPoint(page, position)
    try {
      await page.waitForFunction((expected) => {
          return Array.from(document.querySelectorAll('.tiptap-container .ProseMirror .tiptap-topic')).some((el) => {
          try {
            return JSON.parse(el.getAttribute('data-topic') || '{}')?.name === expected
          } catch {
            return String(el.textContent || '').replace(/\s+/g, ' ').trim().replace(/^#/, '') === expected
          }
        })
      }, tag, { timeout: 5000 })
    } catch {
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" did not resolve to an exact editor topic after selection; remove or correct it and retry save-note-draft only after fresh approval.')
    }
  }
}

const moveEditorCaretToEnd = async (page) => {
  await page.focus('.tiptap-container .ProseMirror')
  await humanPause(120, 260)
  const selectAll = await page.evaluate(() => /Mac|iPhone|iPad/i.test(navigator.platform) ? 'Meta+A' : 'Control+A')
  await page.keyboard.press(selectAll)
  await humanPause(90, 190)
  await page.keyboard.press('ArrowRight')
  await humanPause(160, 320)
}

const normalizeEditableText = (value) => String(value || '')
  .replace(/\r\n?/g, '\n')
  .replace(/\u00a0/g, ' ')
  .replace(/\u200b/g, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n[ \t]+/g, '\n')
  .trim()

export function normalizeStoredDraftDesc(value) {
  return normalizeEditableText(
    String(value || '')
      .replace(/\n\t\n/g, '\n\n')
      .replace(/(?:\s*#[^#\s]+\[话题\]#?)+\s*$/, ''),
  )
}

const verifyFilledForm = async (page, normalized) => page.evaluate(({ title, content, tags }) => {
  const normalize = (value) => String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\u200b/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim()
  const titleInput = document.querySelector('input[placeholder="填写标题会有更多赞哦"]')
  const editor = document.querySelector('.tiptap-container .ProseMirror')
  const observedContent = Array.from(editor?.children || []).map((block) => {
    const clone = block.cloneNode(true)
    for (const topic of Array.from(clone.querySelectorAll('.tiptap-topic'))) {
      const previous = topic.previousSibling
      if (previous?.nodeType === Node.TEXT_NODE && previous.textContent.endsWith('\u00a0')) {
        previous.textContent = previous.textContent.slice(0, -1)
        if (!previous.textContent) previous.remove()
      }
      const next = topic.nextSibling
      if (next?.nodeType === Node.TEXT_NODE && next.textContent.startsWith('\u00a0')) {
        next.textContent = next.textContent.slice(1)
        if (!next.textContent) next.remove()
      }
      topic.remove()
    }
    return String(clone.textContent || '')
  }).join('\n')
  const expectedContent = normalize(content)
  const normalizedObservedContent = normalize(observedContent)
  let firstContentDifference = -1
  const comparisonLength = Math.max(expectedContent.length, normalizedObservedContent.length)
  for (let index = 0; index < comparisonLength; index += 1) {
    if (expectedContent[index] !== normalizedObservedContent[index]) {
      firstContentDifference = index
      break
    }
  }
  const topicElements = Array.from(editor?.querySelectorAll('.tiptap-topic') || [])
  const topics = topicElements.map((el) => {
    try {
      return JSON.parse(el.getAttribute('data-topic') || '{}')?.name || null
    } catch {
      return null
    }
  }).filter(Boolean)
  const observedTopics = new Set(topics)
  const lastTopic = topicElements[topicElements.length - 1]
  let tagsAtEnd = true
  if (lastTopic && editor) {
    const trailingRange = document.createRange()
    trailingRange.setStartAfter(lastTopic)
    trailingRange.setEnd(editor, editor.childNodes.length)
    tagsAtEnd = normalize(trailingRange.cloneContents().textContent).replace(/\s/g, '') === ''
  }
  return {
    title: normalize(titleInput?.value) === normalize(title),
    content: normalizedObservedContent === expectedContent,
    tags: topics.length === tags.length && tags.every((tag) => observedTopics.has(tag)),
    tagsAtEnd,
    observedTitle: String(titleInput?.value || ''),
    expectedContentLength: expectedContent.length,
    observedContentLength: normalizedObservedContent.length,
    firstContentDifference,
    expectedDifferenceContext: firstContentDifference < 0
      ? null
      : expectedContent.slice(Math.max(0, firstContentDifference - 20), firstContentDifference + 40),
    observedDifferenceContext: firstContentDifference < 0
      ? null
      : normalizedObservedContent.slice(Math.max(0, firstContentDifference - 20), firstContentDifference + 40),
    contentWithoutLineBreaksMatched: normalizedObservedContent.replace(/\n/g, '') === expectedContent.replace(/\n/g, ''),
    observedHtml: String(editor?.innerHTML || '').slice(0, 1600),
    observedTags: Array.from(observedTopics),
  }
}, normalized)

const dispatchDraftSave = async (page) => page.evaluate(() => {
  const host = document.querySelector('xhs-publish-btn')
  if (!host) return { dispatched: false, reason: 'missing_action_host' }
  const enabled = (name) => !host.hasAttribute(name) || host.getAttribute(name) !== 'false'
  const disabled = (name) => host.hasAttribute(name) && host.getAttribute(name) !== 'false'
  if (!enabled('is-save-draft')) return { dispatched: false, reason: 'save_draft_unavailable' }
  if (disabled('save-disabled') || disabled('submit-loading')) return { dispatched: false, reason: 'save_disabled' }
  host.dispatchEvent(new CustomEvent('save', { bubbles: true, composed: true }))
  return { dispatched: true }
})

const draftSummary = (files, state) => ({
  media: {
    provided: files.length,
    maxFiles: MAX_MEDIA_FILES,
    maxBytesPerFile: MAX_MEDIA_BYTES,
    items: files.map((file) => ({ path: file.path, format: file.format, bytes: file.bytes })),
  },
  draftBox: {
    currentCount: state.draftCount,
    storage: 'browser_local_indexeddb',
    database: DRAFT_DATABASE,
    store: DRAFT_STORE,
  },
})

export default async function run({ page, params, log }) {
  const normalized = normalizeNoteWriteParams(params)
  const files = await validateLocalMedia(normalized.media)
  if (normalized.dryRun) {
    await denyGeolocationPermission(page)
    await openCreatorImageEditor(page, 'dry-run preflight')
    const surface = await assertCreatorReady(page, 'dry-run preflight')
    log('dry run validated creator image-note surface and local media=' + files.length)
    return {
      status: 'dry_run',
      source: 'xiaohongshu-save-note-draft',
      dryRun: true,
      ready: true,
      actionRequired: 'none',
      target: {
        site: 'xiaohongshu',
        surface: 'creator_center_image_note_draft',
        url: PUBLISH_IMAGE_URL,
        storage: 'browser_local',
      },
      form: {
        type: 'image_note',
        title: { required: true, maxChars: MAX_TITLE_CHARS, length: normalized.title.length },
        content: { required: true, maxChars: MAX_CONTENT_CHARS, length: normalized.content.length },
        tags: { provided: normalized.tags.length, max: MAX_TAGS, values: normalized.tags },
        ...draftSummary(files, surface),
      },
      editorMounted: false,
      wouldExecute: {
        action: 'save_browser_local_draft',
        fields: ['title', 'content', 'tags', 'media'],
        persistsOnServer: false,
        publishes: false,
      },
      hint: 'Review the exact params and browser-local draft scope; rerun with dryRun:false and --confirm-write only after explicit owner approval.',
    }
  }

  await denyGeolocationPermission(page)
  await openCreatorImageEditor(page, 'pre-upload check')
  await assertCreatorReady(page, 'pre-upload check')
  const baseline = await readImageDrafts(page)
  const baselineTimes = new Map(baseline.records.map((record) => [record.draftId, record.timeStamp]))

  await humanPause(300, 600)
  const uploads = await prepareMediaUploads(files)
  await page.setInputFiles('input.upload-input', uploads)
  await waitForEditor(page)
  await humanFill(page, 'input[placeholder="填写标题会有更多赞哦"]', normalized.title)
  await humanClick(page, '.tiptap-container .ProseMirror')
  await page.keyboard.paste(normalized.content)
  await humanPause(240, 520)
  await moveEditorCaretToEnd(page)
  if (normalized.tags.length > 0) await insertTags(page, normalized.tags)

  const verifiedForm = await verifyFilledForm(page, normalized)
  if (!verifiedForm.title || !verifiedForm.content || !verifiedForm.tags || !verifiedForm.tagsAtEnd) {
    throw codedError(
      'PAGE_CHANGED',
      'The creator-center editor did not verify the exact title, content, and topics before saving; repair save-note-draft@1 before retrying.',
      { verification: verifiedForm },
    )
  }

  await humanPause(650, 1200)
  const dispatched = await dispatchDraftSave(page)
  await humanPause(280, 600)
  if (!dispatched.dispatched) {
    throw codedError('DRAFT_SAVE_FAILED', 'The creator-center draft control was not available (' + dispatched.reason + '); verify upload completion and retry save-note-draft only after approval.')
  }

  let savedRecord = null
  let latest = baseline
  for (let attempt = 0; attempt < 100; attempt += 1) {
    latest = await readImageDrafts(page)
    savedRecord = latest.records.find((record) => record.draftId
      && record.title === normalized.title
      && normalizeStoredDraftDesc(record.desc) === normalizeEditableText(normalized.content)
      && record.uploadedMedia === normalized.media.length
      && normalized.tags.every((tag) => record.tags.includes(tag))
      && baselineTimes.get(record.draftId) !== record.timeStamp) || null
    if (savedRecord) break
    await sleep(250)
  }

  if (!savedRecord) {
    throw codedError('DRAFT_SAVE_FAILED', 'No matching browser-local image draft was verified in IndexedDB after requesting save; inspect creator-center upload state and retry save-note-draft only after approval.')
  }

  log('saved browser-local image draft id=' + savedRecord.draftId)
  return {
    status: 'draft_saved',
    source: 'xiaohongshu-save-note-draft',
    dryRun: false,
    verified: true,
    draft: {
      id: savedRecord.draftId,
      url: null,
      title: savedRecord.title,
      scope: 'browser_local',
      published: false,
    },
    form: draftSummary(files, await inspectCreatorSurface(page)),
    verification: {
      method: 'indexeddb',
      uploadFileNames: uploads.map((upload) => upload.name),
      database: DRAFT_DATABASE,
      store: DRAFT_STORE,
      draftId: savedRecord.draftId,
      timeStamp: savedRecord.timeStamp,
      titleMatched: savedRecord.title === normalized.title,
      contentMatched: normalizeStoredDraftDesc(savedRecord.desc) === normalizeEditableText(normalized.content),
      mediaUploaded: savedRecord.uploadedMedia,
      requestedMedia: normalized.media.length,
      tagsMatched: normalized.tags.every((tag) => savedRecord.tags.includes(tag)),
      draftCount: latest.records.length,
    },
    limitations: [
      'Xiaohongshu stores image-note drafts in this Playwright CLI Chrome profile, not on the Xiaohongshu server or on other devices.',
      'The creator center UI exposes no server draft URL; url is null.',
    ],
  }
}
