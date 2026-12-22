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

export default async function run({ page, params, log }) {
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
