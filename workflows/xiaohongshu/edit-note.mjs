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

const MAX_TITLE_CHARS = 20
const MAX_CONTENT_CHARS = 1000
const MAX_TAGS = 10
const MAX_TAG_CHARS = 30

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

const humanFill = async (page, selector, value) => {
  const target = page.locator(selector).first()
  await humanClick(page, target)
  await target.fill('')
  await humanPause(90, 190)
  await target.fill(value)
  await humanPause(220, 460)
}

const humanGoto = async (page, url) => {
  const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await humanPause(750, 1350)
  return response
}

const updateNoteUrl = (noteId) => 'https://creator.xiaohongshu.com/publish/update?source=official&id='
  + encodeURIComponent(noteId) + '&noteType=normal'

const codedError = (code, message, details = {}) => {
  const error = new Error(message)
  error.name = 'XiaohongshuWorkflowError'
  error.code = code
  error.details = details
  return error
}

export const normalizeEditableText = (value) => String(value || '')
  .replace(/\r\n?/g, '\n')
  .replace(/\u00a0/g, ' ')
  .replace(/\u200b/g, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n[ \t]+/g, '\n')
  .trim()

export function normalizeEditNoteParams(params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with noteId, title, content, optional tags, and dryRun.')
  }
  if (params.dryRun !== undefined && typeof params.dryRun !== 'boolean') {
    throw codedError('INVALID_PARAMS', 'dryRun must be a boolean when provided; omit it or pass true for a read-only preflight.')
  }
  if (typeof params.noteId !== 'string' || !params.noteId.trim()) {
    throw codedError('INVALID_PARAMS', 'noteId must be a non-empty exact Xiaohongshu note id.')
  }
  const noteId = params.noteId.trim()
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(noteId)) {
    throw codedError('INVALID_PARAMS', 'noteId must contain only letters, digits, underscores, or hyphens; copy the exact id returned by list/search before retrying.')
  }
  if (typeof params.title !== 'string' || !params.title.trim()) {
    throw codedError('INVALID_PARAMS', 'title must be a non-empty string of at most 20 characters.')
  }
  const title = params.title.trim()
  if (title.length > MAX_TITLE_CHARS) {
    throw codedError('INVALID_PARAMS', 'title must be at most 20 characters; shorten it and retry.')
  }
  if (typeof params.content !== 'string' || !params.content.trim()) {
    throw codedError('INVALID_PARAMS', 'content must be a non-empty complete note body of at most 1000 characters.')
  }
  if (params.content.length > MAX_CONTENT_CHARS) {
    throw codedError('INVALID_PARAMS', 'content must be at most 1000 characters; shorten it and retry.')
  }

  let tags = []
  if (params.tags !== undefined) {
    if (!Array.isArray(params.tags) || params.tags.length > MAX_TAGS) {
      throw codedError('INVALID_PARAMS', 'tags must be an array of at most 10 topic strings without a leading #.')
    }
    const seen = new Set()
    tags = params.tags.map((rawTag, index) => {
      if (typeof rawTag !== 'string') {
        throw codedError('INVALID_PARAMS', 'tags[' + index + '] must be a non-empty string without a leading #.')
      }
      const tag = rawTag.trim()
      if (!tag || tag.startsWith('#') || /[\r\n]/.test(tag) || tag.length > MAX_TAG_CHARS) {
        throw codedError('INVALID_PARAMS', 'tags[' + index + '] must be 1-30 characters, contain no line break, and omit the leading #.')
      }
      if (seen.has(tag)) {
        throw codedError('INVALID_PARAMS', 'tags must be unique; remove duplicate topic "' + tag + '".')
      }
      seen.add(tag)
      return tag
    })
  }

  return {
    noteId,
    title,
    content: params.content,
    tags,
    dryRun: params.dryRun !== false,
  }
}

