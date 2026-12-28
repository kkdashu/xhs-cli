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

const xhsvWorkflowRun = async function run({ page, params, log }) {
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

// BEGIN XHS VERIFICATION GUARD ENTRY - generated by scripts/sync-verification-guard.mjs
export const pageMode = 'existing'
export default async function run(context) {
  return xhsvRunGuardedWorkflow(context, xhsvWorkflowRun, "get-account-profile", {
    contextState: xhsvCreateVerificationContext(),
  })
}
// END XHS VERIFICATION GUARD ENTRY
