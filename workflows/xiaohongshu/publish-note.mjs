const PUBLISH_IMAGE_URL = 'https://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image'
const NOTE_MANAGER_URL = 'https://creator.xiaohongshu.com/new/note-manager?source=official'
const MAX_TITLE_CHARS = 20
const MAX_CONTENT_CHARS = 1000
const MAX_TAGS = 10
const MAX_TAG_CHARS = 30
const MAX_MEDIA_FILES = 18
const MAX_MEDIA_BYTES = 32 * 1024 * 1024
const MAX_MINI_TOOL_NAME_CHARS = 14
const MAX_MINI_TOOL_SLOGAN_CHARS = 14
const MINI_TOOL_APP_ID_PATTERN = /^[0-9a-f]{24}$/
const MINI_TOOL_LIST_PATH = '/api/sns/v1/creator/red_app/web/consumer/list'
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

export function normalizeMiniToolTarget(value) {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw codedError('INVALID_PARAMS', 'miniTool must be an object with appId and expectedName, plus optional expectedSlogan; omit it when no mini tool should be attached.')
  }
  const allowed = new Set(['appId', 'expectedName', 'expectedSlogan'])
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw codedError('INVALID_PARAMS', 'miniTool contains unsupported field "' + key + '"; use appId, expectedName, and optional expectedSlogan.', {
        field: 'miniTool.' + key,
        allowed: ['appId', 'expectedName', 'expectedSlogan'],
      })
    }
  }
  if (typeof value.appId !== 'string' || !value.appId.trim()) {
    throw codedError('INVALID_PARAMS', 'miniTool.appId must be a 24-character hexadecimal Xiaohongshu mini-tool AppID.', {
      field: 'miniTool.appId',
      reason: 'required',
    })
  }
  const appId = value.appId.trim().toLowerCase()
  if (!MINI_TOOL_APP_ID_PATTERN.test(appId)) {
    throw codedError('INVALID_PARAMS', 'miniTool.appId must be exactly 24 lowercase hexadecimal characters; copy it from Builder hub.', {
      field: 'miniTool.appId',
      value: value.appId.trim(),
      pattern: MINI_TOOL_APP_ID_PATTERN.source,
    })
  }
  if (typeof value.expectedName !== 'string' || !value.expectedName.trim()) {
    throw codedError('INVALID_PARAMS', 'miniTool.expectedName must be the exact published mini-tool name.', {
      field: 'miniTool.expectedName',
      reason: 'required',
    })
  }
  const expectedName = value.expectedName.trim()
  if (expectedName.length > MAX_MINI_TOOL_NAME_CHARS) {
    throw codedError('INVALID_PARAMS', 'miniTool.expectedName must be at most 14 characters.', {
      field: 'miniTool.expectedName',
      length: expectedName.length,
      maxChars: MAX_MINI_TOOL_NAME_CHARS,
    })
  }
  let expectedSlogan = null
  if (value.expectedSlogan !== undefined && value.expectedSlogan !== null) {
    if (typeof value.expectedSlogan !== 'string' || !value.expectedSlogan.trim()) {
      throw codedError('INVALID_PARAMS', 'miniTool.expectedSlogan must be a non-empty string when provided.', {
        field: 'miniTool.expectedSlogan',
        reason: 'invalid_type',
      })
    }
    expectedSlogan = value.expectedSlogan.trim()
    if (expectedSlogan.length > MAX_MINI_TOOL_SLOGAN_CHARS) {
      throw codedError('INVALID_PARAMS', 'miniTool.expectedSlogan must be at most 14 characters.', {
        field: 'miniTool.expectedSlogan',
        length: expectedSlogan.length,
        maxChars: MAX_MINI_TOOL_SLOGAN_CHARS,
      })
    }
  }
  return { appId, expectedName, expectedSlogan }
}

export const normalizeEditableText = (value) => String(value || '')
  .replace(/\r\n?/g, '\n')
  .replace(/\u00a0/g, ' ')
  .replace(/\u200b/g, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n[ \t]+/g, '\n')
  .trim()

