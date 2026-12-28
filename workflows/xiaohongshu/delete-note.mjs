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

const NOTE_MANAGER_URL = 'https://creator.xiaohongshu.com/new/note-manager?source=official'
const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1))
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum))

const codedError = (code, message, details = {}) => {
  const error = new Error(message)
  error.name = 'XiaohongshuWorkflowError'
  error.code = code
  error.details = details
  return error
}

export function normalizeDeleteNoteParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with noteId and optional expectedTitle and dryRun.')
  }
  const unknown = Object.keys(params).filter((key) => !['noteId', 'expectedTitle', 'dryRun'].includes(key))
  if (unknown.length > 0) {
    throw codedError('INVALID_PARAMS', 'Unknown delete-note params: ' + unknown.join(', ') + '; only noteId, expectedTitle, and dryRun are accepted.')
  }
  if (typeof params.noteId !== 'string' || !params.noteId.trim()) {
    throw codedError('INVALID_PARAMS', 'noteId is required and must be the exact id of one published Xiaohongshu note.')
  }
  const noteId = params.noteId.trim()
  if (!NOTE_ID_PATTERN.test(noteId)) {
    throw codedError('INVALID_PARAMS', 'noteId must contain only letters, digits, underscores, or hyphens; copy the exact published note id before retrying.')
  }
  if (params.expectedTitle !== undefined && (typeof params.expectedTitle !== 'string' || !params.expectedTitle.trim() || params.expectedTitle.length > 100)) {
    throw codedError('INVALID_PARAMS', 'expectedTitle must be a non-empty string of at most 100 characters when provided.')
  }
  if (params.dryRun !== undefined && typeof params.dryRun !== 'boolean') {
    throw codedError('INVALID_PARAMS', 'dryRun must be a boolean when provided; omit it or pass true for a read-only preflight.')
  }
  return {
    noteId,
    expectedTitle: params.expectedTitle === undefined ? null : params.expectedTitle.trim(),
    dryRun: params.dryRun !== false,
  }
}

const inspectAccess = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const text = clean(document.body?.innerText)
  return {
    url: location.href,
    title: clean(document.title) || null,
    verificationText: (text.match(/请完成安全验证|拖动滑块完成验证|人机验证|安全验证/) || [])[0] || null,
    accessText: (text.match(/暂无访问权限|暂未开通数据权限|暂无权限|无权限|申请成为创作者|开通创作者/) || [])[0] || null,
    loginWall: /\/(?:website-login|login)(?:[/?#]|$)/.test(location.pathname + location.search)
      || /扫码登录|手机号登录|请登录后继续/.test(text),
  }
})

const assertCreatorAccess = async (page, phase) => {
  const state = await inspectAccess(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry delete-note.')
  }
  if (state.loginWall) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, then retry delete-note during ' + phase + '.')
  }
  if (state.accessText) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot access the creator note manager; verify creator access before retrying delete-note.')
  }
  return state
}

const humanGoto = async (page, url) => {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await humanPause(750, 1350)
  return response
}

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
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu creator note manager did not render; inspect the UI and repair delete-note@1 before retrying.')
}

const readExactCard = (page, noteId) => page.evaluate((requestedId) => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const cardId = (card) => {
    try {
      const impression = JSON.parse(card.getAttribute('data-impression') || '{}')
      const id = impression?.noteTarget?.value?.noteId || impression?.noteId
      if (id) return String(id).trim()
    } catch {}
    const href = card.querySelector('a[href*="/explore/"], a[href*="/note/"]')?.getAttribute('href') || ''
    return (href.match(/\/(?:explore|note)\/([0-9A-Za-z_-]+)/) || [])[1] || card.getAttribute('data-note-id') || ''
  }
  const card = Array.from(document.querySelectorAll('.note-card')).find((candidate) => cardId(candidate) === requestedId)
  if (!card) return null
  card.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const rect = card.getBoundingClientRect()
  const controls = Array.from(card.querySelectorAll('button, a, [role="button"], [class*="more"], [class*="action"], [class*="delete"], [class*="operate"]')).map((element) => {
    const box = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      tag: element.tagName,
      text: clean(element.innerText),
      ariaLabel: clean(element.getAttribute('aria-label')),
      title: clean(element.getAttribute('title')),
      className: String(element.className || '').slice(0, 160),
      visible: box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0',
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    }
  }).filter((item) => item.text || item.ariaLabel || item.title || /more|action|delete|operate/i.test(item.className))
  return {
    noteId: requestedId,
    title: clean(card.querySelector('.note-card__title')?.innerText) || null,
    status: clean(card.querySelector('.note-card__status')?.innerText) || null,
    rect: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    controls,
  }
}, noteId)

