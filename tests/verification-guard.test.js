import assert from 'node:assert/strict'
import { access, lstat, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import {
  xhsvBuildVerificationResult,
  xhsvCaptureVerificationQr,
  xhsvCreateVerificationContext,
  xhsvInspectVerificationDocument,
  xhsvResolveVerificationQrPath,
  xhsvRunGuardedWorkflow,
} from '../workflows/shared/verification-guard.mjs'

const workflowDirectory = resolve('workflows/xiaohongshu')
const publishWorkflow = await import(`${pathToFileURL(join(workflowDirectory, 'publish-note.mjs')).href}?verification-test=${Date.now()}`)

function makePng(marker = 'A', width = 180, height = 180) {
  const buffer = Buffer.alloc(512, marker.charCodeAt(0))
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0)
  buffer.writeUInt32BE(13, 8)
  buffer.write('IHDR', 12, 'ascii')
  buffer.writeUInt32BE(width, 16)
  buffer.writeUInt32BE(height, 20)
  buffer.writeUInt32BE(0, buffer.length - 12)
  buffer.write('IEND', buffer.length - 8, 'ascii')
  return buffer
}

function rect(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height }
}

function makeElement(tagName, options = {}) {
  const element = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    parentElement: null,
    children: [],
    hidden: options.hidden === true,
    style: { display: 'block', visibility: 'visible', opacity: '1', ...(options.style || {}) },
    attributes: { ...(options.attributes || {}) },
    rect: options.rect || rect(20, 20, 120, 36),
    complete: options.complete ?? true,
    naturalWidth: options.naturalWidth ?? 180,
    naturalHeight: options.naturalHeight ?? 180,
    currentSrc: options.currentSrc ?? options.attributes?.src ?? '',
    getAttribute(name) {
      if (name === 'aria-hidden') return String(this.attributes['aria-hidden'] ?? '')
      return this.attributes[name] ?? null
    },
    getBoundingClientRect() {
      return this.rect
    },
  }
  if (options.text !== undefined) {
    const textNode = { nodeType: 3, nodeValue: options.text, parentElement: element }
    element.children.push(textNode)
  }
  for (const child of options.children || []) {
    child.parentElement = element
    element.children.push(child)
  }
  return element
}

function collectTextNodes(node, output) {
  if (node.nodeType === 3) output.push(node)
  for (const child of node.children || []) collectTextNodes(child, output)
}

function collectElements(node, selector, output) {
  if (node.nodeType !== 1) return
  const className = String(node.attributes?.class || '')
  if (selector === '.qrcode-img' && className.split(/\s+/).includes('qrcode-img')) output.push(node)
  for (const child of node.children || []) collectElements(child, selector, output)
}

function createWindowState(options = {}) {
  const children = []
  if (options.staleFailure !== false) {
    children.push(makeElement('div', {
      text: '发布失败',
      style: { display: 'none', opacity: '0' },
    }))
  }
  if (options.verification !== false) {
    const modalChildren = [
      makeElement('h2', { text: options.heading || '扫码验证' }),
      makeElement('p', {
        text: options.expired
          ? '已过期，点击二维码区域刷新'
          : '为保护账号安全，请使用已登录该账号的「小红书APP」扫码验证身份',
      }),
    ]
    if (options.qrPresent !== false) {
      modalChildren.push(makeElement('img', {
        attributes: {
          class: 'qrcode-img',
          src: options.qrEmpty ? '' : (options.src || 'https://example.test/qr-a.png'),
        },
        currentSrc: options.qrEmpty ? '' : (options.src || 'https://example.test/qr-a.png'),
        complete: !options.qrEmpty,
        naturalWidth: options.qrEmpty ? 0 : 180,
        naturalHeight: options.qrEmpty ? 0 : 180,
        rect: rect(400, 240, 180, 180),
      }))
    }
    children.push(makeElement('div', {
      attributes: { class: 'd-modal', role: 'dialog' },
      rect: rect(260, 120, 460, 440),
      children: modalChildren,
    }))
  }
  if (options.publishSuccess) {
    children.push(makeElement('div', { text: '发布成功' }))
  }
  if (options.publishFailure) {
    children.push(makeElement('div', { text: '发布失败：标题不能为空' }))
  }

  const body = makeElement('body', {
    rect: rect(0, 0, 1280, 800),
    children,
  })
  const document = {
    title: options.title || '小红书创作服务平台',
    body,
    createTreeWalker(root) {
      const nodes = []
      collectTextNodes(root, nodes)
      let index = -1
      return {
        nextNode() {
          index += 1
          return nodes[index] || null
        },
      }
    },
    querySelectorAll(selector) {
      const output = []
      for (const child of body.children) collectElements(child, selector, output)
      return output
    },
  }
  const windowLike = {
    document,
    location: {
      href: options.url || 'https://creator.xiaohongshu.com/publish/publish?target=image',
      pathname: options.pathname || '/publish/publish',
    },
    innerWidth: 1280,
    innerHeight: 800,
    NodeFilter: { SHOW_TEXT: 4 },
    getComputedStyle(element) {
      return element.style
    },
  }
  windowLike.__screenshot = () => makePng(options.marker || 'A')
  return windowLike
}