export function normalizeNoteWriteParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with title, content, media, optional tags, miniTool, and dryRun.')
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
    throw codedError('MEDIA_REQUIRED', 'media must contain at least one absolute local JPG, JPEG, PNG, or WebP path; nothing was published.')
  }
  if (params.media.length > MAX_MEDIA_FILES) {
    throw codedError('INVALID_MEDIA_PATH', 'media may contain at most 18 images; reduce the list and retry.')
  }
  const media = params.media.map((path, index) => {
    if (typeof path !== 'string' || !path.trim() || !isAbsolutePath(path)) {
      throw codedError('INVALID_MEDIA_PATH', 'media[' + index + '] must be an absolute local file path; nothing was published.')
    }
    return path
  })
  const miniTool = normalizeMiniToolTarget(params.miniTool)

  return {
    title,
    content: params.content,
    tags,
    media,
    miniTool,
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

const assertCreatorAccess = async (page, phase) => {
  const state = await inspectCreatorSurface(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry publish-note.')
  }
  if (state.loginUrl || state.loginText) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry publish-note during ' + phase + '.')
  }
  if (state.accessText || (state.host !== 'creator.xiaohongshu.com' && state.bodyLength > 0)) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot access the creator center; verify creator access in Playwright CLI Chrome before retrying publish-note.')
  }
  return state
}

const assertPublishSurfaceReady = async (page, phase) => {
  const state = await waitForCreatorSurface(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry publish-note.')
  }
  if (state.loginUrl || state.loginText) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry publish-note during ' + phase + '.')
  }
  if (state.accessText || (state.host !== 'creator.xiaohongshu.com' && state.bodyLength > 0)) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot publish from the creator center; verify creator access in Playwright CLI Chrome before retrying publish-note.')
  }
  if (!state.hasImageUpload || !state.hasImageTab) {
    throw codedError('PAGE_CHANGED', 'The creator-center image-note upload surface was not available during ' + phase + '; inspect the Xiaohongshu UI and repair publish-note@1 before retrying.')
  }
  return state
}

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
        publishEnabled: !!host && enabled('is-publish') && !disabled('submit-disabled') && !disabled('submit-loading'),
        uploadBusy: /上传中|正在上传|处理中/.test(text),
        uploadFailed: /图片上传失败|图片处理失败/.test(text),
      }
    })
    if (state.uploadFailed) {
      throw codedError('PUBLISH_FAILED', 'The creator center reported an image upload failure; verify the local media and retry publish-note only after a fresh owner approval.')
    }
    if (state.hasTitle && state.hasEditor && state.hasActionHost && state.publishEnabled && !state.uploadBusy) return state
    await sleep(500)
  }
  throw codedError('PAGE_CHANGED', 'The image-note editor did not mount after media selection; inspect the creator-center UI and repair publish-note@1 before retrying.')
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
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" was not selectable in Xiaohongshu topic suggestions; use an existing exact topic or remove it before retrying publish-note.')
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
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" did not resolve to an exact editor topic after selection; remove or correct it and retry publish-note only after fresh owner approval.')
    }
  }
}

const createMiniToolListCollector = (page) => {
  const apps = new Map()
  let responseCount = 0
  let completedCount = 0
  let parseFailureCount = 0
  const listener = (response) => {
    if (!response.url().includes(MINI_TOOL_LIST_PATH)) return
    responseCount += 1
    Promise.resolve(response.json()).then((payload) => {
      const entries = Array.isArray(payload?.data?.vibe_apps)
        ? payload.data.vibe_apps
        : Array.isArray(payload?.vibe_apps)
          ? payload.vibe_apps
          : []
      for (const entry of entries) {
        const appId = typeof entry?.app_id === 'string' ? entry.app_id.trim().toLowerCase() : ''
        if (!MINI_TOOL_APP_ID_PATTERN.test(appId)) continue
        apps.set(appId, {
          appId,
          appName: String(entry?.app_name || '').replace(/\s+/g, ' ').trim(),
          slogan: String(entry?.slogan || '').replace(/\s+/g, ' ').trim() || null,
        })
      }
    }).catch(() => {
      parseFailureCount += 1
    }).then(() => {
      completedCount += 1
    })
  }
  page.on('response', listener)
  return {
    waitForTarget: async (target, timeoutMs = 20000) => {
      const startedAt = Date.now()
      while (Date.now() - startedAt < timeoutMs) {
        const targetApp = apps.get(target.appId)
        if (targetApp) return targetApp
        await sleep(200)
      }
      return apps.get(target.appId) || null
    },
    snapshot: () => ({
      responseCount,
      completedCount,
      parseFailureCount,
      available: Array.from(apps.values()).slice(0, 20),
    }),
    stop: () => page.off('response', listener),
  }
}

