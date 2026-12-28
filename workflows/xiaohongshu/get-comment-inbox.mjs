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
const COMMENT_MANAGER_BASE = 'https://creator.xiaohongshu.com/new/comment-manager?source=official&noteId='
const DEFAULT_NOTE_LIMIT = 10
const MAX_NOTE_LIMIT = 30
const DEFAULT_COMMENT_LIMIT = 1000
const MAX_COMMENT_LIMIT = 1000
const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1))
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum))

const humanClick = async (page, target) => {
  await target.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined)
  await humanPause(300, 650)
  const box = await target.boundingBox().catch(() => null)
  if (box) {
    const x = box.x + box.width * (0.35 + Math.random() * 0.3)
    const y = box.y + box.height * (0.35 + Math.random() * 0.3)
    await page.mouse.move(x, y, { steps: randomInteger(6, 10) })
    await humanPause(120, 260)
  }
  await target.click({ delay: randomInteger(70, 140) })
  await humanPause(550, 950)
}

const humanWheelPage = async (page) => {
  const state = await page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('*')).flatMap((element) => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      const remaining = element.scrollHeight - element.clientHeight - element.scrollTop
      if (!/auto|scroll/.test(style.overflowY) || rect.width <= 0 || rect.height <= 0 || remaining <= 60) return []
      return [{ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, remaining }]
    }).sort((left, right) => right.remaining - left.remaining)
    if (candidates.length > 0) return candidates[0]
    return {
      x: Math.max(1, window.innerWidth / 2),
      y: Math.max(1, window.innerHeight / 2),
      remaining: Math.max(0, Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0) - window.innerHeight - window.scrollY),
    }
  })
  let remaining = state.remaining
  if (remaining <= 40) return
  await page.mouse.move(state.x, state.y, { steps: randomInteger(5, 9) })
  await humanPause(140, 280)
  for (let step = 0; step < 4 && remaining > 20; step += 1) {
    const distance = Math.min(remaining, randomInteger(320, 560))
    await page.mouse.wheel(0, distance)
    remaining -= distance
    await humanPause(220, 480)
  }
}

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

export function normalizeCommentInboxParams(params) {
  if (params !== undefined && !isPlainObject(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with optional limit for get-comment-inbox.')
  }
  const input = params || {}
  const unknown = Object.keys(input).filter((key) => key !== 'limit')
  if (unknown.length > 0) {
    throw codedError('INVALID_PARAMS', 'Unknown get-comment-inbox params: ' + unknown.join(', ') + '; only limit is accepted.')
  }

  let notesLimit = DEFAULT_NOTE_LIMIT
  let commentLimit = DEFAULT_COMMENT_LIMIT
  if (input.limit !== undefined) {
    if (!isPlainObject(input.limit)) {
      throw codedError('INVALID_PARAMS', 'limit must be an object with optional notes and comments integers.')
    }
    const unknownLimit = Object.keys(input.limit).filter((key) => !['notes', 'comments'].includes(key))
    if (unknownLimit.length > 0) {
      throw codedError('INVALID_PARAMS', 'Unknown get-comment-inbox limit fields: ' + unknownLimit.join(', ') + '; only limit.notes and limit.comments are accepted.')
    }
    if (input.limit.notes !== undefined) {
      if (typeof input.limit.notes !== 'number' || !Number.isFinite(input.limit.notes) || input.limit.notes < 1) {
        throw codedError('INVALID_PARAMS', 'limit.notes must be a positive finite number.')
      }
      notesLimit = Math.min(Math.floor(input.limit.notes), MAX_NOTE_LIMIT)
    }
    if (input.limit.comments !== undefined) {
      if (typeof input.limit.comments !== 'number' || !Number.isFinite(input.limit.comments) || input.limit.comments < 1) {
        throw codedError('INVALID_PARAMS', 'limit.comments must be a positive finite number.')
      }
      commentLimit = Math.min(Math.floor(input.limit.comments), MAX_COMMENT_LIMIT)
    }
  }
  return { limit: { notes: notesLimit, comments: commentLimit } }
}

export function parseCommentMetricNumber(value) {
  const raw = cleanText(value)
  if (!raw || raw === '-') return null
  const normalized = raw.replaceAll(',', '')
  const match = normalized.match(/^(-?\d+(?:\.\d+)?)\s*([万Ww亿kK])?$/)
  if (!match) return null
  const multiplier = match[2] === '万' || match[2] === 'W' || match[2] === 'w'
    ? 10000
    : match[2] === '亿'
      ? 100000000
      : match[2] === 'k' || match[2] === 'K'
        ? 1000
        : 1
  const number = Number(match[1]) * multiplier
  return Number.isFinite(number) ? number : null
}

const inspectPageAccess = (page) => page.evaluate(() => {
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
  const text = String(document.body?.innerText || '')
  let verificationText = null
  for (const selector of ['[class*="captcha"]', '[id*="captcha"]', '.verify-bar', '.security-verify', '[class*="verify-modal"]']) {
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el)) continue
      const candidate = clean(el.innerText || el.getAttribute('aria-label') || '')
      if (candidate && /验证|captcha|滑块|拖动|人机/i.test(candidate)) {
        verificationText = candidate.slice(0, 240)
        break
      }
    }
    if (verificationText) break
  }
  if (!verificationText) verificationText = (text.match(/请完成安全验证|拖动滑块完成验证|人机验证/) || [])[0] || null
  return {
    url: location.href,
    title: clean(document.title) || null,
    verificationText,
    loginWall: /\/(?:website-login|login)(?:[/?#]|$)/.test(location.pathname + location.search)
      || /扫码登录|手机号登录|请登录后继续/.test(text),
    accessWall: /暂无访问权限|暂未开通数据权限|暂无权限|无权限|申请成为创作者|开通创作者/.test(text),
  }
})

