import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { atomicWriteFile, serializeJson, syncDirectory, writeFileDurably } from './fs-atomic.js'
import { withFileLock } from './lock.js'
import { XhscliError, errorMessage, textPreview, truncateText } from './errors.js'
import {
  MAX_SOURCE_BYTES,
  SAFE_SLUG_PATTERN,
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

function storeIoError(message, options) {
  return new XhscliError('STORE_IO_ERROR', message, {
    cause: options.cause,
    stage: options.stage ?? 'access_store',
    details: {
      operation: options.operation,
      ...(options.path === undefined ? {} : { path: options.path }),
      ...(errorCode(options.cause) === undefined ? {} : { osCode: errorCode(options.cause) }),
      ...options.details,
    },
  })
}

function manifestError(message, details = {}, cause) {
  return new XhscliError('MANIFEST_INVALID', message, { cause, details })
}

function parseJsonDocument(text, label, filePath, details = {}) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw manifestError(`${label} is not valid JSON`, {
      artifact: label,
      path: filePath,
      reason: 'invalid_json',
      parseMessage: textPreview(errorMessage(error), 1024),
      ...details,
    }, error)
  }
  if (!isPlainObject(parsed)) {
    throw manifestError(`${label} must be a JSON object`, {
      artifact: label,
      path: filePath,
      reason: 'object_required',
      ...details,
    })
  }
  return parsed
}

function normalizeDescription(value) {
  if (value === undefined) return ''
  if (typeof value !== 'string') {
    throw new XhscliError('INVALID_PARAMS', 'description must be a string', {
      stage: 'validate_input',
      details: { field: 'description', reason: 'string_required' },
    })
  }
  if (value.length > 16_384) {
    throw new XhscliError('INVALID_PARAMS', 'description must be at most 16384 characters', {
      stage: 'validate_input',
      details: { field: 'description', reason: 'max_length_exceeded', maxLength: 16_384, actualLength: value.length },
    })
  }
  return value
}

function normalizeRisk(value) {
  const risk = value === undefined ? 'read' : value
  if (!RISKS.has(risk)) {
    throw new XhscliError('INVALID_PARAMS', 'risk must be either "read" or "write"', {
      stage: 'validate_input',
      details: {
        field: 'risk',
        value: typeof risk === 'string' ? truncateText(risk, 100) : risk === null ? null : typeof risk,
        allowed: ['read', 'write'],
      },
    })
  }
  return risk
}

function normalizeParamsSchema(value) {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean' && !isPlainObject(value)) {
    throw new XhscliError('INVALID_PARAMS', 'params schema must be a JSON Schema object or boolean', {
      stage: 'validate_input',
      details: { field: 'paramsSchema', reason: 'object_or_boolean_required' },
    })
  }
  let serialized
  try {
    serialized = JSON.stringify(value)
  } catch (error) {
    throw new XhscliError('INVALID_PARAMS', 'params schema is not JSON-serializable', {
      cause: error,
      stage: 'validate_input',
      details: { field: 'paramsSchema', reason: 'not_json_serializable', error: textPreview(errorMessage(error), 512) },
    })
  }
  if (serialized === undefined) {
    throw new XhscliError('INVALID_PARAMS', 'params schema must be JSON-serializable', {
      stage: 'validate_input',
      details: { field: 'paramsSchema', reason: 'not_json_serializable' },
    })
  }
  return JSON.parse(serialized)
}