const inspectPageSurface = (page) => page.evaluate(() => {
  const text = String(document.body?.innerText || '')
  const verificationText = (text.match(/请完成安全验证|拖动滑块完成验证|人机验证|安全验证/) || [])[0] || null
  const accessText = (text.match(/无权限|暂无权限|没有权限|请先开通创作者|申请成为创作者|账号.*受限/) || [])[0] || null
  const loginText = (text.match(/扫码登录|手机号登录|请登录后继续|登录后发布/) || [])[0] || null
  const missingText = (text.match(/笔记不存在|笔记已删除|内容不存在|无法编辑|不支持编辑/) || [])[0] || null
  const queryId = new URLSearchParams(location.search).get('id')
  const mediaMatch = text.match(/图片编辑\s*(\d+)\s*\/\s*18/)
  return {
    url: location.href,
    host: location.hostname,
    pathname: location.pathname,
    queryId,
    verificationText,
    accessText,
    loginText,
    missingText,
    loginUrl: /\/(?:login|signin|passport)(?:\/|$)/i.test(location.pathname),
    mediaCount: mediaMatch ? Number(mediaMatch[1]) : null,
    bodyLength: text.length,
  }
})

const assertCreatorAccess = async (page, phase) => {
  const state = await inspectPageSurface(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry edit-note.')
  }
  if (state.loginUrl || state.loginText) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry edit-note during ' + phase + '.')
  }
  if (state.accessText || (state.host !== 'creator.xiaohongshu.com' && state.bodyLength > 0)) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot access the creator center; verify creator access in Playwright CLI Chrome before retrying edit-note.')
  }
  if (state.missingText) {
    throw codedError('NOTE_NOT_FOUND', 'Xiaohongshu reported that the requested note cannot be edited (' + state.missingText + '); verify the exact noteId and account before retrying edit-note.')
  }
  return state
}

const waitForEditReady = async (page, noteId) => {
  let state = null
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const surface = await assertCreatorAccess(page, 'edit page readiness')
    state = await page.evaluate(() => {
      const title = document.querySelector('input[placeholder="填写标题会有更多赞哦"]')
      const editor = document.querySelector('.tiptap-container .ProseMirror[contenteditable="true"]')
      const host = document.querySelector('xhs-publish-btn')
      const text = String(document.body?.innerText || '')
      const disabled = (name) => !!host?.hasAttribute(name) && host.getAttribute(name) !== 'false'
      return {
        hasTitle: !!title,
        hasEditor: !!editor,
        hasActionHost: !!host,
        updateEnabled: !!host && host.getAttribute('is-publish') !== 'false' && !disabled('submit-disabled') && !disabled('submit-loading'),
        loading: /正在加载|加载中|处理中/.test(text),
      }
    })
    const correctRoute = surface.pathname === '/publish/update' && surface.queryId === noteId
    if (correctRoute && state.hasTitle && state.hasEditor && state.hasActionHost && state.updateEnabled && !state.loading) {
      return { ...surface, ...state }
    }
    await sleep(500)
  }
  const current = await inspectPageSurface(page)
  if (current.pathname !== '/publish/update' || current.queryId !== noteId) {
    throw codedError('NOTE_NOT_FOUND', 'The exact note edit page for noteId "' + noteId + '" did not open; verify the note still exists under the logged-in Xiaohongshu account before retrying edit-note.')
  }
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu note edit surface did not become ready; inspect the creator-center UI and repair edit-note@1 before retrying.')
}

const waitForTopicSelection = async (page, tag) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const position = await page.evaluate((expected) => {
      const root = document.getElementById('creator-editor-topic-container')
      if (!root) return null
      const target = Array.from(root.querySelectorAll('.item')).find((item) => {
        return Array.from(item.querySelectorAll('span')).some((span) => (span.textContent || '').trim() === '#' + expected)
      })
      if (!target) return null
      target.scrollIntoView({ block: 'nearest' })
      const rect = target.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }, tag)
    if (position) return position
    await sleep(250)
  }
  return null
}