const waitForMiniToolOption = async (page, target, timeoutMs = 12000) => {
  const deadline = Date.now() + timeoutMs
  let observed = []
  while (Date.now() < deadline) {
    const state = await page.evaluate(({ expectedName, expectedSlogan }) => {
      const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim()
      const visible = (element) => {
        if (!element) return false
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
      }
      const seen = []
      for (const option of Array.from(document.querySelectorAll('.custom-option'))) {
        const nameElement = option.querySelector('.apps-info .name')
        if (!nameElement || !visible(option)) continue
        const name = clean(nameElement.textContent)
        const slogan = clean(option.querySelector('.apps-info .description')?.textContent) || null
        seen.push({ name, slogan })
        if (name !== expectedName) continue
        if (expectedSlogan && slogan !== expectedSlogan) continue
        option.scrollIntoView({ block: 'nearest' })
        const rect = option.getBoundingClientRect()
        return {
          found: true,
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
          name,
          slogan,
        }
      }
      return { found: false, observed: seen.slice(0, 20) }
    }, target)
    if (state.found) return state
    observed = state.observed || []
    await sleep(250)
  }
  return { found: false, observed }
}

const readMiniToolAttachment = (page, target) => page.evaluate(({ expectedName, expectedSlogan }) => {
  const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim()
  const select = document.querySelector('.apps-card-select')
  const selectedName = clean(select?.querySelector('.d-select-description')?.textContent) || null
  const previewCards = Array.from(document.querySelectorAll('.cmts-capsules .redapp-card')).map((card) => ({
    name: clean(card.querySelector('.redapp-name')?.textContent) || null,
    slogan: clean(card.querySelector('.redapp-slogan')?.textContent) || null,
  }))
  const matchingCards = previewCards.filter((card) => card.name === expectedName
    && (!expectedSlogan || card.slogan === expectedSlogan))
  return {
    selectorPresent: !!select,
    selectedName,
    selectedNameMatched: selectedName === expectedName,
    previewCardCount: previewCards.length,
    previewCards,
    previewMatched: previewCards.length === 1 && matchingCards.length === 1,
    verified: !!select && selectedName === expectedName && previewCards.length === 1 && matchingCards.length === 1,
  }
}, target)

const waitForMiniToolAttachment = async (page, target, timeoutMs = 10000) => {
  const deadline = Date.now() + timeoutMs
  let observation = null
  while (Date.now() < deadline) {
    observation = await readMiniToolAttachment(page, target)
    if (observation.verified) return observation
    await sleep(250)
  }
  return observation || readMiniToolAttachment(page, target)
}