async function validateModuleSyntax(source) {
  let temporaryDirectory
  try {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'xhscli-source-'))
    await writeFileDurably(join(temporaryDirectory, 'workflow.mjs'), source)
  } catch (error) {
    if (temporaryDirectory !== undefined) {
      await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined)
    }
    throw storeIoError('Could not stage workflow source for syntax validation', {
      cause: error,
      stage: 'validate_workflow_source',
      operation: 'stage_validation_source',
      path: temporaryDirectory ?? tmpdir(),
    })
  }

  const stagedFile = join(temporaryDirectory, 'workflow.mjs')
  let checkError
  try {
    await execFileAsync(process.execPath, ['--check', stagedFile], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024,
      timeout: 10_000,
    })
  } catch (error) {
    checkError = error
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined)
  }

  if (checkError === undefined) return
  if (typeof checkError?.code === 'string' && !/^\d+$/.test(checkError.code)) {
    throw storeIoError('Could not run the workflow source syntax checker', {
      cause: checkError,
      stage: 'validate_workflow_source',
      operation: 'run_validation_process',
      path: process.execPath,
    })
  }

  const rawDiagnostic = typeof checkError?.stderr === 'string' && checkError.stderr.trim()
    ? checkError.stderr.trim()
    : errorMessage(checkError)
  const normalizedDiagnostic = rawDiagnostic.replaceAll(stagedFile, 'workflow.mjs')
  const lineMatch = normalizedDiagnostic.match(/workflow\.mjs:(\d+)/)
  const diagnostic = textPreview(normalizedDiagnostic.split('\n').slice(-12).join('\n'), 4096)
  throw new XhscliError('INVALID_WORKFLOW_SOURCE', 'workflow source is not valid JavaScript', {
    cause: checkError,
    details: {
      reason: 'syntax_error',
      line: lineMatch === null ? null : Number(lineMatch[1]),
      diagnostic,
      sourceBytes: source.byteLength,
      temporaryPathPlaceholder: 'workflow.mjs',
    },
  })
}

function normalizeSource(input) {
  const source = toSourceBuffer(input.source)
  if (source.byteLength === 0) {
    throw new XhscliError('INVALID_WORKFLOW_SOURCE', 'workflow source must not be empty', {
      details: { reason: 'empty_source', sourceBytes: 0 },
    })
  }
  if (source.byteLength > MAX_SOURCE_BYTES) {
    throw new XhscliError('INVALID_WORKFLOW_SOURCE', `workflow source exceeds the ${MAX_SOURCE_BYTES} byte limit`, {
      details: { reason: 'source_too_large', maxBytes: MAX_SOURCE_BYTES, sourceBytes: source.byteLength },
    })
  }
  return source
}

function assertWorkflowName(name) {
  return assertSafeSlug(name, 'workflow name', 'INVALID_WORKFLOW_NAME')
}

function lockOptionsFrom(manager) {
  return {
    ...(manager.lockTimeoutMs === undefined ? {} : { timeoutMs: manager.lockTimeoutMs }),
    ...(manager.lockStaleMs === undefined ? {} : { staleMs: manager.lockStaleMs }),
  }
}

export class WorkflowManager {
  constructor(options = {}) {
    if (typeof options.storeRoot !== 'string' || !options.storeRoot.trim()) {
      throw new XhscliError('INVALID_PARAMS', 'storeRoot must be a non-empty path', {
        stage: 'validate_input',
        details: { field: 'storeRoot', reason: 'non_empty_path_required' },
      })
    }
    for (const field of ['lockTimeoutMs', 'lockStaleMs']) {
      if (options[field] !== undefined && (!Number.isSafeInteger(options[field]) || options[field] < 1)) {
        throw new XhscliError('INVALID_PARAMS', `${field} must be a positive integer`, {
          stage: 'validate_input',
          details: { field, reason: 'positive_integer_required' },
        })
      }
    }
    this.storeRoot = resolve(options.storeRoot)
    this.site = assertSafeSlug(options.site ?? 'xiaohongshu', 'site', 'INVALID_PARAMS')
    this.siteDirectory = join(this.storeRoot, 'sites', this.site)
    this.workflowsDirectory = join(this.siteDirectory, 'workflows')
    this.locksDirectory = join(this.siteDirectory, '.locks')
    this.lockTimeoutMs = options.lockTimeoutMs
    this.lockStaleMs = options.lockStaleMs
  }