function createLocator(page, selector, index = 0) {
  return {
    first() {
      return index === 0 ? this : createLocator(page, selector, 0)
    },
    nth(nextIndex) {
      return createLocator(page, selector, nextIndex)
    },
    async waitFor() {
      return undefined
    },
    async scrollIntoViewIfNeeded() {
      return undefined
    },
    async boundingBox() {
      return { x: 400, y: 240, width: 180, height: 180 }
    },
    async screenshot() {
      page.screenshotCount += 1
      return page.getWindow().__screenshot()
    },
    async click() {
      page.clickCount += 1
      if (page.onClick) await page.onClick(selector, index)
    },
    async count() {
      return 0
    },
  }
}

function createFakePage(initialWindow, options = {}) {
  let currentWindow = initialWindow
  const page = {
    clickCount: 0,
    screenshotCount: 0,
    navigations: [],
    getWindow() {
      return currentWindow
    },
    setWindow(nextWindow) {
      currentWindow = nextWindow
    },
    onClick: options.onClick || null,
    async goto(url) {
      this.navigations.push(url)
      if (options.onGoto) await options.onGoto(url, this)
      return { ok: true }
    },
    async waitForFunction() {
      return true
    },
    async evaluate(callback, argument) {
      if (callback?.name === 'xhsvInspectVerificationDocument') return callback(currentWindow)
      if (options.evaluate) return options.evaluate(callback, argument, currentWindow)
      return null
    },
    locator(selector) {
      return createLocator(page, selector)
    },
  }
  return page
}

