const DEFAULT_LIMITS = Object.freeze({ posts: 5, comments: 10, replies: 20 });
const LIMIT_CAPS = Object.freeze({ posts: 10, comments: 30, replies: 50 });

const normalizeLimitValue = (value, fallback, maximum) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 1) return fallback;
  return Math.min(Math.floor(numeric), maximum);
};

export function normalizeWorkflowLimits(params) {
  const requestedLimit = params?.limit && typeof params.limit === 'object' && !Array.isArray(params.limit)
    ? params.limit
    : {};
  return {
    posts: normalizeLimitValue(requestedLimit.posts, DEFAULT_LIMITS.posts, LIMIT_CAPS.posts),
    comments: normalizeLimitValue(
      requestedLimit.comments ?? params?.commentLimit,
      DEFAULT_LIMITS.comments,
      LIMIT_CAPS.comments,
    ),
    replies: normalizeLimitValue(requestedLimit.replies, DEFAULT_LIMITS.replies, LIMIT_CAPS.replies),
  };
}

export function createMediaAccounting(items) {
  const mediaItems = Array.isArray(items) ? items : [];
  return {
    returned: mediaItems.length,
    total: mediaItems.length,
    truncated: false,
    items: mediaItems,
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1));
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum));

const humanClickPoint = async (page, point) => {
  const targetX = point.x + (Math.random() - 0.5) * 4;
  const targetY = point.y + (Math.random() - 0.5) * 4;
  const startX = Math.max(1, targetX - randomInteger(28, 76));
  const startY = Math.max(1, targetY - randomInteger(14, 46));
  const steps = randomInteger(6, 10);
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    await page.cdp('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: startX + (targetX - startX) * progress,
      y: startY + (targetY - startY) * progress + Math.sin(progress * Math.PI) * randomInteger(-8, 8),
    });
    await humanPause(35, 75);
  }
  await humanPause(90, 210);
  await page.cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: targetX, y: targetY, button: 'left', clickCount: 1,
  });
  await humanPause(70, 140);
  await page.cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: targetX, y: targetY, button: 'left', clickCount: 1,
  });
  await humanPause(220, 480);
};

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

