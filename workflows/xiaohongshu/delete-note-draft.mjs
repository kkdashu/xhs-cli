// BEGIN XHS VERIFICATION GUARD v1 - generated from workflows/shared/verification-guard.mjs
const XHSV_VERIFICATION_STATUS = 'verification_required'
const XHSV_VERIFICATION_INTERRUPT = 'XHS_VERIFICATION_REQUIRED_RESULT'

function xhsvInspectVerificationDocument(root = globalThis) {
  const doc = root.document
  const locationValue = root.location || {}
  if (!doc || !doc.body) {
    return {
      active: false,
      url: String(locationValue.href || ''),
      title: String(doc?.title || ''),
      expired: false,
      verificationText: null,
      qrIndex: null,
      qr: {
        present: false,
        ready: false,
        empty: false,
        src: null,
        width: null,
        height: null,
        naturalWidth: null,
        naturalHeight: null,
      },
    }
  }

  const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim()
  const viewportWidth = Number(root.innerWidth || 0)
  const viewportHeight = Number(root.innerHeight || 0)
  const visibilityCache = new WeakMap()

  const visible = (element) => {
    if (!element || element.nodeType !== 1) return false
    if (visibilityCache.has(element)) return visibilityCache.get(element)

    let current = element
    let result = true
    while (current && current.nodeType === 1) {
      if (current.hidden || current.getAttribute?.('aria-hidden') === 'true') {
        result = false
        break
      }
      const style = root.getComputedStyle(current)
      if (!style
        || style.display === 'none'
        || style.visibility === 'hidden'
        || style.visibility === 'collapse'
        || Number(style.opacity) === 0) {
        result = false
        break
      }
      current = current.parentElement
    }

    if (result) {
      const rect = element.getBoundingClientRect()
      result = rect.width > 0
        && rect.height > 0
        && rect.bottom > 0
        && rect.right > 0
        && (viewportWidth <= 0 || rect.left < viewportWidth)
        && (viewportHeight <= 0 || rect.top < viewportHeight)
    }
    visibilityCache.set(element, result)
    return result
  }

  const visibleTextIn = (container) => {
    if (!container) return ''
    const pieces = []
    const walker = doc.createTreeWalker(container, root.NodeFilter?.SHOW_TEXT || 4)
    let node = walker.nextNode?.() || null
    while (node) {
      const parent = node.parentElement
      const tag = String(parent?.tagName || '').toUpperCase()
      if (parent && !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(tag) && visible(parent)) {
        const text = normalize(node.nodeValue)
        if (text) pieces.push(text)
      }
      node = walker.nextNode?.() || null
    }
    return normalize(pieces.join(' '))
  }

  const allQrElements = Array.from(doc.querySelectorAll('.qrcode-img'))
  let matched = null
  for (let qrIndex = 0; qrIndex < allQrElements.length; qrIndex += 1) {
    const qrElement = allQrElements[qrIndex]
    if (!visible(qrElement)) continue

    let container = qrElement.parentElement
    let contextText = ''
    for (let depth = 0; container && depth < 12; depth += 1) {
      const text = visibleTextIn(container)
      const hasHeading = /扫码验证|扫码.{0,12}验证身份|身份验证|安全验证/.test(text)
      const hasInstruction = /小红书\s*APP|为保护账号安全|已登录.{0,20}账号|扫码.{0,12}验证身份/i.test(text)
      // Expired login codes can use the same image class and refresh prompt.
      if (hasHeading && (hasInstruction || /已过期|点击二维码区域刷新/.test(text))) {
        contextText = text
        break
      }
      if (container === doc.body || container.getAttribute?.('role') === 'dialog') break
      container = container.parentElement
    }
    if (!contextText) continue
    const expiredText = /已过期|点击二维码区域刷新/.test(contextText)

    const rect = qrElement.getBoundingClientRect()
    const tag = String(qrElement.tagName || '').toUpperCase()
    const src = tag === 'IMG' ? normalize(qrElement.currentSrc || qrElement.getAttribute?.('src') || '') || null : null
    const naturalWidth = tag === 'IMG' ? Number(qrElement.naturalWidth || 0) : Math.round(rect.width)
    const naturalHeight = tag === 'IMG' ? Number(qrElement.naturalHeight || 0) : Math.round(rect.height)
    const complete = tag !== 'IMG' || qrElement.complete !== false
    const aspect = rect.height > 0 ? rect.width / rect.height : 0
    const ready = rect.width >= 80
      && rect.height >= 80
      && aspect >= 0.75
      && aspect <= 1.33
      && complete
      && naturalWidth >= 80
      && naturalHeight >= 80
      && (tag !== 'IMG' || !!src)
    const empty = tag === 'IMG' && (!src || (complete && (naturalWidth === 0 || naturalHeight === 0)))
    const phraseMatch = contextText.match(/已过期，?点击二维码区域刷新|为保护账号安全[^。！!\n]*|扫码验证/)
    const candidate = {
      qrIndex,
      verificationText: phraseMatch ? phraseMatch[0].slice(0, 240) : null,
      expired: expiredText,
      qr: {
        present: true,
        ready,
        empty,
        src,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        naturalWidth: naturalWidth || null,
        naturalHeight: naturalHeight || null,
      },
    }
    if (!matched || (candidate.qr.ready && !matched.qr.ready)) matched = candidate
  }

  return {
    active: !!matched,
    url: String(locationValue.href || ''),
    title: String(doc.title || ''),
    expired: matched?.expired || false,
    verificationText: matched?.verificationText || null,
    qrIndex: matched?.qrIndex ?? null,
    qr: matched?.qr || {
      present: false,
      ready: false,
      empty: false,
      src: null,
      width: null,
      height: null,
      naturalWidth: null,
      naturalHeight: null,
    },
  }
}

function xhsvCodedError(code, message, details = {}) {
  const error = new Error(message)
  error.name = 'XiaohongshuWorkflowError'
  error.code = code
  error.details = details
  return error
}

