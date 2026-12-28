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

const DRAFT_STORAGE_ORIGIN_URL = 'http://creator.xiaohongshu.com/favicon.ico'
const MAX_DRAFT_LIMIT = 1000
const MAX_DRAFT_OFFSET = 100000
const DRAFT_KINDS = Object.freeze(['all', 'video', 'image', 'article', 'audio'])
const DRAFT_LOCATIONS = Object.freeze([
  Object.freeze({ kind: 'video', variant: 'standard', database: 'draft-database-v1', objectStore: 'video-draft', ownerIndex: 'uid' }),
  Object.freeze({ kind: 'image', variant: 'standard', database: 'draft-database-v1', objectStore: 'image-draft', ownerIndex: 'uid' }),
  Object.freeze({ kind: 'article', variant: 'standard', database: 'draft-database-v1', objectStore: 'article-draft', ownerIndex: 'uid' }),
  Object.freeze({ kind: 'audio', variant: 'standard', database: 'draft-database-v1', objectStore: 'audio-draft', ownerIndex: 'uid' }),
  Object.freeze({ kind: 'article', variant: 'rich', database: 'new-article-drafts', objectStore: 'documents', ownerIndex: 'accountId' }),
])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const randomInteger = (minimum, maximum) => minimum + Math.floor(Math.random() * (maximum - minimum + 1))
const humanPause = (minimum = 450, maximum = 900) => sleep(randomInteger(minimum, maximum))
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

export function normalizeListDraftParams(params) {
  if (params !== undefined && !isPlainObject(params)) {
    throw codedError('INVALID_PARAMS', 'Params must be an object with optional kind, limit, and offset for list-note-drafts.')
  }
  const input = params || {}
  const unknown = Object.keys(input).filter((key) => !['kind', 'limit', 'offset'].includes(key))
  if (unknown.length > 0) {
    throw codedError('INVALID_PARAMS', 'Unknown list-note-drafts params: ' + unknown.join(', ') + '; only kind, limit, and offset are accepted.')
  }

  const kind = input.kind === undefined ? 'all' : input.kind
  if (typeof kind !== 'string' || !DRAFT_KINDS.includes(kind)) {
    throw codedError('INVALID_PARAMS', 'kind must be one of all, video, image, article, or audio; omit it to list every draft kind.')
  }

  let draftsLimit = MAX_DRAFT_LIMIT
  if (input.limit !== undefined) {
    if (!isPlainObject(input.limit)) {
      throw codedError('INVALID_PARAMS', 'limit must be an object with an optional drafts integer; omit it to return every draft.')
    }
    const unknownLimit = Object.keys(input.limit).filter((key) => key !== 'drafts')
    if (unknownLimit.length > 0) {
      throw codedError('INVALID_PARAMS', 'Unknown list-note-drafts limit fields: ' + unknownLimit.join(', ') + '; only limit.drafts is accepted.')
    }
    if (input.limit.drafts !== undefined) {
      if (typeof input.limit.drafts !== 'number' || !Number.isFinite(input.limit.drafts) || input.limit.drafts < 1) {
        throw codedError('INVALID_PARAMS', 'limit.drafts must be a positive finite number.')
      }
      draftsLimit = Math.min(Math.floor(input.limit.drafts), MAX_DRAFT_LIMIT)
    }
  }

  let offset = 0
  if (input.offset !== undefined) {
    if (typeof input.offset !== 'number' || !Number.isFinite(input.offset) || input.offset < 0) {
      throw codedError('INVALID_PARAMS', 'offset must be a non-negative finite number.')
    }
    offset = Math.min(Math.floor(input.offset), MAX_DRAFT_OFFSET)
  }

  return { kind, limit: { drafts: draftsLimit }, offset }
}

async function openDraftStorageOrigin(page) {
  try {
    // A static same-origin resource exposes localStorage and IndexedDB without booting the draft editor or triggering autosave.
    await humanGoto(page, DRAFT_STORAGE_ORIGIN_URL)
  } catch (error) {
    throw codedError(
      'CREATOR_NAVIGATION_FAILED',
      'Could not open the Xiaohongshu creator storage origin; check Playwright CLI Chrome connectivity and retry list-note-drafts.',
    )
  }
  const origin = await page.evaluate(() => location.origin)
  if (origin !== 'https://creator.xiaohongshu.com') {
    throw codedError('CREATOR_NAVIGATION_FAILED', 'The Xiaohongshu creator storage origin redirected to ' + origin + '; check the browser session and retry list-note-drafts.')
  }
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
    await humanPause(300, 550)
  }
  throw codedError('AUTH_REQUIRED', 'No current Xiaohongshu account was found in the creator center; run authorize-session, scan its QR image, and retry list-note-drafts.')
}