function createFailure(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

test('visible QR verification is detected while hidden stale publish failure text is ignored', () => {
  const windowLike = createWindowState({ staleFailure: true })
  const state = xhsvInspectVerificationDocument(windowLike)

  assert.equal(state.active, true)
  assert.equal(state.expired, false)
  assert.equal(state.qr.ready, true)
  assert.equal(state.qr.width, 180)
  assert.equal(state.qrIndex, 0)
  assert.match(state.verificationText, /扫码验证|保护账号安全/)
})

test('shared guard returns a cropped verification result with operation context and persisted PNG', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-verification-guard-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const outputPath = join(directory, 'publish-verification.png')
  const normalWindow = createWindowState({ verification: false, staleFailure: true })
  const verificationWindow = createWindowState({ marker: 'V', staleFailure: true })
  const page = createFakePage(normalWindow, {
    onClick() {
      page.setWindow(verificationWindow)
    },
  })
  const contextState = xhsvCreateVerificationContext()

  const result = await xhsvRunGuardedWorkflow({
    page,
    params: { dryRun: false, verificationQrOut: outputPath },
  }, async ({ page: guardedPage }) => {
    contextState.set({ formPrepared: true, published: false })
    await guardedPage.locator('xhs-publish-btn').click()
    return { status: 'published', verified: true }
  }, 'publish-note', {
    contextState,
    baseDetails: { published: false },
  })

  assert.equal(result.status, 'verification_required')
  assert.equal(result.completed, false)
  assert.equal(result.verified, false)
  assert.equal(result.actionRequired, 'scan_qr')
  assert.deepEqual(result.workflow, { name: 'publish-note', version: 1 })
  assert.equal(result.operation.workflow, 'publish-note')
  assert.equal(result.operation.phase, 'after_pointer_action')
  assert.equal(result.operation.completed, false)
  assert.equal(result.operation.formPrepared, true)
  assert.equal(result.operation.published, false)
  assert.equal(result.operation.trigger.method, 'click')
  assert.equal(result.operation.trigger.target, 'xhs-publish-btn')
  assert.equal(result.verification.kind, 'qr_identity_verification')
  assert.equal(result.verification.completed, false)
  assert.equal(result.verification.expiresInSeconds, 60)
  assert.equal(result.verification.pagePreserved, true)
  assert.equal(result.verification.postScanContinuation, 'unverified')
  assert.equal(result.verification.qrCode.path, outputPath)
  assert.equal(result.verification.qrCode.mimeType, 'image/png')
  assert.equal(result.verification.qrCode.width, 180)
  assert.equal(result.verification.qrCode.height, 180)
  assert.equal(result.verification.qrCode.bytes, 512)
  assert.match(result.verification.qrCode.dataUrl, /^data:image\/png;base64,/)
  assert.match(result.hint, /did not complete/)
  assert.match(result.hint, /send only verification\.qrCode\.path/)

  const saved = await readFile(outputPath)
  assert.deepEqual(saved, makePng('V'))
})

test('expired verification QR is clicked once, refreshed, changed, and then captured', async (t) => {
  const expiredWindow = createWindowState({
    expired: true,
    src: 'https://example.test/qr-expired.png',
    marker: 'E',
  })
  const refreshedWindow = createWindowState({
    expired: false,
    src: 'https://example.test/qr-fresh.png',
    marker: 'F',
  })
  const page = createFakePage(expiredWindow, {
    onClick() {
      page.setWindow(refreshedWindow)
    },
  })

  const result = await xhsvRunGuardedWorkflow({ page, params: {} }, async ({ page: guardedPage }) => {
    await guardedPage.locator('button').click()
    return { status: 'ok' }
  }, 'search-keyword-posts-comments', {
    captureOptions: { delay: async () => undefined, readyAttempts: 2, refreshAttempts: 3 },
  })

  assert.equal(result.status, 'verification_required')
  assert.equal(result.verification.refreshAttempted, true)
  assert.equal(page.clickCount, 1)
  assert.equal(page.screenshotCount, 2)
  assert.equal(xhsvInspectVerificationDocument(page.getWindow()).expired, false)
  assert.equal(xhsvInspectVerificationDocument(page.getWindow()).qr.src, 'https://example.test/qr-fresh.png')
  const path = result.verification.qrCode.path
  const other = await xhsvResolveVerificationQrPath('search-keyword-posts-comments', {})
  for (const item of [path, other]) {
    assert.match(item, /xhs-verification-search-keyword-posts-comments-.+[\\/]qr.png$/)
    t.after(() => rm(dirname(item), { recursive: true, force: true }))
  }
  assert.notEqual(dirname(path), dirname(other))
  assert.deepEqual(await readFile(path), makePng('F'))
  if (process.platform !== 'win32') {
    assert.equal((await stat(dirname(path))).mode & 0o777, 0o700)
    assert.equal((await stat(path)).mode & 0o777, 0o600)
  }
})

test('hidden verification and expired login QR codes do not trigger identity verification', () => {
  for (const expired of [true, false]) {
    const login = createWindowState({ heading: '扫码登录', expired })
    login.document.body.children[1].children[1].children[0].nodeValue =
      expired ? '已过期，点击二维码区域刷新' : '请使用小红书APP扫码登录'
    assert.equal(xhsvInspectVerificationDocument(login).active, false)
  }
  const hidden = createWindowState()
  hidden.document.body.children[1].style.opacity = '0'
  assert.equal(xhsvInspectVerificationDocument(hidden).active, false)
})

