const EXPLORE_URL = 'https://www.xiaohongshu.com/explore';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1));
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum));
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

const canonicalPageUrl = (value) => {
  try {
    const parsed = new URL(value);
    return parsed.origin + parsed.pathname;
  } catch {
    return typeof value === 'string' && value ? value : 'about:blank';
  }
};

export default async function run({ page, params, log }) {
  const rawExpected = params?.expectedProfileId;
  if (rawExpected !== undefined && (typeof rawExpected !== 'string' || !rawExpected.trim() || rawExpected.length > 128)) {
    throw codedError('INVALID_PARAMS', 'expectedProfileId must be a non-empty string of at most 128 characters when provided.');
  }
  const expectedProfileId = rawExpected === undefined ? null : rawExpected.trim();

  let navigationFailed = false;
  try {
    await humanGoto(page, EXPLORE_URL);
  } catch (error) {
    navigationFailed = true;
    log('navigation attempt failed: ' + String(error?.message || error).slice(0, 240));
  }

  if (!navigationFailed) {
    try {
      await page.waitForFunction(() => {
        const unwrap = (value) => (
          value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
            ? value._rawValue
            : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
              ? value._value
              : value
        );
        const visible = (el) => {
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return rect.width > 0 && rect.height > 0
            && style.display !== 'none'
            && style.visibility !== 'hidden'
            && style.opacity !== '0';
        };
        const state = window.__INITIAL_STATE__;
        const user = unwrap(state?.user);
        const hasProfileLink = !!document.querySelector('a.link-wrapper[href*="/user/profile/"], .side-bar a[href*="/user/profile/"]');
        const hasLoginUi = ['.login-container', '.login-modal', '.login-mask', '[class*="login-modal"]', '[class*="login-container"]']
          .some((selector) => Array.from(document.querySelectorAll(selector)).some((el) => visible(el) && /登录|扫码|手机号/.test(el.innerText || '')));
        const hasVerification = ['[class*="captcha"]', '[id*="captcha"]', '.verify-bar', '.security-verify', '[class*="verify-modal"]']
          .some((selector) => Array.from(document.querySelectorAll(selector)).some(visible));
        return !!state && (typeof unwrap(user?.loggedIn) === 'boolean' || hasProfileLink || hasLoginUi || hasVerification);
      }, undefined, { timeout: 15000 });
    } catch {
      await humanPause(850, 1350);
    }
    await humanPause(450, 850);
  }

  let snapshot = null;
  try {
    snapshot = await page.evaluate(() => {
      const unwrap = (value) => (
        value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_rawValue')
          ? value._rawValue
          : value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '_value')
            ? value._value
            : value
      );
      const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
      const cleanOrNull = (value) => clean(value) || null;
      const visible = (el) => {
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0
          && style.display !== 'none'
          && style.visibility !== 'hidden'
          && style.opacity !== '0';
      };

      const verificationSelectors = [
        '[class*="captcha"]', '[id*="captcha"]', '.red-captcha',
        '[class*="verify-bar"]', '.security-verify', '[class*="verify-modal"]',
      ];
      let verificationText = null;
      for (const selector of verificationSelectors) {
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
        const bodyText = document.body?.innerText || '';
        const match = bodyText.match(/请完成安全验证|拖动滑块完成验证|人机验证|安全验证/);
        if (match) verificationText = match[0];
      }

      let loginUiText = null;
      for (const selector of ['.login-container', '.login-modal', '.login-mask', '[class*="login-modal"]', '[class*="login-container"]']) {
        for (const el of document.querySelectorAll(selector)) {
          if (!visible(el)) continue;
          const text = clean(el.innerText || '');
          if (text && /登录|扫码|手机号/.test(text)) {
            loginUiText = text.slice(0, 240);
            break;
          }
        }
        if (loginUiText) break;
      }

      const state = window.__INITIAL_STATE__;
      const user = unwrap(state?.user);
      const userInfo = unwrap(user?.userInfo) || {};
      const profileLink = document.querySelector('a.link-wrapper[href*="/user/profile/"], .side-bar a[href*="/user/profile/"]');
      const href = profileLink?.getAttribute('href') || '';
      const hrefMatch = href.match(/\/user\/profile\/([^/?#]+)/);
      const profileId = cleanOrNull(userInfo.userId || userInfo.user_id || userInfo.id || (hrefMatch ? hrefMatch[1] : ''));
      const name = cleanOrNull(userInfo.nickname || userInfo.nickName || userInfo.name || '');

      return {
        href: location.href,
        pathname: location.pathname,
        title: cleanOrNull(document.title),
        loggedIn: typeof unwrap(user?.loggedIn) === 'boolean' ? unwrap(user?.loggedIn) : null,
        verificationText,
        loginUiText,
        profileId,
        name,
        bodyLength: (document.body?.innerText || '').length,
      };
    });
  } catch (error) {
    log('page inspection failed: ' + String(error?.message || error).slice(0, 240));
  }

  const pageInfo = {
    url: canonicalPageUrl(snapshot?.href),
    title: snapshot?.title ?? null,
  };
  let host = '';
  try {
    host = new URL(snapshot?.href || '').hostname;
  } catch {
    host = '';
  }

  const account = snapshot?.profileId
    ? {
        name: snapshot.name ?? null,
        profileId: snapshot.profileId,
        profileUrl: 'https://www.xiaohongshu.com/user/profile/' + encodeURIComponent(snapshot.profileId),
      }
    : { name: null, profileId: null, profileUrl: null };

  let status;
  let actionRequired;
  let hint;

  if (snapshot?.verificationText) {
    status = 'verification_required';
    actionRequired = 'verification';
    hint = 'Complete the Xiaohongshu verification challenge in Playwright CLI Chrome, then rerun check-session.';
  } else if (navigationFailed || !snapshot || !/(^|\.)xiaohongshu\.com$/.test(host)
    || (snapshot.bodyLength < 40 && snapshot.loggedIn === null)) {
    status = 'unavailable';
    actionRequired = 'retry';
    hint = 'Open Xiaohongshu in Playwright CLI Chrome and verify network access, then retry check-session.';
  } else if (snapshot.loggedIn === false || (snapshot.loggedIn === null && snapshot.loginUiText && !snapshot.profileId)) {
    status = 'login_required';
    actionRequired = 'login';
    hint = 'Run authorize-session, send only its QR image to the owner for scanning, keep the Playwright CLI Chrome session open, then rerun check-session after scanning.';
  } else if (!snapshot.profileId) {
    status = 'unavailable';
    actionRequired = 'retry';
    hint = 'Xiaohongshu loaded without a resolvable account profile. Retry check-session after the page finishes loading.';
  } else if (expectedProfileId && expectedProfileId !== snapshot.profileId) {
    status = 'account_mismatch';
    actionRequired = 'switch_account';
    hint = 'Current profile ' + snapshot.profileId + ' differs from expected profile ' + expectedProfileId
      + '; switch the Xiaohongshu account in Playwright CLI Chrome or omit expectedProfileId.';
  } else {
    status = 'ready';
    actionRequired = 'none';
    hint = 'Xiaohongshu session is ready for read-only workflows.';
  }

  log('session status=' + status + ' profileId=' + (account.profileId || 'null'));
  return {
    status,
    ready: status === 'ready',
    actionRequired,
    hint,
    expectedProfileId,
    account,
    page: pageInfo,
  };
}