function xhsvWait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function xhsvPngDimensions(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (!Buffer.isBuffer(buffer)
    || buffer.length < 128
    || !buffer.subarray(0, 8).equals(signature)
    || buffer.readUInt32BE(8) !== 13
    || buffer.subarray(12, 16).toString('ascii') !== 'IHDR'
    || buffer.subarray(buffer.length - 8, buffer.length - 4).toString('ascii') !== 'IEND') {
    throw xhsvCodedError('VERIFICATION_QR_UNAVAILABLE', 'The cropped Xiaohongshu verification QR screenshot was not a non-empty PNG.')
  }
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  const aspect = height > 0 ? width / height : 0
  if (width < 80 || height < 80 || width > 4096 || height > 4096 || aspect < 0.75 || aspect > 1.33) {
    throw xhsvCodedError('VERIFICATION_QR_UNAVAILABLE', 'The cropped Xiaohongshu verification QR PNG had implausible dimensions.', {
      width,
      height,
    })
  }
  return { width, height }
}

async function xhsvSha256(buffer) {
  const { createHash } = await import('node:crypto')
  return createHash('sha256').update(buffer).digest('hex')
}

async function xhsvResolveVerificationQrPath(workflowName, params) {
  const pathModule = await import('node:path')
  const requested = params?.verificationQrOut
  if (requested !== undefined) {
    if (typeof requested !== 'string' || !requested.trim() || !pathModule.isAbsolute(requested)) {
      throw xhsvCodedError('INVALID_PARAMS', 'verificationQrOut must be an absolute local file path when provided.', {
        field: 'verificationQrOut',
        reason: 'absolute_path_required',
      })
    }
    return requested
  }
  const { tmpdir } = await import('node:os')
  const safeWorkflowName = String(workflowName || 'workflow').replace(/[^A-Za-z0-9_.@-]/g, '_')
  const { mkdtemp } = await import('node:fs/promises')
  try {
    const directory = await mkdtemp(pathModule.join(tmpdir(), 'xhs-verification-' + safeWorkflowName + '-'))
    return pathModule.join(directory, 'qr.png')
  } catch (error) {
    throw xhsvCodedError('VERIFICATION_QR_SAVE_FAILED', 'Could not create a private verification QR directory.', {
      reason: error?.code || 'mkdir_failed',
    })
  }
}

function xhsvBuildVerificationResult({
  workflowName,
  params,
  phase,
  trigger,
  captured,
  details,
}) {
  return {
    status: XHSV_VERIFICATION_STATUS,
    source: 'xiaohongshu-verification-guard',
    dryRun: typeof params?.dryRun === 'boolean' ? params.dryRun : null,
    completed: false,
    verified: false,
    actionRequired: 'scan_qr',
    operation: {
      workflow: workflowName,
      version: 1,
      phase,
      completed: false,
      ...(details || {}),
      trigger,
    },
    workflow: {
      name: workflowName,
      version: 1,
    },
    verification: {
      kind: 'qr_identity_verification',
      phase,
      completed: false,
      qrCode: captured.qrCode,
      expiresInSeconds: 60,
      refreshAttempted: captured.refreshAttempted,
      refreshHint: 'If the QR reports that it is expired, the workflow clicks the QR area once and waits for a changed valid PNG.',
      page: captured.page,
      pagePreserved: true,
      postScanContinuation: 'unverified',
      followUp: 'manual_recheck_required',
      text: captured.verificationText,
    },
    hint: 'If delivering the verification QR to the account owner, send only verification.qrCode.path or verification.qrCode.dataUrl. The requested '
      + workflowName + ' operation did not complete. Keep the preserved Playwright CLI Chrome page open and inspect whether Xiaohongshu continues after scanning; automatic continuation is unverified, so do not blindly retry a write.',
  }
}

async function xhsvSaveVerificationQrPng(buffer, outputPath) {
  const dimensions = xhsvPngDimensions(buffer)
  const { link, mkdir, mkdtemp, rm, writeFile } = await import('node:fs/promises')
  const { dirname, join } = await import('node:path')
  const directory = dirname(outputPath)
  const sha256 = await xhsvSha256(buffer)
  let staging
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    staging = await mkdtemp(join(directory, '.xhs-qr-'))
    const temporaryPath = join(staging, 'qr.png')
    await writeFile(temporaryPath, buffer, { flag: 'wx', mode: 0o600 })
    // Publish a complete file atomically. link fails if any destination entry exists.
    await link(temporaryPath, outputPath)
    return {
      path: outputPath,
      mimeType: 'image/png',
      ...dimensions,
      bytes: buffer.length,
      sha256,
      dataUrl: 'data:image/png;base64,' + buffer.toString('base64'),
    }
  } catch (error) {
    throw xhsvCodedError('VERIFICATION_QR_SAVE_FAILED', 'Could not save the cropped Xiaohongshu verification QR PNG.', {
      path: outputPath,
      reason: error?.code || 'write_failed',
    })
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function xhsvClickLocator(page, locator) {
  await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined)
  await xhsvWait(350)
  const box = await locator.boundingBox().catch(() => null)
  if (box && typeof page.cdp === 'function') {
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const start = { x: Math.max(1, point.x - 42), y: Math.max(1, point.y - 24) }
    for (let step = 1; step <= 7; step += 1) {
      const progress = step / 7
      await page.cdp('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: start.x + (point.x - start.x) * progress,
        y: start.y + (point.y - start.y) * progress,
      })
      await xhsvWait(45)
    }
    await page.cdp('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
    })
    await xhsvWait(95)
    await page.cdp('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
    })
    await xhsvWait(350)
    return
  }
  if (box && page.mouse?.move && page.mouse?.down && page.mouse?.up) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 7 })
    await page.mouse.down()
    await xhsvWait(95)
    await page.mouse.up()
    await xhsvWait(350)
    return
  }
  await locator.click({ delay: 95 })
  await xhsvWait(350)
}

