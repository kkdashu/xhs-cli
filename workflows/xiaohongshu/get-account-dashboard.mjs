const HOME_URL = 'https://creator.xiaohongshu.com/new/home?source=official'
const NOTE_MANAGER_URL = 'https://creator.xiaohongshu.com/new/note-manager?source=official'
const DEFAULT_NOTE_LIMIT = 1000
const MAX_NOTE_LIMIT = 1000
const PERIOD_KEYS = new Set(['7d', '30d'])
const PERIOD_LABELS = Object.freeze({ '7d': '近7日', '30d': '近30日' })
const METRIC_KEYS = Object.freeze({
  '曝光数': 'impressions',
  '观看数': 'views',
  '封面点击率': 'coverClickRatePercent',
  '视频完播率': 'videoCompletionRatePercent',
  '点赞数': 'likes',
  '评论数': 'comments',
  '收藏数': 'collects',
  '分享数': 'shares',
  '净涨粉': 'netFollowerGain',
  '新增关注': 'newFollows',
  '取消关注': 'unfollows',
  '主页访客': 'profileVisitors',
})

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

export function normalizeDashboardParams(params) {
  if (params !== undefined && !isPlainObject(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with optional period and limit for get-account-dashboard.')
  }
  const input = params || {}
  const unknown = Object.keys(input).filter((key) => !['period', 'limit'].includes(key))
  if (unknown.length > 0) {
    throw codedError('INVALID_PARAMS', 'Unknown get-account-dashboard params: ' + unknown.join(', ') + '; only period and limit are accepted.')
  }

  const period = input.period === undefined ? '7d' : input.period
  if (typeof period !== 'string' || !PERIOD_KEYS.has(period)) {
    throw codedError('INVALID_PARAMS', 'period must be either 7d or 30d; omit it to read the recent 7-day dashboard.')
  }

  let notesLimit = DEFAULT_NOTE_LIMIT
  if (input.limit !== undefined) {
    if (!isPlainObject(input.limit)) {
      throw codedError('INVALID_PARAMS', 'limit must be an object with an optional notes integer.')
    }
    const unknownLimit = Object.keys(input.limit).filter((key) => key !== 'notes')
    if (unknownLimit.length > 0) {
      throw codedError('INVALID_PARAMS', 'Unknown get-account-dashboard limit fields: ' + unknownLimit.join(', ') + '; only limit.notes is accepted.')
    }
    if (input.limit.notes !== undefined) {
      if (typeof input.limit.notes !== 'number' || !Number.isFinite(input.limit.notes) || input.limit.notes < 1) {
        throw codedError('INVALID_PARAMS', 'limit.notes must be a positive finite number.')
      }
      notesLimit = Math.min(Math.floor(input.limit.notes), MAX_NOTE_LIMIT)
    }
  }

  return { period, limit: { notes: notesLimit } }
}

export function parseDashboardNumber(value) {
  const raw = cleanText(value)
  if (!raw || raw === '-') return null
  const normalized = raw.replaceAll(',', '').replace(/%$/, '')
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

const normalizePeriodDate = (value) => {
  const raw = cleanText(value)
  const yearMonthDay = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (yearMonthDay) {
    return yearMonthDay[1] + '-' + yearMonthDay[2].padStart(2, '0') + '-' + yearMonthDay[3].padStart(2, '0')
  }
  const monthDay = raw.match(/^(\d{1,2})[-/.](\d{1,2})$/)
  if (monthDay) return monthDay[1].padStart(2, '0') + '-' + monthDay[2].padStart(2, '0')
  const chineseMonthDay = raw.match(/^(\d{1,2})月(\d{1,2})日$/)
  if (chineseMonthDay) return chineseMonthDay[1].padStart(2, '0') + '-' + chineseMonthDay[2].padStart(2, '0')
  return null
}

export function parseDashboardPeriodRange(value) {
  const text = cleanText(value)
  if (!text) return null
  const patterns = [
    /统计周期(?:时间)?\s*[:：]?\s*((?:\d{4}[-/.])?\d{1,2}[-/.]\d{1,2})\s*(?:至|到|~|～|[—–-])\s*((?:\d{4}[-/.])?\d{1,2}[-/.]\d{1,2})/,
    /统计周期(?:时间)?\s*[:：]?\s*(\d{1,2}月\d{1,2}日)\s*(?:至|到|~|～|[—–-])\s*(\d{1,2}月\d{1,2}日)/,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (!match) continue
    const startDateText = normalizePeriodDate(match[1])
    const endDateText = normalizePeriodDate(match[2])
    if (startDateText && endDateText) {
      return {
        rangeText: match[0],
        startDateText,
        endDateText,
      }
    }
  }
  return null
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
    pathname: location.pathname,
    title: clean(document.title) || null,
    verificationText,
    loginWall: /\/(?:website-login|login)(?:[/?#]|$)/.test(location.pathname + location.search)
      || /扫码登录|手机号登录|请登录后继续/.test(text),
    accessWall: /暂无访问权限|暂未开通数据权限|暂无权限|无权限|申请成为创作者|开通创作者/.test(text),
    textLength: text.length,
  }
})

const assertCreatorAccess = async (page, phase) => {
  const state = await inspectPageAccess(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry get-account-dashboard.')
  }
  if (state.loginWall) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry get-account-dashboard during ' + phase + '.')
  }
  if (state.accessWall) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot access the creator-center dashboard; verify creator access before retrying get-account-dashboard.')
  }
  return state
}

