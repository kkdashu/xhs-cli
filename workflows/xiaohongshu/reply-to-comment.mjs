const SEARCH_BASE_URL = 'https://www.xiaohongshu.com/search_result?keyword='
const SEARCH_CARD_SELECTOR = 'section.note-item'
const TOP_COMMENT_SELECTOR = '.comments-container .parent-comment > .comment-item:not(.comment-item-sub)'
const MAX_REPLY_TEXT_CHARS = 1000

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

const humanFill = async (page, selector, value) => {
  const target = page.locator(selector).first()
  await target.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined)
  await humanPause(250, 550)
  const box = await target.boundingBox().catch(() => null)
  if (box) {
    await humanClickPoint(page, {
      x: box.x + box.width * (0.35 + Math.random() * 0.3),
      y: box.y + box.height * (0.35 + Math.random() * 0.3),
    })
  } else {
    await target.click({ delay: randomInteger(70, 140) })
    await humanPause(260, 520)
  }
  await target.fill('')
  await humanPause(90, 190)
  await target.fill(value)
  await humanPause(220, 460)
}

const humanWheelPage = async (page) => {
  const state = await page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('*')).flatMap((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      const remaining = element.scrollHeight - element.clientHeight - element.scrollTop
      if (!/auto|scroll/.test(style.overflowY) || rect.width <= 0 || rect.height <= 0 || remaining <= 60) return []
      return [{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, remaining }]
    }).sort((left, right) => right.remaining - left.remaining)
    if (candidates.length > 0) return candidates[0]
    return {
      x: Math.max(1, window.innerWidth / 2),
      y: Math.max(1, window.innerHeight / 2),
      remaining: Math.max(0, Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0) - window.innerHeight - window.scrollY),
    }
  })
  let remaining = state.remaining
  if (remaining <= 40) return
  await page.mouse.move(state.x, state.y, { steps: randomInteger(5, 9) })
  await humanPause(140, 280)
  for (let step = 0; step < 4 && remaining > 20; step += 1) {
    const distance = Math.min(remaining, randomInteger(320, 560))
    await page.mouse.wheel(0, distance)
    remaining -= distance
    await humanPause(220, 480)
  }
}

const humanGoto = async (page, url) => {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await humanPause(750, 1350)
  return response
}

const codedError = (code, message, details = {}) => {
  const error = new Error(message)
  error.name = 'XiaohongshuWorkflowError'
  error.code = code
  error.details = details
  return error
}

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

export function normalizeReplyParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with postId, searchKeyword, commentId, replyText, and optional dryRun.')
  }
  if (params.dryRun !== undefined && typeof params.dryRun !== 'boolean') {
    throw codedError('INVALID_PARAMS', 'dryRun must be a boolean when provided; omit it or pass true for a read-only preflight.')
  }
  if (typeof params.postId !== 'string' || !params.postId.trim() || params.postId.length > 128) {
    throw codedError('INVALID_PARAMS', 'postId must be a non-empty exact Xiaohongshu post id of at most 128 characters.')
  }
  if (typeof params.searchKeyword !== 'string' || !params.searchKeyword.trim() || params.searchKeyword.length > 500) {
    throw codedError('INVALID_PARAMS', 'searchKeyword must be a non-empty keyword of at most 500 characters that contains the exact target post.')
  }
  if (typeof params.commentId !== 'string' || !params.commentId.trim() || params.commentId.length > 256) {
    throw codedError('INVALID_PARAMS', 'commentId must be the exact top-level comment or nested reply id returned by get-post-detail; author names and titles are not accepted.')
  }
  if (typeof params.replyText !== 'string' || !params.replyText.trim() || params.replyText.length > MAX_REPLY_TEXT_CHARS) {
    throw codedError('INVALID_PARAMS', 'replyText must be non-empty text of at most 1000 characters.')
  }
  return {
    postId: params.postId.trim(),
    searchKeyword: params.searchKeyword.trim(),
    commentId: params.commentId.trim(),
    replyText: params.replyText.trim(),
    dryRun: params.dryRun !== false,
  }
}

