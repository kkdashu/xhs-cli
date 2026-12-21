import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { atomicWriteFile, serializeJson, syncDirectory, writeFileDurably } from './fs-atomic.js'
import { withFileLock } from './lock.js'
import { XhscliError, errorMessage } from './errors.js'
import {
  MAX_SOURCE_BYTES,
  assertIsoTimestamp,
  assertSafeSlug,
  isPlainObject,
  normalizeTags,
  parseVersion,
  sha256,
  toSourceBuffer,
} from './utils.js'

const execFileAsync = promisify(execFile)
const SCHEMA_VERSION = 1
const RISKS = new Set(['read', 'write'])
const SHA256_PATTERN = /^[a-f0-9]{64}$/

function errorCode(error) {
  return error && typeof error === 'object' && 'code' in error ? error.code : undefined
}

function manifestError(message, options = {}) {
  return new XhscliError('MANIFEST_INVALID', message, options)
}

function parseJsonDocument(text, label, filePath) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new XhscliError('STORE_CORRUPTION', `${label} is not valid JSON: ${filePath}: ${errorMessage(error)}`, {
      cause: error,
    })
  }
  if (!isPlainObject(parsed)) {
    throw new XhscliError('STORE_CORRUPTION', `${label} must be a JSON object: ${filePath}`)
  }
  return parsed
}

function normalizeDescription(value) {
  if (value === undefined) return ''
  if (typeof value !== 'string') {
    throw new XhscliError('INVALID_DESCRIPTION', 'description must be a string')
  }
  if (value.length > 16_384) {
    throw new XhscliError('INVALID_DESCRIPTION', 'description must be at most 16384 characters')
  }
  return value
}

function normalizeRisk(value) {
  const risk = value === undefined ? 'read' : value
  if (!RISKS.has(risk)) {
    throw new XhscliError('INVALID_RISK', 'risk must be either "read" or "write"')
  }
  return risk
}

function normalizeParamsSchema(value) {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean' && !isPlainObject(value)) {
    throw new XhscliError('INVALID_PARAMS_SCHEMA', 'params schema must be a JSON Schema object or boolean')
  }
  let serialized
  try {
    serialized = JSON.stringify(value)
  } catch (error) {
    throw new XhscliError('INVALID_PARAMS_SCHEMA', `params schema is not JSON-serializable: ${errorMessage(error)}`, {
      cause: error,
    })
  }
  if (serialized === undefined) {
    throw new XhscliError('INVALID_PARAMS_SCHEMA', 'params schema must be JSON-serializable')
  }
  return JSON.parse(serialized)
}

async function validateModuleSyntax(source) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'xhscli-source-'))
  const temporaryFile = join(temporaryDirectory, 'workflow.mjs')
  try {
    await writeFileDurably(temporaryFile, source)
    await execFileAsync(process.execPath, ['--check', temporaryFile], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024,
      timeout: 10_000,
    })
  } catch (error) {
    const diagnostic = typeof error?.stderr === 'string' && error.stderr.trim()
      ? error.stderr.trim().split('\n').slice(-8).join('\n')
      : errorMessage(error)
    throw new XhscliError('INVALID_SOURCE', `workflow source is not valid JavaScript: ${diagnostic}`, { cause: error })
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
}

function normalizeSource(input) {
  const source = toSourceBuffer(input.source)
  if (source.byteLength === 0) {
    throw new XhscliError('INVALID_SOURCE', 'workflow source must not be empty')
  }
  if (source.byteLength > MAX_SOURCE_BYTES) {
    throw new XhscliError('SOURCE_TOO_LARGE', `workflow source exceeds the ${MAX_SOURCE_BYTES} byte limit`)
  }
  return source
}

export class WorkflowManager {
  constructor(options = {}) {
    if (typeof options.storeRoot !== 'string' || !options.storeRoot.trim()) {
      throw new XhscliError('INVALID_STORE_ROOT', 'storeRoot must be a non-empty path')
    }
    this.storeRoot = resolve(options.storeRoot)
    this.site = assertSafeSlug(options.site ?? 'xiaohongshu', 'site')
    this.siteDirectory = join(this.storeRoot, 'sites', this.site)
    this.workflowsDirectory = join(this.siteDirectory, 'workflows')
    this.locksDirectory = join(this.siteDirectory, '.locks')
  }