async function readDraftInventory(page, accountId) {
  const result = await page.evaluate(async ({ accountId: currentAccountId, locations }) => {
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
    const cloneValue = (value, depth = 0, seen = new WeakSet()) => {
      if (value === null) return null
      if (typeof value === 'string' || typeof value === 'boolean') return value
      if (typeof value === 'number') return Number.isFinite(value) ? value : null
      if (typeof value === 'bigint') return String(value)
      if (typeof value !== 'object') return undefined
      if (typeof Blob !== 'undefined' && value instanceof Blob) {
        return {
          name: typeof value.name === 'string' ? value.name : null,
          type: typeof value.type === 'string' ? value.type : null,
          size: typeof value.size === 'number' ? value.size : null,
          ...(typeof value.lastModified === 'number' ? { lastModified: value.lastModified } : {}),
        }
      }
      if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : null
      if (depth >= 8) return null
      if (seen.has(value)) return null
      seen.add(value)
      try {
        if (Array.isArray(value)) {
          return value.map((item) => cloneValue(item, depth + 1, seen)).filter((item) => item !== undefined)
        }
        const output = {}
        for (const [key, item] of Object.entries(value)) {
          const cloned = cloneValue(item, depth + 1, seen)
          if (cloned !== undefined) output[key] = cloned
        }
        return output
      } finally {
        seen.delete(value)
      }
    }
    const hasMeaningfulValue = (value, depth = 0) => {
      if (typeof value === 'string') return value.trim().length > 0
      if (typeof value === 'number') return Number.isFinite(value) && value > 0
      if (typeof value === 'boolean') return value
      if (Array.isArray(value)) return value.some((item) => hasMeaningfulValue(item, depth + 1))
      if (isObject(value) && depth < 6) return Object.values(value).some((item) => hasMeaningfulValue(item, depth + 1))
      return false
    }
    const normalizeHtmlText = (raw) => {
      const source = text(raw)
      if (!source.trim()) return ''
      const parsed = new DOMParser().parseFromString(source, 'text/html')
      let output = ''
      const walk = (node) => {
        if (!node) return
        if (node.nodeType === 3) {
          output += node.nodeValue || ''
          return
        }
        if (node.nodeType !== 1) return
        const tag = node.tagName
        if (tag === 'BR') {
          output += '\n'
          return
        }
        if (tag === 'IMG') {
          const alt = text(node.getAttribute('alt')).trim()
          output += alt ? '[' + alt + ']' : '[图片]'
          return
        }
        for (const child of node.childNodes) walk(child)
        if (/^(P|DIV|LI|BLOCKQUOTE|H[1-6])$/.test(tag) && output && !output.endsWith('\n')) output += '\n'
      }
      walk(parsed.body)
      return output
        .replace(/\r\n?/g, '\n')
        .replace(/\u00a0/g, ' ')
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replace(/^\n+|\n+$/g, '')
        .replace(/\n{3,}/g, '\n\n')
    }
    const normalizeMediaImages = (items) => {
      if (!Array.isArray(items)) return []
      return items.map((item, index) => {
        const cloned = cloneValue(item)
        return {
          index,
          ...(isObject(cloned) ? cloned : { value: cloned ?? null }),
        }
      })
    }
    const normalizeTags = (items) => {
      if (!Array.isArray(items)) return { tags: [], tagDetails: [] }
      const seen = new Set()
      const tagDetails = []
      for (const item of items) {
        const detail = typeof item === 'string'
          ? { name: item.trim() }
          : isObject(item)
            ? {
                name: text(item.name).trim(),
                ...(typeof item.id === 'string' && item.id.trim() ? { id: item.id.trim() } : {}),
                ...(typeof item.type === 'string' && item.type.trim() ? { type: item.type.trim() } : {}),
                ...(typeof item.link === 'string' && item.link.trim() ? { link: item.link.trim() } : {}),
              }
            : { name: '' }
        if (!detail.name || seen.has(detail.name)) continue
        seen.add(detail.name)
        tagDetails.push(detail)
      }
      return { tags: tagDetails.map((detail) => detail.name), tagDetails }
    }
    const normalizeDraft = (record, location) => {
      const parsedContent = parseJson(record?.content)
      const root = isObject(parsedContent) ? parsedContent : {}
      const draftStore = isObject(root.draftStore) ? root.draftStore : {}
      const articleStore = isObject(root.articleStore) ? root.articleStore : {}
      const shortDraftStore = isObject(root.shortDraftStore) ? root.shortDraftStore : {}
      const publishStore = isObject(root.publishStore) ? root.publishStore : {}
      const publishing = isObject(root.publishing) ? root.publishing : {}
      const publishingContent = isObject(publishing.content) ? publishing.content : {}
      const documentPart = isObject(articleStore.document)
        ? articleStore.document
        : isObject(root.document)
          ? root.document
          : {}
      const assets = isObject(articleStore.assets) ? articleStore.assets : isObject(root.assets) ? root.assets : {}
      const chapters = Array.isArray(documentPart.chapters) ? documentPart.chapters : []
      const richArticle = location.variant === 'rich'

      const chapterHtml = richArticle
        ? chapters.map((chapter) => firstText(chapter?.html)).filter(Boolean).join('\n')
        : ''
      const articleContent = firstText(articleStore.articleContent, root.articleContent, publishingContent.desc)
      const shortText = Array.isArray(shortDraftStore.textCardList)
        ? shortDraftStore.textCardList.map((card) => firstText(card?.originText, card?.text)).filter(Boolean).join('\n\n')
        : ''
      const content = richArticle
        ? firstText(chapters.map((chapter) => normalizeHtmlText(chapter?.html)).filter(Boolean).join('\n\n'), articleContent)
        : firstText(draftStore.desc, articleContent, shortText, root.desc)
      const contentHtml = richArticle
        ? chapterHtml
        : firstText(draftStore.descInnerHTML, /<[a-z][\s\S]*>/i.test(articleContent) ? articleContent : '')
      const title = firstText(
        draftStore.title,
        articleStore.articleTitle,
        root.title,
        record?.title,
        publishingContent.title,
        root.form?.publishingTitle,
        documentPart.chapters?.[0]?.title,
        shortDraftStore.textCardList?.[0]?.text,
      )
      const summary = firstText(draftStore.summary, articleStore.summary, root.summary, publishingContent.summary)
      const tagInput = Array.isArray(draftStore.hashTag)
        ? draftStore.hashTag
        : Array.isArray(root.hashTag)
          ? root.hashTag
          : Array.isArray(publishingContent.hashTag)
            ? publishingContent.hashTag
            : []
      const { tags, tagDetails } = normalizeTags(tagInput)

      const imageInput = Array.isArray(draftStore.imgList)
        ? draftStore.imgList
        : Array.isArray(publishingContent.imgList)
          ? publishingContent.imgList
          : Array.isArray(root.imgList)
            ? root.imgList
            : []
      const images = normalizeMediaImages(imageInput)
      const uploadedImages = images.filter((item) => typeof item.fileId === 'string' && item.fileId.trim()).length
      const video = hasMeaningfulValue(draftStore.video) ? cloneValue(draftStore.video) : null
      let cover = hasMeaningfulValue(draftStore.cover)
        ? cloneValue(draftStore.cover)
        : hasMeaningfulValue(root.thumbnail?.cover)
          ? cloneValue(root.thumbnail.cover)
          : null
      if (!cover && typeof documentPart.coverCandidateUrl === 'string' && documentPart.coverCandidateUrl.trim()) {
        cover = { type: 'url', url: documentPart.coverCandidateUrl.trim() }
      }
      if (!cover && typeof documentPart.coverAssetId === 'string' && isObject(assets[documentPart.coverAssetId])) {
        cover = cloneValue(assets[documentPart.coverAssetId])
      }
      const audio = hasMeaningfulValue({
        fileId: draftStore.audioFileId,
        id: draftStore.audioId,
        fileName: draftStore.audioFileName,
        fileSize: draftStore.audioFileSize,
        duration: draftStore.audioDuration,
        meta: draftStore.audioMeta,
      })
        ? {
            fileId: text(draftStore.audioFileId) || null,
            id: text(draftStore.audioId) || null,
            fileName: text(draftStore.audioFileName) || null,
            fileSize: finiteNumber(draftStore.audioFileSize),
            duration: finiteNumber(draftStore.audioDuration),
            meta: cloneValue(draftStore.audioMeta ?? null),
            needTranscode: typeof draftStore.needAudioTranscode === 'boolean' ? draftStore.needAudioTranscode : null,
          }
        : null

      const timeStamp = finiteNumber(
        record?.timeStamp,
        record?.updatedAt,
        root.updatedAt,
        root.document?.updatedAt,
      )
      let savedAt = null
      if (timeStamp !== null) {
        try { savedAt = new Date(timeStamp).toISOString() } catch {}
      }
      const accountId = firstText(record?.uid, record?.accountId, root.uid, root.accountId)

      return {
        draftId: text(record?.draftId).trim(),
        kind: location.kind,
        variant: location.variant,
        location: {
          scope: 'browser_local',
          database: location.database,
          objectStore: location.objectStore,
        },
        accountId,
        timeStamp,
        savedAt,
        title,
        content,
        contentLength: content.length,
        contentHtml: contentHtml || null,
        summary,
        tags,
        tagDetails,
        media: {
          imageCount: images.length,
          uploadedImageCount: uploadedImages,
          images,
          video,
          cover,
          audio,
        },
        state: {
          publishType: finiteNumber(publishStore.publishType),
          uploadState: finiteNumber(publishStore.uploadState),
          step: finiteNumber(publishStore.step),
          status: finiteNumber(publishStore.status),
        },
        version: finiteNumber(record?.draftVersion, root.draftVersion, root.version),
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
      const drafts = []
      const opened = new Map()
      try {
        for (const location of locations) {
          if (!databaseNames.has(location.database)) continue
          let database = opened.get(location.database)
          if (!database) {
            database = await openDatabase(location.database)
            opened.set(location.database, database)
          }
          if (!database.objectStoreNames.contains(location.objectStore)) continue
          const transaction = database.transaction(location.objectStore, 'readonly')
          const store = transaction.objectStore(location.objectStore)
          let records
          if (store.indexNames.contains(location.ownerIndex)) {
            records = await requestResult(store.index(location.ownerIndex).getAll(currentAccountId))
          } else {
            records = await requestResult(store.getAll())
            records = records.filter((record) => firstText(record?.uid, record?.accountId) === currentAccountId)
          }
          for (const record of records) {
            const draftId = text(record?.draftId).trim()
            if (!draftId) continue
            drafts.push(normalizeDraft(record, location))
          }
        }
      } finally {
        for (const database of opened.values()) database.close()
      }
      drafts.sort((left, right) => {
        const timeDifference = (right.timeStamp ?? -1) - (left.timeStamp ?? -1)
        return timeDifference || left.draftId.localeCompare(right.draftId)
      })
      return { ok: true, drafts }
    } catch (error) {
      return {
        ok: false,
        reason: error?.name || 'indexeddb_read_failed',
        message: String(error?.message || error || 'IndexedDB read failed'),
      }
    }
  }, { accountId, locations: DRAFT_LOCATIONS })

  if (!result.ok) {
    const code = result.reason === 'indexeddb_unavailable' ? 'DRAFT_STORAGE_UNAVAILABLE' : 'DRAFT_READ_FAILED'
    throw codedError(code, 'Could not read Xiaohongshu browser-local drafts (' + result.reason + '): ' + result.message + '. Inspect Playwright CLI Chrome and retry list-note-drafts.')
  }
  return result.drafts
}

const xhsvWorkflowRun = async function run({ page, params, log }) {
  const normalized = normalizeListDraftParams(params)
  await openDraftStorageOrigin(page)
  const accountId = await waitForAccountId(page)
  const allDrafts = await readDraftInventory(page, accountId)

  const byKind = { video: 0, image: 0, article: 0, audio: 0 }
  for (const draft of allDrafts) byKind[draft.kind] = (byKind[draft.kind] || 0) + 1

  const filteredDrafts = normalized.kind === 'all'
    ? allDrafts
    : allDrafts.filter((draft) => draft.kind === normalized.kind)
  const limit = normalized.limit.drafts
  const returnedDrafts = filteredDrafts.slice(normalized.offset, normalized.offset + limit)
  const nextOffset = normalized.offset + returnedDrafts.length
  const hasMore = nextOffset < filteredDrafts.length

  log('listed ' + returnedDrafts.length + ' of ' + filteredDrafts.length + ' matching drafts')
  return {
    status: 'ok',
    source: 'xiaohongshu-list-note-drafts',
    scope: {
      site: 'xiaohongshu',
      accountId,
      storage: 'browser_local',
      databases: ['draft-database-v1', 'new-article-drafts'],
    },
    inventory: {
      total: allDrafts.length,
      byKind,
    },
    selection: {
      kind: normalized.kind,
      offset: normalized.offset,
      limit,
      total: filteredDrafts.length,
      returned: returnedDrafts.length,
      truncated: hasMore,
      hasMore,
      nextOffset: hasMore ? nextOffset : null,
    },
    drafts: returnedDrafts,
    limitations: [
      'Xiaohongshu creator drafts are browser-local IndexedDB records in the current Playwright CLI Chrome profile, not server-side storage.',
      'Media lists are returned in full and are never capped independently of the draft list limit.',
    ],
  }
}

// BEGIN XHS VERIFICATION GUARD ENTRY - generated by scripts/sync-verification-guard.mjs
export const pageMode = 'existing'
export default async function run(context) {
  return xhsvRunGuardedWorkflow(context, xhsvWorkflowRun, "list-note-drafts", {
    contextState: xhsvCreateVerificationContext(),
  })
}
// END XHS VERIFICATION GUARD ENTRY
