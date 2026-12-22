const MAX_TITLE_CHARS = 20
const MAX_CONTENT_CHARS = 1000
const MAX_TAGS = 10
const MAX_TAG_CHARS = 30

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

const updateNoteUrl = (noteId) => 'https://creator.xiaohongshu.com/publish/update?source=official&id='
  + encodeURIComponent(noteId) + '&noteType=normal'

const codedError = (code, message, details = {}) => {
  const error = new Error(message)
  error.name = 'XiaohongshuWorkflowError'
  error.code = code
  error.details = details
  return error
}

export const normalizeEditableText = (value) => String(value || '')
  .replace(/\r\n?/g, '\n')
  .replace(/\u00a0/g, ' ')
  .replace(/\u200b/g, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n[ \t]+/g, '\n')
  .trim()

export function normalizeEditNoteParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with noteId, title, content, optional tags, and dryRun.')
  }
  if (params.dryRun !== undefined && typeof params.dryRun !== 'boolean') {
    throw codedError('INVALID_PARAMS', 'dryRun must be a boolean when provided; omit it or pass true for a read-only preflight.')
  }
  if (typeof params.noteId !== 'string' || !params.noteId.trim()) {
    throw codedError('INVALID_PARAMS', 'noteId must be a non-empty exact Xiaohongshu note id.')
  }
  const noteId = params.noteId.trim()
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(noteId)) {
    throw codedError('INVALID_PARAMS', 'noteId must contain only letters, digits, underscores, or hyphens; copy the exact id returned by list/search before retrying.')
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

  return {
    noteId,
    title,
    content: params.content,
    tags,
    dryRun: params.dryRun !== false,
  }
}

const inspectPageSurface = (page) => page.evaluate(() => {
  const text = String(document.body?.innerText || '')
  const verificationText = (text.match(/请完成安全验证|拖动滑块完成验证|人机验证|安全验证/) || [])[0] || null
  const accessText = (text.match(/无权限|暂无权限|没有权限|请先开通创作者|申请成为创作者|账号.*受限/) || [])[0] || null
  const loginText = (text.match(/扫码登录|手机号登录|请登录后继续|登录后发布/) || [])[0] || null
  const missingText = (text.match(/笔记不存在|笔记已删除|内容不存在|无法编辑|不支持编辑/) || [])[0] || null
  const queryId = new URLSearchParams(location.search).get('id')
  const mediaMatch = text.match(/图片编辑\s*(\d+)\s*\/\s*18/)
  return {
    url: location.href,
    host: location.hostname,
    pathname: location.pathname,
    queryId,
    verificationText,
    accessText,
    loginText,
    missingText,
    loginUrl: /\/(?:login|signin|passport)(?:\/|$)/i.test(location.pathname),
    mediaCount: mediaMatch ? Number(mediaMatch[1]) : null,
    bodyLength: text.length,
  }
})

const assertCreatorAccess = async (page, phase) => {
  const state = await inspectPageSurface(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry edit-note.')
  }
  if (state.loginUrl || state.loginText) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry edit-note during ' + phase + '.')
  }
  if (state.accessText || (state.host !== 'creator.xiaohongshu.com' && state.bodyLength > 0)) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot access the creator center; verify creator access in Playwright CLI Chrome before retrying edit-note.')
  }
  if (state.missingText) {
    throw codedError('NOTE_NOT_FOUND', 'Xiaohongshu reported that the requested note cannot be edited (' + state.missingText + '); verify the exact noteId and account before retrying edit-note.')
  }
  return state
}

const waitForEditReady = async (page, noteId) => {
  let state = null
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const surface = await assertCreatorAccess(page, 'edit page readiness')
    state = await page.evaluate(() => {
      const title = document.querySelector('input[placeholder="填写标题会有更多赞哦"]')
      const editor = document.querySelector('.tiptap-container .ProseMirror[contenteditable="true"]')
      const host = document.querySelector('xhs-publish-btn')
      const text = String(document.body?.innerText || '')
      const disabled = (name) => !!host?.hasAttribute(name) && host.getAttribute(name) !== 'false'
      return {
        hasTitle: !!title,
        hasEditor: !!editor,
        hasActionHost: !!host,
        updateEnabled: !!host && host.getAttribute('is-publish') !== 'false' && !disabled('submit-disabled') && !disabled('submit-loading'),
        loading: /正在加载|加载中|处理中/.test(text),
      }
    })
    const correctRoute = surface.pathname === '/publish/update' && surface.queryId === noteId
    if (correctRoute && state.hasTitle && state.hasEditor && state.hasActionHost && state.updateEnabled && !state.loading) {
      return { ...surface, ...state }
    }
    await sleep(500)
  }
  const current = await inspectPageSurface(page)
  if (current.pathname !== '/publish/update' || current.queryId !== noteId) {
    throw codedError('NOTE_NOT_FOUND', 'The exact note edit page for noteId "' + noteId + '" did not open; verify the note still exists under the logged-in Xiaohongshu account before retrying edit-note.')
  }
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu note edit surface did not become ready; inspect the creator-center UI and repair edit-note@1 before retrying.')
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
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" was not selectable in Xiaohongshu topic suggestions; use an existing exact topic or remove it before retrying edit-note.')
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
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" did not resolve to an exact editor topic after selection; remove or correct it and retry edit-note only after fresh owner approval.')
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