async function xhsvCaptureVerificationQr(page, initialState, outputPath, options = {}) {
  const delay = options.delay || xhsvWait
  const readyAttempts = options.readyAttempts ?? 20
  const refreshAttempts = options.refreshAttempts ?? 40
  const inspect = () => page.evaluate(xhsvInspectVerificationDocument)
  const screenshot = async (locator) => {
    await locator.waitFor({ state: 'visible', timeout: 5000 })
    return locator.screenshot({ type: 'png', timeout: 10000 })
  }

  let state = initialState
  let refreshAttempted = false

  if (state.expired) {
    const beforeLocator = page.locator('.qrcode-img').nth(state.qrIndex)
    let beforeBuffer = null
    try {
      beforeBuffer = await screenshot(beforeLocator)
    } catch {
      beforeBuffer = null
    }
    const beforeHash = beforeBuffer ? await xhsvSha256(beforeBuffer) : null
    const beforeSrc = state.qr.src

    try {
      await xhsvClickLocator(page, beforeLocator)
    } catch (error) {
      throw xhsvCodedError('VERIFICATION_QR_REFRESH_FAILED', 'Could not click the expired Xiaohongshu verification QR area to request a fresh code.', {
        reason: error?.code || 'click_failed',
      })
    }
    refreshAttempted = true

    for (let attempt = 0; attempt < refreshAttempts; attempt += 1) {
      await delay(250)
      state = await inspect()
      if (!state.active || state.expired || !state.qr.ready) continue
      let candidate
      try {
        candidate = await screenshot(page.locator('.qrcode-img').nth(state.qrIndex))
        xhsvPngDimensions(candidate)
      } catch {
        continue
      }
      const afterHash = await xhsvSha256(candidate)
      const bothSourcesKnown = !!beforeSrc && !!state.qr.src
      const srcChanged = beforeSrc !== state.qr.src
      const imageChanged = !!beforeHash && beforeHash !== afterHash
      if (bothSourcesKnown && !srcChanged) continue
      if (beforeHash ? !imageChanged : !bothSourcesKnown) continue
      const qrCode = await xhsvSaveVerificationQrPng(candidate, outputPath)
      return {
        refreshAttempted,
        qrCode,
        page: { url: state.url, title: state.title },
        verificationText: state.verificationText,
      }
    }
    throw xhsvCodedError('VERIFICATION_QR_REFRESH_FAILED', 'The expired Xiaohongshu verification QR did not refresh to a changed valid PNG.', {
      refreshAttempted: true,
      outputPath,
    })
  }

  for (let attempt = 0; attempt < readyAttempts; attempt += 1) {
    if (state.active && !state.expired && state.qr.ready) {
      let candidate
      try {
        candidate = await screenshot(page.locator('.qrcode-img').nth(state.qrIndex))
        xhsvPngDimensions(candidate)
      } catch {
        candidate = null
      }
      if (candidate) {
        const qrCode = await xhsvSaveVerificationQrPng(candidate, outputPath)
        return {
          refreshAttempted,
          qrCode,
          page: { url: state.url, title: state.title },
          verificationText: state.verificationText,
        }
      }
    }
    await delay(250)
    state = await inspect()
    if (state.active && state.expired) {
      return xhsvCaptureVerificationQr(page, state, outputPath, options)
    }
  }

  throw xhsvCodedError('VERIFICATION_QR_UNAVAILABLE', 'Xiaohongshu showed identity verification, but no non-empty cropped QR PNG could be captured.', {
    outputPath,
    qrPresent: !!state.qr?.present,
    qrEmpty: !!state.qr?.empty,
    qrReady: !!state.qr?.ready,
  })
}

function xhsvCreateVerificationContext() {
  let details = {}
  return {
    clear() {
      details = {}
    },
    set(value) {
      details = value && typeof value === 'object' && !Array.isArray(value)
        ? { ...details, ...value }
        : details
    },
    get() {
      return { ...details }
    },
  }
}

function xhsvCreateVerificationGuard({ page, workflowName, params, contextState, baseDetails, captureOptions }) {
  let pending = null
  let fatal = null
  let checking = null

  const buildResult = async (snapshot, phase, trigger) => {
    let captured
    try {
      const outputPath = await xhsvResolveVerificationQrPath(workflowName, params)
      captured = await xhsvCaptureVerificationQr(
        page,
        snapshot,
        outputPath,
        captureOptions,
      )
    } catch (error) {
      fatal = error
      throw error
    }
    const details = {
      ...(baseDetails || {}),
      ...(contextState?.get?.() || {}),
    }
    return xhsvBuildVerificationResult({ workflowName, params, phase, trigger, captured, details })
  }

  const check = async (phase = 'after_action', trigger = { surface: 'workflow', method: 'check' }) => {
    if (pending) throw pending
    if (fatal) throw fatal
    if (checking) return checking
    checking = (async () => {
      let snapshot
      try {
        snapshot = await page.evaluate(xhsvInspectVerificationDocument)
      } catch {
        return
      }
      if (!snapshot?.active) return
      const result = await buildResult(snapshot, phase, trigger)
      const error = new Error('Xiaohongshu QR identity verification interrupted the workflow.')
      error.name = 'XiaohongshuVerificationRequired'
      error.code = XHSV_VERIFICATION_INTERRUPT
      error.result = result
      pending = error
      throw error
    })().finally(() => {
      checking = null
    })
    return checking
  }

  return { check }
}

function xhsvCompactTarget(value) {
  if (value === undefined || value === null || value === '') return null
  const text = typeof value === 'string' ? value : String(value)
  return text.length > 160 ? text.slice(0, 157) + '...' : text
}

