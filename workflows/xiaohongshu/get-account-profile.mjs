const EXPLORE_URL = 'https://www.xiaohongshu.com/explore';
const PROFILE_BASE = 'https://www.xiaohongshu.com/user/profile/';
const PROFILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const DEFAULT_NOTE_LIMIT = 10;
const MAX_NOTE_LIMIT = 30;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1));
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum));
const humanWheelPage = async (page) => {
  const state = await page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('*')).flatMap((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const remaining = element.scrollHeight - element.clientHeight - element.scrollTop;
      if (!/auto|scroll/.test(style.overflowY) || rect.width <= 0 || rect.height <= 0 || remaining <= 60) return [];
      return [{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, remaining }];
    }).sort((left, right) => right.remaining - left.remaining);
    if (candidates.length > 0) return candidates[0];
    return {
      x: Math.max(1, window.innerWidth / 2),
      y: Math.max(1, window.innerHeight / 2),
      remaining: Math.max(0, Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0) - window.innerHeight - window.scrollY),
    };
  });
  let remaining = state.remaining;
  if (remaining <= 40) return;
  await page.mouse.move(state.x, state.y, { steps: randomInteger(5, 9) });
  await humanPause(140, 280);
  for (let step = 0; step < 4 && remaining > 20; step += 1) {
    const distance = Math.min(remaining, randomInteger(320, 560));
    await page.mouse.wheel(0, distance);
    remaining -= distance;
    await humanPause(220, 480);
  }
};
const humanGoto = async (page, url) => {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await humanPause(750, 1350);
  return response;
};

const codedError = (code, message) => {
  const error = new Error(message);
  error.name = 'XiaohongshuWorkflowError';
  error.code = code;
  return error;
};

export const normalizeNoteLimit = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 1) return DEFAULT_NOTE_LIMIT;
  return Math.min(Math.floor(numeric), MAX_NOTE_LIMIT);
};

