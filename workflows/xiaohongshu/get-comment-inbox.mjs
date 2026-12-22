const NOTE_MANAGER_URL = 'https://creator.xiaohongshu.com/new/note-manager?source=official'
const COMMENT_MANAGER_BASE = 'https://creator.xiaohongshu.com/new/comment-manager?source=official&noteId='
const DEFAULT_NOTE_LIMIT = 10
const MAX_NOTE_LIMIT = 30
const DEFAULT_COMMENT_LIMIT = 1000
const MAX_COMMENT_LIMIT = 1000
const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1))
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum))

const humanClick = async (page, target) => {
  await target.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined)
  await humanPause(300, 650)
  const box = await target.boundingBox().catch(() => null)
  if (box) {
    const x = box.x + box.width * (0.35 + Math.random() * 0.3)
    const y = box.y + box.height * (0.35 + Math.random() * 0.3)
    await page.mouse.move(x, y, { steps: randomInteger(6, 10) })
    await humanPause(120, 260)
  }
  await target.click({ delay: randomInteger(70, 140) })
  await humanPause(550, 950)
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

export function normalizeCommentInboxParams(params) {
  if (params !== undefined && !isPlainObject(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with optional limit for get-comment-inbox.')
  }
  const input = params || {}
  const unknown = Object.keys(input).filter((key) => key !== 'limit')
  if (unknown.length > 0) {
    throw codedError('INVALID_PARAMS', 'Unknown get-comment-inbox params: ' + unknown.join(', ') + '; only limit is accepted.')
  }

  let notesLimit = DEFAULT_NOTE_LIMIT
  let commentLimit = DEFAULT_COMMENT_LIMIT
  if (input.limit !== undefined) {
    if (!isPlainObject(input.limit)) {
      throw codedError('INVALID_PARAMS', 'limit must be an object with optional notes and comments integers.')
    }
    const unknownLimit = Object.keys(input.limit).filter((key) => !['notes', 'comments'].includes(key))
    if (unknownLimit.length > 0) {
      throw codedError('INVALID_PARAMS', 'Unknown get-comment-inbox limit fields: ' + unknownLimit.join(', ') + '; only limit.notes and limit.comments are accepted.')
    }
    if (input.limit.notes !== undefined) {
      if (typeof input.limit.notes !== 'number' || !Number.isFinite(input.limit.notes) || input.limit.notes < 1) {
        throw codedError('INVALID_PARAMS', 'limit.notes must be a positive finite number.')
      }
      notesLimit = Math.min(Math.floor(input.limit.notes), MAX_NOTE_LIMIT)
    }
    if (input.limit.comments !== undefined) {
      if (typeof input.limit.comments !== 'number' || !Number.isFinite(input.limit.comments) || input.limit.comments < 1) {
        throw codedError('INVALID_PARAMS', 'limit.comments must be a positive finite number.')
      }
      commentLimit = Math.min(Math.floor(input.limit.comments), MAX_COMMENT_LIMIT)
    }
  }
  return { limit: { notes: notesLimit, comments: commentLimit } }
}

export function parseCommentMetricNumber(value) {
  const raw = cleanText(value)
  if (!raw || raw === '-') return null
  const normalized = raw.replaceAll(',', '')
  const match = normalized.match(/^(-?\d+(?:\.\d+)?)\s*([万Ww亿kK])?$/)
  if (!match) return null
  const multiplier = match[2] === '万' || match[2] === 'W' || match[2] === 'w'
    ? 10000
    : match[2] === '亿'
      ? 100000000
      : match[2] === 'k' || match[2] === 'K'
        ? 1000
        : 1
  const number = Number(match[1]) * multiplier
  return Number.isFinite(number) ? number : null
}

const inspectPageAccess = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const visible = (el) => {
    if (!el) return false
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return rect.width > 0 && rect.height > 0
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && style.opacity !== '0'
  }
  const text = String(document.body?.innerText || '')
  let verificationText = null
  for (const selector of ['[class*="captcha"]', '[id*="captcha"]', '.verify-bar', '.security-verify', '[class*="verify-modal"]']) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      const candidate = clean(el.innerText || el.getAttribute('aria-label') || '')
      if (candidate && /验证|captcha|滑块|拖动|人机/i.test(candidate)) {
        verificationText = candidate.slice(0, 240)
        break
      }
    }
    if (verificationText) break
  }
  if (!verificationText) verificationText = (text.match(/请完成安全验证|拖动滑块完成验证|人机验证/) || [])[0] || null
  return {
    url: location.href,
    title: clean(document.title) || null,
    verificationText,
    loginWall: /\/(?:website-login|login)(?:[/?#]|$)/.test(location.pathname + location.search)
      || /扫码登录|手机号登录|请登录后继续/.test(text),
    accessWall: /暂无访问权限|暂未开通数据权限|暂无权限|无权限|申请成为创作者|开通创作者/.test(text),
  }
})