function xhsvWrapVerificationPage(rawPage, guard) {
  const locatorCache = new WeakMap()
  const locatorFactories = new Set([
    'locator', 'getByRole', 'getByText', 'getByLabel', 'getByPlaceholder', 'getByAltText',
    'getByTitle', 'getByTestId',
  ])

  const runMethod = async (target, methodName, args, options) => {
    const phaseBefore = options.beforePhase
    const phaseAfter = options.afterPhase || 'after_' + methodName
    const trigger = {
      surface: options.surface,
      method: methodName,
      target: xhsvCompactTarget(options.target),
    }
    if (phaseBefore) await guard.check(phaseBefore, trigger)
    let result
    try {
      if (options.pollForVerification) {
        const operation = Promise.resolve()
          .then(options.invoke)
          .then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }))
        while (true) {
          let timer
          const tick = new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), 400)
          })
          const outcome = await Promise.race([operation, tick])
          clearTimeout(timer)
          if (outcome) {
            if (!outcome.ok) throw outcome.error
            result = outcome.value
            break
          }
          await guard.check('during_wait', trigger)
        }
      } else {
        result = await options.invoke()
      }
    } catch (error) {
      await guard.check('after_failed_' + methodName, trigger)
      throw error
    }
    await guard.check(phaseAfter, trigger)
    return result
  }

  const wrapLocator = (locator, selector) => {
    if (!locator || typeof locator !== 'object') return locator
    if (locatorCache.has(locator)) return locatorCache.get(locator)
    const chaining = new Set([
      ...locatorFactories, 'first', 'last', 'nth', 'filter', 'and', 'or',
    ])
    const actions = new Set([
      'click', 'dblclick', 'tap', 'check', 'uncheck', 'selectOption', 'dragTo', 'dispatchEvent',
      'hover', 'scrollIntoViewIfNeeded', 'focus', 'pressSequentially', 'clear',
    ])
    const inputs = new Set(['fill', 'press', 'setInputFiles'])
    const reads = new Set([
      'count', 'allTextContents', 'allInnerTexts', 'textContent', 'innerText', 'inputValue',
      'getAttribute', 'evaluate', 'evaluateAll', 'isVisible', 'isEnabled', 'isChecked',
      'boundingBox', 'screenshot', 'waitFor', 'ariaSnapshot',
    ])
    const proxy = new Proxy(locator, {
      get(target, property) {
        const value = Reflect.get(target, property, target)
        if (typeof value !== 'function') return value
        if (chaining.has(property)) {
          return (...args) => {
            const nextSelector = property === 'locator' ? xhsvCompactTarget(args[0]) : selector
            return wrapLocator(value.apply(target, args), nextSelector)
          }
        }
        if (actions.has(property) || inputs.has(property) || reads.has(property)) {
          return (...args) => runMethod(target, String(property), args, {
            surface: 'locator',
            target: selector,
            beforePhase: actions.has(property) || inputs.has(property) ? 'before_' + (actions.has(property) ? 'pointer_action' : 'input_action') : null,
            afterPhase: actions.has(property) ? 'after_pointer_action' : inputs.has(property) ? 'after_input_action' : 'after_read',
            pollForVerification: String(property) === 'waitFor',
            invoke: () => value.apply(target, args),
          })
        }
        return value.bind(target)
      },
    })
    locatorCache.set(locator, proxy)
    return proxy
  }

  const wrapControl = (control, surface) => {
    if (!control || typeof control !== 'object') return control
    return new Proxy(control, {
      get(target, property) {
        const value = Reflect.get(target, property, target)
        if (typeof value !== 'function') return value
        const method = String(property)
        return (...args) => runMethod(target, method, args, {
          surface,
          target: args[0],
          beforePhase: 'before_pointer_action',
          afterPhase: 'after_pointer_action',
          invoke: () => value.apply(target, args),
        })
      },
    })
  }

  return new Proxy(rawPage, {
    get(target, property) {
      const value = Reflect.get(target, property, target)
      if (locatorFactories.has(property) && typeof value === 'function') {
        return (...args) => wrapLocator(value.apply(target, args), xhsvCompactTarget(args[0]))
      }
      if (property === 'keyboard' && value) return wrapControl(value, 'keyboard')
      if (property === 'mouse' && value) return wrapControl(value, 'mouse')
      if (property === 'cdp' && typeof value === 'function') {
        return (...args) => {
          const command = String(args[0] || '')
          const payload = args[1] && typeof args[1] === 'object' ? args[1] : {}
          const significant = !command.startsWith('Input.dispatchMouseEvent') || payload.type === 'mouseReleased'
          const options = {
            surface: 'page',
            target: command,
            beforePhase: significant ? 'before_browser_input' : null,
            afterPhase: significant ? 'after_browser_input' : null,
            invoke: () => value.apply(target, args),
          }
          if (significant) return runMethod(target, 'cdp', args, options)
          return value.apply(target, args)
        }
      }
      if (typeof value !== 'function') return value
      const method = String(property)
      if (/^on|^off|^once$|^removeListener$|^addListener$/.test(method)) return value.bind(target)
      const navigation = new Set(['goto', 'reload', 'goBack', 'goForward', 'waitForNavigation'])
      const input = new Set(['setInputFiles', 'focus', 'type', 'press', 'paste'])
      const waits = new Set(['waitForFunction', 'waitForSelector', 'waitForNavigation', 'waitForURL', 'waitForTimeout'])
      const captures = new Set(['screenshot', 'pdf'])
      const actions = new Set(['evaluate'])
      const beforePhase = navigation.has(method) ? 'before_navigation'
        : input.has(method) ? 'before_input_action'
          : actions.has(method) ? 'before_page_evaluation'
            : null
      const afterPhase = navigation.has(method) ? 'after_navigation'
        : input.has(method) ? 'after_input_action'
          : waits.has(method) ? 'after_wait'
            : captures.has(method) ? 'after_capture'
              : actions.has(method) ? 'after_page_evaluation'
                : 'after_' + method
      return (...args) => runMethod(target, method, args, {
        surface: 'page',
        target: method === 'goto' || method === 'evaluate' ? null : args[0],
        beforePhase,
        afterPhase,
        pollForVerification: waits.has(method) && method !== 'waitForTimeout',
        invoke: () => value.apply(target, args),
      })
    },
  })
}

async function xhsvRunGuardedWorkflow(context, workflow, workflowName, options = {}) {
  const rawPage = context.page
  if (!rawPage) return workflow(context)
  options.contextState?.clear?.()
  const guard = xhsvCreateVerificationGuard({
    page: rawPage,
    workflowName,
    params: context.params,
    contextState: options.contextState,
    baseDetails: options.baseDetails,
    captureOptions: options.captureOptions,
  })
  const page = xhsvWrapVerificationPage(rawPage, guard)
  try {
    const result = await workflow({ ...context, page, xhsvVerificationDetails: options.contextState })
    await guard.check('before_workflow_return', { surface: 'workflow', method: 'return', target: result?.status || null })
    return result
  } catch (error) {
    if (error?.code === XHSV_VERIFICATION_INTERRUPT && error.result) return error.result
    try {
      await guard.check('after_workflow_error', {
        surface: 'workflow',
        method: 'error',
        target: error?.code || error?.name || null,
      })
    } catch (verificationError) {
      if (verificationError?.code === XHSV_VERIFICATION_INTERRUPT && verificationError.result) {
        return verificationError.result
      }
      throw verificationError
    }
    throw error
  }
}
// END XHS VERIFICATION GUARD v1

