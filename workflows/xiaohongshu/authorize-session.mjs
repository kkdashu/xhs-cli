const CREATOR_PUBLISH_URL = 'https://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1))
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum))

const humanClick = async (page, target) => {
  const locator = typeof target === 'string' ? page.locator(target).first() : target
  await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined)
  await humanPause(250, 550)
  const box = await locator.boundingBox().catch(() => null)
  if (box) {
    const point = {
      x: box.x + box.width * (0.35 + Math.random() * 0.3),
      y: box.y + box.height * (0.35 + Math.random() * 0.3),
    }
    const startX = Math.max(1, point.x - randomInteger(28, 76))
    const startY = Math.max(1, point.y - randomInteger(14, 46))
    const steps = randomInteger(6, 10)
    for (let step = 1; step <= steps; step += 1) {
      const progress = step / steps
      await page.cdp('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: startX + (point.x - startX) * progress,
        y: startY + (point.y - startY) * progress + Math.sin(progress * Math.PI) * randomInteger(-8, 8),
      })
      await humanPause(35, 75)
    }
    await humanPause(90, 210)
    await page.cdp('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
    })
    await humanPause(70, 140)
    await page.cdp('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
    })
    await humanPause(220, 480)
    return
  }
  await locator.click({ delay: randomInteger(70, 140) })
  await humanPause(260, 520)
}

const humanGoto = async (page, url) => {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await humanPause(750, 1350)
  return response
}
const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)

const codedError = (code, message) => {
  const error = new Error(message)
  error.name = 'XiaohongshuWorkflowError'
  error.code = code
  return error
}

export const pageMode = 'existing'

export function normalizeAuthorizeSessionParams(params) {
  if (params === undefined) return {}
  if (!isPlainObject(params)) {
    throw codedError('INVALID_PARAMS', 'authorize-session params must be an empty JSON object.')
  }
  const keys = Object.keys(params)
  if (keys.length > 0) {
    throw codedError('INVALID_PARAMS', 'authorize-session accepts no parameters; remove: ' + keys.join(', ') + '.')
  }
  return {}
}

const inspectAuthorizationPage = (page) => page.evaluate(() => {
  const text = String(document.body?.innerText || '')
  const verificationText = (text.match(/请完成安全验证|拖动滑块完成验证|人机验证|安全验证/) || [])[0] || null
  const accessText = (text.match(/无权限|暂无权限|没有权限|请先开通创作者|申请成为创作者|账号.*受限/) || [])[0] || null
  const loginText = (text.match(/短信登录|APP扫一扫登录|扫码登录|手机号登录|请登录后继续|登录后发布/) || [])[0] || null
  return {
    url: location.href,
    title: document.title || '',
    host: location.hostname,
    pathname: location.pathname,
    loginUrl: /\/(?:login|signin|passport)(?:\/|$)/i.test(location.pathname),
    hasDraftBox: !!document.querySelector('.draft-title-box'),
    verificationText,
    accessText,
    loginText,
    bodyLength: text.length,
  }
})

const inspectQrSurface = (page) => page.evaluate(() => {
  const all = Array.from(document.querySelectorAll('img, canvas'))
  const visible = all.map((element, index) => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    const visible = rect.width > 0 && rect.height > 0
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && style.opacity !== '0'
    const src = element.tagName === 'IMG' ? String(element.getAttribute('src') || '') : ''
    return {
      index,
      tag: element.tagName,
      width: rect.width,
      height: rect.height,
      naturalWidth: element.tagName === 'IMG' ? Number(element.naturalWidth || 0) : 0,
      naturalHeight: element.tagName === 'IMG' ? Number(element.naturalHeight || 0) : 0,
      dataPng: /^data:image\/png;base64,/.test(src),
      visible,
    }
  }).filter((item) => item.visible)
  const qr = visible.find((item) => item.width >= 120 && item.height >= 120
    && (item.tag === 'CANVAS' || item.dataPng || (item.naturalWidth >= 120 && item.naturalHeight >= 120)))
  const qrSwitch = visible.find((item) => item.index !== qr?.index
    && item.width >= 40 && item.height >= 40 && item.width <= 100 && item.height <= 100
    && (item.tag === 'CANVAS' || item.dataPng || (item.naturalWidth >= 40 && item.naturalHeight >= 40)))
  return {
    qrIndex: qr?.index ?? null,
    qrWidth: qr?.width ?? null,
    qrHeight: qr?.height ?? null,
    qrNaturalWidth: qr?.naturalWidth ?? null,
    qrNaturalHeight: qr?.naturalHeight ?? null,
    switchIndex: qrSwitch?.index ?? null,
  }
})