test('dashboard and inbox locator factories chain synchronously and guard the resulting actions', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-locators-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  for (const name of ['get-account-dashboard', 'get-comment-inbox']) {
    const page = createFakePage(createWindowState({ verification: false }))
    page.getByText = page.getByRole = page.locator
    const params = { verificationQrOut: join(directory, name + '.png') }
    const result = await xhsvRunGuardedWorkflow({ page, params }, async ({ page: guarded }) => {
      const target = name === 'get-account-dashboard'
        ? guarded.getByText('近30日', { exact: true }).first()
        : guarded.getByRole('button', { name: /展开.*回复/ }).first()
      assert.equal(await target.count(), 0)
      page.setWindow(createWindowState())
      await target.click()
    }, name)
    assert.equal(result.status, 'verification_required')
    assert.equal(result.operation.phase, 'before_pointer_action')
    assert.equal(page.clickCount, 0)
  }
})

test('failed capture, existing files and symlinks never cost the caller its original output', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-preserve-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'existing')
  const alias = join(directory, 'alias')
  await writeFile(path, 'keep')
  await symlink(path, alias)
  const window = createWindowState()
  const page = createFakePage(window)
  const capture = (destination) => xhsvCaptureVerificationQr(
    page, xhsvInspectVerificationDocument(window), destination, { readyAttempts: 1, delay: async () => {} },
  )
  window.__screenshot = () => Buffer.alloc(0)
  await assert.rejects(capture(path), { code: 'VERIFICATION_QR_UNAVAILABLE' })
  assert.equal(await readFile(path, 'utf8'), 'keep')
  window.__screenshot = () => makePng()
  for (const destination of [path, alias]) {
    await assert.rejects(capture(destination), { code: 'VERIFICATION_QR_SAVE_FAILED' })
    assert.equal(await readFile(path, 'utf8'), 'keep')
  }
  assert.equal((await lstat(alias)).isSymbolicLink(), true)
  assert.deepEqual((await readdir(directory)).sort(), ['alias', 'existing'])
  const fresh = join(directory, 'fresh')
  const results = await Promise.allSettled([capture(fresh), capture(fresh)])
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1)
  assert.equal(results.find((item) => item.status === 'rejected').reason.code, 'VERIFICATION_QR_SAVE_FAILED')
  assert.deepEqual(await readFile(fresh), makePng())
})

test('normal guarded workflow result is preserved when no verification is visible', async () => {
  const page = createFakePage(createWindowState({ verification: false }))
  const result = await xhsvRunGuardedWorkflow({ page, params: { dryRun: true } }, async () => ({
    status: 'ok',
    items: [1, 2, 3],
  }), 'list-note-drafts')

  assert.deepEqual(result, { status: 'ok', items: [1, 2, 3] })
})

test('verification interrupts a long browser wait instead of waiting for its timeout', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-verification-wait-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const outputPath = join(directory, 'during-wait.png')
  const page = createFakePage(createWindowState({ verification: false }))
  page.waitForFunction = async () => new Promise(() => undefined)
  setTimeout(() => page.setWindow(createWindowState({ marker: 'W' })), 25)

  const startedAt = Date.now()
  const result = await xhsvRunGuardedWorkflow({
    page,
    params: { verificationQrOut: outputPath },
  }, async ({ page: guardedPage }) => {
    await guardedPage.waitForFunction(() => false, undefined, { timeout: 60000 })
    return { status: 'ok' }
  }, 'get-post-detail', {
    captureOptions: { delay: async () => undefined, readyAttempts: 1, refreshAttempts: 1 },
  })

  assert.equal(result.status, 'verification_required')
  assert.equal(result.operation.phase, 'during_wait')
  assert.equal(result.operation.workflow, 'get-post-detail')
  assert.equal(result.verification.qrCode.path, outputPath)
  assert.ok(Date.now() - startedAt < 2000)
})

test('ordinary failure is preserved when no verification is visible', async () => {
  const page = createFakePage(createWindowState({ verification: false, staleFailure: true }))
  const expected = createFailure('PUBLISH_FAILED', 'Xiaohongshu rejected publication')

  await assert.rejects(
    xhsvRunGuardedWorkflow({ page, params: { dryRun: false } }, async () => {
      throw expected
    }, 'publish-note'),
    (error) => error === expected && error.code === 'PUBLISH_FAILED',
  )
})