const CREATOR_ENTRY_URL = 'http://creator.xiaohongshu.com/publish/publish?source=official&from=tab_switch&target=image'
const DRAFT_OWNER_KINDS = Object.freeze(['video', 'image', 'article', 'audio'])
const DRAFT_LOCATIONS = Object.freeze([
  Object.freeze({ kind: 'video', variant: 'standard', database: 'draft-database-v1', objectStore: 'video-draft', ownerIndex: 'uid', tabIndex: 1, tabType: 'video', domKind: 'legacy' }),
  Object.freeze({ kind: 'image', variant: 'standard', database: 'draft-database-v1', objectStore: 'image-draft', ownerIndex: 'uid', tabIndex: 2, tabType: 'image', domKind: 'legacy' }),
  Object.freeze({ kind: 'article', variant: 'standard', database: 'draft-database-v1', objectStore: 'article-draft', ownerIndex: 'uid', tabIndex: 3, tabType: 'article', domKind: 'legacy' }),
  Object.freeze({ kind: 'audio', variant: 'standard', database: 'draft-database-v1', objectStore: 'audio-draft', ownerIndex: 'uid', tabIndex: 4, tabType: 'audio', domKind: 'legacy' }),
  Object.freeze({ kind: 'article', variant: 'rich', database: 'new-article-drafts', objectStore: 'documents', ownerIndex: 'accountId', tabIndex: 3, tabType: 'article', domKind: 'html-article' }),
])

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

export function normalizeDeleteDraftParams(params) {
  if (!isPlainObject(params)) {
    throw codedError('INVALID_PARAMS', 'delete-note-draft requires an object with draftId, optional kind, and optional dryRun.')
  }
  const unknown = Object.keys(params).filter((key) => !['draftId', 'kind', 'dryRun'].includes(key))
  if (unknown.length > 0) {
    throw codedError('INVALID_PARAMS', 'Unknown delete-note-draft params: ' + unknown.join(', ') + '; only draftId, kind, and dryRun are accepted.')
  }
  if (typeof params.draftId !== 'string' || !params.draftId.trim()) {
    throw codedError('INVALID_PARAMS', 'draftId is required and must be the exact id returned by list-note-drafts.')
  }
  const draftId = params.draftId.trim()
  if (draftId.length > 256 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(draftId)) {
    throw codedError('INVALID_PARAMS', 'draftId must be 1-256 characters using only letters, digits, dot, underscore, colon, or hyphen; use the exact id returned by list-note-drafts.')
  }
  if (params.dryRun !== undefined && typeof params.dryRun !== 'boolean') {
    throw codedError('INVALID_PARAMS', 'dryRun must be a boolean when provided; omit it or pass true for a read-only preflight.')
  }
  let kind
  if (params.kind !== undefined) {
    if (typeof params.kind !== 'string' || !DRAFT_OWNER_KINDS.includes(params.kind)) {
      throw codedError('INVALID_PARAMS', 'kind must be one of video, image, article, or audio when provided; omit it when the draftId is unique.')
    }
    kind = params.kind
  }
  return {
    draftId,
    ...(kind === undefined ? {} : { kind }),
    dryRun: params.dryRun !== false,
  }
}

async function denyGeolocationPermission(page) {
  const { targetInfo } = await page.cdp('Target.getTargetInfo')
  await page.cdp('Browser.setPermission', {
    permission: { name: 'geolocation' },
    setting: 'denied',
    origin: 'https://creator.xiaohongshu.com',
    browserContextId: targetInfo.browserContextId,
  })
}

async function openCreatorPage(page, phase) {
  try {
    // The official HTTP entry redirects to HTTPS and avoids a fresh browser tab stalling on direct HTTPS.
    await humanGoto(page, CREATOR_ENTRY_URL)
  } catch (error) {
    throw codedError(
      'CREATOR_NAVIGATION_FAILED',
      'Could not open the Xiaohongshu creator center during ' + phase + '; check Playwright CLI Chrome connectivity and retry delete-note-draft.',
    )
  }
}

const inspectCreatorSurface = (page) => page.evaluate(() => {
  const text = String(document.body?.innerText || '')
  const verificationText = (text.match(/请完成安全验证|拖动滑块完成验证|人机验证|安全验证/) || [])[0] || null
  const accessText = (text.match(/无权限|暂无权限|没有权限|请先开通创作者|申请成为创作者|账号.*受限/) || [])[0] || null
  const loginText = (text.match(/扫码登录|手机号登录|请登录后继续|登录后发布/) || [])[0] || null
  return {
    url: location.href,
    title: document.title || '',
    host: location.hostname,
    verificationText,
    accessText,
    loginText,
    loginUrl: /\/(?:login|signin|passport)(?:\/|$)/i.test(location.pathname),
    hasDraftBox: !!document.querySelector('.draft-title-box'),
    bodyLength: text.length,
  }
})

async function waitForCreatorSurface(page) {
  let state = null
  for (let attempt = 0; attempt < 60; attempt += 1) {
    state = await inspectCreatorSurface(page)
    if (state.verificationText || state.accessText || state.loginText || state.loginUrl || state.hasDraftBox) return state
    await sleep(500)
  }
  return state
}

async function assertCreatorReady(page, phase) {
  const state = await waitForCreatorSurface(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry delete-note-draft.')
  }
  if (state.loginUrl || state.loginText) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry delete-note-draft during ' + phase + '.')
  }
  if (state.accessText || (state.host !== 'creator.xiaohongshu.com' && state.bodyLength > 0)) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot open the creator-center draft box; verify creator access in Playwright CLI Chrome before retrying delete-note-draft.')
  }
  if (!state.hasDraftBox) {
    throw codedError('PAGE_CHANGED', 'The creator-center draft box was not available during ' + phase + '; inspect the Xiaohongshu UI and repair delete-note-draft@1 before retrying.')
  }
  return state
}

const readCurrentAccountId = (page) => page.evaluate(() => {
  const readJson = (key) => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }
  const business = readJson('USER_INFO_FOR_BIZ')
  const legacy = readJson('USER_INFO')
  const candidates = [
    business?.userId,
    legacy?.user?.value?.userId,
    legacy?.user?.userId,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
  }
  return null
})

async function waitForAccountId(page) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const accountId = await readCurrentAccountId(page)
    if (accountId) return accountId
    await sleep(250)
  }
  throw codedError('AUTH_REQUIRED', 'No current Xiaohongshu account was found in the creator center; run authorize-session, scan its QR image, and retry delete-note-draft.')
}