  workflowDirectory(name) {
    return join(this.workflowsDirectory, assertSafeSlug(name, 'workflow name'))
  }

  metadataPath(name) {
    return join(this.workflowDirectory(name), 'metadata.json')
  }

  versionDirectory(name, version) {
    return join(this.workflowDirectory(name), 'versions', String(parseVersion(version)))
  }

  workflowPath(name, version) {
    return join(this.versionDirectory(name, version), 'workflow.mjs')
  }

  manifestPath(name, version) {
    return join(this.versionDirectory(name, version), 'manifest.json')
  }

  async readMetadata(name, options = {}) {
    const filePath = this.metadataPath(name)
    let text
    try {
      text = await readFile(filePath, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT' && options.optional === true) return null
      if (errorCode(error) === 'ENOENT') {
        throw new XhscliError('WORKFLOW_NOT_FOUND', `Workflow "${name}" was not found for site "${this.site}"`)
      }
      throw new XhscliError('STORE_CORRUPTION', `Could not read metadata for "${name}": ${errorMessage(error)}`, {
        cause: error,
      })
    }

    const metadata = parseJsonDocument(text, 'metadata.json', filePath)
    if (metadata.schemaVersion !== SCHEMA_VERSION) {
      throw new XhscliError('STORE_CORRUPTION', `Unsupported metadata schemaVersion for "${name}"`)
    }
    if (metadata.site !== this.site || metadata.name !== name) {
      throw new XhscliError('STORE_CORRUPTION', `Metadata identity does not match site "${this.site}" and workflow "${name}"`)
    }
    if (!Array.isArray(metadata.versions) || metadata.versions.length === 0) {
      throw new XhscliError('STORE_CORRUPTION', `Metadata for "${name}" must contain at least one version`)
    }

    let previous = 0
    for (const rawVersion of metadata.versions) {
      let version
      try {
        version = parseVersion(rawVersion)
      } catch (error) {
        throw new XhscliError('STORE_CORRUPTION', `Metadata for "${name}" contains an invalid version`, { cause: error })
      }
      if (version !== previous + 1) {
        throw new XhscliError('STORE_CORRUPTION', `Metadata versions for "${name}" must be contiguous from 1`)
      }
      previous = version
    }
    if (metadata.latestVersion !== previous) {
      throw new XhscliError('STORE_CORRUPTION', `Metadata latestVersion does not match versions for "${name}"`)
    }
    assertIsoTimestamp(metadata.createdAt, 'metadata.createdAt')
    assertIsoTimestamp(metadata.updatedAt, 'metadata.updatedAt')
    return metadata
  }

  async readManifest(name, version) {
    const filePath = this.manifestPath(name, version)
    let text
    try {
      text = await readFile(filePath, 'utf8')
    } catch (error) {
      throw new XhscliError('STORE_CORRUPTION', `Could not read manifest for "${name}" version ${version}: ${errorMessage(error)}`, {
        cause: error,
      })
    }

    const manifest = parseJsonDocument(text, 'manifest.json', filePath)
    if (manifest.schemaVersion !== SCHEMA_VERSION) throw manifestError(`Unsupported manifest schemaVersion for "${name}" v${version}`)
    if (manifest.site !== this.site || manifest.name !== name || manifest.version !== version) {
      throw manifestError(`Manifest identity does not match site "${this.site}", workflow "${name}", version ${version}`)
    }
    if (typeof manifest.description !== 'string') throw manifestError('Manifest description must be a string')
    if (!RISKS.has(manifest.risk)) throw manifestError('Manifest risk must be "read" or "write"')
    try {
      const normalizedTags = normalizeTags(manifest.tags)
      if (
        normalizedTags.length !== manifest.tags.length ||
        normalizedTags.some((tag, index) => tag !== manifest.tags[index])
      ) {
        throw new Error('tags must be trimmed, non-empty, and unique')
      }
    } catch (error) {
      throw manifestError(`Manifest tags are invalid: ${error.message}`, { cause: error })
    }
    if (Object.hasOwn(manifest, 'paramsSchema')) {
      try {
        normalizeParamsSchema(manifest.paramsSchema)
      } catch (error) {
        throw manifestError(`Manifest paramsSchema is invalid: ${error.message}`, { cause: error })
      }
    }
    if (typeof manifest.sourceSha256 !== 'string' || !SHA256_PATTERN.test(manifest.sourceSha256)) {
      throw manifestError('Manifest sourceSha256 must be a lowercase SHA-256 hex digest')
    }
    if (!Number.isSafeInteger(manifest.sourceBytes) || manifest.sourceBytes < 1) {
      throw manifestError('Manifest sourceBytes must be a positive integer')
    }
    try {
      assertIsoTimestamp(manifest.createdAt, 'manifest.createdAt')
      if (Object.hasOwn(manifest, 'updatedAt')) {
        assertIsoTimestamp(manifest.updatedAt, 'manifest.updatedAt')
      }
    } catch (error) {
      throw manifestError(error.message, { cause: error })
    }
    return manifest
  }

  async readVersion(name, version) {
    const metadata = await this.readMetadata(name)
    const numericVersion = parseVersion(version)
    if (!metadata.versions.includes(numericVersion)) {
      throw new XhscliError('VERSION_NOT_FOUND', `Workflow "${name}" does not have version ${numericVersion}`)
    }

    const manifest = await this.readManifest(name, numericVersion)
    const sourcePath = this.workflowPath(name, numericVersion)
    let source
    try {
      source = await readFile(sourcePath)
    } catch (error) {
      throw new XhscliError('STORE_CORRUPTION', `Could not read workflow source ${sourcePath}: ${errorMessage(error)}`, {
        cause: error,
      })
    }
    if (source.byteLength !== manifest.sourceBytes) {
      throw new XhscliError(
        'SOURCE_HASH_MISMATCH',
        `Workflow source size does not match manifest for "${name}" v${numericVersion}`,
      )
    }
    const digest = sha256(source)
    if (digest !== manifest.sourceSha256) {
      throw new XhscliError(
        'SOURCE_HASH_MISMATCH',
        `Workflow source SHA-256 does not match manifest for "${name}" v${numericVersion}`,
      )
    }
    return {
      site: this.site,
      name,
      version: numericVersion,
      manifest,
      source,
      path: sourcePath,
      manifestPath: this.manifestPath(name, numericVersion),
    }
  }

  async listVersionDirectories(name) {
    const versionsDirectory = join(this.workflowDirectory(name), 'versions')
    let entries
    try {
      entries = await readdir(versionsDirectory, { withFileTypes: true })
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return []
      throw new XhscliError('STORE_CORRUPTION', `Could not inspect versions for "${name}": ${errorMessage(error)}`, {
        cause: error,
      })
    }

    const versions = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      if (!/^[1-9]\d*$/.test(entry.name)) {
        throw new XhscliError('STORE_CORRUPTION', `Unexpected version directory "${entry.name}" for workflow "${name}"`)
      }
      versions.push(parseVersion(entry.name))
    }
    return versions.sort((left, right) => left - right)
  }