const pngDimensions = (buffer) => {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(signature)) {
    throw codedError('QR_CODE_UNAVAILABLE', 'The extracted Xiaohongshu login QR image was not a valid PNG.')
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

export default async function run({ task, page, params, log }) {
  normalizeAuthorizeSessionParams(params)
  try {
    await humanGoto(page, CREATOR_PUBLISH_URL)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not open the Xiaohongshu creator login page; check Playwright CLI Chrome connectivity and retry authorize-session.')
  }

  await page.waitForFunction(() => {
    const text = String(document.body?.innerText || '')
    return !!document.querySelector('.draft-title-box')
      || /短信登录|APP扫一扫登录|扫码登录|手机号登录|请登录后继续|登录后发布/.test(text)
      || /请完成安全验证|拖动滑块完成验证|人机验证|安全验证/.test(text)
      || /无权限|暂无权限|没有权限|请先开通创作者|申请成为创作者/.test(text)
      || /\/(?:login|signin|passport)(?:\/|$)/i.test(location.pathname)
  }, undefined, { timeout: 60000 }).catch(() => undefined)
  await humanPause(650, 1100)

  let surface = await inspectAuthorizationPage(page)
  if (surface.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required in the Playwright CLI Chrome session; complete it manually, then rerun authorize-session.')
  }
  if (surface.host === 'creator.xiaohongshu.com' && !surface.loginUrl && surface.hasDraftBox) {
    log('xiaohongshu creator authorization already active')
    return {
      status: 'authorized',
      source: 'xiaohongshu-authorize-session',
      authorized: true,
      actionRequired: 'none',
      session: { name: task?.name ?? null },
      page: { url: surface.url, title: surface.title },
      hint: 'The persistent Playwright CLI Chrome profile is authorized for the Xiaohongshu creator center.',
    }
  }
  if (surface.accessText) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account is authenticated but cannot open the creator center; verify creator access before retrying authorize-session.')
  }
  if (!surface.loginUrl && !surface.loginText) {
    throw codedError('PAGE_CHANGED', 'Neither the Xiaohongshu creator draft box nor its login page was detected; inspect the Playwright CLI Chrome page before retrying authorize-session.')
  }

  let qr = await inspectQrSurface(page)
  if (qr.qrIndex === null && qr.switchIndex !== null) {
    await humanPause(450, 850)
    await humanClick(page, page.locator('img, canvas').nth(qr.switchIndex))
    for (let attempt = 0; attempt < 60 && qr.qrIndex === null; attempt += 1) {
      await humanPause(300, 550)
      qr = await inspectQrSurface(page)
    }
  }
  if (qr.qrIndex === null) {
    throw codedError('QR_CODE_UNAVAILABLE', 'The Xiaohongshu login page did not expose a scannable QR image; inspect the Playwright CLI Chrome page and retry authorize-session.')
  }

  const qrLocator = page.locator('img, canvas').nth(qr.qrIndex)
  await qrLocator.waitFor({ state: 'visible', timeout: 5000 })
  const buffer = await qrLocator.screenshot({ type: 'png', timeout: 10000 })
  const dimensions = pngDimensions(buffer)
  log('captured Xiaohongshu login QR ' + dimensions.width + 'x' + dimensions.height)
  return {
    status: 'authorization_required',
    source: 'xiaohongshu-authorize-session',
    authorized: false,
    actionRequired: 'scan_qr',
    session: { name: task?.name ?? null },
    page: { url: surface.url, title: surface.title },
    qrCode: {
      mimeType: 'image/png',
      width: dimensions.width,
      height: dimensions.height,
      bytes: buffer.length,
      dataUrl: 'data:image/png;base64,' + buffer.toString('base64'),
    },
    hint: 'Send only qrCode.dataUrl as an image to the owner for scanning with the Xiaohongshu app. Keep the Playwright CLI Chrome session open, then rerun authorize-session to verify authorization.',
  }
}