async function findDraftMatches(page, accountId, draftId, requestedKind) {
  const result = await page.evaluate(async ({ accountId: currentAccountId, draftId: targetDraftId, requestedKind: targetKind, locations }) => {
    const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
    const text = (value) => typeof value === 'string' ? value : ''
    const firstText = (...values) => {
      for (const value of values) {
        if (typeof value === 'string' && value.trim()) return value
      }
      return ''
    }
    const finiteNumber = (...values) => {
      for (const value of values) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
      }
      return null
    }
    const parseJson = (value) => {
      if (typeof value !== 'string') return value
      const trimmed = value.trim()
      if (!trimmed || !['{', '['].includes(trimmed[0])) return value
      try {
        return JSON.parse(trimmed)
      } catch {
        return value
      }
    }
    const htmlText = (value) => {
      const source = text(value)
      if (!source.trim()) return ''
      const documentPart = new DOMParser().parseFromString(source, 'text/html')
      return String(documentPart.body?.textContent || '').replace(/\s+/g, ' ').trim()
    }
    const tagsFrom = (items) => {
      if (!Array.isArray(items)) return []
      const seen = new Set()
      const names = []
      for (const item of items) {
        const name = typeof item === 'string' ? item.trim() : isObject(item) ? text(item.name).trim() : ''
        if (!name || seen.has(name)) continue
        seen.add(name)
        names.push(name)
      }
      return names
    }
    const summarize = (record, location) => {
      const root = parseJson(record?.content)
      const content = isObject(root) ? root : {}
      const draftStore = isObject(content.draftStore) ? content.draftStore : {}
      const articleStore = isObject(content.articleStore) ? content.articleStore : {}
      const publishing = isObject(content.publishing) ? content.publishing : {}
      const publishingContent = isObject(publishing.content) ? publishing.content : {}
      const documentPart = isObject(articleStore.document)
        ? articleStore.document
        : isObject(content.document)
          ? content.document
          : {}
      const chapters = Array.isArray(documentPart.chapters) ? documentPart.chapters : []
      const richArticle = location.variant === 'rich'
      const title = firstText(
        draftStore.title,
        articleStore.articleTitle,
        content.title,
        record?.title,
        publishingContent.title,
        content.form?.publishingTitle,
        chapters?.[0]?.title,
        content.shortDraftStore?.textCardList?.[0]?.text,
      )
      const body = richArticle
        ? chapters.map((chapter) => htmlText(chapter?.html)).filter(Boolean).join('\n\n')
        : firstText(
            draftStore.desc,
            articleStore.articleContent,
            content.desc,
            content.shortDraftStore?.textCardList?.map((card) => firstText(card?.originText, card?.text)).filter(Boolean).join('\n\n'),
          )
      const tagInput = Array.isArray(draftStore.hashTag)
        ? draftStore.hashTag
        : Array.isArray(content.hashTag)
          ? content.hashTag
          : Array.isArray(publishingContent.hashTag)
            ? publishingContent.hashTag
            : []
      const imageInput = Array.isArray(draftStore.imgList)
        ? draftStore.imgList
        : Array.isArray(publishingContent.imgList)
          ? publishingContent.imgList
          : []
      const timeStamp = finiteNumber(record?.timeStamp, record?.updatedAt, content.updatedAt)
      let savedAt = null
      if (timeStamp !== null) {
        try { savedAt = new Date(timeStamp).toISOString() } catch {}
      }
      return {
        draftId: targetDraftId,
        kind: location.kind,
        variant: location.variant,
        location: {
          scope: 'browser_local',
          database: location.database,
          objectStore: location.objectStore,
        },
        accountId: firstText(record?.uid, record?.accountId, content.uid, content.accountId),
        timeStamp,
        savedAt,
        title,
        contentLength: body.length,
        contentPreview: body.slice(0, 160),
        tags: tagsFrom(tagInput),
        imageCount: imageInput.length,
        uploadedImageCount: imageInput.filter((item) => isObject(item) && typeof item.fileId === 'string' && item.fileId.trim()).length,
        tabIndex: location.tabIndex,
        tabType: location.tabType,
        domKind: location.domKind,
      }
    }

    if (!('indexedDB' in window) || typeof indexedDB.databases !== 'function') {
      return { ok: false, reason: 'indexeddb_unavailable', message: 'This browser context does not expose IndexedDB database enumeration.' }
    }
    const openDatabase = (name) => new Promise((resolve, reject) => {
      const request = indexedDB.open(name)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB database ' + name))
      request.onblocked = () => reject(new Error('IndexedDB database ' + name + ' is blocked'))
    })
    const requestResult = (request) => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error || new Error('IndexedDB read failed'))
    })
    try {
      const databaseNames = new Set((await indexedDB.databases()).map((entry) => entry.name).filter(Boolean))
      const matches = []
      const opened = new Map()
      try {
        for (const location of locations) {
          if (targetKind && location.kind !== targetKind) continue
          if (!databaseNames.has(location.database)) continue
          let database = opened.get(location.database)
          if (!database) {
            database = await openDatabase(location.database)
            opened.set(location.database, database)
          }
          if (!database.objectStoreNames.contains(location.objectStore)) continue
          const transaction = database.transaction(location.objectStore, 'readonly')
          const record = await requestResult(transaction.objectStore(location.objectStore).get(targetDraftId))
          if (!record) continue
          const owner = firstText(record?.uid, record?.accountId)
          if (owner !== currentAccountId) continue
          matches.push(summarize(record, location))
        }
      } finally {
        for (const database of opened.values()) database.close()
      }
      return { ok: true, matches }
    } catch (error) {
      return {
        ok: false,
        reason: error?.name || 'indexeddb_read_failed',
        message: String(error?.message || error || 'IndexedDB read failed'),
      }
    }
  }, {
    accountId,
    draftId,
    requestedKind: requestedKind ?? null,
    locations: DRAFT_LOCATIONS,
  })
  if (!result.ok) {
    const code = result.reason === 'indexeddb_unavailable' ? 'DRAFT_STORAGE_UNAVAILABLE' : 'DRAFT_READ_FAILED'
    throw codedError(code, 'Could not inspect Xiaohongshu browser-local drafts (' + result.reason + '): ' + result.message + '. Inspect Playwright CLI Chrome and retry delete-note-draft.')
  }
  return result.matches
}