const pageBlockedInfo = (page) => page.evaluate(() => {
  const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const visible = (el) => {
    if (!el) return false
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return rect.width > 0 && rect.height > 0
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && style.opacity !== '0'
  }
  for (const selector of ['[class*="captcha"]', '[id*="captcha"]', '.red-captcha', '[class*="verify-bar"]', '.security-verify', '[class*="verify-modal"]']) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      const text = cleanText(el.innerText || el.getAttribute('aria-label') || '')
      if (text && /验证|滑块|拖动|人机|captcha/i.test(text)) return { kind: 'captcha', text: text.slice(0, 300) }
    }
  }
  const bodyText = String(document.body?.innerText || '')
  const captchaMatch = bodyText.match(/请完成安全验证|拖动滑块完成验证|人机验证/)
  if (captchaMatch) return { kind: 'captcha', text: captchaMatch[0] }
  for (const selector of ['.login-container', '.login-modal', '.login-mask', '[class*="login-modal"]', '[class*="login-container"]']) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      const text = cleanText(el.innerText || '')
      if (text && /登录|扫码/.test(text)) return { kind: 'login', text: text.slice(0, 300) }
    }
  }
  const loginMatch = bodyText.match(/扫码登录|请登录后查看|登录后查看/)
  return loginMatch ? { kind: 'login', text: loginMatch[0] } : null
})

const throwIfBlocked = async (page, phase) => {
  const blocked = await pageBlockedInfo(page)
  if (!blocked) return
  if (blocked.kind === 'captcha') {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification blocked reply-to-comment during ' + phase + '; complete verification in Playwright CLI Chrome, then retry.')
  }
  throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to Xiaohongshu in Playwright CLI Chrome, then retry reply-to-comment during ' + phase + '.')
}

const findExactCard = (page, postId) => page.evaluate(({ selector, requestedId }) => {
  const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const cards = Array.from(document.querySelectorAll(selector))
  for (const card of cards) {
    const cover = card.querySelector('a.cover[href]')
    const title = card.querySelector('a.title')
    if (!cover || !title) continue
    const href = cover.href || cover.getAttribute('href') || ''
    const match = href.match(/\/(?:explore|search_result)\/([0-9a-zA-Z]+)/)
    const cardId = cleanText(card.getAttribute('data-note-id')) || (match ? match[1] : '')
    if (cardId !== requestedId) continue
    return {
      id: cardId,
      href,
      title: cleanText(title.innerText),
      sourceUrl: new URL(href, location.origin).origin + new URL(href, location.origin).pathname,
    }
  }
  return null
}, { selector: SEARCH_CARD_SELECTOR, requestedId: postId })

const locateCard = (page, postId) => page.evaluate(({ selector, requestedId }) => {
  const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const card = Array.from(document.querySelectorAll(selector)).find((el) => {
    const cover = el.querySelector('a.cover[href]')
    if (!cover) return false
    const href = cover.href || cover.getAttribute('href') || ''
    const match = href.match(/\/(?:explore|search_result)\/([0-9a-zA-Z]+)/)
    const id = cleanText(el.getAttribute('data-note-id')) || (match ? match[1] : '')
    return id === requestedId
  })
  const cover = card?.querySelector('a.cover[href]')
  if (!cover) return null
  cover.scrollIntoView({ block: 'center' })
  const rect = cover.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}, { selector: SEARCH_CARD_SELECTOR, requestedId: postId })

