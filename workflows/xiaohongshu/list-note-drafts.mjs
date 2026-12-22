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

export default async function run({ page, params, log }) {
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