  workflowDirectory(name) {
    return join(this.workflowsDirectory, assertWorkflowName(name))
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

  async availableWorkflowNames() {
    try {
      const entries = await readdir(this.workflowsDirectory, { withFileTypes: true })
      return entries
        .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && SAFE_SLUG_PATTERN.test(entry.name))
        .map(entry => entry.name)
        .sort((left, right) => left.localeCompare(right))
        .slice(0, 200)
    } catch {
      return []
    }
  }

  async withStoreLock(name, operation, context) {
    const lockPath = join(this.locksDirectory, `${name}.lock`)
    try {
      return await withFileLock(lockPath, operation, lockOptionsFrom(this))
    } catch (error) {
      if (error instanceof XhscliError) throw error
      throw storeIoError('Workflow store operation failed', {
        cause: error,
        stage: context.stage,
        operation: context.operation,
        path: lockPath,
        details: { workflowName: name },
      })
    }
  }

  async readMetadata(name, options = {}) {
    const filePath = this.metadataPath(name)
    let text
    try {
      text = await readFile(filePath, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT' && options.optional === true) return null
      if (errorCode(error) === 'ENOENT') {
        let workflowExists = false
        try {
          workflowExists = (await stat(this.workflowDirectory(name))).isDirectory()
        } catch (statError) {
          if (errorCode(statError) !== 'ENOENT') {
            throw storeIoError('Could not inspect workflow directory', {
              cause: statError,
              stage: 'load_workflow',
              operation: 'stat_workflow_directory',
              path: this.workflowDirectory(name),
              details: { workflowName: name, site: this.site },
            })
          }
        }
        if (workflowExists) {
          throw manifestError('Workflow metadata is missing', {
            artifact: 'metadata',
            path: filePath,
            workflowName: name,
            site: this.site,
            reason: 'missing_metadata',
          }, error)
        }
        const availableWorkflows = await this.availableWorkflowNames()
        throw new XhscliError('WORKFLOW_NOT_FOUND', `Workflow "${name}" was not found`, {
          details: { site: this.site, requestedName: name, availableWorkflows },
        })
      }
      throw storeIoError('Could not read workflow metadata', {
        cause: error,
        stage: 'load_workflow',
        operation: 'read_metadata',
        path: filePath,
        details: { workflowName: name, site: this.site },
      })
    }

    const metadata = parseJsonDocument(text, 'metadata.json', filePath, { workflowName: name, site: this.site })
    const baseDetails = { artifact: 'metadata', path: filePath, workflowName: name, site: this.site }
    if (metadata.schemaVersion !== SCHEMA_VERSION) {
      throw manifestError('Stored workflow metadata has an unsupported schema version', {
        ...baseDetails,
        reason: 'unsupported_schema_version',
        expectedSchemaVersion: SCHEMA_VERSION,
        actualSchemaVersion: metadata.schemaVersion ?? null,
      })
    }
    if (metadata.site !== this.site || metadata.name !== name) {
      throw manifestError('Stored workflow metadata identity does not match its location', {
        ...baseDetails,
        reason: 'identity_mismatch',
        expected: { site: this.site, name },
        actual: { site: metadata.site ?? null, name: metadata.name ?? null },
      })
    }
    if (!Array.isArray(metadata.versions) || metadata.versions.length === 0) {
      throw manifestError('Stored workflow metadata must contain at least one version', {
        ...baseDetails,
        reason: 'versions_required',
      })
    }

    let previous = 0
    for (const rawVersion of metadata.versions) {
      let version
      try {
        version = parseVersion(rawVersion)
      } catch (error) {
        throw manifestError('Stored workflow metadata contains an invalid version', {
          ...baseDetails,
          reason: 'invalid_version',
          value: typeof rawVersion === 'string' ? truncateText(rawVersion, 100) : rawVersion,
        }, error)
      }
      if (version !== previous + 1) {
        throw manifestError('Stored workflow metadata versions must be contiguous from 1', {
          ...baseDetails,
          reason: 'non_contiguous_versions',
          versions: metadata.versions.slice(0, 200),
        })
      }
      previous = version
    }
    if (metadata.latestVersion !== previous) {
      throw manifestError('Stored workflow metadata latestVersion does not match its versions', {
        ...baseDetails,
        reason: 'latest_version_mismatch',
        latestVersion: metadata.latestVersion ?? null,
        expectedLatestVersion: previous,
      })
    }
    try {
      assertIsoTimestamp(metadata.createdAt, 'metadata.createdAt')
      assertIsoTimestamp(metadata.updatedAt, 'metadata.updatedAt')
    } catch (error) {
      throw manifestError('Stored workflow metadata contains an invalid timestamp', {
        ...baseDetails,
        reason: 'invalid_timestamp',
        field: error instanceof XhscliError ? error.details?.field : undefined,
      }, error)
    }
    return metadata
  }

  async readManifest(name, version) {
    const filePath = this.manifestPath(name, version)
    let text
    try {
      text = await readFile(filePath, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        throw manifestError('Workflow manifest is missing', {
          artifact: 'manifest',
          path: filePath,
          workflowName: name,
          version,
          reason: 'missing_manifest',
        }, error)
      }
      throw storeIoError('Could not read workflow manifest', {
        cause: error,
        stage: 'validate_store',
        operation: 'read_manifest',
        path: filePath,
        details: { workflowName: name, version },
      })
    }

    const baseDetails = { artifact: 'manifest', path: filePath, workflowName: name, version, site: this.site }
    const manifest = parseJsonDocument(text, 'manifest.json', filePath, { workflowName: name, version, site: this.site })
    if (manifest.schemaVersion !== SCHEMA_VERSION) {
      throw manifestError('Workflow manifest has an unsupported schema version', {
        ...baseDetails,
        reason: 'unsupported_schema_version',
        expectedSchemaVersion: SCHEMA_VERSION,
        actualSchemaVersion: manifest.schemaVersion ?? null,
      })
    }
    if (manifest.site !== this.site || manifest.name !== name || manifest.version !== version) {
      throw manifestError('Workflow manifest identity does not match its location', {
        ...baseDetails,
        reason: 'identity_mismatch',
        expected: { site: this.site, name, version },
        actual: { site: manifest.site ?? null, name: manifest.name ?? null, version: manifest.version ?? null },
      })
    }
    if (typeof manifest.description !== 'string') {
      throw manifestError('Manifest description must be a string', { ...baseDetails, reason: 'invalid_description' })
    }
    if (!RISKS.has(manifest.risk)) {
      throw manifestError('Manifest risk must be "read" or "write"', { ...baseDetails, reason: 'invalid_risk' })
    }
    try {
      const normalizedTags = normalizeTags(manifest.tags)
      if (
        normalizedTags.length !== manifest.tags.length ||
        normalizedTags.some((tag, index) => tag !== manifest.tags[index])
      ) {
        throw new Error('tags must be trimmed, non-empty, and unique')
      }
    } catch (error) {
      throw manifestError('Workflow manifest tags are invalid', {
        ...baseDetails,
        reason: 'invalid_tags',
        validation: textPreview(errorMessage(error), 512),
      }, error)
    }
    if (Object.hasOwn(manifest, 'paramsSchema')) {
      try {
        normalizeParamsSchema(manifest.paramsSchema)
      } catch (error) {
        throw manifestError('Workflow manifest paramsSchema is invalid', {
          ...baseDetails,
          reason: 'invalid_params_schema',
          validation: error instanceof XhscliError ? error.details : textPreview(errorMessage(error), 512),
        }, error)
      }
    }
    if (typeof manifest.sourceSha256 !== 'string' || !SHA256_PATTERN.test(manifest.sourceSha256)) {
      throw manifestError('Manifest sourceSha256 must be a lowercase SHA-256 hex digest', {
        ...baseDetails,
        reason: 'invalid_source_sha256',
      })
    }
    if (!Number.isSafeInteger(manifest.sourceBytes) || manifest.sourceBytes < 1) {
      throw manifestError('Manifest sourceBytes must be a positive integer', {
        ...baseDetails,
        reason: 'invalid_source_bytes',
      })
    }
    try {
      assertIsoTimestamp(manifest.createdAt, 'manifest.createdAt')
      if (Object.hasOwn(manifest, 'updatedAt')) {
        assertIsoTimestamp(manifest.updatedAt, 'manifest.updatedAt')
      }
    } catch (error) {
      throw manifestError('Workflow manifest contains an invalid timestamp', {
        ...baseDetails,
        reason: 'invalid_timestamp',
        field: error instanceof XhscliError ? error.details?.field : undefined,
      }, error)
    }
    return manifest
  }

  async readVersion(name, version, knownMetadata) {
    const metadata = knownMetadata ?? await this.readMetadata(name)
    const numericVersion = parseVersion(version)
    if (!metadata.versions.includes(numericVersion)) {
      throw new XhscliError('VERSION_NOT_FOUND', `Workflow "${name}" does not have version ${numericVersion}`, {
        details: {
          site: this.site,
          requestedName: name,
          requestedVersion: numericVersion,
          availableVersions: [...metadata.versions],
        },
      })
    }

    const manifest = await this.readManifest(name, numericVersion)
    const sourcePath = this.workflowPath(name, numericVersion)
    const manifestPath = this.manifestPath(name, numericVersion)
    let source
    try {
      source = await readFile(sourcePath)
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        throw new XhscliError('SOURCE_HASH_MISMATCH', 'Workflow source file is missing', {
          details: {
            reason: 'source_missing',
            workflowName: name,
            version: numericVersion,
            sourcePath,
            manifestPath,
            expectedSha256: manifest.sourceSha256,
            expectedBytes: manifest.sourceBytes,
          },
        })
      }
      throw storeIoError('Could not read workflow source', {
        cause: error,
        stage: 'validate_store',
        operation: 'read_source',
        path: sourcePath,
        details: { workflowName: name, version: numericVersion },
      })
    }

    const digest = sha256(source)
    if (source.byteLength !== manifest.sourceBytes || digest !== manifest.sourceSha256) {
      throw new XhscliError('SOURCE_HASH_MISMATCH', 'Workflow source integrity check failed', {
        details: {
          reason: source.byteLength !== manifest.sourceBytes ? 'source_size_mismatch' : 'source_hash_mismatch',
          workflowName: name,
          version: numericVersion,
          sourcePath,
          manifestPath,
          expectedBytes: manifest.sourceBytes,
          actualBytes: source.byteLength,
          expectedSha256: manifest.sourceSha256,
          actualSha256: digest,
        },
      })
    }
    return {
      site: this.site,
      name,
      version: numericVersion,
      manifest,
      source,
      path: sourcePath,
      manifestPath,
    }
  }