test('verification-like text without a QR image does not trigger the guard', async () => {
  const page = createFakePage(createWindowState({ qrPresent: false, staleFailure: false }))
  const expected = createFailure('PUBLISH_FAILED', 'Xiaohongshu rejected publication')

  await assert.rejects(
    xhsvRunGuardedWorkflow({ page, params: { dryRun: false } }, async () => {
      throw expected
    }, 'publish-note'),
    (error) => error === expected && error.code === 'PUBLISH_FAILED',
  )
})

test('empty QR image is never returned as a successful path', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-verification-empty-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const outputPath = join(directory, 'empty.png')
  const page = createFakePage(createWindowState({ qrEmpty: true }))

  await assert.rejects(
    xhsvRunGuardedWorkflow({ page, params: { verificationQrOut: outputPath } }, async ({ page: guardedPage }) => {
      await guardedPage.locator('button').click()
      return { status: 'ok' }
    }, 'publish-note', {
      captureOptions: { delay: async () => undefined, readyAttempts: 2, refreshAttempts: 2 },
    }),
    (error) => error?.code === 'VERIFICATION_QR_UNAVAILABLE' && /non-empty cropped QR PNG/.test(error.message),
  )
  await assert.rejects(access(outputPath), (error) => error?.code === 'ENOENT')
})

test('representative read workflow check-session returns verification instead of a page failure', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-verification-read-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const outputPath = join(directory, 'check-session.png')
  const verificationWindow = createWindowState({ marker: 'R' })
  const page = createFakePage(createWindowState({ verification: false }), {
    onGoto(_url, target) {
      target.setWindow(verificationWindow)
    },
  })
  const workflow = await import(`${pathToFileURL(join(workflowDirectory, 'check-session.mjs')).href}?read-guard=${Date.now()}`)
  assert.equal(workflow.pageMode, 'existing')

  const result = await workflow.default({
    page,
    params: { verificationQrOut: outputPath },
    log: () => undefined,
  })

  assert.equal(result.status, 'verification_required')
  assert.equal(result.workflow.name, 'check-session')
  assert.equal(result.operation.phase, 'after_navigation')
  assert.equal(result.verification.qrCode.path, outputPath)
  assert.equal(result.completed, false)
})

test('representative read workflow normal success is unchanged', async () => {
  const page = createFakePage(createWindowState({ verification: false }), {
    evaluate() {
      return {
        href: 'https://www.xiaohongshu.com/explore',
        pathname: '/explore',
        title: '小红书',
        loggedIn: true,
        verificationText: null,
        loginUiText: null,
        profileId: 'profile-1',
        name: 'Tester',
        bodyLength: 100,
      }
    },
  })
  const workflow = await import(`${pathToFileURL(join(workflowDirectory, 'check-session.mjs')).href}?read-normal=${Date.now()}`)

  const result = await workflow.default({ page, params: {}, log: () => undefined })

  assert.equal(result.status, 'ready')
  assert.equal(result.ready, true)
  assert.equal(result.account.profileId, 'profile-1')
})

test('representative write workflow delete-note returns verification immediately after navigation', async (t) => {
  const page = createFakePage(createWindowState({ verification: false }), {
    onGoto(_url, target) {
      target.setWindow(createWindowState({ marker: 'W' }))
    },
  })
  const workflow = await import(`${pathToFileURL(join(workflowDirectory, 'delete-note.mjs')).href}?write-guard=${Date.now()}`)
  assert.equal(workflow.pageMode, 'existing')

  const result = await workflow.default({
    page,
    params: { noteId: 'note_1', dryRun: false },
    log: () => undefined,
  })

  assert.equal(result.status, 'verification_required')
  assert.equal(result.workflow.name, 'delete-note')
  assert.equal(result.operation.phase, 'after_navigation')
  assert.equal(result.dryRun, false)
  const path = result.verification.qrCode.path
  assert.match(path, /xhs-verification-delete-note-.+[\\/]qr.png$/)
  t.after(() => rm(dirname(path), { recursive: true, force: true }))
  assert.equal(result.completed, false)
})