const insertTags = async (page, tags) => {
  for (const tag of tags) {
    await humanClick(page, '#topicBtn')
    await page.keyboard.type(tag, { delay: randomInteger(55, 115) })
    await humanPause(180, 360)
    const position = await waitForTopicSelection(page, tag)
    if (!position) {
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" was not selectable in Xiaohongshu topic suggestions; use an existing exact topic or remove it before retrying edit-note.')
    }
    await humanClickPoint(page, position)
    try {
      await page.waitForFunction((expected) => {
        return Array.from(document.querySelectorAll('.tiptap-container .ProseMirror .tiptap-topic')).some((el) => {
          try {
            return JSON.parse(el.getAttribute('data-topic') || '{}')?.name === expected
          } catch {
            return String(el.textContent || '').replace(/\s+/g, ' ').trim().replace(/^#/, '') === expected
          }
        })
      }, tag, { timeout: 5000 })
    } catch {
      throw codedError('INVALID_TAGS', 'Topic "' + tag + '" did not resolve to an exact editor topic after selection; remove or correct it and retry edit-note only after fresh owner approval.')
    }
  }
}

const moveEditorCaretToEnd = async (page) => {
  await page.focus('.tiptap-container .ProseMirror')
  await humanPause(120, 260)
  const selectAll = await page.evaluate(() => /Mac|iPhone|iPad/i.test(navigator.platform) ? 'Meta+A' : 'Control+A')
  await page.keyboard.press(selectAll)
  await humanPause(90, 190)
  await page.keyboard.press('ArrowRight')
  await humanPause(160, 320)
}

const readEditorState = (page) => page.evaluate(() => {
  const normalize = (value) => String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\u200b/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim()
  const titleInput = document.querySelector('input[placeholder="填写标题会有更多赞哦"]')
  const editor = document.querySelector('.tiptap-container .ProseMirror')
  const observedContent = Array.from(editor?.children || []).map((block) => {
    const clone = block.cloneNode(true)
    for (const topic of Array.from(clone.querySelectorAll('.tiptap-topic'))) {
      const previous = topic.previousSibling
      if (previous?.nodeType === Node.TEXT_NODE && previous.textContent.endsWith('\u00a0')) {
        previous.textContent = previous.textContent.slice(0, -1)
        if (!previous.textContent) previous.remove()
      }
      const next = topic.nextSibling
      if (next?.nodeType === Node.TEXT_NODE && next.textContent.startsWith('\u00a0')) {
        next.textContent = next.textContent.slice(1)
        if (!next.textContent) next.remove()
      }
      topic.remove()
    }
    return String(clone.textContent || '')
  }).join('\n')
  const topicElements = Array.from(editor?.querySelectorAll('.tiptap-topic') || [])
  const topics = topicElements.map((el) => {
    try {
      return JSON.parse(el.getAttribute('data-topic') || '{}')?.name || null
    } catch {
      return null
    }
  }).filter(Boolean)
  const lastTopic = topicElements[topicElements.length - 1]
  let tagsAtEnd = true
  if (lastTopic && editor) {
    const trailingRange = document.createRange()
    trailingRange.setStartAfter(lastTopic)
    trailingRange.setEnd(editor, editor.childNodes.length)
    tagsAtEnd = normalize(trailingRange.cloneContents().textContent).replace(/\s/g, '') === ''
  }
  return {
    title: String(titleInput?.value || ''),
    content: normalize(observedContent),
    tags: topics,
    tagsAtEnd,
    editorHtml: String(editor?.innerHTML || ''),
  }
})

const verifyEditForm = async (page, normalized) => {
  const state = await readEditorState(page)
  const expectedContent = normalizeEditableText(normalized.content)
  const observedContent = normalizeEditableText(state.content)
  const tagsMatch = state.tags.length === normalized.tags.length
    && normalized.tags.every((tag) => state.tags.includes(tag))
  return {
    title: normalizeEditableText(state.title) === normalizeEditableText(normalized.title),
    content: observedContent === expectedContent,
    tags: tagsMatch,
    tagsAtEnd: state.tagsAtEnd,
    observedTitle: state.title,
    expectedContentLength: expectedContent.length,
    observedContentLength: observedContent.length,
    expectedDifferenceContext: observedContent === expectedContent
      ? null
      : expectedContent.slice(0, 160),
    observedDifferenceContext: observedContent === expectedContent
      ? null
      : observedContent.slice(0, 160),
    observedTags: state.tags,
    observedHtml: state.editorHtml.slice(0, 1600),
  }
}

const dispatchUpdate = async (page) => page.evaluate(() => {
  const host = document.querySelector('xhs-publish-btn')
  if (!host) return { dispatched: false, reason: 'missing_action_host' }
  const disabled = (name) => !!host.hasAttribute(name) && host.getAttribute(name) !== 'false'
  if (host.getAttribute('is-publish') === 'false') return { dispatched: false, reason: 'update_unavailable' }
  if (disabled('submit-disabled') || disabled('submit-loading')) return { dispatched: false, reason: 'update_disabled' }
  host.dispatchEvent(new CustomEvent('publish', { bubbles: true, composed: true }))
  return { dispatched: true }
})

const clickUpdateConfirmation = async (page) => {
  const confirmation = await page.evaluate(() => {
  const visible = (el) => {
    const rect = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
  }
  const modal = Array.from(document.querySelectorAll('.d-modal, [role="dialog"], .creator-modal-style'))
    .find((el) => visible(el) && /修改|发布|更新/.test(el.innerText || ''))
  if (!modal) return { clicked: false, reason: 'no_modal' }
  const button = Array.from(modal.querySelectorAll('button, [role="button"]')).find((el) => {
    return visible(el) && /^(确认|确定|确认修改|确定修改|继续发布|确认发布)$/.test(String(el.innerText || '').trim())
  })
  if (!button) return { clicked: false, reason: 'no_confirm_button' }
    const rect = button.getBoundingClientRect()
    return {
      clicked: true,
      text: String(button.innerText || '').trim(),
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    }
  })
  if (!confirmation.clicked) return confirmation
  await humanPause(300, 650)
  await humanClickPoint(page, confirmation)
  return { clicked: true, text: confirmation.text }
}

const waitForUpdateSignal = async (page) => {
  let confirmationHandled = false
  let lastFailure = null
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const state = await page.evaluate(() => {
      const text = String(document.body?.innerText || '')
      const visible = (el) => {
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
      }
      const modal = Array.from(document.querySelectorAll('.d-modal, [role="dialog"], .creator-modal-style'))
        .find((el) => visible(el) && /修改|发布|更新/.test(el.innerText || ''))
      return {
        pathname: location.pathname,
        successText: (text.match(/更新成功|修改成功|编辑成功|笔记已更新|发布成功|笔记已发布|发布完成/) || [])[0] || null,
        failureText: (text.match(/更新失败|修改失败|编辑失败|发布失败|标题不能为空|正文.*为空|内容.*违规|敏感词|修改次数|暂不支持修改|超过.*修改/) || [])[0] || null,
        confirmationVisible: !!modal,
        confirmationText: modal ? String(modal.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300) : null,
      }
    })
    if (state.successText || state.pathname.includes('/note-manager')) return state
    if (state.failureText && !state.confirmationVisible) lastFailure = state.failureText
    if (state.confirmationVisible && !confirmationHandled && attempt >= 2) {
      confirmationHandled = true
      await clickUpdateConfirmation(page)
      await sleep(500)
      continue
    }
    if (state.failureText && !state.confirmationVisible) {
      throw codedError('NOTE_UPDATE_FAILED', 'Xiaohongshu rejected the note update: ' + state.failureText + '; correct the content and retry edit-note only after fresh owner approval.')
    }
    await sleep(500)
  }
  const suffix = lastFailure ? ' Last visible error: ' + lastFailure + '.' : ''
  throw codedError('NOTE_UPDATE_FAILED', 'No verified Xiaohongshu update state appeared within the wait window; inspect the note before retrying edit-note.' + suffix)
}