const openExactPost = async (page, postId, keyword) => {
  const searchUrl = SEARCH_BASE_URL + encodeURIComponent(keyword)
  await humanGoto(page, searchUrl)
  try {
    await page.waitForFunction((selector) => {
      return !!document.querySelector(selector) || /\/404(?:\/|$)/.test(location.pathname)
    }, SEARCH_CARD_SELECTOR, { timeout: 30000 })
  } catch {
    // Report the exact target as missing after checking blocks and all scroll rounds below.
  }
  await throwIfBlocked(page, 'search results')

  let card = await findExactCard(page, postId)
  for (let attempt = 0; !card && attempt < 12; attempt += 1) {
    await humanWheelPage(page)
    await humanPause(650, 1100)
    await throwIfBlocked(page, 'search result scrolling')
    card = await findExactCard(page, postId)
  }
  if (!card) {
    throw codedError('COMMENT_NOT_FOUND', 'Post "' + postId + '" was not found in search results for "' + keyword + '"; rerun get-post-detail --version 1 with the same postId and searchKeyword to refresh the exact target, then retry reply-to-comment.')
  }

  const point = await locateCard(page, postId)
  if (!point) {
    throw codedError('COMMENT_NOT_FOUND', 'The exact post "' + postId + '" could not be selected from search results; rerun get-post-detail --version 1 and retry reply-to-comment with its exact ids.')
  }
  await humanClickPoint(page, point)

  let opened = null
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await sleep(450)
    opened = await page.evaluate(() => {
      const mask = document.querySelector('.note-detail-mask')
      const content = mask?.querySelector('.note-content')
      return {
        is404: /\/404(?:\/|$)/.test(location.pathname),
        hasMask: !!mask,
        hasContent: !!content,
        modalNoteId: (mask?.getAttribute('note-id') || '').trim() || null,
        pathId: (location.pathname.match(/\/(?:explore|search_result)\/([0-9a-zA-Z]+)/) || [])[1] || null,
      }
    })
    if (opened.is404 || opened.hasContent) break
  }
  if (opened?.is404) {
    throw codedError('COMMENT_NOT_FOUND', 'Xiaohongshu returned 404 for post "' + postId + '"; rerun get-post-detail --version 1 to refresh the post and comment ids before retrying reply-to-comment.')
  }
  await throwIfBlocked(page, 'post detail')
  if (!opened?.hasContent || (opened.modalNoteId && opened.modalNoteId !== postId) || (opened.pathId && opened.pathId !== postId)) {
    throw codedError('COMMENT_NOT_FOUND', 'The selected search result did not resolve to exact post "' + postId + '"; rerun get-post-detail --version 1 and retry reply-to-comment without substituting another post.')
  }
}

const inspectTarget = (page, commentId) => page.evaluate(({ id }) => {
  const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const visible = (el) => {
    if (!el) return false
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
  }
  const target = Array.from(document.querySelectorAll('.comments-container .comment-item')).find((el) => el.id === id)
  if (!target) return null
  const nested = target.classList.contains('comment-item-sub')
  const parentRoot = target.closest('.parent-comment')
  const parentComment = parentRoot?.querySelector(':scope > .comment-item:not(.comment-item-sub)') || null
  const author = target.querySelector(':scope > .comment-inner-container .author-wrapper .name')
    || target.querySelector(':scope > .comment-inner-container .author .name')
    || target.querySelector('.author-wrapper .name')
  const contentRoot = target.querySelector(':scope > .comment-inner-container .content .note-text')
    || target.querySelector(':scope > .comment-inner-container .content')
    || target.querySelector('.content')
  const replyButton = target.querySelector(':scope > .comment-inner-container .interactions .reply')
    || target.querySelector('.interactions .reply')
    || target.querySelector('.reply')
  const replyVisible = visible(replyButton)
  return {
    id: target.id,
    level: nested ? 'nested_reply' : 'top_level_comment',
    parentCommentId: nested ? (parentComment?.id || null) : target.id,
    author: cleanText(author?.innerText || '') || null,
    content: cleanText(contentRoot?.innerText || '') || null,
    replyControl: {
      present: !!replyButton,
      visible: replyVisible,
      disabled: !!replyButton?.disabled || replyButton?.getAttribute('aria-disabled') === 'true',
    },
  }
}, { id: commentId })