const assertCreatorAccess = async (page, phase) => {
  const state = await inspectPageAccess(page)
  if (state.verificationText) {
    throw codedError('CAPTCHA_REQUIRED', 'Xiaohongshu verification is required during ' + phase + '; complete it in Playwright CLI Chrome, then retry get-comment-inbox.')
  }
  if (state.loginWall) {
    throw codedError('AUTH_REQUIRED', 'Run authorize-session and send only its QR image to the owner for scanning, or log in to the Xiaohongshu creator center in Playwright CLI Chrome, then retry get-comment-inbox during ' + phase + '.')
  }
  if (state.accessWall) {
    throw codedError('CREATOR_ACCESS_REQUIRED', 'This Xiaohongshu account cannot access the creator-center comments surface; verify creator access before retrying get-comment-inbox.')
  }
  return state
}

const waitForNoteManager = async (page) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await assertCreatorAccess(page, 'note manager discovery')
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
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu creator note manager did not expose the note list; inspect the page and repair get-comment-inbox@1 before retrying.')
}

const readCurrentAccountName = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  return clean(document.querySelector('.user-info .name-box')?.innerText
    || document.querySelector('.user-info .user-name')?.innerText
    || document.querySelector('.name-box')?.innerText) || null
})

const readNoteManager = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const text = clean(document.body?.innerText)
  const totalMatch = text.match(/(?:^|\s)全部\s*(\d+)\b/)
  const notes = Array.from(document.querySelectorAll('.note-card')).map((card) => {
    let noteId = null
    try {
      const impression = JSON.parse(card.getAttribute('data-impression') || '{}')
      noteId = impression?.noteTarget?.value?.noteId || impression?.noteId || null
    } catch {
      noteId = null
    }
    if (!noteId) {
      const href = card.querySelector('a[href*="/explore/"]')?.getAttribute('href') || ''
      const match = href.match(/\/explore\/([0-9A-Za-z_-]+)/)
      noteId = match ? match[1] : null
    }
    const stats = Array.from(card.querySelectorAll('.note-card__stat')).map((el) => clean(el.innerText))
    return {
      id: noteId,
      title: clean(card.querySelector('.note-card__title')?.innerText) || null,
      dateText: clean(card.querySelector('.note-card__time')?.innerText) || null,
      stats,
    }
  }).filter((note) => note.id)
  return {
    total: totalMatch ? Number(totalMatch[1]) : null,
    notes,
  }
})