const attachMiniTool = async (page, target, collector, log) => {
  const listed = await collector.waitForTarget(target)
  const listSnapshot = collector.snapshot()
  if (!listed) {
    if (listSnapshot.responseCount === 0 || listSnapshot.parseFailureCount === listSnapshot.responseCount) {
      throw codedError('MINI_TOOL_AVAILABILITY_UNAVAILABLE', 'The creator publish editor did not expose the published mini-tool list; confirm the mini tool is published and visible under 添加小工具, then retry publish-note.', {
        requested: target,
        list: listSnapshot,
      })
    }
    throw codedError('MINI_TOOL_NOT_FOUND', 'miniTool.appId was not present in the current account\'s published mini-tool list; publish the tool first and verify it appears under 添加小工具.', {
      requested: target,
      list: listSnapshot,
    })
  }
  if (listed.appName !== target.expectedName) {
    throw codedError('MINI_TOOL_TARGET_MISMATCH', 'The requested mini-tool AppID resolves to a different published name; no mini tool was attached and nothing was published.', {
      requested: target,
      observed: listed,
    })
  }
  if (target.expectedSlogan && listed.slogan !== target.expectedSlogan) {
    throw codedError('MINI_TOOL_TARGET_MISMATCH', 'The requested mini-tool AppID and name resolve to a different slogan; no mini tool was attached and nothing was published.', {
      requested: target,
      observed: listed,
    })
  }

  const existing = await readMiniToolAttachment(page, target)
  if (!existing.verified) {
    const selectorCount = await page.locator('.apps-card-select').count()
    if (selectorCount === 0) {
      throw codedError('MINI_TOOL_AVAILABILITY_UNAVAILABLE', 'The publish editor does not expose 添加小工具; verify the creator-center publish UI and repair publish-note before retrying.', {
        requested: target,
      })
    }
    await humanClick(page, page.locator('.apps-card-select').first())
    const option = await waitForMiniToolOption(page, target)
    if (!option.found) {
      throw codedError('MINI_TOOL_SELECTION_FAILED', 'The published mini tool was not selectable in 添加小工具 with the exact expected name and slogan; nothing was published.', {
        requested: target,
        observedOptions: option.observed || [],
      })
    }
    await humanClickPoint(page, { x: option.x, y: option.y })
  }

  const verification = await waitForMiniToolAttachment(page, target)
  if (!verification.verified) {
    throw codedError('MINI_TOOL_SELECTION_FAILED', 'After selecting the mini tool, the publish form and note preview did not both verify the exact attachment; nothing was published.', {
      requested: target,
      verification,
    })
  }
  log('attached mini tool appId=' + listed.appId + ' name=' + listed.appName)
  return {
    appId: listed.appId,
    selectedName: listed.appName,
    selectedSlogan: listed.slogan,
    appIdVerified: true,
    selectorVerified: true,
    previewVerified: true,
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
  const topicElements = Array.from(editor?.querySelectorAll('.tiptap-topic') || [])
  const topics = topicElements.map((el) => {
    try {
      return JSON.parse(el.getAttribute('data-topic') || '{}')?.name || null
    } catch {
      return null
    }
  }).filter(Boolean)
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
    content: normalize(observedContent) === normalize(content),
    tags: topics.length === tags.length && tags.every((tag) => topics.includes(tag)),
    tagsAtEnd,
    observedTags: topics,
  }
}, normalized)

const readManagerNotes = (page) => page.evaluate(() => {
  return Array.from(document.querySelectorAll('.note-card')).map((card) => {
    let noteId = card.getAttribute('data-note-id') || card.getAttribute('data-id') || null
    try {
      const impression = JSON.parse(card.getAttribute('data-impression') || '{}')
      noteId = impression?.noteTarget?.value?.noteId || impression?.noteId || noteId
    } catch {
      // Keep explicit data attributes when analytics JSON is absent.
    }
    const href = card.querySelector('a[href]')?.getAttribute('href') || ''
    const hrefMatch = href.match(/\/(?:explore|note)\/([0-9a-zA-Z]+)/)
    if (!noteId && hrefMatch) noteId = hrefMatch[1]
    return {
      noteId: typeof noteId === 'string' && noteId.trim() ? noteId.trim() : null,
      title: String(card.querySelector('.note-card__title')?.innerText || '').replace(/\s+/g, ' ').trim() || null,
      status: String(card.querySelector('.note-card__status')?.innerText || '').replace(/\s+/g, ' ').trim() || null,
    }
  })
})

const waitForManagerNotes = async (page) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await assertCreatorAccess(page, 'note-manager verification')
    const notes = await readManagerNotes(page)
    const managerReady = await page.evaluate(() => /全部\s*\d+/.test(document.body?.innerText || ''))
    if (managerReady || notes.length > 0) return notes
    await sleep(500)
  }
  throw codedError('PUBLISH_FAILED', 'The creator note manager did not render, so publication could not be verified; inspect Playwright CLI Chrome before retrying publish-note.')
}