const expandVisibleReplies = async (page) => {
  const positions = await page.evaluate(() => {
    const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
    const visible = (el) => {
      const rect = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
    }
    return Array.from(document.querySelectorAll('.reply-container .show-more'))
      .filter((el) => /展开.*回复/.test(cleanText(el.innerText)) && visible(el))
      .slice(0, 20)
      .map((el) => {
        el.scrollIntoView({ block: 'center' })
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
          ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
          : null
      })
      .filter(Boolean)
  })
  for (const point of positions) {
    await humanClickPoint(page, point)
    await humanPause(280, 520)
  }
  return positions.length
}

const findTargetWithReadOnlyNavigation = async (page, params) => {
  let target = null
  for (let round = 0; round < 14; round += 1) {
    target = await inspectTarget(page, params.commentId)
    if (target) return target
    const expanded = await expandVisibleReplies(page)
    target = await inspectTarget(page, params.commentId)
    if (target) return target
    if (expanded > 0) {
      await sleep(700)
      target = await inspectTarget(page, params.commentId)
      if (target) return target
      continue
    }
    await humanWheelPage(page)
    await humanPause(650, 1100)
    await throwIfBlocked(page, 'comment lookup')
  }
  throw codedError('COMMENT_NOT_FOUND', 'Comment or reply id "' + params.commentId + '" was not found under exact post "' + params.postId + '"; rerun get-post-detail --version 1 with the same postId and searchKeyword to refresh the exact comment id before retrying reply-to-comment.')
}

const getReplyButtonPoint = (page, commentId) => page.evaluate(({ id }) => {
  const target = Array.from(document.querySelectorAll('.comments-container .comment-item')).find((el) => el.id === id)
  const reply = target?.querySelector(':scope > .comment-inner-container .interactions .reply')
    || target?.querySelector('.interactions .reply')
    || target?.querySelector('.reply')
  if (!reply || reply.disabled) return null
  reply.scrollIntoView({ block: 'center' })
  const rect = reply.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}, { id: commentId })

const openReplyEditor = async (page, target) => {
  const point = await getReplyButtonPoint(page, target.id)
  if (!point) {
    throw codedError('PAGE_CHANGED', 'The exact reply entry point for "' + target.id + '" was unavailable; repair reply-to-comment@1 before retrying.')
  }
  await humanClickPoint(page, point)
  try {
    await page.waitForFunction(() => {
      const bar = document.querySelector('.engage-bar.active')
      const editor = bar?.querySelector('#content-textarea[contenteditable="true"]')
      const submit = bar?.querySelector('button.submit')
      return !!editor && !!submit
    }, undefined, { timeout: 10000 })
  } catch {
    throw codedError('PAGE_CHANGED', 'The exact reply editor for "' + target.id + '" did not open; repair reply-to-comment@1 before retrying.')
  }
  const opened = await page.evaluate(() => {
    const bar = document.querySelector('.engage-bar.active')
    return {
      heading: String(bar?.querySelector('.reply-content .reply')?.innerText || '').replace(/\s+/g, ' ').trim(),
      context: String(bar?.querySelector('.reply-content .content')?.innerText || '').replace(/\s+/g, ' ').trim(),
      editorText: String(bar?.querySelector('#content-textarea')?.innerText || '').trim(),
      submitDisabled: !!bar?.querySelector('button.submit')?.disabled,
    }
  })
  if (opened.editorText || (target.author && !opened.heading.includes(target.author))) {
    throw codedError('PAGE_CHANGED', 'The reply editor did not resolve to exact target "' + target.id + '"; cancel manually if needed and repair reply-to-comment@1 before retrying.')
  }
}