async function ensureDraftDrawerOpen(page) {
  const visible = await page.evaluate(() => {
    const drawer = document.querySelector('.draft-drawer')
    if (!drawer) return false
    const rect = drawer.getBoundingClientRect()
    const style = getComputedStyle(drawer)
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
  })
  if (!visible) {
    await humanClick(page, '.draft-title-box')
  }
  await page.waitForFunction(() => {
    const drawer = document.querySelector('.draft-drawer')
    if (!drawer) return false
    const rect = drawer.getBoundingClientRect()
    const style = getComputedStyle(drawer)
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
  }, undefined, { timeout: 5000 })
}

async function selectDraftTab(page, tabIndex) {
  await page.waitForFunction(() => document.querySelectorAll('.draft-tabs .tab-item').length >= 4, undefined, { timeout: 5000 })
  await humanClick(page, '.draft-tabs .tab-item:nth-child(' + tabIndex + ')')
  await page.waitForFunction((index) => {
    return document.querySelectorAll('.draft-tabs .tab-item')[index - 1]?.classList.contains('active') === true
  }, tabIndex, { timeout: 5000 })
}

async function waitForDraftItem(page, target) {
  try {
    await page.waitForFunction(({ draftId, tabType, domKind }) => {
      return Array.from(document.querySelectorAll('.draft-item[data-draft-id]')).some((item) => {
        return item.dataset.draftId === draftId
          && item.dataset.draftType === tabType
          && item.dataset.draftKind === domKind
      })
    }, { draftId: target.draftId, tabType: target.tabType, domKind: target.domKind }, { timeout: 30000 })
  } catch {
    throw codedError('DRAFT_DELETE_UNAVAILABLE', 'Draft "' + target.draftId + '" exists in browser-local storage but did not appear in the creator-center draft box; refresh or inspect the UI before retrying delete-note-draft.')
  }
  const control = await page.evaluate(({ draftId, tabType, domKind }) => {
    const item = Array.from(document.querySelectorAll('.draft-item[data-draft-id]')).find((candidate) => {
      return candidate.dataset.draftId === draftId
        && candidate.dataset.draftType === tabType
        && candidate.dataset.draftKind === domKind
    })
    if (!item) return { found: false, deleteControl: false }
    const buttons = Array.from(item.querySelectorAll('.draft-actions .btn'))
    const deleteButton = buttons.find((button) => String(button.innerText || button.textContent || '').trim() === '删除')
    if (!deleteButton) return { found: true, deleteControl: false }
    deleteButton.scrollIntoView({ block: 'center' })
    const rect = deleteButton.getBoundingClientRect()
    const style = getComputedStyle(deleteButton)
    return {
      found: true,
      deleteControl: true,
      visible: rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden',
      disabled: deleteButton.getAttribute('aria-disabled') === 'true'
        || deleteButton.hasAttribute('disabled')
        || style.pointerEvents === 'none',
    }
  }, { draftId: target.draftId, tabType: target.tabType, domKind: target.domKind })
  if (!control.found || !control.deleteControl || !control.visible || control.disabled) {
    throw codedError('DRAFT_DELETE_UNAVAILABLE', 'Draft "' + target.draftId + '" is present, but its creator-center delete control is not available; inspect the draft box before retrying delete-note-draft.')
  }
}

async function openDeleteConfirm(page, target) {
  const itemSelector = '.draft-item[data-draft-id="' + target.draftId + '"][data-draft-type="' + target.tabType + '"][data-draft-kind="' + target.domKind + '"]'
  await humanClick(page, itemSelector + ' .draft-actions .btn:nth-child(2)')
  let confirmation = null
  for (let attempt = 0; attempt < 20; attempt += 1) {
    confirmation = await page.evaluate(() => {
      const popconfirm = Array.from(document.querySelectorAll('.draft-delete-popconfirm')).find((candidate) => {
        const rect = candidate.getBoundingClientRect()
        const style = getComputedStyle(candidate)
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
      })
      if (!popconfirm || !String(popconfirm.innerText || popconfirm.textContent || '').includes('草稿删除后不可找回')) return null
      const button = Array.from(popconfirm.querySelectorAll('.draft-delete-popconfirm-btn-footer-confirm')).find((candidate) => {
        const rect = candidate.getBoundingClientRect()
        const style = getComputedStyle(candidate)
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
      })
      if (!button) return null
      const rect = button.getBoundingClientRect()
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        text: String(button.innerText || button.textContent || '').trim(),
      }
    })
    if (confirmation) break
    await sleep(250)
  }
  if (!confirmation || confirmation.text !== '删除') {
    throw codedError('DRAFT_DELETE_FAILED', 'The draft delete control opened no exact Xiaohongshu confirmation button; no second confirmation was clicked and no deletion was verified.')
  }
  return confirmation
}

async function inspectDraftPresence(page, target) {
  return page.evaluate(async ({ draftId, databaseName, objectStoreName, tabType, domKind }) => {
    const itemPresent = Array.from(document.querySelectorAll('.draft-item[data-draft-id]')).some((item) => {
      return item.dataset.draftId === draftId
        && item.dataset.draftType === tabType
        && item.dataset.draftKind === domKind
    })
    if (!('indexedDB' in window) || typeof indexedDB.databases !== 'function') {
      return { ok: false, reason: 'indexeddb_unavailable', itemPresent }
    }
    const names = (await indexedDB.databases()).map((entry) => entry.name).filter(Boolean)
    if (!names.includes(databaseName)) return { ok: true, recordPresent: false, itemPresent }
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB database ' + databaseName))
    })
    try {
      if (!database.objectStoreNames.contains(objectStoreName)) return { ok: true, recordPresent: false, itemPresent }
      const record = await new Promise((resolve, reject) => {
        const request = database.transaction(objectStoreName, 'readonly').objectStore(objectStoreName).get(draftId)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error || new Error('IndexedDB read failed'))
      })
      return { ok: true, recordPresent: !!record, itemPresent }
    } finally {
      database.close()
    }
  }, {
    draftId: target.draftId,
    databaseName: target.location.database,
    objectStoreName: target.location.objectStore,
    tabType: target.tabType,
    domKind: target.domKind,
  }).catch((error) => ({ ok: false, reason: error?.name || 'indexeddb_verify_failed', message: String(error?.message || error), itemPresent: true }))
}

