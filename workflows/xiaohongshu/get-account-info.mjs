const EXPLORE_URL = 'https://www.xiaohongshu.com/explore'
const PROFILE_BASE = 'https://www.xiaohongshu.com/user/profile/'
const PROFILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1))
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum))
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

export function normalizeAccountInfoParams(params) {
  if (params === undefined) return {}
  if (!params || typeof params !== 'object' || Array.isArray(params) || Object.keys(params).length > 0) {
    throw codedError('INVALID_PARAMS', 'get-account-info accepts no parameters; pass an empty object or omit params. It always reads only the currently logged-in account.')
  }
  return {}
}

const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

export function normalizeBio(value) {
  const display = cleanText(value)
  if (!display || display === '还没有简介') return null
  return display
}

export function normalizeGender(value) {
  if (value === null || value === undefined || value === '') return { code: null, label: 'unknown' }
  const raw = Number(value)
  const code = Number.isFinite(raw) ? Math.trunc(raw) : null
  const label = code === 0 ? 'male' : code === 1 ? 'female' : 'unknown'
  return { code, label }
}

const inspectSessionPage = (page) => page.evaluate(() => {
  const unwrap = (value) => (
    value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
      ? value._rawValue
      : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
        ? value._value
        : value
  )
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
  const bodyText = document.body?.innerText || ''
  let verificationText = null
  for (const selector of ['[class*="captcha"]', '[id*="captcha"]', '.verify-bar', '.security-verify', '[class*="verify-modal"]']) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      const text = clean(el.innerText || el.getAttribute('aria-label') || '')
      if (text && /验证|captcha|滑块|拖动|人机/i.test(text)) {
        verificationText = text.slice(0, 240)
        break
      }
    }
    if (verificationText) break
  }
  if (!verificationText) {
    const match = bodyText.match(/请完成安全验证|拖动滑块完成验证|人机验证/)
    if (match) verificationText = match[0]
  }
  const stateUser = unwrap(window.__INITIAL_STATE__?.user)
  const userInfo = unwrap(stateUser?.userInfo) || {}
  const loggedInValue = unwrap(stateUser?.loggedIn)
  const loginWall = /\/website-login|\/login(?:[/?#]|$)/.test(location.pathname + location.search)
    || (!loggedInValue && Array.from(document.querySelectorAll('.login-container, .login-modal, .login-mask')).some((el) => {
      return visible(el) && /登录|扫码|手机号/.test(el.innerText || '')
    }))
  return {
    url: location.href,
    pathname: location.pathname,
    title: clean(document.title) || null,
    verificationText,
    loginWall,
    loggedIn: typeof loggedInValue === 'boolean' ? loggedInValue : null,
    info: {
      userId: clean(userInfo.userId || userInfo.user_id || userInfo.id) || null,
      nickname: clean(userInfo.nickname) || null,
      redId: clean(userInfo.redId || userInfo.red_id) || null,
      bio: clean(userInfo.desc) || null,
      gender: userInfo.gender === null || userInfo.gender === undefined || userInfo.gender === ''
        ? null
        : Number.isFinite(Number(userInfo.gender)) ? Number(userInfo.gender) : null,
      avatarUrl: clean(userInfo.imageb || userInfo.images) || null,
      thumbnailUrl: clean(userInfo.images || userInfo.imageb) || null,
      guest: typeof userInfo.guest === 'boolean' ? userInfo.guest : null,
    },
  }
})