const assertCreatorAccess = async (page, phase) => {
  const state = await inspectPageAccess(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry get-comment-inbox.')
  }
  if (state.loginWall) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry get-comment-inbox during ' + phase + '.')
  }
  if (state.accessWall) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot access the creator-center comments surface; verify creator access before retrying get-comment-inbox.')
  }
  return state
}

const waitForNoteManager = async (page) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await assertCreatorAccess(page, 'note manager discovery')
    const ready = await page.evaluate(() => {
      const text = String(document.body?.innerText || '')
      return document.querySelectorAll('.note-card').length > 0 || /全部\s*0\b/.test(text) || /暂无.*笔记/.test(text)
    })
    if (ready) {
      await humanPause(650, 1100)
      return
    }
    await humanPause(450, 750)
  }
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu creator note manager did not expose the note list; inspect the page and repair get-comment-inbox@1 before retrying.')
}

const readCurrentAccountName = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  return clean(document.querySelector('.user-info .name-box')?.innerText
    || document.querySelector('.user-info .user-name')?.innerText
    || document.querySelector('.name-box')?.innerText) || null
})

const readNoteManager = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const text = clean(document.body?.innerText)
  const totalMatch = text.match(/(?:^|\s)全部\s*(\d+)\b/)
  const notes = Array.from(document.querySelectorAll('.note-card')).map((card) => {
    let noteId = null
    try {
      const impression = JSON.parse(card.getAttribute('data-impression') || '{}')
      noteId = impression?.noteTarget?.value?.noteId || impression?.noteId || null
    } catch {
      noteId = null
    }
    if (!noteId) {
      const href = card.querySelector('a[href*="/explore/"]')?.getAttribute('href') || ''
      const match = href.match(/\/explore\/([0-9A-Za-z_-]+)/)
      noteId = match ? match[1] : null
    }
    const stats = Array.from(card.querySelectorAll('.note-card__stat')).map((el) => clean(el.innerText))
    return {
      id: noteId,
      title: clean(card.querySelector('.note-card__title')?.innerText) || null,
      dateText: clean(card.querySelector('.note-card__time')?.innerText) || null,
      stats,
    }
  }).filter((note) => note.id)
  return {
    total: totalMatch ? Number(totalMatch[1]) : null,
    notes,
  }
})

const loadNoteCards = async (page, limit) => {
  let previousCount = -1
  let current = await readNoteManager(page)
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const targetCount = current.total === null ? limit : Math.min(current.total, limit)
    if (current.notes.length >= targetCount) break
    if (current.notes.length === previousCount) break
    previousCount = current.notes.length
    await humanWheelPage(page)
    await humanPause(700, 1150)
    current = await readNoteManager(page)
  }
  return current
}

const commentManagerUrl = (noteId) => COMMENT_MANAGER_BASE + encodeURIComponent(noteId)

const waitForCommentManager = async (page, noteId) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await assertCreatorAccess(page, 'comment manager for note ' + noteId)
    const state = await page.evaluate(() => {
      const text = String(document.body?.innerText || '')
      return {
        missingNoteId: /缺少笔记 ID/.test(text),
        hasNotePanel: !!document.querySelector('.comment-manager__note'),
        hasList: !!document.querySelector('.comment-manager__list'),
        hasEmpty: !!document.querySelector('.comment-manager__empty'),
        rowCount: document.querySelectorAll('article.comment-row').length,
      }
    })
    if (state.missingNoteId) {
      throw codedError('PAGE_CHANGED', 'The Xiaohongshu comment manager rejected noteId "' + noteId + '"; repair get-comment-inbox@1 before retrying.')
    }
    if (state.hasNotePanel && state.hasList && (state.rowCount > 0 || state.hasEmpty)) {
      await humanPause(600, 1050)
      return state
    }
    await humanPause(450, 750)
  }
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu comment manager did not load for note "' + noteId + '"; repair get-comment-inbox@1 before retrying.')
}

const loadAndExpandComments = async (page) => {
  let previousCount = -1
  for (let attempt = 0; attempt < 30; attempt += 1) {
    let expanded = false
    for (let expansion = 0; expansion < 12; expansion += 1) {
      const button = page.getByRole('button', { name: /展开.*回复/ }).first()
      if (await button.count() === 0) break
      await humanClick(page, button)
      expanded = true
      await humanPause(450, 850)
    }
    await humanWheelPage(page)
    await humanPause(550, 950)
    const count = await page.locator('article.comment-row').count()
    if (!expanded && count === previousCount) break
    previousCount = count
  }
}