test('publish signal wait prioritizes verification over stale failure text and captures QR', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-publish-signal-verification-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const outputPath = join(directory, 'signal.png')
  const page = createFakePage(createWindowState({ marker: 'P', staleFailure: true }))

  const signal = await publishWorkflow.waitForPublishSignal(page, {
    params: { dryRun: false, verificationQrOut: outputPath },
    captureOptions: { delay: async () => undefined, readyAttempts: 2, refreshAttempts: 2 },
  })

  assert.equal(signal.kind, 'verification')
  assert.equal(signal.result.status, 'verification_required')
  assert.equal(signal.result.operation.formPrepared, true)
  assert.equal(signal.result.operation.published, false)
  assert.equal(signal.result.verification.qrCode.path, outputPath)
})

test('a QR mounting after a failed response still interrupts publication', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-delayed-qr-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const page = createFakePage(createWindowState({ verification: false }), {
    evaluate() {
      page.setWindow(createWindowState({ marker: 'Q' }))
      return { pathname: '/publish/publish', failureText: '发布失败' }
    },
  })
  const signal = await publishWorkflow.waitForPublishSignal(page, {
    params: { dryRun: false, verificationQrOut: join(directory, 'qr.png') },
    readReceipt: () => ({ httpStatus: 200, success: false, result: -1 }),
  })
  assert.equal(signal.result.status, 'verification_required')
  assert.equal(page.clickCount, 0)
})

test('publish signal wait preserves ordinary visible rejection and normal success', async () => {
  const rejectionPage = createFakePage(createWindowState({ verification: false }), {
    evaluate(callback) {
      assert.match(callback.toString(), /failureText/)
      return { url: 'https://creator.xiaohongshu.com/publish/publish', pathname: '/publish/publish', successText: null, failureText: '发布失败', confirmationVisible: false }
    },
  })
  await assert.rejects(
    publishWorkflow.waitForPublishSignal(rejectionPage),
    (error) => error?.code === 'PUBLISH_FAILED' && /rejected publication/.test(error.message),
  )

  const successPage = createFakePage(createWindowState({ verification: false }), {
    evaluate() {
      return { url: 'https://creator.xiaohongshu.com/publish/publish', pathname: '/publish/publish', successText: '发布成功', failureText: null, confirmationVisible: false }
    },
  })
  const success = await publishWorkflow.waitForPublishSignal(successPage)
  assert.equal(success.successText, '发布成功')
  assert.equal(success.failureText, null)
})

test('publish wait stops without retrying on a silent editor or confirmation', async () => {
  const state = { pathname: '/publish/publish', buttonPresent: true, loading: false }
  const page = createFakePage(createWindowState({ verification: false }), { evaluate: () => state })
  const receipt = { httpStatus: 200 }
  await assert.rejects(
    publishWorkflow.waitForPublishSignal(page, { timeoutMs: 0, readReceipt: () => receipt }),
    (error) => error.code === 'PUBLISH_UNCONFIRMED' && error.details.dispatched
      && error.details.state === state && error.details.receipt === receipt,
  )
  state.confirmationVisible = true
  await assert.rejects(publishWorkflow.waitForPublishSignal(page), { code: 'PUBLISH_CONFIRMATION_REQUIRED' })
  assert.equal(page.clickCount, 0)
  assert.deepEqual(page.navigations, [])
})