const readEditorState = (page) => page.evaluate(() => {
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
    title: String(titleInput?.value || ''),
    content: normalize(observedContent),
    tags: topics,
    tagsAtEnd,
    editorHtml: String(editor?.innerHTML || ''),
  }
})

const verifyEditForm = async (page, normalized) => {
  const state = await readEditorState(page)
  const expectedContent = normalizeEditableText(normalized.content)
  const observedContent = normalizeEditableText(state.content)
  const tagsMatch = state.tags.length === normalized.tags.length
    && normalized.tags.every((tag) => state.tags.includes(tag))
  return {
    title: normalizeEditableText(state.title) === normalizeEditableText(normalized.title),
    content: observedContent === expectedContent,
    tags: tagsMatch,
    tagsAtEnd: state.tagsAtEnd,
    observedTitle: state.title,
    expectedContentLength: expectedContent.length,
    observedContentLength: observedContent.length,
    expectedDifferenceContext: observedContent === expectedContent
      ? null
      : expectedContent.slice(0, 160),
    observedDifferenceContext: observedContent === expectedContent
      ? null
      : observedContent.slice(0, 160),
    observedTags: state.tags,
    observedHtml: state.editorHtml.slice(0, 1600),
  }
}

const dispatchUpdate = async (page) => page.evaluate(() => {
  const host = document.querySelector('xhs-publish-btn')
  if (!host) return { dispatched: false, reason: 'missing_action_host' }
  const disabled = (name) => !!host.hasAttribute(name) && host.getAttribute(name) !== 'false'
  if (host.getAttribute('is-publish') === 'false') return { dispatched: false, reason: 'update_unavailable' }
  if (disabled('submit-disabled') || disabled('submit-loading')) return { dispatched: false, reason: 'update_disabled' }
  host.dispatchEvent(new CustomEvent('publish', { bubbles: true, composed: true }))
  return { dispatched: true }
})

const clickUpdateConfirmation = async (page) => {
  const confirmation = await page.evaluate(() => {
  const visible = (el) => {
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
  }
  const modal = Array.from(document.querySelectorAll('.d-modal, [role="dialog"], .creator-modal-style'))
    .find((el) => visible(el) && /修改|发布|更新/.test(el.innerText || ''))
  if (!modal) return { clicked: false, reason: 'no_modal' }
  const button = Array.from(modal.querySelectorAll('button, [role="button"]')).find((el) => {
    return visible(el) && /^(确认|确定|确认修改|确定修改|继续发布|确认发布)$/.test(String(el.innerText || '').trim())
  })
  if (!button) return { clicked: false, reason: 'no_confirm_button' }
    const rect = button.getBoundingClientRect()
    return {
      clicked: true,
      text: String(button.innerText || '').trim(),
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    }
  })
  if (!confirmation.clicked) return confirmation
  await humanPause(300, 650)
  await humanClickPoint(page, confirmation)
  return { clicked: true, text: confirmation.text }
}

const waitForUpdateSignal = async (page) => {
  let confirmationHandled = false
  let lastFailure = null
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const state = await page.evaluate(() => {
      const text = String(document.body?.innerText || '')
      const visible = (el) => {
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
      }
      const modal = Array.from(document.querySelectorAll('.d-modal, [role="dialog"], .creator-modal-style'))
        .find((el) => visible(el) && /修改|发布|更新/.test(el.innerText || ''))
      return {
        pathname: location.pathname,
        successText: (text.match(/更新成功|修改成功|编辑成功|笔记已更新|发布成功|笔记已发布|发布完成/) || [])[0] || null,
        failureText: (text.match(/更新失败|修改失败|编辑失败|发布失败|标题不能为空|正文.*为空|内容.*违规|敏感词|修改次数|暂不支持修改|超过.*修改/) || [])[0] || null,
        confirmationVisible: !!modal,
        confirmationText: modal ? String(modal.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300) : null,
      }
    })
    if (state.successText || state.pathname.includes('/note-manager')) return state
    if (state.failureText && !state.confirmationVisible) lastFailure = state.failureText
    if (state.confirmationVisible && !confirmationHandled && attempt >= 2) {
      confirmationHandled = true
      await clickUpdateConfirmation(page)
      await sleep(500)
      continue
    }
    if (state.failureText && !state.confirmationVisible) {
      throw codedError('NOTE_UPDATE_FAILED', 'Xiaohongshu rejected the note update: ' + state.failureText + '; correct the content and retry edit-note only after fresh owner approval.')
    }
    await sleep(500)
  }
  const suffix = lastFailure ? ' Last visible error: ' + lastFailure + '.' : ''
  throw codedError('NOTE_UPDATE_FAILED', 'No verified Xiaohongshu update state appeared within the wait window; inspect the note before retrying edit-note.' + suffix)
}