const readCommentThreads = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const readMetric = (row) => {
    let likes = null
    let replyCount = null
    for (const el of row.querySelectorAll('.comment-row__metric')) {
      const label = clean(el.querySelector('svg[role="img"]')?.getAttribute('aria-label'))
      const raw = clean(el.innerText)
      const match = raw.match(/^(\d+(?:\.\d+)?)\s*([万Ww亿kK])?$/)
      if (!match) continue
      const multiplier = match[2] === '万' || match[2] === 'W' || match[2] === 'w'
        ? 10000
        : match[2] === '亿'
          ? 100000000
          : match[2] === 'k' || match[2] === 'K'
            ? 1000
            : 1
      const value = Number(match[1]) * multiplier
      if (label === '点赞') likes = Number.isFinite(value) ? value : null
      if (label === '回复') replyCount = Number.isFinite(value) ? value : null
    }
    return { likes, replyCount }
  }
  const parseRow = (row) => {
    const rawId = clean(row.getAttribute('data-comment-id'))
    if (!rawId) return null
    const platformCommentId = rawId.replace(/^comment-/, '')
    const attribution = Array.from(row.querySelectorAll('.comment-row__attribution span')).map((el) => clean(el.innerText)).filter(Boolean)
    const dateText = attribution.find((value) => /^\d{4}-\d{2}-\d{2}/.test(value)) || attribution[0] || null
    const location = attribution.find((value) => value !== dateText) || null
    const metric = readMetric(row)
    return {
      commentId: 'comment-' + platformCommentId,
      platformCommentId,
      author: { name: clean(row.querySelector('.comment-row__user')?.innerText) || null },
      content: clean(row.querySelector('.comment-content__value')?.innerText) || clean(row.querySelector('.comment-row__body')?.innerText) || null,
      dateText,
      location,
      likes: metric.likes,
      replyCount: metric.replyCount,
    }
  }

  const list = document.querySelector('.comment-manager__list')
  const rows = Array.from(list?.querySelectorAll('article.comment-row') || [])
  const threads = []
  let current = null
  for (const row of rows) {
    const parsed = parseRow(row)
    if (!parsed) continue
    const isReply = row.classList.contains('comment-manager__reply')
    if (isReply) {
      if (current) current.replies.push(parsed)
    } else {
      current = {
        ...parsed,
        level: 1,
        parentCommentId: null,
        repliedByOwner: false,
        unreplied: false,
        replies: [],
      }
      threads.push(current)
    }
  }
  const text = clean(document.body?.innerText)
  const selectedMatch = text.match(/精选评论\s*\((\d+)\)/)
  const pendingMatch = text.match(/待审核评论\s*\((\d+)\)/)
  return {
    threads,
    reportedSelectedCount: selectedMatch ? Number(selectedMatch[1]) : null,
    pendingCount: pendingMatch ? Number(pendingMatch[1]) : null,
    url: location.href,
    title: clean(document.title) || null,
  }
})

const toCommentNode = (raw, ownerName) => ({
  commentId: raw.commentId,
  platformCommentId: raw.platformCommentId,
  level: raw.level,
  parentCommentId: raw.parentCommentId,
  author: {
    name: raw.author.name,
    isOwner: ownerName !== null && raw.author.name === ownerName,
  },
  content: raw.content,
  dateText: raw.dateText,
  location: raw.location,
  likes: raw.likes,
  replyCount: raw.replyCount ?? null,
})