  async save(name, input) {
    const workflowName = assertSafeSlug(name, 'workflow name')
    if (!isPlainObject(input)) {
      throw new XhscliError('INVALID_INPUT', 'save input must be an object')
    }

    const source = normalizeSource(input)
    const description = normalizeDescription(input.description)
    const risk = normalizeRisk(input.risk)
    const tags = normalizeTags(input.tags ?? [])
    const paramsSchema = normalizeParamsSchema(input.paramsSchema)
    await validateModuleSyntax(source)

    const lockPath = join(this.locksDirectory, `${workflowName}.lock`)
    return await withFileLock(lockPath, async () => {
      const metadata = await this.readMetadata(workflowName, { optional: true })
      const existingVersionDirectories = await this.listVersionDirectories(workflowName)
      const publishedVersions = new Set(metadata?.versions ?? [])
      const unpublishedVersions = existingVersionDirectories.filter(version => !publishedVersions.has(version))
      for (const unpublishedVersion of unpublishedVersions) {
        await rm(this.versionDirectory(workflowName, unpublishedVersion), { recursive: true, force: true })
      }
      if (unpublishedVersions.length > 0) {
        await syncDirectory(join(this.workflowDirectory(workflowName), 'versions'))
      }
      const version = (metadata?.latestVersion ?? 0) + 1
      if (!Number.isSafeInteger(version)) {
        throw new XhscliError('INVALID_VERSION', 'Next workflow version exceeds the safe integer range')
      }

      const timestamp = new Date().toISOString()
      const sourceSha256 = sha256(source)
      const manifest = {
        schemaVersion: SCHEMA_VERSION,
        site: this.site,
        name: workflowName,
        version,
        description,
        risk,
        tags,
        ...(paramsSchema === undefined ? {} : { paramsSchema }),
        sourceSha256,
        sourceBytes: source.byteLength,
        createdAt: timestamp,
      }

      const versionsDirectory = join(this.workflowDirectory(workflowName), 'versions')
      const stagingDirectory = join(versionsDirectory, `.tmp-${version}-${randomUUID()}`)
      const finalDirectory = join(versionsDirectory, String(version))
      let stagingPublished = false
      await mkdir(versionsDirectory, { recursive: true })
      try {
        await mkdir(stagingDirectory, { mode: 0o700 })
        await writeFileDurably(join(stagingDirectory, 'workflow.mjs'), source)
        await writeFileDurably(join(stagingDirectory, 'manifest.json'), serializeJson(manifest))
        await syncDirectory(stagingDirectory)
        await rename(stagingDirectory, finalDirectory)
        stagingPublished = true
        await syncDirectory(versionsDirectory)
      } finally {
        if (!stagingPublished) await rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined)
      }

      const nextMetadata = {
        schemaVersion: SCHEMA_VERSION,
        site: this.site,
        name: workflowName,
        latestVersion: version,
        versions: [...(metadata?.versions ?? []), version],
        createdAt: metadata?.createdAt ?? timestamp,
        updatedAt: timestamp,
      }
      await atomicWriteFile(this.metadataPath(workflowName), serializeJson(nextMetadata))

      return {
        site: this.site,
        name: workflowName,
        version,
        manifest,
        path: this.workflowPath(workflowName, version),
        manifestPath: this.manifestPath(workflowName, version),
      }
    })
  }

  async replace(name, input) {
    const workflowName = assertSafeSlug(name, 'workflow name')
    if (!isPlainObject(input)) {
      throw new XhscliError('INVALID_INPUT', 'replace input must be an object')
    }
    if (!Object.hasOwn(input, 'version')) {
      throw new XhscliError('INVALID_VERSION', 'replace requires an explicit version')
    }

    const version = parseVersion(input.version, 'version')
    const source = normalizeSource(input)
    const description = input.description === undefined ? undefined : normalizeDescription(input.description)
    const risk = input.risk === undefined ? undefined : normalizeRisk(input.risk)
    const tags = input.tags === undefined ? undefined : normalizeTags(input.tags)
    const paramsSchema = input.paramsSchema === undefined ? undefined : normalizeParamsSchema(input.paramsSchema)
    await validateModuleSyntax(source)

    const lockPath = join(this.locksDirectory, `${workflowName}.lock`)
    return await withFileLock(lockPath, async () => {
      const metadata = await this.readMetadata(workflowName)
      if (!metadata.versions.includes(version)) {
        throw new XhscliError('VERSION_NOT_FOUND', `Workflow "${workflowName}" does not have version ${version}`)
      }
      const existing = await this.readVersion(workflowName, version)
      const timestamp = new Date().toISOString()
      const nextParamsSchema = paramsSchema === undefined ? existing.manifest.paramsSchema : paramsSchema
      const manifest = {
        schemaVersion: SCHEMA_VERSION,
        site: this.site,
        name: workflowName,
        version,
        description: description === undefined ? existing.manifest.description : description,
        risk: risk === undefined ? existing.manifest.risk : risk,
        tags: tags === undefined ? existing.manifest.tags : tags,
        ...(nextParamsSchema === undefined ? {} : { paramsSchema: nextParamsSchema }),
        sourceSha256: sha256(source),
        sourceBytes: source.byteLength,
        createdAt: existing.manifest.createdAt,
        updatedAt: timestamp,
      }
      const nextMetadata = { ...metadata, updatedAt: timestamp }

      const versionsDirectory = join(this.workflowDirectory(workflowName), 'versions')
      const finalDirectory = this.versionDirectory(workflowName, version)
      const stagingDirectory = join(versionsDirectory, `.tmp-replace-${version}-${randomUUID()}`)
      const backupDirectory = join(versionsDirectory, `.bak-replace-${version}-${randomUUID()}`)
      let movedExisting = false
      let published = false
      let metadataCommitted = false
      try {
        await mkdir(stagingDirectory, { mode: 0o700 })
        await writeFileDurably(join(stagingDirectory, 'workflow.mjs'), source)
        await writeFileDurably(join(stagingDirectory, 'manifest.json'), serializeJson(manifest))
        await syncDirectory(stagingDirectory)

        await rename(finalDirectory, backupDirectory)
        movedExisting = true
        await syncDirectory(versionsDirectory)
        await rename(stagingDirectory, finalDirectory)
        published = true
        await syncDirectory(versionsDirectory)

        await atomicWriteFile(this.metadataPath(workflowName), serializeJson(nextMetadata))
        metadataCommitted = true
      } catch (error) {
        if (published) {
          await rm(finalDirectory, { recursive: true, force: true }).catch(() => undefined)
        }
        if (movedExisting) {
          await rename(backupDirectory, finalDirectory).catch(() => undefined)
        }
        if (!metadataCommitted) {
          await atomicWriteFile(this.metadataPath(workflowName), serializeJson(metadata)).catch(() => undefined)
        }
        await syncDirectory(versionsDirectory).catch(() => undefined)
        await rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined)
        throw error
      }

      await rm(backupDirectory, { recursive: true, force: true }).catch(() => undefined)
      await syncDirectory(versionsDirectory).catch(() => undefined)

      return {
        site: this.site,
        name: workflowName,
        version,
        manifest,
        path: this.workflowPath(workflowName, version),
        manifestPath: this.manifestPath(workflowName, version),
      }
    })
  }

  async list() {
    let entries
    try {
      entries = await readdir(this.workflowsDirectory, { withFileTypes: true })
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return { site: this.site, storeRoot: this.storeRoot, workflows: [] }
      }
      throw new XhscliError('STORE_CORRUPTION', `Could not list workflows: ${errorMessage(error)}`, { cause: error })
    }

    const names = []
    for (const entry of entries) {
      if (entry.name.startsWith('.') || !entry.isDirectory()) continue
      names.push(assertSafeSlug(entry.name, 'stored workflow name'))
    }
    names.sort((left, right) => left.localeCompare(right))

    const workflows = []
    for (const workflowName of names) {
      const metadata = await this.readMetadata(workflowName)
      const resolvedVersion = await this.readVersion(workflowName, metadata.latestVersion)
      workflows.push({
        ...resolvedVersion.manifest,
        path: resolvedVersion.path,
      })
    }
    return { site: this.site, storeRoot: this.storeRoot, workflows }
  }

  async versions(name) {
    const workflowName = assertSafeSlug(name, 'workflow name')
    const metadata = await this.readMetadata(workflowName)
    const manifests = []
    for (const version of metadata.versions) {
      const resolved = await this.readVersion(workflowName, version)
      manifests.push(resolved.manifest)
    }
    return manifests
  }

  async show(name, options = {}) {
    const workflowName = assertSafeSlug(name, 'workflow name')
    const metadata = await this.readMetadata(workflowName)
    const version = options.version === undefined
      ? metadata.latestVersion
      : parseVersion(options.version, 'version')
    const resolved = await this.readVersion(workflowName, version)
    return {
      ...resolved,
      source: resolved.source.toString('utf8'),
    }
  }
}