const loadNoteCards = async (page, limit) => {
  let previousCount = -1
  let current = await readNoteManager(page)
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const targetCount = current.total === null ? limit : Math.min(current.total, limit)
    if (current.notes.length >= targetCount) break
    if (current.notes.length === previousCount) break
    previousCount = current.notes.length
    await humanWheelPage(page)
    await humanPause(700, 1150)
    current = await readNoteManager(page)
  }
  return current
}

const commentManagerUrl = (noteId) => COMMENT_MANAGER_BASE + encodeURIComponent(noteId)

const waitForCommentManager = async (page, noteId) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await assertCreatorAccess(page, 'comment manager for note ' + noteId)
    const state = await page.evaluate(() => {
      const text = String(document.body?.innerText || '')
      return {
        missingNoteId: /缺少笔记 ID/.test(text),
        hasNotePanel: !!document.querySelector('.comment-manager__note'),
        hasList: !!document.querySelector('.comment-manager__list'),
        hasEmpty: !!document.querySelector('.comment-manager__empty'),
        rowCount: document.querySelectorAll('article.comment-row').length,
      }
    })
    if (state.missingNoteId) {
      throw codedError('PAGE_CHANGED', 'The Xiaohongshu comment manager rejected noteId "' + noteId + '"; repair get-comment-inbox@1 before retrying.')
    }
    if (state.hasNotePanel && state.hasList && (state.rowCount > 0 || state.hasEmpty)) {
      await humanPause(600, 1050)
      return state
    }
    await humanPause(450, 750)
  }
  throw codedError('PAGE_CHANGED', 'The Xiaohongshu comment manager did not load for note "' + noteId + '"; repair get-comment-inbox@1 before retrying.')
}

const loadAndExpandComments = async (page) => {
  let previousCount = -1
  for (let attempt = 0; attempt < 30; attempt += 1) {
    let expanded = false
    for (let expansion = 0; expansion < 12; expansion += 1) {
      const button = page.getByRole('button', { name: /展开.*回复/ }).first()
      if (await button.count() === 0) break
      await humanClick(page, button)
      expanded = true
      await humanPause(450, 850)
    }
    await humanWheelPage(page)
    await humanPause(550, 950)
    const count = await page.locator('article.comment-row').count()
    if (!expanded && count === previousCount) break
    previousCount = count
  }
}

const readCommentThreads = (page) => page.evaluate(() => {
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
  const readMetric = (row) => {
    let likes = null
    let replyCount = null
    for (const el of row.querySelectorAll('.comment-row__metric')) {
      const label = clean(el.querySelector('svg[role="img"]')?.getAttribute('aria-label'))
      const raw = clean(el.innerText)
      const match = raw.match(/^(\d+(?:\.\d+)?)\s*([万Ww亿kK])?$/)
      if (!match) continue
      const multiplier = match[2] === '万' || match[2] === 'W' || match[2] === 'w'
        ? 10000
        : match[2] === '亿'
          ? 100000000
          : match[2] === 'k' || match[2] === 'K'
            ? 1000
            : 1
      const value = Number(match[1]) * multiplier
      if (label === '点赞') likes = Number.isFinite(value) ? value : null
      if (label === '回复') replyCount = Number.isFinite(value) ? value : null
    }
    return { likes, replyCount }
  }
  const parseRow = (row) => {
    const rawId = clean(row.getAttribute('data-comment-id'))
    if (!rawId) return null
    const platformCommentId = rawId.replace(/^comment-/, '')
    const attribution = Array.from(row.querySelectorAll('.comment-row__attribution span')).map((el) => clean(el.innerText)).filter(Boolean)
    const dateText = attribution.find((value) => /^\d{4}-\d{2}-\d{2}/.test(value)) || attribution[0] || null
    const location = attribution.find((value) => value !== dateText) || null
    const metric = readMetric(row)
    return {
      commentId: 'comment-' + platformCommentId,
      platformCommentId,
      author: { name: clean(row.querySelector('.comment-row__user')?.innerText) || null },
      content: clean(row.querySelector('.comment-content__value')?.innerText) || clean(row.querySelector('.comment-row__body')?.innerText) || null,
      dateText,
      location,
      likes: metric.likes,
      replyCount: metric.replyCount,
    }
  }

  const list = document.querySelector('.comment-manager__list')
  const rows = Array.from(list?.querySelectorAll('article.comment-row') || [])
  const threads = []
  let current = null
  for (const row of rows) {
    const parsed = parseRow(row)
    if (!parsed) continue
    const isReply = row.classList.contains('comment-manager__reply')
    if (isReply) {
      if (current) current.replies.push(parsed)
    } else {
      current = {
        ...parsed,
        level: 1,
        parentCommentId: null,
        repliedByOwner: false,
        unreplied: false,
        replies: [],
      }
      threads.push(current)
    }
  }
  const text = clean(document.body?.innerText)
  const selectedMatch = text.match(/精选评论\s*\((\d+)\)/)
  const pendingMatch = text.match(/待审核评论\s*\((\d+)\)/)
  return {
    threads,
    reportedSelectedCount: selectedMatch ? Number(selectedMatch[1]) : null,
    pendingCount: pendingMatch ? Number(pendingMatch[1]) : null,
    url: location.href,
    title: clean(document.title) || null,
  }
})