export default async function run({ page, params, log }) {
  const normalized = normalizeCommentInboxParams(params)
  try {
    await humanGoto(page, NOTE_MANAGER_URL)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not load the Xiaohongshu creator note manager: ' + String(error?.message || error).slice(0, 240))
  }
  await waitForNoteManager(page)
  let ownerName = await readCurrentAccountName(page)
  const noteManager = await loadNoteCards(page, normalized.limit.notes)
  const selectedCards = noteManager.notes.slice(0, normalized.limit.notes)
  const notesTruncated = noteManager.total !== null && noteManager.total > selectedCards.length
  if (!ownerName) ownerName = await readCurrentAccountName(page)
  if (!ownerName) {
    throw codedError('PAGE_CHANGED', 'The creator header did not expose the current account name, so comment owner/reply status cannot be verified; repair get-comment-inbox@1 before retrying.')
  }

  const notes = []
  let totalCommentNodes = 0
  let totalTopLevel = 0
  let totalReplies = 0
  let totalUnreplied = 0
  let totalPending = 0
  let commentsTruncated = false
  let notesWithComments = 0

  for (const card of selectedCards) {
    const cardComments = parseCommentMetricNumber(card.stats[1])
    const noteRecord = {
      postId: card.id,
      title: card.title,
      searchKeyword: card.title,
      publishedAtText: card.dateText,
      url: 'https://www.xiaohongshu.com/explore/' + encodeURIComponent(card.id),
      metrics: {
        views: parseCommentMetricNumber(card.stats[0]),
        comments: cardComments,
        likes: parseCommentMetricNumber(card.stats[2]),
        collects: parseCommentMetricNumber(card.stats[3]),
        shares: parseCommentMetricNumber(card.stats[4]),
      },
      commentCounts: {
        reported: cardComments,
        returned: 0,
        topLevel: 0,
        replies: 0,
        pending: null,
        truncated: false,
      },
      comments: [],
    }

    if (cardComments === 0) {
      notes.push(noteRecord)
      continue
    }

    try {
      await humanGoto(page, commentManagerUrl(card.id))
    } catch (error) {
      throw codedError('UNAVAILABLE', 'Could not load comment manager for note "' + card.id + '": ' + String(error?.message || error).slice(0, 240))
    }
    await waitForCommentManager(page, card.id)
    if (!ownerName) ownerName = await readCurrentAccountName(page)
    await loadAndExpandComments(page)
    const raw = await readCommentThreads(page)
    const reported = raw.reportedSelectedCount ?? cardComments
    const pending = raw.pendingCount
    if (pending !== null) totalPending += pending

    const threads = raw.threads.map((thread) => ({
      ...toCommentNode(thread, ownerName),
      repliesReturned: thread.replies.length,
      repliesComplete: thread.replyCount === null ? true : thread.replies.length >= thread.replyCount,
      repliedByOwner: ownerName !== null && thread.replies.some((reply) => reply.author.name === ownerName),
      unreplied: ownerName !== null && thread.author.name !== ownerName && !thread.replies.some((reply) => reply.author.name === ownerName),
      replies: thread.replies.map((reply) => ({
        ...toCommentNode({ ...reply, level: 2, parentCommentId: thread.commentId }, ownerName),
      })),
    }))

    threads.sort((left, right) => String(right.dateText || '').localeCompare(String(left.dateText || '')))
    let noteReturned = 0
    let noteTopLevel = 0
    let noteReplies = 0
    let noteTruncated = false
    const boundedThreads = []
    for (const thread of threads) {
      const remaining = normalized.limit.comments - totalCommentNodes
      if (remaining <= 0) {
        noteTruncated = true
        commentsTruncated = true
        break
      }
      const repliesToKeep = thread.replies.slice(0, Math.max(0, remaining - 1))
      const boundedThread = {
        ...thread,
        repliesReturned: repliesToKeep.length,
        repliesComplete: thread.replyCount === null ? true : repliesToKeep.length >= thread.replyCount,
        replies: repliesToKeep,
      }
      boundedThreads.push(boundedThread)
      noteReturned += 1 + repliesToKeep.length
      noteTopLevel += 1
      noteReplies += repliesToKeep.length
      totalCommentNodes += 1 + repliesToKeep.length
      totalTopLevel += 1
      totalReplies += repliesToKeep.length
      if (boundedThread.unreplied) totalUnreplied += 1
      if (repliesToKeep.length < thread.replies.length) {
        noteTruncated = true
        commentsTruncated = true
      }
    }
    if (reported !== null && noteReturned < reported) noteTruncated = true
    if (boundedThreads.some((thread) => thread.repliesComplete === false)) noteTruncated = true
    if (noteTruncated) commentsTruncated = true
    noteRecord.comments = boundedThreads
    noteRecord.commentCounts = {
      reported,
      returned: noteReturned,
      topLevel: noteTopLevel,
      replies: noteReplies,
      pending,
      truncated: noteTruncated,
    }
    if (noteReturned > 0) notesWithComments += 1
    notes.push(noteRecord)
  }

  log('comments scanned notes=' + selectedCards.length + ' returned=' + totalCommentNodes + ' top_level=' + totalTopLevel + ' replies=' + totalReplies)

  return {
    status: 'ok',
    source: 'xiaohongshu-comment-inbox',
    selection: {
      notesLimit: normalized.limit.notes,
      commentLimit: normalized.limit.comments,
      notesScanned: selectedCards.length,
      notesWithComments,
      notesTruncated,
      commentsReturned: totalCommentNodes,
      commentsTruncated,
      topLevelComments: totalTopLevel,
      replies: totalReplies,
      unrepliedTopLevelComments: totalUnreplied,
      pendingCommentsNotExpanded: totalPending,
      order: {
        notes: 'creator_note_manager_order',
        topLevelComments: 'date_text_descending',
        replies: 'thread_order',
      },
    },
    notes,
    limitations: [
      'Reads only comments visible in the creator-center comment manager for the selected own notes.',
      'Commenter profile ids are not exposed on this creator surface; author names are returned.',
      'Nested replies are expanded before extraction; reply completeness is checked against the displayed reply metric when available.',
      'Pending comments are counted from the pending tab but are not included in the returned comment list.',
    ],
  }
}