  async listVersionDirectories(name) {
    const versionsDirectory = join(this.workflowDirectory(name), 'versions')
    let entries
    try {
      entries = await readdir(versionsDirectory, { withFileTypes: true })
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return []
      throw storeIoError('Could not inspect workflow versions', {
        cause: error,
        operation: 'list_version_directories',
        path: versionsDirectory,
        details: { workflowName: name },
      })
    }

    const versions = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      if (!/^[1-9]\d*$/.test(entry.name)) {
        throw manifestError('Workflow versions directory contains an unexpected entry', {
          artifact: 'version_directory',
          path: join(versionsDirectory, entry.name),
          workflowName: name,
          reason: 'unexpected_version_directory',
          entryName: truncateText(entry.name, 100),
        })
      }
      versions.push(parseVersion(entry.name))
    }
    return versions.sort((left, right) => left - right)
  }

  async save(name, input) {
    const workflowName = assertWorkflowName(name)
    if (!isPlainObject(input)) {
      throw new XhscliError('INVALID_PARAMS', 'save input must be an object', {
        stage: 'validate_input',
        details: { field: 'input', reason: 'object_required' },
      })
    }

    const source = normalizeSource(input)
    const description = normalizeDescription(input.description)
    const risk = normalizeRisk(input.risk)
    const tags = normalizeTags(input.tags ?? [])
    const paramsSchema = normalizeParamsSchema(input.paramsSchema)
    await validateModuleSyntax(source)

    return await this.withStoreLock(workflowName, async () => {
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
        throw new XhscliError('INVALID_PARAMS', 'Next workflow version exceeds the safe integer range', {
          details: { workflowName, reason: 'version_overflow' },
        })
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
    }, { stage: 'save_workflow', operation: 'save' })
  }

  async replace(name, input) {
    const workflowName = assertWorkflowName(name)
    if (!isPlainObject(input)) {
      throw new XhscliError('INVALID_PARAMS', 'replace input must be an object', {
        stage: 'validate_input',
        details: { field: 'input', reason: 'object_required' },
      })
    }
    if (!Object.hasOwn(input, 'version')) {
      throw new XhscliError('INVALID_PARAMS', 'replace requires an explicit version', {
        stage: 'validate_input',
        details: { field: 'version', reason: 'required' },
      })
    }

    const version = parseVersion(input.version, 'version')
    const source = normalizeSource(input)
    const description = input.description === undefined ? undefined : normalizeDescription(input.description)
    const risk = input.risk === undefined ? undefined : normalizeRisk(input.risk)
    const tags = input.tags === undefined ? undefined : normalizeTags(input.tags)
    const paramsSchema = input.paramsSchema === undefined ? undefined : normalizeParamsSchema(input.paramsSchema)
    await validateModuleSyntax(source)

    return await this.withStoreLock(workflowName, async () => {
      const metadata = await this.readMetadata(workflowName)
      if (!metadata.versions.includes(version)) {
        throw new XhscliError('VERSION_NOT_FOUND', `Workflow "${workflowName}" does not have version ${version}`, {
          details: {
            site: this.site,
            requestedName: workflowName,
            requestedVersion: version,
            availableVersions: [...metadata.versions],
          },
        })
      }
      const existing = await this.readVersion(workflowName, version, metadata)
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
    }, { stage: 'replace_workflow', operation: 'replace' })
  }

  async list() {
    let entries
    try {
      entries = await readdir(this.workflowsDirectory, { withFileTypes: true })
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return { site: this.site, storeRoot: this.storeRoot, workflows: [] }
      }
      throw storeIoError('Could not list workflows', {
        cause: error,
        stage: 'list_workflows',
        operation: 'list_workflows',
        path: this.workflowsDirectory,
        details: { site: this.site },
      })
    }

    const names = []
    for (const entry of entries) {
      if (entry.name.startsWith('.') || !entry.isDirectory()) continue
      if (!SAFE_SLUG_PATTERN.test(entry.name)) {
        throw manifestError('Workflow store contains an invalid workflow directory name', {
          artifact: 'workflow_directory',
          path: join(this.workflowsDirectory, entry.name),
          site: this.site,
          reason: 'invalid_workflow_name',
          entryName: truncateText(entry.name, 100),
        })
      }
      names.push(entry.name)
    }
    names.sort((left, right) => left.localeCompare(right))

    const workflows = []
    for (const workflowName of names) {
      const metadata = await this.readMetadata(workflowName)
      const resolvedVersion = await this.readVersion(workflowName, metadata.latestVersion, metadata)
      workflows.push({ ...resolvedVersion.manifest, path: resolvedVersion.path })
    }
    return { site: this.site, storeRoot: this.storeRoot, workflows }
  }

  async versions(name) {
    const workflowName = assertWorkflowName(name)
    const metadata = await this.readMetadata(workflowName)
    const manifests = []
    for (const version of metadata.versions) {
      const resolved = await this.readVersion(workflowName, version, metadata)
      manifests.push(resolved.manifest)
    }
    return manifests
  }

  async show(name, options = {}) {
    const workflowName = assertWorkflowName(name)
    const metadata = await this.readMetadata(workflowName)
    const version = options.version === undefined
      ? metadata.latestVersion
      : parseVersion(options.version, 'version')
    const resolved = await this.readVersion(workflowName, version, metadata)
    return {
      ...resolved,
      source: resolved.source.toString('utf8'),
    }
  }
}