const dispatchPublish = async (page) => page.evaluate(() => {
  const host = document.querySelector('xhs-publish-btn')
  if (!host) return { dispatched: false, reason: 'missing_action_host' }
  const enabled = (name) => !host.hasAttribute(name) || host.getAttribute(name) !== 'false'
  const disabled = (name) => host.hasAttribute(name) && host.getAttribute(name) !== 'false'
  if (!enabled('is-publish')) return { dispatched: false, reason: 'publish_unavailable' }
  if (disabled('submit-disabled') || disabled('submit-loading')) return { dispatched: false, reason: 'publish_disabled' }
  host.dispatchEvent(new CustomEvent('publish', { bubbles: true, composed: true }))
  return { dispatched: true }
})

const waitForPublishSignal = async (page) => {
  let sawConfirmation = false
  let lastFailure = null
  for (let attempt = 0; attempt < 360; attempt += 1) {
    const state = await page.evaluate(() => {
      const text = String(document.body?.innerText || '')
      const visible = (el) => {
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
      }
      const modal = Array.from(document.querySelectorAll('.d-modal, [role="dialog"], .creator-modal-style'))
        .find((el) => visible(el) && /确认|确定|继续发布|仍要发布/.test(el.innerText || '') && /发布/.test(el.innerText || ''))
      return {
        url: location.href,
        pathname: location.pathname,
        successText: (text.match(/发布成功|笔记已发布|发布完成/) || [])[0] || null,
        failureText: (text.match(/发布失败|标题不能为空|正文.*为空|内容.*违规|敏感词|绑定手机号[^。\n]*|最多添加10个话题/) || [])[0] || null,
        confirmationVisible: !!modal,
      }
    })
    if (state.successText || state.pathname.includes('/note-manager') || state.pathname.includes('/success')) return state
    if (state.failureText) lastFailure = state.failureText
    if (state.confirmationVisible) sawConfirmation = true
    if (state.failureText && !state.confirmationVisible) {
      throw codedError('PUBLISH_FAILED', 'Xiaohongshu rejected publication: ' + state.failureText + '; correct the content and retry publish-note only after fresh owner approval.')
    }
    if (sawConfirmation && attempt >= 24) {
      throw codedError('PUBLISH_FAILED', 'Xiaohongshu displayed an additional publication confirmation; publish-note did not auto-confirm it. Have the owner review and confirm the platform prompt, then retry only with fresh approval.')
    }
    await sleep(500)
  }
  const suffix = lastFailure ? ' Last visible error: ' + lastFailure + '.' : ''
  throw codedError('PUBLISH_FAILED', 'No verified Xiaohongshu publication state appeared within the wait window; inspect creator center before retrying publish-note.' + suffix)
}

const mediaSummary = (files) => ({
  provided: files.length,
  maxFiles: MAX_MEDIA_FILES,
  maxBytesPerFile: MAX_MEDIA_BYTES,
  items: files.map((file) => ({ path: file.path, format: file.format, bytes: file.bytes })),
})