export const normalizeProfileTarget = (value) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) {
    throw codedError(
      'INVALID_PROFILE_URL',
      'profileUrl must be a Xiaohongshu profile URL or profile id; omit it to read the logged-in account.',
    );
  }
  const raw = value.trim();
  if (PROFILE_ID_PATTERN.test(raw) && !/[./?#:]/.test(raw)) {
    return { profileId: raw, profileUrl: PROFILE_BASE + encodeURIComponent(raw), requested: raw };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw codedError(
      'INVALID_PROFILE_URL',
      'profileUrl must be a pasted https://www.xiaohongshu.com/user/profile/<id> URL or a profile id.',
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'xiaohongshu.com' && !host.endsWith('.xiaohongshu.com')) {
    throw codedError(
      'INVALID_PROFILE_URL',
      'profileUrl host must be xiaohongshu.com; other hosts are not accepted by get-account-profile.',
    );
  }
  const match = parsed.pathname.match(/^\/user\/profile\/([^/]+)\/?$/);
  const profileId = match ? decodeURIComponent(match[1]) : '';
  if (!PROFILE_ID_PATTERN.test(profileId)) {
    throw codedError(
      'INVALID_PROFILE_URL',
      'profileUrl must identify one Xiaohongshu profile at /user/profile/<id>.',
    );
  }
  return { profileId, profileUrl: PROFILE_BASE + encodeURIComponent(profileId), requested: raw };
};

const inspectPage = (page) => page.evaluate(() => {
  const unwrap = (value) => (
    value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
      ? value._rawValue
      : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
        ? value._value
        : value
  );
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && style.opacity !== '0';
  };
  const bodyText = document.body?.innerText || '';
  const state = window.__INITIAL_STATE__;
  const stateUser = unwrap(state?.user);
  const pageData = unwrap(stateUser?.userPageData) || {};
  const result = unwrap(pageData.result) || {};
  const basicInfo = unwrap(pageData.basicInfo) || {};
  let verificationText = null;
  for (const selector of ['[class*="captcha"]', '[id*="captcha"]', '.verify-bar', '.security-verify', '[class*="verify-modal"]']) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue;
      const text = clean(el.innerText || el.getAttribute('aria-label') || '');
      if (text && /验证|captcha|滑块|拖动|人机/i.test(text)) {
        verificationText = text.slice(0, 240);
        break;
      }
    }
    if (verificationText) break;
  }
  if (!verificationText) {
    const match = bodyText.match(/请完成安全验证|拖动滑块完成验证|人机验证/);
    if (match) verificationText = match[0];
  }
  const hasProfile = !!(
    document.querySelector('.user-page .user-info .user-name')
    || document.querySelector('.user-info .user-name')
  );
  const loginWall = /\/website-login|\/login(?:[/?#]|$)/.test(location.pathname + location.search)
    || (!hasProfile && Array.from(document.querySelectorAll('.login-container, .login-modal, .login-mask')).some((el) => {
      return visible(el) && /登录|扫码|手机号/.test(el.innerText || '');
    }));
  const resultMessage = clean(result.message || result.msg || '');
  const profilePath = /^\/user\/profile\/[^/]+\/?$/.test(location.pathname);
  const stateNotFound = result.success === false
    && /不存在|注销|not\s*found|not\s*exist/i.test(resultMessage);
  const bodyNotFound = /用户不存在|该用户已注销|你访问的页面不存在|页面不存在|404\s*错误/i.test(bodyText);
  const notFound = /\/404(?:[/?#]|$)/.test(location.pathname)
    || /404|页面不存在|用户不存在/.test(document.title || '')
    || stateNotFound || bodyNotFound
    || (profilePath && !hasProfile && /未连接到服务器|点击刷新/.test(bodyText));
  const notes = Array.from(document.querySelectorAll('section.note-item'));
  return {
    href: location.href,
    pathname: location.pathname,
    title: clean(document.title) || null,
    bodyLength: bodyText.length,
    verificationText,
    loginWall,
    notFound,
    resultMessage: resultMessage || null,
    hasProfile,
    hasBasicInfo: !!(basicInfo.nickname || basicInfo.redId),
    hasNotesContainer: !!(
      document.querySelector('.feeds-container, .notes-container, .note-item')
      || (Array.isArray(unwrap(stateUser?.notes)) && unwrap(stateUser.notes).length > 0)
    ),
    domNoteCount: notes.length,
    stateNoteChunks: Array.isArray(unwrap(stateUser?.notes)) ? unwrap(stateUser.notes).length : 0,
    loggedIn: typeof unwrap(stateUser?.loggedIn) === 'boolean' ? unwrap(stateUser?.loggedIn) : null,
  };
});

export default async function run({ page, params, log }) {
  let target;
  let selfProfileId = null;

  if (params?.profileUrl === undefined) {
    try {
      await humanGoto(page, EXPLORE_URL);
    } catch (error) {
      throw codedError(
        'UNAVAILABLE',
        'Could not load Xiaohongshu to resolve the logged-in account: ' + String(error?.message || error).slice(0, 240),
      );
    }
    let selfState = null;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      selfState = await inspectPage(page);
      if (selfState.verificationText || selfState.loggedIn === false || selfState.loggedIn === true) break;
      await humanPause(350, 650);
    }
    await humanPause(450, 850);
    if (selfState?.verificationText) {
      throw codedError('CAPTCHA_REQUIRED', 'Complete Xiaohongshu verification in Playwright CLI Chrome, then retry get-account-profile.');
    }
    if (selfState?.loggedIn === false) {
      throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to Xiaohongshu in Playwright CLI Chrome, then retry get-account-profile without profileUrl.');
    }
    const resolvedSelfId = await page.evaluate(() => {
      const unwrap = (value) => (
        value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
          ? value._rawValue
          : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
            ? value._value
            : value
      );
      const stateUser = unwrap(window.__INITIAL_STATE__?.user);
      const userInfo = unwrap(stateUser?.userInfo) || {};
      const link = document.querySelector('a.link-wrapper[href*="/user/profile/"], .side-bar a[href*="/user/profile/"]');
      const href = link?.getAttribute('href') || '';
      const match = href.match(/\/user\/profile\/([^/?#]+)/);
      return String(userInfo.userId || userInfo.user_id || userInfo.id || (match ? match[1] : '') || '').trim() || null;
    });
    if (!resolvedSelfId || !PROFILE_ID_PATTERN.test(resolvedSelfId)) {
      throw codedError(
        'PAGE_CHANGED',
        'Xiaohongshu did not expose the logged-in profile id. Repair get-account-profile@1 if the account controls moved.',
      );
    }
    selfProfileId = resolvedSelfId;
    target = {
      profileId: resolvedSelfId,
      profileUrl: PROFILE_BASE + encodeURIComponent(resolvedSelfId),
      requested: null,
    };
  } else {
    target = normalizeProfileTarget(params.profileUrl);
  }

  try {
    await humanGoto(page, target.profileUrl);
  } catch (error) {
    throw codedError(
      'UNAVAILABLE',
      'Could not load Xiaohongshu profile ' + target.profileId + ': ' + String(error?.message || error).slice(0, 240),
    );
  }

  let pageState = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    pageState = await inspectPage(page);
    if (pageState.verificationText) break;
    if (pageState.notFound) break;
    if (pageState.hasProfile && (pageState.hasBasicInfo || attempt >= 8)) break;
    await humanPause(350, 650);
  }
  await humanPause(450, 850);

  if (pageState?.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Complete Xiaohongshu verification in Playwright CLI Chrome, then retry get-account-profile.');
  }
  if (pageState?.notFound) {
    throw codedError(
      'ACCOUNT_NOT_FOUND',
      'Xiaohongshu account "' + target.profileId + '" was not found; verify the profile URL or id and retry.',
    );
  }
  if (pageState?.loginWall) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to Xiaohongshu in Playwright CLI Chrome, then retry get-account-profile for this profile.');
  }
  if (!pageState?.hasProfile) {
    throw codedError(
      'PAGE_CHANGED',
      'Xiaohongshu profile page did not contain the expected profile header for "' + target.profileId
        + '"; repair get-account-profile@1 selectors before retrying.',
    );
  }

  const noteLimit = normalizeNoteLimit(params?.limit?.notes);
  let previousLoaded = -1;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const counts = await page.evaluate(() => {
      const unwrap = (value) => (
        value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
          ? value._rawValue
          : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
            ? value._value
            : value
      );
      const ids = new Set();
      for (const card of document.querySelectorAll('section.note-item')) {
        const id = (card.getAttribute('data-note-id') || '').trim();
        if (id) ids.add(id);
      }
      const stateUser = unwrap(window.__INITIAL_STATE__?.user);
      const chunks = unwrap(stateUser?.notes);
      if (Array.isArray(chunks)) {
        for (const chunk of chunks) {
          const entries = unwrap(chunk);
          if (!Array.isArray(entries)) continue;
          for (const entry of entries) {
            const item = unwrap(entry);
            const id = String(item?.id || item?.noteCard?.noteId || '').trim();
            if (id) ids.add(id);
          }
        }
      }
      const pageData = unwrap(stateUser?.userPageData) || {};
      const total = Number(pageData.posted);
      return { loaded: ids.size, total: Number.isFinite(total) && total >= 0 ? total : null };
    });
    if (counts.loaded >= noteLimit) break;
    if (counts.total !== null && counts.loaded >= counts.total) break;
    if (counts.loaded === previousLoaded && attempt > 0) break;
    previousLoaded = counts.loaded;
    await humanWheelPage(page);
    await humanPause(750, 1200);
  }

  const extracted = await page.evaluate(({ targetProfileId, noteLimit }) => {
    const unwrap = (value) => (
      value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
        ? value._rawValue
        : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
          ? value._value
          : value
    );
    const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
    const cleanOrNull = (value) => clean(value) || null;
    const normalizeMultiline = (raw) => String(raw ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/^\n+|\n+$/g, '')
      .replace(/\n{3,}/g, '\n\n');
    const absoluteUrl = (value) => {
      if (typeof value !== 'string' || !value.trim()) return null;
      try {
        const parsed = new URL(value, location.origin);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        if (parsed.protocol === 'http:') parsed.protocol = 'https:';
        return parsed.href;
      } catch {
        return null;
      }
    };
    const firstUrl = (...values) => {
      for (const value of values) {
        const url = absoluteUrl(value);
        if (url) return url;
      }
      return null;
    };
    const visible = (el) => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && style.opacity !== '0';
    };
    const parseCount = (value) => {
      const text = cleanOrNull(value);
      if (!text) return null;
      const match = text.match(/(\d+(?:\.\d+)?)\s*([万亿wWkK]?)/);
      if (!match) return null;
      const multiplier = /[万wW]/.test(match[2]) ? 10000 : /亿/.test(match[2]) ? 100000000 : /[kK]/.test(match[2]) ? 1000 : 1;
      return Math.round(Number(match[1]) * multiplier);
    };
    const pathProfileMatch = location.pathname.match(/\/user\/profile\/([^/?#]+)/);
    const profileId = pathProfileMatch ? decodeURIComponent(pathProfileMatch[1]) : targetProfileId;
    const profileUrl = 'https://www.xiaohongshu.com/user/profile/' + encodeURIComponent(profileId);
    const root = document.querySelector('.user-page') || document.querySelector('.user-info') || document.body;
    const infoRoot = document.querySelector('.user-info') || root;
    const state = window.__INITIAL_STATE__;
    const stateUser = unwrap(state?.user);
    const pageData = unwrap(stateUser?.userPageData) || {};
    const basicInfo = unwrap(pageData.basicInfo) || {};
    const result = unwrap(pageData.result) || {};
    const interactions = Array.isArray(unwrap(pageData.interactions)) ? unwrap(pageData.interactions) : [];
    const tags = Array.isArray(unwrap(pageData.tags)) ? unwrap(pageData.tags) : [];

    const nameRoot = infoRoot.querySelector('.user-name');
    let nameFromDom = '';
    if (nameRoot) {
      const clone = nameRoot.cloneNode(true);
      for (const badge of clone.querySelectorAll('img, svg, .icon, .badge, [class*="verify"], [class*="official"]')) badge.remove();
      nameFromDom = clean(clone.textContent || '');
    }
    const name = nameFromDom || cleanOrNull(basicInfo.nickname) || null;

    const redIdText = cleanOrNull(infoRoot.querySelector('.user-redId')?.innerText || '');
    const redIdFromDom = redIdText ? cleanOrNull(redIdText.replace(/^.*?小红书号[：:]\s*/, '')) : null;
    const redId = cleanOrNull(basicInfo.redId) || redIdFromDom;

    const avatar = firstUrl(
      basicInfo.imageb,
      basicInfo.images,
      infoRoot.querySelector('.avatar img, .user-image')?.currentSrc,
      infoRoot.querySelector('.avatar img, .user-image')?.src,
    );
    const bioFromDom = normalizeMultiline(infoRoot.querySelector('.user-desc')?.innerText || '');
    const rawBio = bioFromDom || normalizeMultiline(basicInfo.desc || '') || null;
    const bio = rawBio && !/^(?:还没有简介|暂无简介|这个人很懒，什么都没留下)$/.test(rawBio) ? rawBio : null;

    const ipFromDomText = cleanOrNull(infoRoot.innerText || '');
    const ipDomMatch = ipFromDomText ? ipFromDomText.match(/IP属地[：:]\s*([^\s]+)/) : null;
    const stateLocationTag = tags.find((tag) => clean(tag?.tagType).toLowerCase() === 'location');
    const ipLocation = cleanOrNull(basicInfo.ipLocation) || (ipDomMatch ? cleanOrNull(ipDomMatch[1]) : null);
    const profileLocation = stateLocationTag ? cleanOrNull(stateLocationTag.name) : null;
    const resolvedLocation = ipLocation || profileLocation;

    const badges = [];
    const seenBadges = new Set();
    const addBadge = (text, type) => {
      const value = cleanOrNull(text);
      if (!value) return;
      const key = value;
      if (seenBadges.has(key)) return;
      seenBadges.add(key);
      badges.push({ text: value, type: cleanOrNull(type) });
    };
    for (const tag of tags) addBadge(tag?.name || tag?.text, tag?.tagType || tag?.type || 'profile-tag');
    for (const tag of infoRoot.querySelectorAll('.user-tags .tag-item')) addBadge(tag.innerText, 'profile-tag');

    let verification = { verified: false, text: null, type: null };
    const verificationKeys = Object.keys({ ...basicInfo, ...pageData })
      .filter((key) => /verif|official|enterprise|identity|auth|badge/i.test(key) && !/token|cookie|secret/i.test(key));
    for (const key of verificationKeys) {
      const value = unwrap(basicInfo[key] ?? pageData[key]);
      if (value === true) {
        verification = { verified: true, text: verification.text, type: verification.type || key };
      } else if (typeof value === 'string' && value.trim()) {
        verification = { verified: true, text: verification.text || cleanOrNull(value), type: verification.type || key };
      } else if (value && typeof value === 'object') {
        for (const [childKey, childValue] of Object.entries(value)) {
          const scalar = unwrap(childValue);
          if (scalar === true || (typeof scalar === 'string' && scalar.trim())) {
            verification = {
              verified: true,
              text: verification.text || (typeof scalar === 'string' ? cleanOrNull(scalar) : null),
              type: verification.type || childKey || key,
            };
          }
        }
      }
    }
    const verifyElements = Array.from(infoRoot.querySelectorAll('.user-name [class*="verify"], .user-name [class*="official"], .user-name [class*="badge"], .user-name .icon, .user-name img, .user-info [class*="official-verify"]'))
      .filter(visible);
    for (const el of verifyElements) {
      const className = String(el.className || '');
      const text = cleanOrNull(el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('aria-label') || el.innerText || '');
      if (/verified|official|verify|认证/i.test(className + ' ' + (text || ''))) {
        verification = {
          verified: true,
          text: verification.text || text,
          type: verification.type || cleanOrNull(className) || 'dom-badge',
        };
      }
      if (text) addBadge(text, /verify|official|认证/i.test(className + ' ' + text) ? 'verification' : 'badge');
    }
    for (const badge of badges) {
      if (/官方认证|个人认证|企业认证|专业认证|品牌|机构|官方|认证/i.test(badge.text)) {
        verification = {
          verified: true,
          text: verification.text || badge.text,
          type: verification.type || badge.type || 'profile-badge',
        };
      }
    }

    const stats = {
      following: null,
      followers: null,
      likesAndCollects: null,
      notes: null,
      collectionNotes: null,
      albums: null,
      files: null,
    };
    const labelToKey = (label) => {
      if (/关注/.test(label)) return 'following';
      if (/粉丝/.test(label)) return 'followers';
      if (/获赞|收藏/.test(label)) return 'likesAndCollects';
      return null;
    };
    for (const item of interactions) {
      const type = clean(item?.type).toLowerCase();
      const key = type === 'follows' ? 'following'
        : type === 'fans' ? 'followers'
          : type === 'interaction' ? 'likesAndCollects'
            : labelToKey(clean(item?.name));
      if (key) {
        const value = cleanOrNull(item?.count || item?.i18nCount);
        if (value) stats[key] = value;
      }
    }
    for (const item of infoRoot.querySelectorAll('.user-interactions .clickable')) {
      const key = labelToKey(clean(item.innerText));
      const value = cleanOrNull(item.querySelector('.count')?.innerText || item.innerText);
      if (key && value && stats[key] === null) stats[key] = value;
    }
    if (Number.isFinite(Number(pageData.posted)) && Number(pageData.posted) >= 0) {
      stats.notes = String(Number(pageData.posted));
    }
    const tabPublic = unwrap(pageData.tabPublic) || {};
    const collectionNote = unwrap(tabPublic.collectionNote);
    const collectionBoard = unwrap(tabPublic.collectionBoard);
    const collectionFile = unwrap(tabPublic.collectionFile);
    if (collectionNote && Number.isFinite(Number(collectionNote.count))) stats.collectionNotes = String(Number(collectionNote.count));
    if (collectionBoard && Number.isFinite(Number(collectionBoard.count))) stats.albums = String(Number(collectionBoard.count));
    if (collectionFile && Number.isFinite(Number(collectionFile.count))) stats.files = String(Number(collectionFile.count));

    const stateCards = new Map();
    const stateOrder = [];
    const chunks = unwrap(stateUser?.notes);
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) {
        const entries = unwrap(chunk);
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          const item = unwrap(entry);
          if (!item || typeof item !== 'object') continue;
          const card = unwrap(item.noteCard) || item;
          const id = cleanOrNull(item.id || card.noteId || card.id);
          if (!id) continue;
          if (!stateCards.has(id)) stateOrder.push(id);
          stateCards.set(id, card);
        }
      }
    }

    const domCards = new Map();
    const domOrder = [];
    for (const cardEl of document.querySelectorAll('section.note-item')) {
      const coverLink = cardEl.querySelector('a.cover[href]');
      const href = coverLink?.getAttribute('href') || '';
      const id = cleanOrNull(cardEl.getAttribute('data-note-id'))
        || cleanOrNull((href.match(/\/user\/profile\/[^/?#]+\/([^/?#]+)/) || [])[1])
        || cleanOrNull((href.match(/\/(?:explore|search_result)\/([^/?#]+)/) || [])[1]);
      if (!id) continue;
      if (!domCards.has(id)) domOrder.push(id);
      domCards.set(id, cardEl);
    }

    const allIds = [];
    const seenIds = new Set();
    for (const id of [...domOrder, ...stateOrder]) {
      if (!seenIds.has(id)) {
        seenIds.add(id);
        allIds.push(id);
      }
    }

    const selectableIds = allIds.slice(0, noteLimit);
    const notes = selectableIds.map((id) => {
      const cardEl = domCards.get(id) || null;
      const stateCard = stateCards.get(id) || null;
      const coverLink = cardEl?.querySelector('a.cover[href]') || null;
      const coverImg = coverLink?.querySelector('img')
        || cardEl?.querySelector('.cover img, img.cover')
        || null;
      const coverState = unwrap(stateCard?.cover) || {};
      const cover = firstUrl(
        coverImg?.currentSrc,
        coverImg?.src,
        coverImg?.getAttribute?.('data-src'),
        coverState.urlDefault,
        coverState.urlPre,
        coverState.url,
      );
      const title = cleanOrNull(
        cardEl?.querySelector('a.title')?.innerText
        || cardEl?.querySelector('.title')?.innerText
        || stateCard?.displayTitle
        || stateCard?.title,
      );
      const interactInfo = unwrap(stateCard?.interactInfo) || {};
      const domLikeCount = cleanOrNull(cardEl?.querySelector('.like-wrapper .count')?.innerText || '');
      const rawType = clean(stateCard?.type).toLowerCase();
      const mediaType = rawType === 'video' || cardEl?.querySelector('.play-icon, .video-icon')
        ? 'video'
        : rawType === 'live-photo' || rawType === 'live_photo'
          ? 'live-photo'
          : rawType === 'normal' || cardEl?.querySelector('.cover img')
            ? 'image'
            : null;
      const timestamp = Number(stateCard?.time);
      let date = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp).toISOString() : null;
      const dateText = cleanOrNull(cardEl?.querySelector('.date, .time, time')?.innerText || cardEl?.querySelector('time')?.getAttribute('datetime') || '');
      if (!date && dateText) date = dateText;
      return {
        id,
        title,
        url: 'https://www.xiaohongshu.com/explore/' + encodeURIComponent(id),
        cover,
        mediaType,
        metrics: {
          likes: cleanOrNull(interactInfo.likedCount ?? interactInfo.likeCount ?? domLikeCount),
          collects: cleanOrNull(interactInfo.collectedCount ?? interactInfo.collectCount),
          comments: cleanOrNull(interactInfo.commentCount),
          shares: cleanOrNull(interactInfo.shareCount),
        },
        date,
        dateText,
      };
    });

    const totalFromState = Number(pageData.posted);
    const total = Number.isFinite(totalFromState) && totalFromState >= 0 ? totalFromState : null;
    const displayed = allIds.length;
    return {
      profile: {
        id: profileId,
        name,
        redId,
        profileUrl,
        avatar,
        bio,
        location: resolvedLocation,
        ipLocation,
        profileLocation,
        verification,
        badges,
        stats,
      },
      notes,
      noteCounts: {
        limit: noteLimit,
        returned: notes.length,
        displayed,
        total,
        truncated: notes.length < (total ?? displayed),
      },
      page: {
        url: location.origin + location.pathname,
        title: cleanOrNull(document.title),
      },
      diagnostics: {
        resultSuccess: result.success !== false,
        resultMessage: cleanOrNull(result.message || result.msg || ''),
        cardsInDom: domCards.size,
        cardsInState: stateCards.size,
      },
    };
  }, { targetProfileId: target.profileId, noteLimit });

  if (!extracted.profile.id || extracted.profile.id !== target.profileId) {
    throw codedError(
      'PAGE_CHANGED',
      'Resolved profile id "' + extracted.profile.id + '" did not match requested profile "' + target.profileId
        + '"; repair get-account-profile@1 before retrying.',
    );
  }
  if (!extracted.profile.name) {
    throw codedError(
      'PAGE_CHANGED',
      'Xiaohongshu profile "' + target.profileId + '" loaded without a visible account name; repair get-account-profile@1.',
    );
  }

  const uniqueNoteIds = new Set(extracted.notes.map((note) => note.id));
  log(
    'profile id=' + extracted.profile.id
      + ' notes=' + extracted.noteCounts.returned + '/' + (extracted.noteCounts.total ?? 'unknown')
      + ' displayed=' + extracted.noteCounts.displayed,
  );
  return {
    status: 'ok',
    source: 'xiaohongshu-account-profile',
    target: {
      requested: target.requested,
      profileId: extracted.profile.id,
      profileUrl: extracted.profile.profileUrl,
      isSelf: selfProfileId !== null && selfProfileId === extracted.profile.id,
    },
    profile: extracted.profile,
    notes: extracted.notes,
    noteCounts: extracted.noteCounts,
    page: extracted.page,
    invariants: {
      profileResolved: true,
      uniqueNoteIds: uniqueNoteIds.size === extracted.notes.length,
      limitRespected: extracted.notes.length <= noteLimit,
      coversAbsolute: extracted.notes.every((note) => note.cover === null || /^https?:\/\//.test(note.cover)),
      stableNoteSchema: true,
    },
  };
}