export default async function run({ page, params, log }) {
  const normalized = normalizeEditNoteParams(params)
  const url = updateNoteUrl(normalized.noteId)

  await humanGoto(page, url)
  await assertCreatorAccess(page, 'initial preflight')
  const ready = await waitForEditReady(page, normalized.noteId)
  const current = await readEditorState(page)
  const previous = {
    title: current.title,
    contentChars: current.content.length,
    tags: current.tags,
    tagsAtEnd: current.tagsAtEnd,
    mediaCount: ready.mediaCount,
  }

  if (normalized.dryRun) {
    log('dry run verified exact note edit surface id=' + normalized.noteId)
    return {
      status: 'dry_run',
      source: 'xiaohongshu-edit-note',
      dryRun: true,
      ready: true,
      actionRequired: 'none',
      target: {
        site: 'xiaohongshu',
        surface: 'creator_center_image_note_edit',
        noteId: normalized.noteId,
        url,
        publicSideEffect: true,
      },
      current: previous,
      form: {
        title: { maxChars: MAX_TITLE_CHARS, length: normalized.title.length },
        content: { maxChars: MAX_CONTENT_CHARS, length: normalized.content.length },
        tags: { provided: normalized.tags.length, max: MAX_TAGS, values: normalized.tags },
        mediaPreserved: previous.mediaCount,
      },
      wouldExecute: {
        action: 'update_existing_public_note',
        noteId: normalized.noteId,
        fields: ['title', 'content', 'tags'],
        publicSideEffect: true,
        preservesMedia: true,
      },
      hint: 'Review the exact noteId, current note, replacement title/content/tags, and public update effect; rerun with dryRun:false and --confirm-write only after explicit owner approval.',
    }
  }

  await humanFill(page, 'input[placeholder="填写标题会有更多赞哦"]', normalized.title)
  await humanFill(page, '.tiptap-container .ProseMirror', normalized.content)
  const remainingTopics = await page.evaluate(() => document.querySelectorAll('.tiptap-container .ProseMirror .tiptap-topic').length)
  if (remainingTopics > 0) {
    throw codedError('PAGE_CHANGED', 'The existing note topics were not cleared before replacement; repair edit-note@1 before retrying.')
  }
  await moveEditorCaretToEnd(page)
  if (normalized.tags.length > 0) await insertTags(page, normalized.tags)

  const verifiedForm = await verifyEditForm(page, normalized)
  if (!verifiedForm.title || !verifiedForm.content || !verifiedForm.tags || !verifiedForm.tagsAtEnd) {
    throw codedError(
      'PAGE_CHANGED',
      'The creator-center edit page did not verify the exact replacement title, content, and topics before updating; repair edit-note@1 before retrying.',
      { verification: verifiedForm },
    )
  }

  await humanPause(650, 1200)
  const dispatched = await dispatchUpdate(page)
  await humanPause(280, 600)
  if (!dispatched.dispatched) {
    throw codedError('NOTE_UPDATE_FAILED', 'The creator-center update control was not available (' + dispatched.reason + '); inspect the note before requesting fresh approval to retry edit-note.')
  }

  const signal = await waitForUpdateSignal(page)
  await humanGoto(page, url)
  await assertCreatorAccess(page, 'post-update verification')
  const verified = await waitForEditReady(page, normalized.noteId)
  const persistedForm = await verifyEditForm(page, normalized)
  if (!persistedForm.title || !persistedForm.content || !persistedForm.tags || !persistedForm.tagsAtEnd) {
    throw codedError(
      'NOTE_UPDATE_VERIFY_FAILED',
      'Xiaohongshu accepted the update action, but reopening the exact note did not verify the replacement title, content, and topics; inspect the note before retrying edit-note.',
      { verification: persistedForm, signal },
    )
  }
  if (previous.mediaCount !== null && verified.mediaCount !== previous.mediaCount) {
    throw codedError(
      'NOTE_UPDATE_VERIFY_FAILED',
      'The note media count changed during a text-only edit; inspect the note before retrying edit-note.',
      { before: previous.mediaCount, after: verified.mediaCount },
    )
  }

  log('updated and reopened note id=' + normalized.noteId)
  return {
    status: 'updated',
    source: 'xiaohongshu-edit-note',
    dryRun: false,
    verified: true,
    update: {
      noteId: normalized.noteId,
      editUrl: url,
      status: 'updated',
      publicSideEffect: true,
    },
    previous,
    replacement: {
      title: normalized.title,
      contentChars: normalized.content.length,
      tags: normalized.tags,
      mediaPreserved: verified.mediaCount,
    },
    verification: {
      method: 'reopen_update_page_after_success_signal',
      successSignal: signal.successText || 'navigated_to_note_manager',
      titleMatched: true,
      contentMatched: true,
      tagsMatched: true,
      tagsAtEnd: true,
      mediaCountPreserved: previous.mediaCount === verified.mediaCount,
    },
  }
}