const getDeleteControlPoint = (page, noteId) => page.evaluate((requestedId) => {
  const cardId = (card) => {
    try {
      const impression = JSON.parse(card.getAttribute('data-impression') || '{}')
      const id = impression?.noteTarget?.value?.noteId || impression?.noteId
      if (id) return String(id).trim()
    } catch {}
    const href = card.querySelector('a[href*="/explore/"], a[href*="/note/"]')?.getAttribute('href') || ''
    return (href.match(/\/(?:explore|note)\/([0-9A-Za-z_-]+)/) || [])[1] || card.getAttribute('data-note-id') || ''
  }
  const card = Array.from(document.querySelectorAll('.note-card')).find((candidate) => cardId(candidate) === requestedId)
  const deleteControl = card?.querySelector('.note-card__action-btn--del')
  if (!deleteControl) return null
  deleteControl.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const rect = deleteControl.getBoundingClientRect()
  const style = getComputedStyle(deleteControl)
  if (rect.width <= 0 || rect.height <= 0 || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return null
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}, noteId)

const inspectDeleteDialogs = (page) => page.evaluate(() => {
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
  const selectors = [
    '[role="dialog"]', '.d-modal', '.d-dialog', '.d-popconfirm', '.d-popover',
    '[class*="modal"]', '[class*="dialog"]', '[class*="popconfirm"]', '[class*="popover"]',
  ]
  const dialogs = []
  const seen = new Set()
  for (const selector of selectors) {
    for (const element of document.querySelectorAll(selector)) {
      if (seen.has(element) || !visible(element)) continue
      const text = clean(element.innerText)
      if (!/删除|下架|不可恢复|确认/.test(text)) continue
      if (/tooltip/i.test(String(element.className || ''))) continue
      seen.add(element)
      const buttons = Array.from(element.querySelectorAll('button, [role="button"], [class*="btn"], [class*="button"]')).flatMap((button) => {
        if (!visible(button)) return []
        const label = clean(button.innerText || button.getAttribute('aria-label') || button.getAttribute('title'))
        if (!label) return []
        const rect = button.getBoundingClientRect()
        return [{
          text: label,
          className: String(button.className || '').slice(0, 180),
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        }]
      })
      if (buttons.length === 0) continue
      dialogs.push({
        text: text.slice(0, 800),
        className: String(element.className || '').slice(0, 180),
        buttons: Array.from(new Map(buttons.map((button) => [button.text + '|' + button.className, button])).values()),
      })
    }
  }
  return dialogs
})

const waitForDeleteDialog = async (page) => {
  let dialogs = []
  for (let attempt = 0; attempt < 30; attempt += 1) {
    dialogs = await inspectDeleteDialogs(page)
    if (dialogs.length > 0) return dialogs
    await humanPause(300, 550)
  }
  throw codedError('PAGE_CHANGED', 'The published note delete control opened no recognizable confirmation dialog; no deletion was confirmed. Inspect the creator-center UI and repair delete-note@1 before retrying.', { dialogs })
}

const chooseDeleteConfirmation = (dialogs) => {
  const allButtons = dialogs.flatMap((dialog) => dialog.buttons)
  const preferred = allButtons.find((button) => /^(确认删除|删除笔记|确认下架|下架|仍要删除)$/.test(button.text))
  if (preferred) return preferred
  const plainConfirm = allButtons.find((button) => /^(删除|确定|确认)$/.test(button.text))
  return plainConfirm || null
}

const noteExists = (page, noteId) => page.evaluate((requestedId) => {
  const cardId = (card) => {
    try {
      const impression = JSON.parse(card.getAttribute('data-impression') || '{}')
      const id = impression?.noteTarget?.value?.noteId || impression?.noteId
      if (id) return String(id).trim()
    } catch {}
    const href = card.querySelector('a[href*="/explore/"], a[href*="/note/"]')?.getAttribute('href') || ''
    return (href.match(/\/(?:explore|note)\/([0-9A-Za-z_-]+)/) || [])[1] || card.getAttribute('data-note-id') || ''
  }
  return Array.from(document.querySelectorAll('.note-card')).some((card) => cardId(card) === requestedId)
}, noteId)

const waitForDeletion = async (page, noteId) => {
  let absentSince = null
  for (let attempt = 0; attempt < 90; attempt += 1) {
    await assertCreatorAccess(page, 'post-delete verification')
    if (await noteExists(page, noteId)) {
      absentSince = null
    } else if (absentSince === null) {
      absentSince = Date.now()
    } else if (Date.now() - absentSince >= 4000) {
      return { stable: true, stableForMs: Date.now() - absentSince }
    }
    await humanPause(300, 550)
  }
  throw codedError('NOTE_DELETE_FAILED', 'The delete confirmation was submitted once for note "' + noteId + '", but the exact note card did not disappear from the creator note manager; inspect the account and public post before any retry.')
}

const xhsvWorkflowRun = async function run({ page, params, log }) {
  const normalized = normalizeDeleteNoteParams(params)

  try {
    await humanGoto(page, NOTE_MANAGER_URL)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not load the Xiaohongshu creator note manager: ' + String(error?.message || error).slice(0, 240))
  }
  await waitForNoteManager(page)
  const target = await readExactCard(page, normalized.noteId)
  if (!target) {
    throw codedError('NOTE_NOT_FOUND', 'No published Xiaohongshu note "' + normalized.noteId + '" was found in the creator note manager; verify the note id before retrying delete-note.')
  }
  if (normalized.expectedTitle && target.title !== normalized.expectedTitle) {
    throw codedError('NOTE_TARGET_MISMATCH', 'Note "' + normalized.noteId + '" has title "' + (target.title || '') + '", not expected title "' + normalized.expectedTitle + '"; no deletion was attempted.')
  }

  await page.mouse.move(target.rect.x, target.rect.y, { steps: randomInteger(6, 10) })
  await humanPause(450, 850)
  const inspected = await readExactCard(page, normalized.noteId)

  if (normalized.dryRun) {
    log('dry run inspected note id=' + normalized.noteId + ' controls=' + inspected.controls.length)
    return {
      status: 'dry_run',
      source: 'xiaohongshu-delete-note',
      dryRun: true,
      ready: true,
      actionRequired: 'none',
      target: {
        noteId: inspected.noteId,
        title: inspected.title,
        status: inspected.status,
      },
      inspection: {
        controls: inspected.controls,
        deleteControlAvailable: !!(await getDeleteControlPoint(page, normalized.noteId)),
      },
      wouldExecute: {
        action: 'delete_published_note',
        noteId: inspected.noteId,
        title: inspected.title,
        permanent: true,
        publicSideEffect: true,
      },
      hint: 'Review the exact published note id and title; rerun with dryRun:false and --confirm-write only after explicit owner approval.',
    }
  }

  const deleteControl = await getDeleteControlPoint(page, normalized.noteId)
  if (!deleteControl) {
    throw codedError('NOTE_DELETE_UNAVAILABLE', 'The exact note "' + normalized.noteId + '" is present, but its creator-center delete control is not visible; inspect the note manager before retrying delete-note.')
  }
  await humanClickPoint(page, deleteControl)
  const dialogs = await waitForDeleteDialog(page)
  const confirmation = chooseDeleteConfirmation(dialogs)
  if (!confirmation) {
    throw codedError('NOTE_DELETE_UNAVAILABLE', 'A delete confirmation dialog opened, but no exact confirm button was recognized; no deletion was confirmed.', { dialogs })
  }
  await humanPause(350, 700)
  await humanClickPoint(page, confirmation)
  const removed = await waitForDeletion(page, normalized.noteId)

  log('deleted published note id=' + normalized.noteId)
  return {
    status: 'note_deleted',
    source: 'xiaohongshu-delete-note',
    dryRun: false,
    verified: true,
    deleted: {
      noteId: inspected.noteId,
      title: inspected.title,
      permanent: true,
      publicSideEffect: true,
    },
    verification: {
      method: 'creator_note_manager_card_absence',
      confirmationText: confirmation.text,
      dialogText: dialogs[0]?.text || null,
      remainedAbsentForMs: removed.stableForMs,
      managerCardAbsent: true,
    },
  }
}

// BEGIN XHS VERIFICATION GUARD ENTRY - generated by scripts/sync-verification-guard.mjs
export const pageMode = 'existing'
export default async function run(context) {
  return xhsvRunGuardedWorkflow(context, xhsvWorkflowRun, "delete-note", {
    contextState: xhsvCreateVerificationContext(),
  })
}
// END XHS VERIFICATION GUARD ENTRY