const toCommentNode = (raw, ownerName) => ({
  commentId: raw.commentId,
  platformCommentId: raw.platformCommentId,
  level: raw.level,
  parentCommentId: raw.parentCommentId,
  author: {
    name: raw.author.name,
    isOwner: ownerName !== null && raw.author.name === ownerName,
  },
  content: raw.content,
  dateText: raw.dateText,
  location: raw.location,
  likes: raw.likes,
  replyCount: raw.replyCount ?? null,
})

const xhsvWorkflowRun = async function run({ page, params, log }) {
  const normalized = normalizeCommentInboxParams(params)
  try {
    await humanGoto(page, NOTE_MANAGER_URL)
  } catch (error) {
    throw codedError('UNAVAILABLE', 'Could not load the Xiaohongshu creator note manager: ' + String(error?.message || error).slice(0, 240))
  }
  await waitForNoteManager(page)
  let ownerName = await readCurrentAccountName(page)
  const noteManager = await loadNoteCards(page, normalized.limit.notes)
  const selectedCards = noteManager.notes.slice(0, normalized.limit.notes)
  const notesTruncated = noteManager.total !== null && noteManager.total > selectedCards.length
  if (!ownerName) ownerName = await readCurrentAccountName(page)
  if (!ownerName) {
    throw codedError('PAGE_CHANGED', 'The creator header did not expose the current account name, so comment owner/reply status cannot be verified; repair get-comment-inbox@1 before retrying.')
  }

  const notes = []
  let totalCommentNodes = 0
  let totalTopLevel = 0
  let totalReplies = 0
  let totalUnreplied = 0
  let totalPending = 0
  let commentsTruncated = false
  let notesWithComments = 0

  for (const card of selectedCards) {
    const cardComments = parseCommentMetricNumber(card.stats[1])
    const noteRecord = {
      postId: card.id,
      title: card.title,
      searchKeyword: card.title,
      publishedAtText: card.dateText,
      url: 'https://www.xiaohongshu.com/explore/' + encodeURIComponent(card.id),
      metrics: {
        views: parseCommentMetricNumber(card.stats[0]),
        comments: cardComments,
        likes: parseCommentMetricNumber(card.stats[2]),
        collects: parseCommentMetricNumber(card.stats[3]),
        shares: parseCommentMetricNumber(card.stats[4]),
      },
      commentCounts: {
        reported: cardComments,
        returned: 0,
        topLevel: 0,
        replies: 0,
        pending: null,
        truncated: false,
      },
      comments: [],
    }

    if (cardComments === 0) {
      notes.push(noteRecord)
      continue
    }

    try {
      await humanGoto(page, commentManagerUrl(card.id))
    } catch (error) {
      throw codedError('UNAVAILABLE', 'Could not load comment manager for note "' + card.id + '": ' + String(error?.message || error).slice(0, 240))
    }
    await waitForCommentManager(page, card.id)
    if (!ownerName) ownerName = await readCurrentAccountName(page)
    await loadAndExpandComments(page)
    const raw = await readCommentThreads(page)
    const reported = raw.reportedSelectedCount ?? cardComments
    const pending = raw.pendingCount
    if (pending !== null) totalPending += pending

    const threads = raw.threads.map((thread) => ({
      ...toCommentNode(thread, ownerName),
      repliesReturned: thread.replies.length,
      repliesComplete: thread.replyCount === null ? true : thread.replies.length >= thread.replyCount,
      repliedByOwner: ownerName !== null && thread.replies.some((reply) => reply.author.name === ownerName),
      unreplied: ownerName !== null && thread.author.name !== ownerName && !thread.replies.some((reply) => reply.author.name === ownerName),
      replies: thread.replies.map((reply) => ({
        ...toCommentNode({ ...reply, level: 2, parentCommentId: thread.commentId }, ownerName),
      })),
    }))

    threads.sort((left, right) => String(right.dateText || '').localeCompare(String(left.dateText || '')))
    let noteReturned = 0
    let noteTopLevel = 0
    let noteReplies = 0
    let noteTruncated = false
    const boundedThreads = []
    for (const thread of threads) {
      const remaining = normalized.limit.comments - totalCommentNodes
      if (remaining <= 0) {
        noteTruncated = true
        commentsTruncated = true
        break
      }
      const repliesToKeep = thread.replies.slice(0, Math.max(0, remaining - 1))
      const boundedThread = {
        ...thread,
        repliesReturned: repliesToKeep.length,
        repliesComplete: thread.replyCount === null ? true : repliesToKeep.length >= thread.replyCount,
        replies: repliesToKeep,
      }
      boundedThreads.push(boundedThread)
      noteReturned += 1 + repliesToKeep.length
      noteTopLevel += 1
      noteReplies += repliesToKeep.length
      totalCommentNodes += 1 + repliesToKeep.length
      totalTopLevel += 1
      totalReplies += repliesToKeep.length
      if (boundedThread.unreplied) totalUnreplied += 1
      if (repliesToKeep.length < thread.replies.length) {
        noteTruncated = true
        commentsTruncated = true
      }
    }
    if (reported !== null && noteReturned < reported) noteTruncated = true
    if (boundedThreads.some((thread) => thread.repliesComplete === false)) noteTruncated = true
    if (noteTruncated) commentsTruncated = true
    noteRecord.comments = boundedThreads
    noteRecord.commentCounts = {
      reported,
      returned: noteReturned,
      topLevel: noteTopLevel,
      replies: noteReplies,
      pending,
      truncated: noteTruncated,
    }
    if (noteReturned > 0) notesWithComments += 1
    notes.push(noteRecord)
  }

  log('comments scanned notes=' + selectedCards.length + ' returned=' + totalCommentNodes + ' top_level=' + totalTopLevel + ' replies=' + totalReplies)

  return {
    status: 'ok',
    source: 'xiaohongshu-comment-inbox',
    selection: {
      notesLimit: normalized.limit.notes,
      commentLimit: normalized.limit.comments,
      notesScanned: selectedCards.length,
      notesWithComments,
      notesTruncated,
      commentsReturned: totalCommentNodes,
      commentsTruncated,
      topLevelComments: totalTopLevel,
      replies: totalReplies,
      unrepliedTopLevelComments: totalUnreplied,
      pendingCommentsNotExpanded: totalPending,
      order: {
        notes: 'creator_note_manager_order',
        topLevelComments: 'date_text_descending',
        replies: 'thread_order',
      },
    },
    notes,
    limitations: [
      'Reads only comments visible in the creator-center comment manager for the selected own notes.',
      'Commenter profile ids are not exposed on this creator surface; author names are returned.',
      'Nested replies are expanded before extraction; reply completeness is checked against the displayed reply metric when available.',
      'Pending comments are counted from the pending tab but are not included in the returned comment list.',
    ],
  }
}

// BEGIN XHS VERIFICATION GUARD ENTRY - generated by scripts/sync-verification-guard.mjs
export const pageMode = 'existing'
export default async function run(context) {
  return xhsvRunGuardedWorkflow(context, xhsvWorkflowRun, "get-comment-inbox", {
    contextState: xhsvCreateVerificationContext(),
  })
}
// END XHS VERIFICATION GUARD ENTRY
