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

export default async function run({ page, params, log }) {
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