test('publish response observation keeps only receipt fields and detaches', async () => {
  let listener
  const observer = publishWorkflow.observePublishResponse({
    on(event, callback) { assert.equal(event, 'response'); listener = callback },
    off(event, callback) { assert.equal(event, 'response'); assert.equal(callback, listener); listener = null },
  })
  const noteId = 'abcdef1234567890abcdef12'
  const response = {
    request: () => ({ method: () => 'POST' }),
    status: () => 200,
    url: () => 'https://edith.xiaohongshu.com/web_api/sns/v2/note?ignored=value',
    json: async () => ({ success: true, result: 0, data: { id: noteId, ignored: 'value' } }),
  }
  await listener({ ...response, url: () => 'https://edith.xiaohongshu.com/api/sns/web/v1/note/detail' })
  assert.equal(observer.read(), null)
  await listener(response)
  assert.deepEqual(observer.read(), { httpStatus: 200, success: true, result: 0, noteId })
  const page = createFakePage(createWindowState({ verification: false }), {
    evaluate: () => ({ pathname: '/publish/publish' }),
  })
  const signal = await publishWorkflow.waitForPublishSignal(page, { readReceipt: observer.read })
  assert.equal(signal.successText, 'publish_response_with_note_id')
  await listener({
    ...response,
    json: async () => ({ success: false, result: -9136, msg: '因违反社区规范禁止发笔记', ignored: 'value' }),
  })
  assert.deepEqual(observer.read(), {
    httpStatus: 200, success: false, result: -9136, reason: '因违反社区规范禁止发笔记',
  })
  await assert.rejects(
    publishWorkflow.waitForPublishSignal(page, { readReceipt: observer.read, verificationGraceMs: 0 }),
    (error) => error.code === 'PUBLISH_RESTRICTED' && error.details.published === false
      && error.details.receipt.result === -9136 && error.message.includes('因违反社区规范禁止发笔记'),
  )
  await listener({ ...response, json: async () => ({ success: false, result: -1, msg: 'private' }) })
  assert.deepEqual(observer.read(), { httpStatus: 200, success: false, result: -1 })
  await assert.rejects(
    publishWorkflow.waitForPublishSignal(page, { readReceipt: observer.read, verificationGraceMs: 0 }),
    { code: 'PUBLISH_FAILED' },
  )
  observer.stop()
  assert.equal(listener, null)
})

test('a duplicate manager title stops publish-note before upload even while pending review', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-duplicate-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const media = join(directory, 'test.png')
  await writeFile(media, makePng())
  const page = createFakePage(createWindowState({ verification: false }), {
    evaluate(callback) {
      return callback.toString().includes('.note-card')
        ? [{ title: 'same', noteId: 'existing', status: '审核中' }]
        : { host: 'creator.xiaohongshu.com' }
    },
  })
  await assert.rejects(publishWorkflow.default({
    page, log() {}, params: { title: 'same', content: 'example', media: [media], dryRun: false },
  }), { code: 'PUBLISH_DUPLICATE_TITLE' })
  assert.equal(page.navigations.length, 1)
  assert.match(page.navigations[0], /note-manager/)
  assert.equal(page.clickCount, 0)
})

test('published note verification still selects a new matching id and title against baseline', () => {
  const selected = publishWorkflow.selectPublishedNote(
    [{ noteId: 'existing', title: '目标标题' }],
    [
      { noteId: 'existing', title: '目标标题' },
      { noteId: 'wrong-title', title: '别的标题' },
      { noteId: 'new-note', title: '目标标题', status: '已发布' },
    ],
    '目标标题',
  )
  assert.equal(selected.published.noteId, 'new-note')
  assert.equal(selected.published.title, '目标标题')
  assert.equal(selected.baselineIds.has('existing'), true)
})

test('a matching title and successful receipt cannot prove publication without an explicit published status', () => {
  const receipt = { success: true, noteId: 'new' }
  const title = '目标标题'
  const note = { noteId: 'new', title, status: '已发布' }
  for (const status of [undefined, null, '', '  ', '审核中', '已提交审核', '审核不通过', '已拒绝', '未发布', '未知']) {
    assert.equal(publishWorkflow.selectPublishedNote([], [{ ...note, status }], title, receipt).published, null)
  }
  for (const conflict of [{ noteId: 'other' }, { success: false }, { result: -1 }, { httpStatus: 403 }]) {
    assert.equal(publishWorkflow.selectPublishedNote([], [note], title, conflict).published, null)
  }
  assert.equal(publishWorkflow.selectPublishedNote([note], [note], title, receipt).published, null)
  assert.equal(publishWorkflow.selectPublishedNote([], [note], title, receipt).published, note)
})