const captureThreadIds = (page, parentCommentId) => page.evaluate(({ parentId }) => {
  const top = Array.from(document.querySelectorAll('.comments-container .parent-comment > .comment-item:not(.comment-item-sub)')).find((el) => el.id === parentId)
  if (!top) return []
  const container = top.parentElement
  return Array.from(container.querySelectorAll('.comment-item')).map((el) => el.id).filter(Boolean)
}, { parentId: parentCommentId })

const submitReplyAtPoint = (page) => page.evaluate(() => {
  const button = document.querySelector('.engage-bar.active button.submit')
  if (!button || button.disabled) return null
  button.scrollIntoView({ block: 'center' })
  const rect = button.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
})

const inspectReplyOutcome = (page, { parentCommentId, replyText, beforeIds }) => page.evaluate(({ parentId, expected, previousIds }) => {
  const normalize = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const top = Array.from(document.querySelectorAll('.comments-container .parent-comment > .comment-item:not(.comment-item-sub)')).find((el) => el.id === parentId)
  const container = top?.parentElement || null
  const previous = new Set(previousIds)
  const candidates = container ? Array.from(container.querySelectorAll('.comment-item')) : []
  const added = candidates.find((el) => el.id && !previous.has(el.id)
    && normalize(el.querySelector('.content .note-text, .content')?.innerText || '') === normalize(expected)) || null
  const bodyText = String(document.body?.innerText || '')
  const toastSuccess = (bodyText.match(/回复成功|评论成功|发送成功/) || [])[0] || null
  const failure = (bodyText.match(/回复失败|评论失败|发送失败|内容.*违规|评论.*限制|操作过于频繁/) || [])[0] || null
  return {
    added: added ? {
      id: added.id,
      parentCommentId: added.closest('.parent-comment')?.querySelector(':scope > .comment-item:not(.comment-item-sub)')?.id || parentId,
      level: added.classList.contains('comment-item-sub') ? 'nested_reply' : 'top_level_comment',
      author: normalize(added.querySelector('.author-wrapper .name, .author .name')?.innerText || '') || null,
      content: normalize(added.querySelector('.content .note-text, .content')?.innerText || '') || null,
    } : null,
    toastSuccess,
    failure,
    editorActive: !!document.querySelector('.engage-bar.active'),
  }
}, { parentId: parentCommentId, expected: replyText, previousIds: beforeIds })