export default async function run({ page, params, log }) {
  const keyword = String(params?.keyword || '周末去哪玩').trim() || '周末去哪玩';
  const limits = normalizeWorkflowLimits(params);
  const expandRepliesEnabled = params?.expandReplies !== false;
  const postLimit = limits.posts;
  const requiredPostCount = Math.min(postLimit, 5);
  const SEARCH_URL = 'https://www.xiaohongshu.com/search_result?keyword=' + encodeURIComponent(keyword);
  const TOP_COMMENT_SELECTOR = '.comments-container .parent-comment > .comment-item:not(.comment-item-sub)';

  const blockedInfo = async () => page.evaluate(() => {
    const visible = (el) => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && style.opacity !== '0';
    };
    const selectors = [
      '.login-container', '.login-modal', '.login-mask',
      '[class*="login-modal"]', '[class*="login-container"]',
      '[class*="captcha"]', '[id*="captcha"]', '[class*="Captcha"]',
      '[class*="verify-bar"]', '[class*="security-verify"]', '[class*="verify-modal"]',
    ];
    for (const selector of selectors) {
      for (const el of document.querySelectorAll(selector)) {
        if (!visible(el)) continue;
        const text = (el.innerText || '').trim();
        if (text && /登录|验证|扫码|滑块|安全|captcha/i.test(text)) {
          return { selector, text: text.slice(0, 300) };
        }
      }
    }
    const bodyText = document.body ? document.body.innerText : '';
    const match = bodyText.match(/扫码登录|请登录后查看|登录后查看|请完成安全验证|拖动滑块完成验证|人机验证/);
    return match ? { textHint: match[0] } : null;
  });

  const blockedResult = async (reason) => {
    let snapshot = null;
    try {
      snapshot = await page.snapshot();
    } catch (error) {
      snapshot = 'snapshot failed: ' + String(error);
    }
    const meta = await page.evaluate(() => ({ url: location.href, title: document.title }));
    return {
      status: 'blocked',
      reason,
      url: meta.url,
      title: meta.title,
      pageSnapshot: snapshot,
    };
  };

  const waitForSearch = async () => {
    await page.waitForFunction((required) => {
      const cards = Array.from(document.querySelectorAll('section.note-item'));
      return cards.filter((card) => card.querySelector('a.cover[href]') && card.querySelector('a.title')).length >= required;
    }, Math.min(requiredPostCount, 5), { timeout: 30000 });
    await sleep(1200);
  };

  const ensureSearchReady = async () => {
    const path = await page.evaluate(() => location.pathname);
    if (!/\/search_result/.test(path)) {
      await humanGoto(page, SEARCH_URL);
    }
    await waitForSearch();
    const blocked = await blockedInfo();
    if (blocked) return blocked;
    return null;
  };

  let maxDisplayedCardCount = 0;
  const recordDisplayedCards = async () => {
    const ids = await page.evaluate(() => {
      const found = new Set();
      for (const el of document.querySelectorAll('section.note-item')) {
        const cover = el.querySelector('a.cover[href]');
        const titleEl = el.querySelector('a.title');
        if (!cover || !titleEl) continue;
        const href = cover.getAttribute('href') || '';
        const match = href.match(/\/(?:explore|search_result)\/([0-9a-zA-Z]+)/);
        const id = (el.getAttribute('data-note-id') || '').trim() || (match ? match[1] : '');
        if (id) found.add(id);
      }
      return Array.from(found);
    });
    maxDisplayedCardCount = Math.max(maxDisplayedCardCount, ids.length);
  };

  await humanGoto(page, SEARCH_URL);
  await waitForSearch();
  await recordDisplayedCards();
  const initialBlocked = await blockedInfo();
  if (initialBlocked) return await blockedResult('login/captcha on search page: ' + JSON.stringify(initialBlocked));

  const nextUnvisitedCard = async (attemptedIds) => page.evaluate((ids) => {
    const attempted = new Set(ids);
    const clean = (value) => (value || '').replace(/\s+/g, ' ').trim();
    for (const el of document.querySelectorAll('section.note-item')) {
      const cover = el.querySelector('a.cover[href]');
      const titleEl = el.querySelector('a.title');
      if (!cover || !titleEl) continue;
      const href = cover.getAttribute('href') || '';
      const match = href.match(/\/(?:explore|search_result)\/([0-9a-zA-Z]+)/);
      const id = (el.getAttribute('data-note-id') || '').trim() || (match ? match[1] : '');
      if (!id || attempted.has(id)) continue;
      const cardTitle = clean(titleEl.innerText);
      if (!cardTitle) continue;
      return {
        id,
        dataNoteId: (el.getAttribute('data-note-id') || '').trim(),
        href,
        sourceUrl: new URL(href, location.origin).href,
        cardTitle,
      };
    }
    return null;
  }, Array.from(attemptedIds));

  const locateAndClickCard = async (card) => {
    const pos = await page.evaluate(({ id, dataNoteId, sourceUrl }) => {
      const cards = Array.from(document.querySelectorAll('section.note-item'));
      const cardEl = cards.find((el) => el.getAttribute('data-note-id') === (dataNoteId || id))
        || cards.find((el) => {
          const cover = el.querySelector('a.cover[href]');
          if (!cover) return false;
          const href = new URL(cover.getAttribute('href') || '', location.origin).href;
          return href === sourceUrl || href.includes('/' + id);
        });
      const cover = cardEl && cardEl.querySelector('a.cover[href]');
      if (!cover) return null;
      cover.scrollIntoView({ block: 'center' });
      const rect = cover.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }, card);
    if (!pos) return false;
    await humanPause(350, 650);
    await humanClickPoint(page, pos);
    return true;
  };

  const waitForNoteOpen = async () => {
    for (let i = 0; i < 30; i += 1) {
      await sleep(500);
      const state = await page.evaluate(() => {
        const mask = document.querySelector('.note-detail-mask');
        return {
          is404: /\/404/.test(location.pathname),
          hasMask: !!mask,
          hasContent: !!(mask && (mask.querySelector('.note-content .title') || mask.querySelector('.note-content .desc'))),
          hasComments: !!(mask && mask.querySelector('.comments-el')),
        };
      });
      if (state.is404) return '404';
      if (state.hasMask && state.hasContent && state.hasComments) return 'open';
    }
    return 'timeout';
  };

  const waitForComments = async () => {
    let lastState = null;
    for (let i = 0; i < 44; i += 1) {
      lastState = await page.evaluate((selector) => {
        const commentsEl = document.querySelector('.note-detail-mask .comments-el');
        if (!commentsEl) return { present: false };
        const text = commentsEl.innerText || '';
        return {
          present: true,
          loading: /加载中|正在加载/.test(text),
          topCount: commentsEl.querySelectorAll(selector.replace('.comments-container ', '')).length,
          totalText: (text.match(/共\s*[\d.]+\s*[万亿wWkK]?\s*条评论/) || [])[0] || null,
        };
      }, TOP_COMMENT_SELECTOR);
      if (lastState.present && !lastState.loading
        && (lastState.topCount > 0 || /共\s*0\s*条评论/.test(lastState.totalText || '') || i >= 24)) {
        break;
      }
      await sleep(450);
    }
    await sleep(500);
    return lastState;
  };

  const replyState = async (commentIndex) => page.evaluate(({ selector, index }) => {
    const clean = (value) => (value || '').replace(/\s+/g, ' ').trim();
    const topEl = Array.from(document.querySelectorAll(selector))[index];
    if (!topEl) return { exists: false, replyCount: 0, expanderText: '', expanderVisible: false };
    const replyContainer = topEl.parentElement ? topEl.parentElement.querySelector('.reply-container') : null;
    const replies = replyContainer ? replyContainer.querySelectorAll('.comment-item-sub') : [];
    const expanders = replyContainer
      ? Array.from(replyContainer.querySelectorAll('.show-more')).filter((el) => /展开.*回复/.test(clean(el.innerText)))
      : [];
    const expander = expanders[0] || null;
    let expanderVisible = false;
    if (expander) {
      const rect = expander.getBoundingClientRect();
      expanderVisible = rect.width > 0 && rect.height > 0;
    }
    return {
      exists: true,
      replyCount: replies.length,
      expanderText: clean(expander ? expander.innerText : ''),
      expanderVisible,
    };
  }, { selector: TOP_COMMENT_SELECTOR, index: commentIndex });

  const clickExpander = async (commentIndex) => page.evaluate(({ selector, index }) => {
    const clean = (value) => (value || '').replace(/\s+/g, ' ').trim();
    const topEl = Array.from(document.querySelectorAll(selector))[index];
    const replyContainer = topEl && topEl.parentElement ? topEl.parentElement.querySelector('.reply-container') : null;
    const expander = replyContainer
      ? Array.from(replyContainer.querySelectorAll('.show-more')).find((el) => /展开.*回复/.test(clean(el.innerText)))
      : null;
    if (!expander) return null;
    expander.scrollIntoView({ block: 'center' });
    const rect = expander.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      text: clean(expander.innerText),
    };
  }, { selector: TOP_COMMENT_SELECTOR, index: commentIndex });

  const expandReplies = async () => {
    const topCount = await page.evaluate((selector) => document.querySelectorAll(selector).length, TOP_COMMENT_SELECTOR);
    const limitedCount = Math.min(topCount, limits.comments);
    const incompleteIndexes = new Set();
    if (!expandRepliesEnabled) return incompleteIndexes;

    for (let commentIndex = 0; commentIndex < limitedCount; commentIndex += 1) {
      const seenControls = new Set();
      for (let round = 0; round < 4; round += 1) {
        const before = await replyState(commentIndex);
        if (!before.exists) {
          incompleteIndexes.add(commentIndex);
          break;
        }
        if (!before.expanderText) break;
        if (!before.expanderVisible || seenControls.has(before.expanderText)) {
          incompleteIndexes.add(commentIndex);
          break;
        }
        seenControls.add(before.expanderText);
        const pos = await clickExpander(commentIndex);
        if (!pos) {
          incompleteIndexes.add(commentIndex);
          break;
        }
        await humanClickPoint(page, pos);

        let changed = false;
        let after = before;
        for (let wait = 0; wait < 30; wait += 1) {
          await sleep(300);
          after = await replyState(commentIndex);
          if (!after.exists || !after.expanderText
            || after.replyCount > before.replyCount
            || after.expanderText !== before.expanderText) {
            changed = true;
            break;
          }
        }
        if (!changed) {
          incompleteIndexes.add(commentIndex);
          break;
        }
      }
    }
    return incompleteIndexes;
  };

  const extractPost = async (card, incompleteIndexes) => page.evaluate(({ card, limits, incompleteIndexes }) => {
    const clean = (value) => (value || '').replace(/\s+/g, ' ').trim();
    const cleanOrNull = (value) => clean(value) || null;
    const normalizeMultiline = (raw) => (raw || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/^\n+|\n+$/g, '')
      .replace(/\n{3,}/g, '\n\n');
    const textFromNode = (node) => {
      if (!node) return '';
      if (node.nodeType === 3) return node.nodeValue || '';
      if (node.nodeType !== 1) return '';
      const tag = node.tagName;
      if (tag === 'BR') return '\n';
      if (tag === 'IMG') {
        const className = typeof node.className === 'string' ? node.className : '';
        if (className.includes('note-content-emoji')) return '[表情]';
        const alt = clean(node.getAttribute('alt'));
        return alt ? '[' + alt + ']' : '[图片]';
      }
      let text = '';
      for (const child of node.childNodes) {
        if (child.nodeType === 1 && /^(SCRIPT|STYLE)$/.test(child.tagName)) continue;
        text += textFromNode(child);
      }
      if (/^(P|DIV|LI|BLOCKQUOTE|H1|H2|H3)$/.test(tag) && text && !text.endsWith('\n')) text += '\n';
      return text;
    };
    const contentFrom = (root, fallback) => {
      const value = normalizeMultiline(textFromNode(root));
      return value || fallback;
    };
    const hashText = (value) => {
      let hash = 2166136261;
      for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      return (hash >>> 0).toString(16).padStart(8, '0');
    };
    const parseNumber = (value) => {
      const match = clean(value).match(/(\d+(?:\.\d+)?)\s*([万亿wWkK]?)/);
      if (!match) return null;
      const multiplier = /[万wW]/.test(match[2]) ? 10000 : /[亿]/.test(match[2]) ? 100000000 : /[kK]/.test(match[2]) ? 1000 : 1;
      return Math.round(Number(match[1]) * multiplier);
    };
    const safeUrl = (value) => {
      try {
        const parsed = new URL(value, location.origin);
        return parsed.origin + parsed.pathname;
      } catch {
        return null;
      }
    };
    const profileInfo = (root) => {
      const link = root?.querySelector('a.name[href*="/user/profile/"]')
        || root?.querySelector('a[href*="/user/profile/"]');
      const nameEl = root?.querySelector('.author .name')
        || root?.querySelector('.author-wrapper .name')
        || link;
      const href = link ? (link.getAttribute('href') || '') : '';
      const idMatch = href.match(/\/user\/profile\/([^/?#]+)/);
      const dataUserId = (link && link.getAttribute('data-user-id'))
        || (root && root.querySelector('[data-user-id]') && root.querySelector('[data-user-id]').getAttribute('data-user-id'))
        || '';
      const profileId = clean(dataUserId) || (idMatch ? idMatch[1] : null);
      const profileUrl = profileId
        ? location.origin + '/user/profile/' + profileId
        : href ? new URL(href, location.origin).href.split('?')[0] : null;
      return {
        name: cleanOrNull(nameEl ? nameEl.innerText : link ? link.innerText : ''),
        profileId,
        profileUrl,
      };
    };
    const parseDateLocation = (dateEl) => {
      const rawText = clean(dateEl ? dateEl.innerText : '');
      let location = cleanOrNull(dateEl ? dateEl.querySelector('.location')?.innerText : '');
      const dateSpans = dateEl
        ? Array.from(dateEl.querySelectorAll('span:not(.location)')).map((el) => clean(el.innerText)).filter(Boolean)
        : [];
      let date = dateSpans.length ? dateSpans.join(' ') : rawText;
      if (!location && rawText && !dateEl?.querySelector('.location')) {
        const parts = rawText.split(' ').filter(Boolean);
        const last = parts[parts.length - 1];
        if (parts.length > 1 && last && !/[0-9]|前|昨|今|刚刚|分钟|小时/.test(last)) {
          location = last;
          parts.pop();
          date = parts.join(' ');
        }
      }
      if (location) date = clean(date.replace(location, ''));
      return { date: date || null, location, dateText: rawText || null };
    };

    const mask = document.querySelector('.note-detail-mask');
    if (!mask) return null;
    const note = mask.querySelector('.note-content');
    const title = clean(note?.querySelector('.title')?.innerText || card.cardTitle);
    const desc = note?.querySelector('.desc');
    const tags = [];
    const seenTags = new Set();
    for (const tagEl of desc ? desc.querySelectorAll('a.tag') : []) {
      const tag = clean(tagEl.innerText).replace(/^#+/, '').trim();
      if (tag && !seenTags.has(tag)) {
        seenTags.add(tag);
        tags.push(tag);
      }
    }
    let content = '';
    if (desc) {
      const descClone = desc.cloneNode(true);
      for (const tagEl of descClone.querySelectorAll('a.tag')) tagEl.remove();
      content = contentFrom(descClone, '[无文字内容]');
    } else {
      content = '[无文字内容]';
    }

    const pathIdMatch = location.pathname.match(/\/(?:explore|search_result)\/([0-9a-zA-Z]+)/);
    const id = clean(mask.getAttribute('note-id')) || (pathIdMatch ? pathIdMatch[1] : card.id);
    const authorRoot = mask.querySelector('.interaction-container .author-container')
      || mask.querySelector('.author-wrapper')
      || mask;
    const author = profileInfo(authorRoot);
    const postDate = parseDateLocation(note?.querySelector('.bottom-container .date') || note?.querySelector('.date'));
    const isEdited = /编辑/.test(postDate.date || '');
    const publishedAt = postDate.date && !isEdited ? postDate.date : null;
    const editedAt = isEdited ? clean((postDate.date || '').replace(/^.*?编辑于\s*/, '')) || postDate.date : null;
    const metric = (selector) => cleanOrNull(mask.querySelector(selector)?.innerText || '');
    const metrics = {
      likes: metric('.interact-container .like-wrapper .count'),
      collects: metric('.interact-container .collect-wrapper .count'),
      comments: metric('.interact-container .chat-wrapper .count'),
      shares: metric('.interact-container .share-wrapper .count'),
    };

    const absoluteMediaUrl = (value) => {
      const raw = typeof value === 'string' ? value.trim() : '';
      if (!raw || /^blob:/i.test(raw)) return null;
      try {
        const parsed = new URL(raw, location.href);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
      } catch {
        return null;
      }
    };
    const firstMediaUrl = (...values) => {
      for (const value of values) {
        const url = absoluteMediaUrl(value);
        if (url) return url;
      }
      return null;
    };
    const positiveNumber = (value) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
    };
    const positiveInteger = (value) => {
      const numeric = positiveNumber(value);
      return numeric === null ? null : Math.round(numeric);
    };
    const durationSeconds = (value, unit = 'seconds') => {
      const numeric = positiveNumber(value);
      if (numeric === null) return null;
      return unit === 'milliseconds' ? numeric / 1000 : numeric;
    };
    const valueText = (value) => {
      if (typeof value === 'string') return cleanOrNull(value);
      if (value && typeof value === 'object') {
        return cleanOrNull(value.href || value.url || value.pathname || '');
      }
      return value === null || value === undefined ? null : cleanOrNull(String(value));
    };
    const mediaIdFrom = (value, fallbackUrl = null) => {
      const raw = valueText(value) || (fallbackUrl ? new URL(fallbackUrl).pathname : '');
      if (!raw) return null;
      const withoutQuery = raw.split(/[?#]/)[0];
      const lastPathPart = withoutQuery.split('/').filter(Boolean).pop() || '';
      const id = lastPathPart.split('!')[0].trim();
      return id || null;
    };
    const backgroundUrls = (root) => {
      if (!root) return [];
      const elements = root.matches('[style*="background"]')
        ? [root, ...root.querySelectorAll('[style*="background"]')]
        : Array.from(root.querySelectorAll('[style*="background"]'));
      const urls = [];
      for (const el of elements) {
        const style = el.getAttribute('style') || '';
        const pattern = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)]+))\s*\)/g;
        for (const match of style.matchAll(pattern)) {
          const url = absoluteMediaUrl(match[1] || match[2] || match[3] || '');
          if (url && !urls.includes(url)) urls.push(url);
        }
      }
      return urls;
    };
    const chooseStreamVariant = (stream) => {
      if (!stream || typeof stream !== 'object') return null;
      const variants = [];
      for (const entry of Object.values(stream)) {
        if (Array.isArray(entry)) variants.push(...entry);
      }
      const usable = variants.filter((variant) => absoluteMediaUrl(variant?.masterUrl));
      usable.sort((left, right) => {
        const leftPixels = (positiveNumber(left.width) || 0) * (positiveNumber(left.height) || 0);
        const rightPixels = (positiveNumber(right.width) || 0) * (positiveNumber(right.height) || 0);
        if (leftPixels !== rightPixels) return rightPixels - leftPixels;
        const leftDefault = Number(left.defaultStream) || 0;
        const rightDefault = Number(right.defaultStream) || 0;
        if (leftDefault !== rightDefault) return rightDefault - leftDefault;
        const leftBitrate = positiveNumber(left.videoBitrate) || positiveNumber(left.avgBitrate) || 0;
        const rightBitrate = positiveNumber(right.videoBitrate) || positiveNumber(right.avgBitrate) || 0;
        return rightBitrate - leftBitrate;
      });
      return usable[0] || null;
    };
    const noteId = clean(mask.getAttribute('note-id'))
      || clean(document.querySelector('.note-detail-mask')?.getAttribute('note-id'))
      || id;
    const noteState = window.__INITIAL_STATE__?.note?.noteDetailMap?.[noteId]?.note || null;
    const imageStates = Array.isArray(noteState?.imageList) ? noteState.imageList : [];
    const slideByIndex = new Map();
    for (const [position, slide] of Array.from(mask.querySelectorAll('.note-slider .swiper-slide')).entries()) {
      const rawIndex = slide.getAttribute('data-swiper-slide-index')
        ?? slide.getAttribute('data-index')
        ?? String(position);
      const numericMatch = String(rawIndex).match(/^\d+$/);
      const index = numericMatch ? Number(numericMatch[0]) : rawIndex;
      const duplicate = slide.classList.contains('swiper-slide-duplicate');
      const images = Array.from(slide.querySelectorAll('img'));
      const videos = Array.from(slide.querySelectorAll('video'));
      const candidate = {
        slide,
        duplicate,
        images,
        videos,
        urls: backgroundUrls(slide),
        live: !!slide.querySelector('.live-photo-contain, .live-control-container')
          || images.some((image) => typeof image.className === 'string' && image.className.includes('live-img'))
          || videos.some((video) => typeof video.className === 'string' && video.className.includes('live-video')),
      };
      const existing = slideByIndex.get(index);
      if (!existing || (existing.duplicate && !candidate.duplicate)) slideByIndex.set(index, candidate);
    }

    const stateImageAt = (index, position) => {
      if (typeof index === 'number' && imageStates[index]) return imageStates[index];
      return imageStates[position] || null;
    };
    const galleryIndexes = new Set(slideByIndex.keys());
    imageStates.forEach((_, index) => galleryIndexes.add(index));
    const sortedGalleryIndexes = Array.from(galleryIndexes).sort((left, right) => {
      const leftNumber = typeof left === 'number';
      const rightNumber = typeof right === 'number';
      if (leftNumber && rightNumber) return left - right;
      return String(left).localeCompare(String(right));
    });
    const mediaItems = sortedGalleryIndexes.map((galleryIndex, position) => {
      const stateImage = stateImageAt(galleryIndex, position);
      const slideInfo = slideByIndex.get(galleryIndex);
      const image = slideInfo?.images.find((candidate) => !String(candidate.className || '').includes('live-img'))
        || slideInfo?.images[0]
        || null;
      const video = slideInfo?.videos[0] || null;
      const domImageUrl = firstMediaUrl(
        image?.currentSrc,
        image?.src,
        image?.getAttribute('data-src'),
        slideInfo?.urls[0],
      );
      const stateDefaultUrl = firstMediaUrl(stateImage?.urlDefault, stateImage?.url);
      const statePreviewUrl = firstMediaUrl(stateImage?.urlPre);
      const imageUrl = firstMediaUrl(domImageUrl, stateDefaultUrl, statePreviewUrl);
      const streamVariant = chooseStreamVariant(stateImage?.stream);
      const motionUrl = firstMediaUrl(streamVariant?.masterUrl, video?.currentSrc, video?.src);
      const livePhoto = !!stateImage?.livePhoto || !!slideInfo?.live;
      const type = livePhoto ? 'live-photo' : motionUrl ? 'video' : 'image';
      const width = positiveInteger(stateImage?.width)
        || positiveInteger(image?.naturalWidth)
        || positiveInteger(video?.videoWidth);
      const height = positiveInteger(stateImage?.height)
        || positiveInteger(image?.naturalHeight)
        || positiveInteger(video?.videoHeight);
      const duration = durationSeconds(video?.duration)
        ?? durationSeconds(streamVariant?.duration, 'milliseconds')
        ?? durationSeconds(streamVariant?.videoDuration, 'milliseconds')
        ?? durationSeconds(stateImage?.duration);
      return {
        index: galleryIndex,
        type,
        url: livePhoto ? firstMediaUrl(motionUrl, imageUrl) : imageUrl,
        mediaId: mediaIdFrom(stateImage?.fileId, firstMediaUrl(imageUrl, motionUrl)),
        posterUrl: livePhoto ? firstMediaUrl(imageUrl, stateDefaultUrl) : null,
        thumbnailUrl: firstMediaUrl(statePreviewUrl, slideInfo?.urls[0], imageUrl),
        alt: cleanOrNull(image?.getAttribute('alt') || ''),
        width,
        height,
        duration,
        livePhoto,
      };
    }).filter((item) => item.index !== null && item.index !== undefined);

    const videoState = noteState?.video || null;
    const isVideoNote = noteState?.type === 'video'
      || !!videoState?.media?.stream
      || !!mask.querySelector('.media-container.video-player-media');
    if (isVideoNote) {
      const domVideo = mask.querySelector('.video-player-media video, .player-container video, .xgplayer video')
        || null;
      const posterImage = mask.querySelector('.xgplayer-poster img, .media-container img')
        || noteState?.imageList?.[0] || null;
      const posterCssUrl = backgroundUrls(mask.querySelector('.xgplayer-poster'))[0] || null;
      const posterFromDom = firstMediaUrl(
        posterImage?.currentSrc,
        posterImage?.src,
        posterImage?.getAttribute?.('data-src'),
        posterCssUrl,
      );
      const posterState = imageStates[0] || null;
      const posterUrl = firstMediaUrl(
        posterFromDom,
        posterState?.urlDefault,
        posterState?.url,
        posterState?.urlPre,
      );
      const thumbnailUrl = firstMediaUrl(posterState?.urlPre, posterUrl);
      const streamVariant = chooseStreamVariant(videoState?.media?.stream || videoState?.stream);
      const videoUrl = firstMediaUrl(
        streamVariant?.masterUrl,
        domVideo?.currentSrc,
        domVideo?.src,
        posterUrl,
      );
      const duration = durationSeconds(domVideo?.duration)
        ?? durationSeconds(streamVariant?.duration, 'milliseconds')
        ?? durationSeconds(streamVariant?.videoDuration, 'milliseconds')
        ?? durationSeconds(videoState?.capa?.duration)
        ?? durationSeconds(videoState?.media?.video?.duration);
      const width = positiveInteger(streamVariant?.width)
        || positiveInteger(domVideo?.videoWidth)
        || positiveInteger(posterState?.width);
      const height = positiveInteger(streamVariant?.height)
        || positiveInteger(domVideo?.videoHeight)
        || positiveInteger(posterState?.height);
      const mediaV2Raw = valueText(videoState?.mediaV2);
      let mediaV2Path = mediaV2Raw || '';
      try {
        mediaV2Path = decodeURIComponent(mediaV2Path);
      } catch {
        // Keep the original URL if it is not percent-encoded JSON.
      }
      const videoIdMatch = mediaV2Path.match(/"video_id"\s*:\s*"([^"]+)"/);
      const rawVideoId = videoIdMatch?.[1]
        || videoState?.media?.videoId
        || null;
      const mediaId = rawVideoId === null ? null : String(rawVideoId);
      mediaItems.splice(0, mediaItems.length, {
        index: 0,
        type: 'video',
        url: videoUrl,
        mediaId,
        posterUrl,
        thumbnailUrl,
        alt: cleanOrNull(posterImage?.getAttribute?.('alt') || ''),
        width,
        height,
        duration,
        livePhoto: false,
      });
    }
    const media = { items: mediaItems };

    const totalText = cleanOrNull(mask.querySelector('.comments-container .total')?.innerText || '');
    const allTopCommentEls = Array.from(mask.querySelectorAll('.comments-container .parent-comment > .comment-item:not(.comment-item-sub)'));
    const topCommentEls = allTopCommentEls.slice(0, limits.comments);
    const comments = topCommentEls.map((commentEl, commentIndex) => {
      const commentAuthor = profileInfo(commentEl.querySelector('.author-wrapper') || commentEl);
      const contentRoot = commentEl.querySelector('.content .note-text') || commentEl.querySelector('.content');
      const commentContent = contentFrom(contentRoot, '[无文字内容]');
      const commentDate = parseDateLocation(commentEl.querySelector('.info .date') || commentEl.querySelector('.date'));
      const id = clean(commentEl.id)
        || 'comment-l1-' + hashText([commentAuthor.name, commentContent, commentDate.date].join('|')) + '-' + (commentIndex + 1);
      const likes = cleanOrNull(commentEl.querySelector('.like .count')?.innerText || '');
      const replyCountText = cleanOrNull(commentEl.querySelector('.reply .count')?.innerText || '');
      const repliesDisplayedCount = parseNumber(replyCountText);
      const replyContainer = commentEl.parentElement ? commentEl.parentElement.querySelector('.reply-container') : null;
      const replyEls = replyContainer ? Array.from(replyContainer.querySelectorAll('.comment-item-sub')) : [];
      const expandedReplies = replyEls.map((replyEl, replyIndex) => {
        const replyAuthor = profileInfo(replyEl.querySelector('.author-wrapper') || replyEl);
        const replyContentRoot = replyEl.querySelector('.content .note-text') || replyEl.querySelector('.content');
        const replyContent = contentFrom(replyContentRoot, '[无文字内容]');
        const replyDate = parseDateLocation(replyEl.querySelector('.info .date') || replyEl.querySelector('.date'));
        const nickname = clean(replyEl.querySelector('.content .nickname')?.innerText || '');
        let replyTo = nickname || null;
        if (!replyTo) {
          const prefixText = clean(replyEl.querySelector('.content')?.innerText || '');
          const match = prefixText.match(/^回复\s*(.+?)\s*[:：]/);
          if (match) replyTo = match[1].trim() || null;
        }
        return {
          id: clean(replyEl.id)
            || 'comment-l2-' + hashText([replyAuthor.name, replyContent, replyDate.date].join('|')) + '-' + (replyIndex + 1),
          level: 2,
          author: replyAuthor,
          content: replyContent,
          date: replyDate.date,
          location: replyDate.location,
          likes: cleanOrNull(replyEl.querySelector('.like .count')?.innerText || ''),
          replyTo,
        };
      });
      const replies = expandedReplies.slice(0, limits.replies);
      const repliesExpanded = expandedReplies.length;
      const repliesReturned = replies.length;
      const repliesTruncated = repliesExpanded > repliesReturned;
      const remainingExpander = replyContainer
        ? Array.from(replyContainer.querySelectorAll('.show-more')).find((el) => /展开.*回复/.test(clean(el.innerText)))
        : null;
      const repliesComplete = !incompleteIndexes.includes(commentIndex)
        && !remainingExpander
        && (repliesDisplayedCount === null || repliesExpanded >= repliesDisplayedCount);
      return {
        id,
        level: 1,
        author: commentAuthor,
        content: commentContent,
        date: commentDate.date,
        location: commentDate.location,
        likes,
        replyCountText,
        repliesLimit: limits.replies,
        repliesReturned,
        repliesExpanded,
        repliesDisplayedCount,
        repliesTruncated,
        replies,
        repliesComplete,
      };
    });
    const repliesReturned = comments.reduce((total, comment) => total + comment.replies.length, 0);
    const displayedTotal = parseNumber(totalText);
    const displayedCount = allTopCommentEls.length;
    const commentsTruncated = comments.length < Math.max(displayedCount, displayedTotal ?? 0);

    return {
      id,
      url: 'https://www.xiaohongshu.com/explore/' + id,
      openedUrl: safeUrl(location.href),
      sourceUrl: safeUrl(card.sourceUrl),
      title: title || card.cardTitle,
      content,
      tags,
      author,
      date: postDate.date,
      publishedAt,
      editedAt,
      location: postDate.location,
      dateText: postDate.dateText,
      metrics,
      media,
      comments,
      commentCounts: {
        limit: limits.comments,
        returned: comments.length,
        displayedCount,
        displayedTotal,
        displayedTotalText: totalText,
        total: displayedTotal,
        truncated: commentsTruncated,
        repliesReturned,
      },
      repliesComplete: comments.every((comment) => comment.repliesComplete),
    };
  }, { card, limits, incompleteIndexes: Array.from(incompleteIndexes) });

  const closeModal = async () => {
    const pos = await page.evaluate(() => {
      const el = document.querySelector('.note-detail-mask .close-circle')
        || document.querySelector('.note-detail-mask .close-mask-dark')
        || document.querySelector('.close-circle');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    if (!pos) return false;
    await humanClickPoint(page, pos);
    for (let i = 0; i < 24; i += 1) {
      await sleep(350);
      const closed = await page.evaluate(() => !document.querySelector('.note-detail-mask'));
      if (closed) return true;
    }
    return false;
  };

  const posts = [];
  const attemptedIds = new Set();
  const skipped404 = [];
  const failedOpens = [];
  const maxAttempts = Math.max(12, postLimit * 3);

  while (posts.length < postLimit && attemptedIds.size < maxAttempts) {
    const blockedBefore = await ensureSearchReady();
    if (blockedBefore) return await blockedResult('blocked while selecting search card: ' + JSON.stringify(blockedBefore));
    await recordDisplayedCards();
    let card = await nextUnvisitedCard(attemptedIds);
    if (!card) {
      await humanWheelPage(page);
      await humanPause(1100, 1650);
      await recordDisplayedCards();
      card = await nextUnvisitedCard(attemptedIds);
    }
    if (!card) {
      if (attemptedIds.size === 0) throw new Error('No real note cards found in search results');
      break;
    }
    attemptedIds.add(card.id);
    log('selecting card ' + card.id + ' "' + card.cardTitle + '"');

    let openState = 'timeout';
    for (let attempt = 0; attempt < 2 && openState !== 'open' && openState !== '404'; attempt += 1) {
      const clicked = await locateAndClickCard(card);
      if (!clicked) break;
      openState = await waitForNoteOpen();
      if (openState === 'timeout') {
        const maskExists = await page.evaluate(() => !!document.querySelector('.note-detail-mask'));
        if (maskExists) await closeModal();
      }
    }
    if (openState === '404') {
      skipped404.push(card.id);
      await humanGoto(page, SEARCH_URL);
      await waitForSearch();
      continue;
    }
    if (openState !== 'open') {
      failedOpens.push(card.id);
      const blockedDuringOpen = await blockedInfo();
      if (blockedDuringOpen) {
        return await blockedResult('blocked while opening card ' + card.id + ': ' + JSON.stringify(blockedDuringOpen));
      }
      await humanGoto(page, SEARCH_URL);
      await waitForSearch();
      continue;
    }

    const blockedInside = await blockedInfo();
    if (blockedInside) return await blockedResult('login/captcha inside note modal: ' + JSON.stringify(blockedInside));
    await waitForComments();
    const incompleteIndexes = await expandReplies();
    const post = await extractPost(card, incompleteIndexes);
    if (!post || !post.id) throw new Error('Note extraction failed for card ' + card.id);
    post.media = createMediaAccounting(post.media?.items);
    if (posts.some((existing) => existing.id === post.id)) {
      log('skipping duplicate post ' + post.id);
    } else {
      posts.push(post);
      log(
        'extracted post ' + post.id
        + ' title="' + post.title + '"'
        + ' comments=' + post.comments.length
        + ' replies=' + post.commentCounts.repliesReturned
        + ' media=' + post.media.returned + '/' + post.media.total,
      );
    }

    const closed = await closeModal();
    if (!closed) throw new Error('Modal failed to close after note ' + post.id);
    await sleep(600);
  }

  if (posts.length < requiredPostCount) {
    throw new Error('Expected at least ' + requiredPostCount + ' unique posts, collected ' + posts.length
      + '; failedOpens=' + JSON.stringify(failedOpens)
      + '; skipped404=' + JSON.stringify(skipped404));
  }

  const failures = [];
  const postIds = posts.map((post) => post.id);
  if (new Set(postIds).size !== postIds.length) failures.push('duplicate post ids: ' + JSON.stringify(postIds));

  const sameKeys = (value, expected) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const actualKeys = Object.keys(value).sort();
    const expectedKeys = [...expected].sort();
    return actualKeys.length === expectedKeys.length
      && actualKeys.every((key, index) => key === expectedKeys[index]);
  };
  const authorKeys = ['name', 'profileId', 'profileUrl'];
  const metricKeys = ['likes', 'collects', 'comments', 'shares'];
  const mediaKeys = ['returned', 'total', 'truncated', 'items'];
  const mediaItemKeys = [
    'index', 'type', 'url', 'mediaId', 'posterUrl', 'thumbnailUrl', 'alt',
    'width', 'height', 'duration', 'livePhoto',
  ];
  const commentKeys = [
    'id', 'level', 'author', 'content', 'date', 'location', 'likes',
    'replyCountText', 'repliesLimit', 'repliesReturned', 'repliesExpanded',
    'repliesDisplayedCount', 'repliesTruncated', 'replies', 'repliesComplete',
  ];
  const replyKeys = ['id', 'level', 'author', 'content', 'date', 'location', 'likes', 'replyTo'];
  const commentCountKeys = [
    'limit', 'returned', 'displayedCount', 'displayedTotal', 'displayedTotalText',
    'total', 'truncated', 'repliesReturned',
  ];
  const selectionKeys = [
    'limit', 'expectedPostCount', 'selectedPostCount', 'returned', 'displayedCount',
    'total', 'truncated', 'attemptedCardCount', 'skipped404', 'failedOpens',
  ];
  const limitKeys = ['posts', 'comments', 'replies'];
  const postKeys = [
    'id', 'url', 'openedUrl', 'sourceUrl', 'title', 'content', 'tags', 'author',
    'date', 'publishedAt', 'editedAt', 'location', 'dateText', 'metrics', 'media',
    'comments', 'commentCounts', 'repliesComplete',
  ];

  posts.forEach((post, postIndex) => {
    const prefix = 'post[' + postIndex + ']';
    if (!sameKeys(post, postKeys)) failures.push(prefix + ' schema keys changed');
    if (!/^https:\/\/www\.xiaohongshu\.com\/explore\//.test(post.url)) failures.push(prefix + ' invalid canonical url');
    if (typeof post.title !== 'string' || !post.title.trim()) failures.push(prefix + ' missing title');
    if (typeof post.content !== 'string' || !post.content.trim()) failures.push(prefix + ' missing content');
    if (!Array.isArray(post.tags)) failures.push(prefix + ' tags not array');
    if (!sameKeys(post.author, authorKeys) || !post.author.name) failures.push(prefix + ' invalid author');
    if (!sameKeys(post.metrics, metricKeys)) failures.push(prefix + ' invalid metrics schema');
    if (!sameKeys(post.media, mediaKeys)) failures.push(prefix + ' invalid media schema');
    if (post.media.returned !== post.media.items.length) failures.push(prefix + ' invalid media returned count');
    if (post.media.total !== post.media.returned) failures.push(prefix + ' media accounting incomplete');
    if (post.media.truncated !== false) failures.push(prefix + ' media marked as truncated');
    const mediaIndexes = [];
    for (const [mediaIndex, mediaItem] of post.media.items.entries()) {
      const mediaPrefix = prefix + '.media[' + mediaIndex + ']';
      if (!sameKeys(mediaItem, mediaItemKeys)) failures.push(mediaPrefix + ' schema keys changed');
      if (!Number.isInteger(mediaItem.index) || mediaItem.index < 0) failures.push(mediaPrefix + ' invalid index');
      mediaIndexes.push(mediaItem.index);
      if (!['image', 'video', 'live-photo'].includes(mediaItem.type)) failures.push(mediaPrefix + ' invalid type');
      if (typeof mediaItem.url !== 'string' || !/^https?:\/\//.test(mediaItem.url)) {
        failures.push(mediaPrefix + ' missing absolute media url');
      }
      if (mediaItem.mediaId !== null && (typeof mediaItem.mediaId !== 'string' || !mediaItem.mediaId.trim())) {
        failures.push(mediaPrefix + ' invalid media id');
      }
      for (const key of ['posterUrl', 'thumbnailUrl']) {
        if (mediaItem[key] !== null && (typeof mediaItem[key] !== 'string' || !/^https?:\/\//.test(mediaItem[key]))) {
          failures.push(mediaPrefix + ' invalid ' + key);
        }
      }
      if (mediaItem.alt !== null && typeof mediaItem.alt !== 'string') failures.push(mediaPrefix + ' invalid alt');
      for (const key of ['width', 'height']) {
        if (mediaItem[key] !== null && (!Number.isInteger(mediaItem[key]) || mediaItem[key] < 1)) {
          failures.push(mediaPrefix + ' invalid ' + key);
        }
      }
      if (mediaItem.duration !== null
        && (typeof mediaItem.duration !== 'number' || !Number.isFinite(mediaItem.duration) || mediaItem.duration <= 0)) {
        failures.push(mediaPrefix + ' invalid duration');
      }
      if (typeof mediaItem.livePhoto !== 'boolean') failures.push(mediaPrefix + ' invalid livePhoto flag');
      if (mediaItem.livePhoto !== (mediaItem.type === 'live-photo')) {
        failures.push(mediaPrefix + ' livePhoto/type mismatch');
      }
    }
    if (new Set(mediaIndexes).size !== mediaIndexes.length) failures.push(prefix + ' duplicate media indexes');
    if (!sameKeys(post.commentCounts, commentCountKeys)) failures.push(prefix + ' invalid commentCounts schema');
    if (post.commentCounts.limit !== limits.comments) failures.push(prefix + ' invalid comment limit');
    if (post.commentCounts.returned !== post.comments.length) failures.push(prefix + ' comment count accounting mismatch');
    if (post.commentCounts.total !== post.commentCounts.displayedTotal) {
      failures.push(prefix + ' comment total/displayed count mismatch');
    }
    if (!Array.isArray(post.comments) || post.comments.length > limits.comments) failures.push(prefix + ' invalid comments');
    if (post.commentCounts.displayedCount < post.comments.length) failures.push(prefix + ' invalid displayed comments count');
    if (post.commentCounts.truncated !== (
      post.comments.length < Math.max(post.commentCounts.displayedCount, post.commentCounts.displayedTotal ?? 0)
    )) {
      failures.push(prefix + ' invalid comment truncated flag');
    }
    if (post.commentCounts.displayedTotal !== null
      && post.commentCounts.displayedTotal > 0
      && post.comments.length === 0) {
      failures.push(prefix + ' displayed comments but returned none');
    }

    const idsWithinPost = [];
    post.comments.forEach((comment, commentIndex) => {
      const commentPrefix = prefix + '.comment[' + commentIndex + ']';
      if (!sameKeys(comment, commentKeys)) failures.push(commentPrefix + ' schema keys changed');
      if (comment.level !== 1) failures.push(commentPrefix + ' level != 1');
      if (typeof comment.id !== 'string' || !comment.id.trim()) failures.push(commentPrefix + ' missing id');
      idsWithinPost.push(comment.id);
      if (!sameKeys(comment.author, authorKeys) || !comment.author.name) failures.push(commentPrefix + ' invalid author');
      if (typeof comment.content !== 'string' || !comment.content.trim()) failures.push(commentPrefix + ' missing content');
      if (typeof comment.date !== 'string' || !comment.date.trim()) failures.push(commentPrefix + ' missing date');
      if (comment.likes !== null && typeof comment.likes !== 'string') failures.push(commentPrefix + ' invalid likes');
      if (comment.repliesLimit !== limits.replies) failures.push(commentPrefix + ' invalid replies limit');
      if (comment.repliesReturned !== comment.replies.length) failures.push(commentPrefix + ' replies returned mismatch');
      if (comment.repliesExpanded < comment.repliesReturned) failures.push(commentPrefix + ' expanded replies below returned');
      if (comment.repliesReturned > limits.replies) failures.push(commentPrefix + ' replies limit exceeded');
      if (!Number.isInteger(comment.repliesDisplayedCount) && comment.repliesDisplayedCount !== null) {
        failures.push(commentPrefix + ' invalid repliesDisplayedCount');
      }
      if (!Array.isArray(comment.replies)) failures.push(commentPrefix + ' replies not array');
      if (comment.repliesTruncated !== (comment.repliesExpanded > comment.repliesReturned)) {
        failures.push(commentPrefix + ' invalid replies truncated flag');
      }
      if (typeof comment.repliesComplete !== 'boolean') failures.push(commentPrefix + ' repliesComplete not boolean');
      comment.replies.forEach((reply, replyIndex) => {
        const replyPrefix = commentPrefix + '.reply[' + replyIndex + ']';
        if (!sameKeys(reply, replyKeys)) failures.push(replyPrefix + ' schema keys changed');
        if (reply.level !== 2) failures.push(replyPrefix + ' level != 2');
        if (typeof reply.id !== 'string' || !reply.id.trim()) failures.push(replyPrefix + ' missing id');
        idsWithinPost.push(reply.id);
        if (!sameKeys(reply.author, authorKeys) || !reply.author.name) failures.push(replyPrefix + ' invalid author');
        if (typeof reply.content !== 'string' || !reply.content.trim()) failures.push(replyPrefix + ' missing content');
        if (typeof reply.date !== 'string' || !reply.date.trim()) failures.push(replyPrefix + ' missing date');
        if (reply.likes !== null && typeof reply.likes !== 'string') failures.push(replyPrefix + ' invalid likes');
      });
    });
    if (new Set(idsWithinPost).size !== idsWithinPost.length) {
      failures.push(prefix + ' duplicate comment/reply ids');
    }
    if (post.commentCounts.repliesReturned !== post.comments.reduce((total, comment) => total + comment.replies.length, 0)) {
      failures.push(prefix + ' reply count accounting mismatch');
    }
  });

  const displayedPostCount = Math.max(maxDisplayedCardCount, posts.length);
  const selection = {
    limit: postLimit,
    expectedPostCount: postLimit,
    selectedPostCount: posts.length,
    returned: posts.length,
    displayedCount: displayedPostCount,
    total: null,
    truncated: displayedPostCount > posts.length,
    attemptedCardCount: attemptedIds.size,
    skipped404,
    failedOpens,
  };
  if (!sameKeys(limits, limitKeys)) failures.push('limits schema keys changed');
  if (!sameKeys(selection, selectionKeys)) failures.push('selection schema keys changed');
  if (posts.length > limits.posts) failures.push('post limit exceeded');
  if (selection.displayedCount < selection.returned) failures.push('invalid displayed post count');

  if (failures.length) {
    throw new Error('Assertion failed: ' + failures.slice(0, 20).join('; '));
  }

  const totalComments = posts.reduce((total, post) => total + post.comments.length, 0);
  const totalReplies = posts.reduce((total, post) => total + post.commentCounts.repliesReturned, 0);
  log('completed ' + posts.length + ' unique posts, ' + totalComments + ' comments, ' + totalReplies + ' replies');

  return {
    status: 'ok',
    source: 'xiaohongshu-search-keyword-posts-comments',
    keyword,
    searchUrl: SEARCH_URL,
    limits,
    selection,
    posts,
    invariants: {
      selectedPostCount: posts.length === postLimit,
      uniquePostIds: new Set(postIds).size === postIds.length,
      limitsRespected: true,
      stableSchemaKeys: true,
      requiredTextPresent: true,
      uniqueCommentIdsWithinPosts: true,
      validCommentLevels: true,
      repliesComplete: posts.every((post) => post.repliesComplete),
      mediaComplete: posts.every((post) => post.media.returned === post.media.total && post.media.truncated === false),
    },
  };
}