export default async function run({ page, params, log }) {
  const normalized = normalizeNoteWriteParams(params)
  const files = await validateLocalMedia(normalized.media)
  if (normalized.dryRun) {
    await humanGoto(page, PUBLISH_IMAGE_URL)
    const surface = await assertPublishSurfaceReady(page, 'dry-run preflight')
    log('dry run validated creator image-note publish surface and local media=' + files.length)
    return {
      status: 'dry_run',
      source: 'xiaohongshu-publish-note',
      dryRun: true,
      ready: true,
      actionRequired: 'none',
      target: {
        site: 'xiaohongshu',
        surface: 'creator_center_image_note_publish',
        url: PUBLISH_IMAGE_URL,
        publicSideEffect: true,
      },
      form: {
        type: 'image_note',
        title: { required: true, maxChars: MAX_TITLE_CHARS, length: normalized.title.length },
        content: { required: true, maxChars: MAX_CONTENT_CHARS, length: normalized.content.length },
        tags: { provided: normalized.tags.length, max: MAX_TAGS, values: normalized.tags },
        media: mediaSummary(files),
        miniTool: normalized.miniTool ? {
          requested: true,
          appId: normalized.miniTool.appId,
          expectedName: normalized.miniTool.expectedName,
          expectedSlogan: normalized.miniTool.expectedSlogan,
          availabilityCheck: 'deferred_until_editor_execution',
        } : null,
        currentDraftCount: surface.draftCount,
      },
      editorMounted: false,
      wouldExecute: {
        action: 'publish_image_note_immediately',
        fields: normalized.miniTool
          ? ['title', 'content', 'tags', 'media', 'miniTool']
          : ['title', 'content', 'tags', 'media'],
        publicSideEffect: true,
        createsDraftOnly: false,
      },
      hint: 'Review the exact title, content, tags, media, mini tool target, and immediate public effect; rerun with dryRun:false and --confirm-write only after explicit owner approval.',
    }
  }

  await humanGoto(page, NOTE_MANAGER_URL)
  const baselineNotes = await waitForManagerNotes(page)
  const baselineIds = new Set(baselineNotes.map((note) => note.noteId).filter(Boolean))

  const miniToolCollector = normalized.miniTool ? createMiniToolListCollector(page) : null
  await humanGoto(page, PUBLISH_IMAGE_URL)
  await assertPublishSurfaceReady(page, 'pre-upload check')
  await humanPause(300, 600)
  const uploads = await prepareMediaUploads(files)
  await page.setInputFiles('input.upload-input', uploads)
  await waitForEditor(page)
  await humanFill(page, 'input[placeholder="填写标题会有更多赞哦"]', normalized.title)
  await humanFill(page, '.tiptap-container .ProseMirror', normalized.content)
  await moveEditorCaretToEnd(page)
  if (normalized.tags.length > 0) await insertTags(page, normalized.tags)

  const verifiedForm = await verifyFilledForm(page, normalized)
  if (!verifiedForm.title || !verifiedForm.content || !verifiedForm.tags || !verifiedForm.tagsAtEnd) {
    throw codedError(
      'PAGE_CHANGED',
      'The creator-center editor did not verify the exact title, content, and topics before publishing; repair publish-note@1 before retrying.',
      { verification: verifiedForm },
    )
  }

  let miniToolAttachment = null
  if (normalized.miniTool) {
    miniToolAttachment = await attachMiniTool(page, normalized.miniTool, miniToolCollector, log)
    miniToolCollector.stop()
  }

  await humanPause(650, 1200)
  const dispatched = await dispatchPublish(page)
  await humanPause(280, 600)
  if (!dispatched.dispatched) {
    throw codedError('PUBLISH_FAILED', 'The creator-center publish control was not available (' + dispatched.reason + '); verify upload completion and retry publish-note only after fresh owner approval.')
  }

  const signal = await waitForPublishSignal(page)
  await humanGoto(page, NOTE_MANAGER_URL)
  const afterNotes = await waitForManagerNotes(page)
  const published = afterNotes.find((note) => note.noteId
    && !baselineIds.has(note.noteId)
    && note.title === normalized.title) || null
  if (!published?.noteId) {
    throw codedError('PUBLISH_FAILED', 'Xiaohongshu reported a publication signal, but the new note title/id was not verified in the creator note manager; inspect the account before retrying publish-note.')
  }

  log('published and manager-verified image note id=' + published.noteId)
  return {
    status: 'published',
    source: 'xiaohongshu-publish-note',
    dryRun: false,
    verified: true,
    publication: {
      id: published.noteId,
      url: 'https://www.xiaohongshu.com/explore/' + encodeURIComponent(published.noteId),
      title: published.title,
      status: 'published',
      immediatePublicSideEffect: true,
    },
    form: {
      type: 'image_note',
      titleChars: normalized.title.length,
      contentChars: normalized.content.length,
      tags: normalized.tags,
      media: mediaSummary(files),
      miniTool: miniToolAttachment,
    },
    verification: {
      method: 'creator_note_manager',
      uploadFileNames: uploads.map((upload) => upload.name),
      managerUrl: NOTE_MANAGER_URL,
      successSignal: signal.successText || 'note_manager_visible',
      titleMatched: published.title === normalized.title,
      noteId: published.noteId,
      isNewAgainstBaseline: !baselineIds.has(published.noteId),
      baselineMatchingIds: baselineNotes.filter((note) => note.title === normalized.title && note.noteId).map((note) => note.noteId),
      managerStatus: published.status,
      visibleAfterPublish: true,
      miniTool: miniToolAttachment,
    },
  }
}