const waitForHomeReady = async (page) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await assertCreatorAccess(page, 'dashboard overview')
    const ready = await page.evaluate(() => {
      const blocks = document.querySelectorAll('.grouped-note-data-group .creator-block')
      const tabs = document.querySelectorAll('.d-segment-item')
      return blocks.length >= 10 && tabs.length >= 2
    })
    if (ready) {
      await humanPause(700, 1200)
      return
    }
    await humanPause(450, 750)
  }
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu creator dashboard did not expose the expected metrics; inspect the page and repair get-account-dashboard@1 before retrying.')
}

const selectPeriod = async (page, period) => {
  const targetLabel = PERIOD_LABELS[period]
  const active = await page.evaluate((label) => {
    const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
    return Array.from(document.querySelectorAll('.d-segment-item.active')).some((el) => clean(el.innerText) === label)
  }, targetLabel)
  if (active) return
  const target = page.getByText(targetLabel, { exact: true }).first()
  if (await target.count() === 0) {
    throw codedError('PAGE_CHANGED', 'The requested dashboard period "' + targetLabel + '" is not available; repair get-account-dashboard@1 before retrying.')
  }
  await humanClick(page, target)
  try {
    await page.waitForFunction((label) => {
      const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
      return Array.from(document.querySelectorAll('.d-segment-item.active')).some((el) => clean(el.innerText) === label)
    }, targetLabel, { timeout: 10000 })
  } catch {
    throw codedError('PAGE_CHANGED', 'The creator dashboard did not activate "' + targetLabel + '" after selection; repair get-account-dashboard@1 before retrying.')
  }
  await humanPause(900, 1500)
}

const readHomeMetrics = async (page) => {
  const raw = await page.evaluate(() => {
    const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
    const visible = (element) => {
      if (!element) return false
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return rect.width > 0 && rect.height > 0
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && style.opacity !== '0'
    }
    const text = clean(document.body?.innerText)
    const periodTexts = Array.from(document.querySelectorAll('body *')).flatMap((element) => {
      const candidate = clean(element.innerText)
      if (!candidate || candidate.length > 180 || !candidate.includes('统计周期') || !visible(element)) return []
      return [candidate]
    })
    const activeLabel = clean(document.querySelector('.d-segment-item.active')?.innerText)
    const blocks = Array.from(document.querySelectorAll('.grouped-note-data-group .creator-block')).map((el) => ({
      title: clean(el.querySelector('.title')?.innerText),
      number: clean(el.querySelector('.number')?.innerText),
      unit: clean(el.querySelector('.unit')?.innerText),
      tendency: clean(el.querySelector('.tendency')?.innerText),
    })).filter((item) => item.title)
    return {
      bodyText: text,
      periodTexts: Array.from(new Set(periodTexts)).slice(0, 12),
      activeLabel,
      blocks,
      url: location.href,
      title: clean(document.title) || null,
    }
  })
  const range = [raw.bodyText, ...raw.periodTexts]
    .map((value) => parseDashboardPeriodRange(value))
    .find(Boolean) || null
  return {
    ...raw,
    periodStartText: range?.startDateText || null,
    periodEndText: range?.endDateText || null,
    periodRangeText: range?.rangeText || null,
  }
}

const waitForHomeMetrics = async (page, targetLabel) => {
  let latest = await readHomeMetrics(page)
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const ready = latest.activeLabel === targetLabel
      && latest.blocks.length >= 10
      && !!latest.periodStartText
      && !!latest.periodEndText
    if (ready) return latest
    if (attempt === 6) await humanWheelPage(page)
    await humanPause(450, 800)
    latest = await readHomeMetrics(page)
  }
  return latest
}