const xhsvWorkflowRun = async function run({ page, params, log }) {
  const normalized = normalizeEditNoteParams(params)
  const url = updateNoteUrl(normalized.noteId)

  await humanGoto(page, url)
  await assertCreatorAccess(page, 'initial preflight')
  const ready = await waitForEditReady(page, normalized.noteId)
  const current = await readEditorState(page)
  const previous = {
    title: current.title,
    contentChars: current.content.length,
    tags: current.tags,
    tagsAtEnd: current.tagsAtEnd,
    mediaCount: ready.mediaCount,
  }

  if (normalized.dryRun) {
    log('dry run verified exact note edit surface id=' + normalized.noteId)
    return {
      status: 'dry_run',
      source: 'xiaohongshu-edit-note',
      dryRun: true,
      ready: true,
      actionRequired: 'none',
      target: {
        site: 'xiaohongshu',
        surface: 'creator_center_image_note_edit',
        noteId: normalized.noteId,
        url,
        publicSideEffect: true,
      },
      current: previous,
      form: {
        title: { maxChars: MAX_TITLE_CHARS, length: normalized.title.length },
        content: { maxChars: MAX_CONTENT_CHARS, length: normalized.content.length },
        tags: { provided: normalized.tags.length, max: MAX_TAGS, values: normalized.tags },
        mediaPreserved: previous.mediaCount,
      },
      wouldExecute: {
        action: 'update_existing_public_note',
        noteId: normalized.noteId,
        fields: ['title', 'content', 'tags'],
        publicSideEffect: true,
        preservesMedia: true,
      },
      hint: 'Review the exact noteId, current note, replacement title/content/tags, and public update effect; rerun with dryRun:false and --confirm-write only after explicit owner approval.',
    }
  }

  await humanFill(page, 'input[placeholder="填写标题会有更多赞哦"]', normalized.title)
  await humanFill(page, '.tiptap-container .ProseMirror', normalized.content)
  const remainingTopics = await page.evaluate(() => document.querySelectorAll('.tiptap-container .ProseMirror .tiptap-topic').length)
  if (remainingTopics > 0) {
    throw codedError('PAGE_CHANGED', 'The existing note topics were not cleared before replacement; repair edit-note@1 before retrying.')
  }
  await moveEditorCaretToEnd(page)
  if (normalized.tags.length > 0) await insertTags(page, normalized.tags)

  const verifiedForm = await verifyEditForm(page, normalized)
  if (!verifiedForm.title || !verifiedForm.content || !verifiedForm.tags || !verifiedForm.tagsAtEnd) {
    throw codedError(
      'PAGE_CHANGED',
      'The creator-center edit page did not verify the exact replacement title, content, and topics before updating; repair edit-note@1 before retrying.',
      { verification: verifiedForm },
    )
  }

  await humanPause(650, 1200)
  const dispatched = await dispatchUpdate(page)
  await humanPause(280, 600)
  if (!dispatched.dispatched) {
    throw codedError('NOTE_UPDATE_FAILED', 'The creator-center update control was not available (' + dispatched.reason + '); inspect the note before requesting fresh approval to retry edit-note.')
  }

  const signal = await waitForUpdateSignal(page)
  await humanGoto(page, url)
  await assertCreatorAccess(page, 'post-update verification')
  const verified = await waitForEditReady(page, normalized.noteId)
  const persistedForm = await verifyEditForm(page, normalized)
  if (!persistedForm.title || !persistedForm.content || !persistedForm.tags || !persistedForm.tagsAtEnd) {
    throw codedError(
      'NOTE_UPDATE_VERIFY_FAILED',
      'Xiaohongshu accepted the update action, but reopening the exact note did not verify the replacement title, content, and topics; inspect the note before retrying edit-note.',
      { verification: persistedForm, signal },
    )
  }
  if (previous.mediaCount !== null && verified.mediaCount !== previous.mediaCount) {
    throw codedError(
      'NOTE_UPDATE_VERIFY_FAILED',
      'The note media count changed during a text-only edit; inspect the note before retrying edit-note.',
      { before: previous.mediaCount, after: verified.mediaCount },
    )
  }

  log('updated and reopened note id=' + normalized.noteId)
  return {
    status: 'updated',
    source: 'xiaohongshu-edit-note',
    dryRun: false,
    verified: true,
    update: {
      noteId: normalized.noteId,
      editUrl: url,
      status: 'updated',
      publicSideEffect: true,
    },
    previous,
    replacement: {
      title: normalized.title,
      contentChars: normalized.content.length,
      tags: normalized.tags,
      mediaPreserved: verified.mediaCount,
    },
    verification: {
      method: 'reopen_update_page_after_success_signal',
      successSignal: signal.successText || 'navigated_to_note_manager',
      titleMatched: true,
      contentMatched: true,
      tagsMatched: true,
      tagsAtEnd: true,
      mediaCountPreserved: previous.mediaCount === verified.mediaCount,
    },
  }
}

// BEGIN XHS VERIFICATION GUARD ENTRY - generated by scripts/sync-verification-guard.mjs
export const pageMode = 'existing'
export default async function run(context) {
  return xhsvRunGuardedWorkflow(context, xhsvWorkflowRun, "edit-note", {
    contextState: xhsvCreateVerificationContext(),
  })
}
// END XHS VERIFICATION GUARD ENTRY