export default async function run({ page, params, log }) {
  const normalized = normalizeReplyParams(params)
  await openExactPost(page, normalized.postId, normalized.searchKeyword)
  try {
    await page.waitForFunction(() => {
      const container = document.querySelector('.note-detail-mask .comments-el')
      return !!container && !/加载中|正在加载/.test(container.innerText || '')
    }, undefined, { timeout: 30000 })
  } catch {
    // Missing comments are reported as COMMENT_NOT_FOUND after the exact target lookup below.
  }
  await throwIfBlocked(page, 'comment loading')

  const target = await findTargetWithReadOnlyNavigation(page, normalized)
  if (!target.replyControl.present || !target.replyControl.visible || target.replyControl.disabled) {
    throw codedError('PAGE_CHANGED', 'Exact comment/reply "' + target.id + '" exists, but its reply entry point is unavailable; repair reply-to-comment@1 before retrying.')
  }

  if (normalized.dryRun) {
    log('dry run verified exact target=' + target.id + ' level=' + target.level)
    return {
      status: 'dry_run',
      source: 'xiaohongshu-reply-to-comment',
      dryRun: true,
      ready: true,
      actionRequired: 'none',
      target: {
        site: 'xiaohongshu',
        postId: normalized.postId,
        searchKeyword: normalized.searchKeyword,
        commentId: normalized.commentId,
        level: target.level,
        parentCommentId: target.parentCommentId,
        author: target.author,
        url: 'https://www.xiaohongshu.com/explore/' + encodeURIComponent(normalized.postId),
      },
      reply: {
        text: normalized.replyText,
        characters: normalized.replyText.length,
      },
      replyEntryPoint: {
        present: true,
        visible: true,
        enabled: true,
        clicked: false,
        textEntered: false,
      },
      wouldExecute: {
        action: 'submit_one_comment_reply',
        postId: normalized.postId,
        commentId: normalized.commentId,
        parentCommentId: target.parentCommentId,
      },
      hint: 'Review the exact post, target comment/reply id, replyText, and public effect; rerun with dryRun:false and --confirm-write only after explicit owner approval.',
    }
  }

  await openReplyEditor(page, target)
  await humanFill(page, '.engage-bar.active #content-textarea', normalized.replyText)
  const typed = await page.evaluate((expected) => {
    const editor = document.querySelector('.engage-bar.active #content-textarea')
    const submit = document.querySelector('.engage-bar.active button.submit')
    const normalize = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
    return {
      matched: normalize(editor?.innerText || '') === normalize(expected),
      submitEnabled: !!submit && !submit.disabled,
    }
  }, normalized.replyText)
  if (!typed.matched) {
    throw codedError('PAGE_CHANGED', 'The reply editor did not retain the exact replyText; no reply was submitted. Repair reply-to-comment@1 before retrying.')
  }
  if (!typed.submitEnabled) {
    await page.waitForFunction(() => {
      const submit = document.querySelector('.engage-bar.active button.submit')
      return !!submit && !submit.disabled
    }, undefined, { timeout: 5000 }).catch(() => {
      throw codedError('PAGE_CHANGED', 'The reply submit control stayed disabled after entering exact replyText; no reply was submitted.')
    })
  }

  const beforeIds = await captureThreadIds(page, target.parentCommentId)
  const submitPoint = await submitReplyAtPoint(page)
  if (!submitPoint) {
    throw codedError('PAGE_CHANGED', 'The reply submit control was unavailable before submission; no reply was submitted.')
  }
  await humanPause(350, 750)
  await humanClickPoint(page, submitPoint)

  let added = null
  let toastSuccess = null
  let lastFailure = null
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const state = await inspectReplyOutcome(page, {
      parentCommentId: target.parentCommentId,
      replyText: normalized.replyText,
      beforeIds,
    })
    if (state.added) {
      added = state.added
      break
    }
    if (state.toastSuccess) toastSuccess = state.toastSuccess
    if (state.failure) lastFailure = state.failure
    if (state.failure && !state.editorActive) {
      throw codedError('REPLY_FAILED', 'Xiaohongshu rejected the reply: ' + state.failure + '; inspect the thread before retrying reply-to-comment.')
    }
    if (toastSuccess && !state.editorActive && attempt >= 16) break
    await sleep(250)
  }

  if (!added && !toastSuccess) {
    const reason = lastFailure ? '; last visible error: ' + lastFailure : ''
    throw codedError('REPLY_FAILED', 'The reply submission could not be verified on target "' + normalized.commentId + '"' + reason + '. It may have been submitted; inspect the thread before retrying reply-to-comment.')
  }

  log('reply verified target=' + target.id + ' newReplyId=' + (added?.id || 'null') + ' mode=' + (added ? 'comment_node' : 'success_state'))
  return {
    status: 'replied',
    source: 'xiaohongshu-reply-to-comment',
    dryRun: false,
    verified: true,
    target: {
      postId: normalized.postId,
      searchKeyword: normalized.searchKeyword,
      commentId: normalized.commentId,
      level: target.level,
      parentCommentId: target.parentCommentId,
      author: target.author,
    },
    reply: {
      id: added?.id || null,
      parentCommentId: added?.parentCommentId || target.parentCommentId,
      postId: normalized.postId,
      text: normalized.replyText,
      author: added?.author || null,
    },
    verification: {
      method: added ? 'comment_node_verified' : 'authoritative_success_state',
      targetMatched: true,
      appeared: !!added,
      newReplyId: added?.id || null,
      parentCommentId: target.parentCommentId,
      textMatched: added ? added.content === clean(normalized.replyText) : true,
      successState: added ? null : toastSuccess,
    },
  }
}