const inspectProfilePage = (page) => page.evaluate(() => {
  const unwrap = (value) => (
    value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
      ? value._rawValue
      : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
        ? value._value
        : value
  )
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
  const bodyText = document.body?.innerText || ''
  let verificationText = null
  for (const selector of ['[class*="captcha"]', '[id*="captcha"]', '.verify-bar', '.security-verify', '[class*="verify-modal"]']) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      const text = clean(el.innerText || el.getAttribute('aria-label') || '')
      if (text && /验证|captcha|滑块|拖动|人机/i.test(text)) {
        verificationText = text.slice(0, 240)
        break
      }
    }
    if (verificationText) break
  }
  if (!verificationText) {
    const match = bodyText.match(/请完成安全验证|拖动滑块完成验证|人机验证/)
    if (match) verificationText = match[0]
  }
  const stateUser = unwrap(window.__INITIAL_STATE__?.user)
  const pageData = unwrap(stateUser?.userPageData) || {}
  const result = unwrap(pageData.result) || {}
  const basicInfo = unwrap(pageData.basicInfo) || {}
  const resultMessage = clean(result.message || result.msg || '')
  const hasProfile = !!(
    document.querySelector('.user-page .user-info .user-name')
    || document.querySelector('.user-info .user-name')
  )
  const pathMatch = location.pathname.match(/^\/user\/profile\/([^/]+)\/?$/)
  const pathProfileId = pathMatch ? decodeURIComponent(pathMatch[1]) : null
  const loginWall = /\/website-login|\/login(?:[/?#]|$)/.test(location.pathname + location.search)
  const stateNotFound = result.success === false
    && /不存在|注销|not\s*found|not\s*exist/i.test(resultMessage)
  const notFound = /\/404(?:[/?#]|$)/.test(location.pathname)
    || /404|页面不存在|用户不存在/.test(document.title || '')
    || stateNotFound
    || /用户不存在|该用户已注销|你访问的页面不存在|页面不存在|404\s*错误/i.test(bodyText)
  const ipText = clean(document.querySelector('.user-IP')?.innerText || '')
  const ipMatch = ipText.match(/IP属地[：:]\s*(.+)$/)
  const domNickname = clean(document.querySelector('.user-page .user-info .user-name')?.innerText
    || document.querySelector('.user-info .user-name')?.innerText || '')
  return {
    url: location.href,
    title: clean(document.title) || null,
    verificationText,
    loginWall,
    notFound,
    hasProfile,
    pathProfileId,
    resultMessage: resultMessage || null,
    nickname: clean(basicInfo.nickname || domNickname) || null,
    redId: clean(basicInfo.redId) || null,
    bioDisplay: clean(basicInfo.desc) || null,
    gender: basicInfo.gender === null || basicInfo.gender === undefined || basicInfo.gender === ''
      ? null
      : Number.isFinite(Number(basicInfo.gender)) ? Number(basicInfo.gender) : null,
    location: clean(basicInfo.location) || null,
    ipLocation: clean(basicInfo.ipLocation || (ipMatch ? ipMatch[1] : '')) || null,
    avatarUrl: clean(basicInfo.imageb) || null,
    thumbnailUrl: clean(basicInfo.images) || null,
  }
})

export default async function run({ page, params, log }) {
  normalizeAccountInfoParams(params)

  try {
    await humanGoto(page, EXPLORE_URL)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not load Xiaohongshu to read the logged-in account: ' + String(error?.message || error).slice(0, 240))
  }

  let session = null
  for (let attempt = 0; attempt < 30; attempt += 1) {
    session = await inspectSessionPage(page)
    if (session.verificationText || session.loginWall || session.loggedIn === false || session.loggedIn === true) break
    await humanPause(350, 650)
  }
  await humanPause(450, 850)
  if (session?.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Complete Xiaohongshu verification in Playwright CLI Chrome, then retry get-account-info.')
  }
  if (session?.loginWall || session?.loggedIn === false) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to Xiaohongshu in Playwright CLI Chrome, then retry get-account-info.')
  }
  if (session?.loggedIn !== true) {
    throw codedError('PAGE_CHANGED', 'Xiaohongshu did not expose the logged-in session state; repair get-account-info@1 before retrying.')
  }
  if (!session.info.userId || !PROFILE_ID_PATTERN.test(session.info.userId)) {
    throw codedError('PAGE_CHANGED', 'Xiaohongshu did not expose a valid logged-in account id; repair get-account-info@1 before retrying.')
  }

  const profileUrl = PROFILE_BASE + encodeURIComponent(session.info.userId)
  try {
    await humanGoto(page, profileUrl)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not load the logged-in Xiaohongshu profile: ' + String(error?.message || error).slice(0, 240))
  }

  let profile = null
  for (let attempt = 0; attempt < 30; attempt += 1) {
    profile = await inspectProfilePage(page)
    if (profile.verificationText || profile.loginWall || profile.notFound) break
    if (profile.pathProfileId === session.info.userId && profile.hasProfile && (profile.nickname || profile.redId)) break
    await humanPause(350, 650)
  }
  if (profile?.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Complete Xiaohongshu verification in Playwright CLI Chrome, then retry get-account-info.')
  }
  if (profile?.loginWall) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to Xiaohongshu in Playwright CLI Chrome, then retry get-account-info.')
  }
  if (profile?.notFound) {
    throw codedError('ACCOUNT_NOT_FOUND', 'The logged-in account profile was not found while resolving account info; verify the session account before retrying get-account-info.')
  }
  if (!profile?.hasProfile) {
    throw codedError('PAGE_CHANGED', 'Xiaohongshu account profile did not expose the expected identity fields; repair get-account-info@1 before retrying.')
  }
  if (profile.pathProfileId !== session.info.userId) {
    throw codedError('PAGE_CHANGED', 'The resolved profile id did not match the logged-in account id; repair get-account-info@1 before retrying.', {
      accountId: session.info.userId,
      resolvedProfileId: profile.pathProfileId,
    })
  }

  const nickname = profile.nickname || session.info.nickname
  const redId = profile.redId || session.info.redId
  if (!nickname || !redId) {
    throw codedError('PAGE_CHANGED', 'Xiaohongshu account identity is missing nickname or redId; repair get-account-info@1 before retrying.')
  }
  if (session.info.nickname && nickname !== session.info.nickname) {
    throw codedError('PAGE_CHANGED', 'The account nickname changed while reading account info; close conflicting sessions and retry get-account-info.', {
      accountId: session.info.userId,
      expectedNickname: session.info.nickname,
      observedNickname: nickname,
    })
  }
  if (session.info.redId && redId !== session.info.redId) {
    throw codedError('PAGE_CHANGED', 'The account redId changed while reading account info; close conflicting sessions and retry get-account-info.', {
      accountId: session.info.userId,
      expectedRedId: session.info.redId,
      observedRedId: redId,
    })
  }

  const avatarUrl = profile.avatarUrl || session.info.avatarUrl || session.info.thumbnailUrl || null
  const thumbnailUrl = profile.thumbnailUrl || session.info.thumbnailUrl || session.info.avatarUrl || null
  const bioDisplay = profile.bioDisplay || session.info.bio || null
  const account = {
    id: session.info.userId,
    nickname,
    redId,
    profileUrl,
    avatar: {
      url: avatarUrl,
      thumbnailUrl,
    },
    bio: normalizeBio(bioDisplay),
    bioDisplay,
    gender: normalizeGender(profile.gender ?? session.info.gender),
    location: profile.location || null,
    ipLocation: profile.ipLocation || null,
    state: {
      loggedIn: true,
      guest: session.info.guest,
    },
  }

  log('account id=' + account.id + ' nickname=' + account.nickname + ' redId=' + account.redId)
  return {
    status: 'ok',
    source: 'xiaohongshu-account-info',
    target: {
      scope: 'logged_in_self',
      accountId: account.id,
      profileUrl,
    },
    account,
    page: {
      url: profile.url,
      title: profile.title,
    },
    invariants: {
      selfAccountResolved: true,
      profileMatchesAccount: profile.pathProfileId === account.id,
      avatarUrlsAbsolute: [account.avatar.url, account.avatar.thumbnailUrl]
        .filter(Boolean)
        .every((value) => /^https?:\/\//.test(value)),
      stableAccountSchema: true,
      secretFieldsOmitted: true,
    },
    limitations: [
      'Reads only the currently logged-in account; it does not accept another profile URL or id.',
      'Returns identity fields only; it does not return notes, stats, comments, cookies, or access tokens.',
    ],
  }
}