test('review and rejection take precedence over stale success signals without resubmission', async () => {
  const state = { pathname: '/success', successText: '发布成功', notice: '审核中' }
  const page = createFakePage(createWindowState({ verification: false }), { evaluate: () => state })
  const options = { timeoutMs: 0, readReceipt: () => ({ success: true, noteId: 'new' }) }
  await assert.rejects(publishWorkflow.waitForPublishSignal(page, options), { code: 'PUBLISH_UNCONFIRMED' })
  state.failureText = '审核不通过'
  await assert.rejects(publishWorkflow.waitForPublishSignal(page, options), { code: 'PUBLISH_FAILED' })
  assert.equal(page.clickCount, 0)
  assert.deepEqual(page.navigations, [])
})

test('every workflow contains the same generated verification guard and entry wrapper', async () => {
  const canonical = (await readFile(resolve('workflows/shared/verification-guard.mjs'), 'utf8'))
    .replace(/^export /gm, '')
    .trimEnd()
  const files = [
    'authorize-session.mjs', 'check-session.mjs', 'delete-note-draft.mjs', 'delete-note.mjs',
    'edit-note.mjs', 'get-account-dashboard.mjs', 'get-account-info.mjs', 'get-account-profile.mjs',
    'get-comment-inbox.mjs', 'get-post-detail.mjs', 'list-note-drafts.mjs', 'publish-note.mjs',
    'reply-to-comment.mjs', 'save-note-draft.mjs', 'search-keyword-posts-comments.mjs',
  ]
  for (const file of files) {
    const source = await readFile(join(workflowDirectory, file), 'utf8')
    assert.equal(source.includes(canonical), true, `${file} must embed the canonical guard`)
    assert.match(source, /return xhsvRunGuardedWorkflow\(context, xhsvWorkflowRun,/, `${file} must use the shared entry wrapper`)
    assert.match(source, /export default async function run\(context\)/, `${file} must export the wrapped run function`)
    assert.match(source, /export const pageMode\s*=\s*['"]existing['"]/, `${file} must preserve the verification page`)
  }
})

test('verification result builder keeps the public structured contract stable', () => {
  const result = xhsvBuildVerificationResult({
    workflowName: 'get-account-info',
    params: {},
    phase: 'after_read',
    trigger: { surface: 'page', method: 'evaluate', target: null },
    captured: {
      refreshAttempted: false,
      verificationText: '扫码验证',
      page: { url: 'https://www.xiaohongshu.com/explore', title: '小红书' },
      qrCode: {
        path: '/tmp/qr.png', mimeType: 'image/png', width: 180, height: 180, bytes: 512, sha256: 'a'.repeat(64), dataUrl: 'data:image/png;base64,AA==',
      },
    },
    details: {},
  })
  assert.equal(result.status, 'verification_required')
  assert.equal(result.operation.workflow, 'get-account-info')
  assert.equal(result.operation.completed, false)
  assert.equal(result.verification.kind, 'qr_identity_verification')
  assert.equal(result.verification.qrCode.path, '/tmp/qr.png')
  assert.equal(result.verification.pagePreserved, true)
  assert.equal(result.verification.postScanContinuation, 'unverified')
})

test('expired QR capture requires a changed valid PNG before persisting', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'xhs-verification-unchanged-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const outputPath = join(directory, 'unchanged.png')
  const expiredWindow = createWindowState({ expired: true, src: 'same.png', marker: 'S' })
  const page = createFakePage(expiredWindow, {
    onClick() {
      page.setWindow(createWindowState({ expired: false, src: 'same.png', marker: 'S' }))
    },
  })
  const initial = xhsvInspectVerificationDocument(expiredWindow)

  await assert.rejects(
    xhsvCaptureVerificationQr(page, initial, outputPath, {
      delay: async () => undefined,
      refreshAttempts: 2,
      readyAttempts: 1,
    }),
    (error) => error?.code === 'VERIFICATION_QR_REFRESH_FAILED',
  )
  await assert.rejects(access(outputPath), (error) => error?.code === 'ENOENT')
})