async function waitForDraftRemoved(page, target) {
  const startedAt = Date.now()
  let absentSince = null
  while (Date.now() - startedAt < 35000) {
    const state = await inspectDraftPresence(page, target)
    if (state.ok && !state.recordPresent && !state.itemPresent) {
      if (absentSince === null) absentSince = Date.now()
      if (Date.now() - absentSince >= 5000) {
        return { ok: true, stable: true, recordPresent: false, itemPresent: false, stableForMs: 5000 }
      }
    } else {
      if (absentSince !== null) {
        return { ok: true, stable: false, reappeared: true, ...state }
      }
      absentSince = null
    }
    await sleep(500)
  }
  return null
}

async function countCurrentAccountDrafts(page, accountId) {
  const result = await page.evaluate(async ({ accountId: currentAccountId, locations }) => {
    if (!('indexedDB' in window) || typeof indexedDB.databases !== 'function') {
      return { ok: false, reason: 'indexeddb_unavailable', message: 'IndexedDB database enumeration is unavailable.' }
    }
    const names = new Set((await indexedDB.databases()).map((entry) => entry.name).filter(Boolean))
    const opened = new Map()
    let count = 0
    try {
      for (const location of locations) {
        if (!names.has(location.database)) continue
        let database = opened.get(location.database)
        if (!database) {
          database = await new Promise((resolve, reject) => {
            const request = indexedDB.open(location.database)
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB database ' + location.database))
          })
          opened.set(location.database, database)
        }
        if (!database.objectStoreNames.contains(location.objectStore)) continue
        const store = database.transaction(location.objectStore, 'readonly').objectStore(location.objectStore)
        const request = store.indexNames.contains(location.ownerIndex)
          ? store.index(location.ownerIndex).count(currentAccountId)
          : store.count()
        const value = await new Promise((resolve, reject) => {
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error || new Error('IndexedDB count failed'))
        })
        count += Number(value) || 0
      }
      return { ok: true, count }
    } catch (error) {
      return { ok: false, reason: error?.name || 'indexeddb_count_failed', message: String(error?.message || error) }
    } finally {
      for (const database of opened.values()) database.close()
    }
  }, { accountId, locations: DRAFT_LOCATIONS })
  return result.ok ? result.count : null
}

const xhsvWorkflowRun = async function run({ page, params, log }) {
  const normalized = normalizeDeleteDraftParams(params)
  await denyGeolocationPermission(page)
  await openCreatorPage(page, 'delete-note-draft')
  await assertCreatorReady(page, 'delete-note-draft')
  const accountId = await waitForAccountId(page)

  const matches = await findDraftMatches(page, accountId, normalized.draftId, normalized.kind)
  if (matches.length === 0) {
    const kindSuffix = normalized.kind ? ' with kind "' + normalized.kind + '"' : ''
    throw codedError('DRAFT_NOT_FOUND', 'No browser-local Xiaohongshu draft "' + normalized.draftId + '" was found for the current account' + kindSuffix + '; rerun list-note-drafts and use an exact current draftId.')
  }
  if (matches.length > 1) {
    const variants = matches.map((match) => match.kind + ':' + match.variant).join(', ')
    throw codedError('DRAFT_TARGET_AMBIGUOUS', 'Draft id "' + normalized.draftId + '" exists in multiple draft stores (' + variants + '); inspect list-note-drafts storage locations before requesting deletion.')
  }
  const target = matches[0]

  await ensureDraftDrawerOpen(page)
  await selectDraftTab(page, target.tabIndex)
  await waitForDraftItem(page, target)
  const remainingBefore = await countCurrentAccountDrafts(page, accountId)

  if (normalized.dryRun) {
    log('dry run verified exact draft target id=' + target.draftId)
    return {
      status: 'dry_run',
      source: 'xiaohongshu-delete-note-draft',
      dryRun: true,
      ready: true,
      actionRequired: 'none',
      target,
      verification: {
        recordFound: true,
        uiItemFound: true,
        deleteControlAvailable: true,
        remainingBefore,
      },
      wouldExecute: {
        action: 'delete_browser_local_draft',
        draftId: target.draftId,
        kind: target.kind,
        storage: target.location,
        permanent: true,
        serverSide: false,
      },
      hint: 'Review the exact draft target and irreversible browser-local deletion; rerun with dryRun:false and --confirm-write only after explicit owner approval.',
    }
  }

  const confirmation = await openDeleteConfirm(page, target)
  await humanPause(350, 700)
  await humanClickPoint(page, confirmation)

  const removed = await waitForDraftRemoved(page, target)
  if (!removed) {
    throw codedError('DRAFT_DELETE_FAILED', 'Draft deletion was confirmed once for "' + target.draftId + '", but the draft did not become absent from both IndexedDB and the creator-center draft box within 30 seconds; inspect the account before any retry.')
  }
  if (!removed.stable) {
    throw codedError('DRAFT_DELETE_REAPPEARED', 'Draft "' + target.draftId + '" became absent after one confirmed deletion but reappeared within 5 seconds, so another open creator-center editor is likely auto-saving it. Close conflicting creator-center tabs before obtaining fresh approval; do not retry delete-note-draft blindly.')
  }
  const remainingAfter = await countCurrentAccountDrafts(page, accountId)
  log('deleted browser-local draft id=' + target.draftId)
  return {
    status: 'draft_deleted',
    source: 'xiaohongshu-delete-note-draft',
    dryRun: false,
    verified: true,
    deleted: {
      draftId: target.draftId,
      kind: target.kind,
      variant: target.variant,
      location: target.location,
      title: target.title,
      timeStamp: target.timeStamp,
      savedAt: target.savedAt,
    },
    verification: {
      method: 'indexeddb_and_draft_box',
      recordAbsent: true,
      uiItemAbsent: true,
      remainedAbsentForMs: removed.stableForMs,
      remainingBefore,
      remainingAfter,
    },
    limitations: [
      'Xiaohongshu creator drafts are browser-local in the current Playwright CLI Chrome profile; deletion is permanent for this browser profile.',
      'Deleting a local draft does not delete or modify an already published note.',
    ],
  }
}

// BEGIN XHS VERIFICATION GUARD ENTRY - generated by scripts/sync-verification-guard.mjs
export const pageMode = 'existing'
export default async function run(context) {
  return xhsvRunGuardedWorkflow(context, xhsvWorkflowRun, "delete-note-draft", {
    contextState: xhsvCreateVerificationContext(),
  })
}
// END XHS VERIFICATION GUARD ENTRY