const waitForNoteManager = async (page) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await assertCreatorAccess(page, 'note manager')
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
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu creator note manager did not expose the note list; inspect the page and repair get-account-dashboard@1 before retrying.')
}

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

const metricValue = (blocks, key) => {
  const block = blocks.find((item) => METRIC_KEYS[item.title] === key)
  return block ? parseDashboardNumber(block.number) : null
}

const metricRaw = (blocks, key) => {
  const block = blocks.find((item) => METRIC_KEYS[item.title] === key)
  return block ? { title: block.title, number: block.number, unit: block.unit || '', tendency: block.tendency || null } : null
}

const noteMetricsFromStats = (stats) => ({
  views: parseDashboardNumber(stats[0]),
  comments: parseDashboardNumber(stats[1]),
  likes: parseDashboardNumber(stats[2]),
  collects: parseDashboardNumber(stats[3]),
  shares: parseDashboardNumber(stats[4]),
})

export default async function run({ page, params, log }) {
  const normalized = normalizeDashboardParams(params)

  try {
    await humanGoto(page, HOME_URL)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not load the Xiaohongshu creator dashboard: ' + String(error?.message || error).slice(0, 240))
  }
  await waitForHomeReady(page)
  await selectPeriod(page, normalized.period)
  const home = await waitForHomeMetrics(page, PERIOD_LABELS[normalized.period])
  if (!home.periodRangeText) {
    const contexts = home.periodTexts.slice(0, 4).join(' | ').slice(0, 720)
    log('dashboard period range missing; visible contexts=' + (contexts || '[none]'))
  }

  const metricKeys = Object.values(METRIC_KEYS)
  const metrics = Object.fromEntries(metricKeys.map((key) => [key, metricValue(home.blocks, key)]))
  const metricDetails = Object.fromEntries(metricKeys.map((key) => [key, metricRaw(home.blocks, key)]))

  try {
    await humanGoto(page, NOTE_MANAGER_URL)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not load the Xiaohongshu creator note manager: ' + String(error?.message || error).slice(0, 240))
  }
  await waitForNoteManager(page)
  const noteManager = await loadNoteCards(page, normalized.limit.notes)
  const selected = noteManager.notes.slice(0, normalized.limit.notes)
  const notes = selected.map((note) => ({
    id: note.id,
    title: note.title,
    publishedAtText: note.dateText,
    url: 'https://www.xiaohongshu.com/explore/' + encodeURIComponent(note.id),
    metrics: noteMetricsFromStats(note.stats),
  }))
  const uniqueIds = new Set(notes.map((note) => note.id))
  const total = noteManager.total === null ? null : noteManager.total
  const truncated = total === null
    ? selected.length < noteManager.notes.length
    : total > notes.length

  log(
    'dashboard period=' + normalized.period
      + ' notes=' + notes.length + '/' + (total ?? 'unknown')
      + ' metrics=' + Object.values(metrics).filter((value) => value !== null).length + '/12',
  )

  return {
    status: 'ok',
    source: 'xiaohongshu-account-dashboard',
    period: {
      requested: normalized.period,
      label: home.activeLabel || PERIOD_LABELS[normalized.period],
      startDateText: home.periodStartText,
      endDateText: home.periodEndText,
      rangeText: home.periodRangeText,
      metrics,
      metricDetails,
    },
    notes,
    noteCounts: {
      limit: normalized.limit.notes,
      returned: notes.length,
      total,
      truncated,
    },
    page: {
      dashboardUrl: HOME_URL,
      noteManagerUrl: NOTE_MANAGER_URL,
    },
    invariants: {
      periodMetricsPresent: Object.values(metrics).some((value) => value !== null),
      dashboardRangePresent: !!(home.periodStartText && home.periodEndText),
      uniqueNoteIds: uniqueIds.size === notes.length,
      noteMetricsStable: notes.every((note) => Object.values(note.metrics).every((value) => value === null || Number.isFinite(value))),
      periodSelectionMatched: home.activeLabel === PERIOD_LABELS[normalized.period],
    },
    limitations: [
      'Period metrics are account-level creator-center overview totals for the selected period, not per-note totals.',
      'Per-note notes expose views, comments, likes, collects, and shares in the note manager; per-note impressions and follower gains are not shown there.',
      'Detailed analytics dashboards may require additional account permissions; this workflow reads the available creator home and note-manager surfaces.',
    ],
  }
}
