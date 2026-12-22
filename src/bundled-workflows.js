import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { XhsError } from './errors.js'
import { SAFE_SLUG_PATTERN, isPlainObject, normalizeTags } from './utils.js'

const PACKAGE_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BUNDLE_PATH = resolve(PACKAGE_ROOT, 'workflows/bundle.json')
const MAX_DESCRIPTION_LENGTH = 16_384
const RISKS = new Set(['read', 'write'])

function bundleError(message, details = {}, cause) {
  return new XhsError('MANIFEST_INVALID', `Bundled workflow manifest is invalid: ${message}`, {
    cause,
    details: {
      artifact: 'workflows/bundle.json',
      path: BUNDLE_PATH,
      reason: 'invalid_bundled_workflow',
      ...details,
    },
  })
}

function resolveBundlePath(value, field, workflowName) {
  if (typeof value !== 'string' || !value.trim()) {
    throw bundleError(`${field} must be a non-empty relative path`, {
      workflowName,
      field,
      reason: 'relative_path_required',
    })
  }
  if (isAbsolute(value)) {
    throw bundleError(`${field} must be relative to the package root`, {
      workflowName,
      field,
      value,
      reason: 'absolute_path_not_allowed',
    })
  }
  const absolute = resolve(PACKAGE_ROOT, value)
  const pathFromRoot = relative(PACKAGE_ROOT, absolute)
  if (!pathFromRoot || pathFromRoot.startsWith('..') || isAbsolute(pathFromRoot)) {
    throw bundleError(`${field} escapes the package root`, {
      workflowName,
      field,
      value,
      reason: 'path_outside_package',
    })
  }
  return absolute
}

async function readBundleJson(path, label) {
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    throw bundleError(`Could not read ${label}`, {
      label,
      path,
      osCode: error?.code ?? null,
      reason: 'bundle_file_unreadable',
    }, error)
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    throw bundleError(`${label} is not valid JSON`, {
      label,
      path,
      reason: 'invalid_json',
    }, error)
  }
}

async function readBundleSource(path, workflowName, field) {
  try {
    return await readFile(path)
  } catch (error) {
    throw bundleError(`Could not read ${field}`, {
      workflowName,
      field,
      path,
      osCode: error?.code ?? null,
      reason: 'bundle_source_unreadable',
    }, error)
  }
}

function validateEntry(entry, index) {
  if (!isPlainObject(entry)) {
    throw bundleError(`workflows[${index}] must be an object`, { index, reason: 'object_required' })
  }
  if (typeof entry.name !== 'string' || !entry.name || entry.name.length > 100 || !SAFE_SLUG_PATTERN.test(entry.name)) {
    throw bundleError(`workflows[${index}].name must be a safe workflow slug`, {
      index,
      field: 'name',
      reason: 'invalid_workflow_name',
    })
  }
  if (entry.version !== 1) {
    throw bundleError(`Bundled workflow "${entry.name}" must declare version 1`, {
      workflowName: entry.name,
      field: 'version',
      value: entry.version,
      expected: 1,
      reason: 'version_must_be_one',
    })
  }
  if (typeof entry.description !== 'string' || !entry.description.trim() || entry.description.length > MAX_DESCRIPTION_LENGTH) {
    throw bundleError(`Bundled workflow "${entry.name}" requires a valid description`, {
      workflowName: entry.name,
      field: 'description',
      reason: 'description_required',
    })
  }
  if (!RISKS.has(entry.risk)) {
    throw bundleError(`Bundled workflow "${entry.name}" risk must be read or write`, {
      workflowName: entry.name,
      field: 'risk',
      value: entry.risk,
      allowed: ['read', 'write'],
      reason: 'invalid_risk',
    })
  }
  if (!Array.isArray(entry.tags)) {
    throw bundleError(`Bundled workflow "${entry.name}" tags must be an array`, {
      workflowName: entry.name,
      field: 'tags',
      reason: 'array_required',
    })
  }
  return {
    ...entry,
    tags: normalizeTags(entry.tags),
  }
}

async function loadBundle() {
  let document
  try {
    document = await readBundleJson(BUNDLE_PATH, 'bundle manifest')
  } catch (error) {
    if (error instanceof XhsError) throw error
    throw error
  }
  if (!isPlainObject(document)) {
    throw bundleError('bundle manifest must be a JSON object', { reason: 'object_required' })
  }
  if (document.schemaVersion !== 1) {
    throw bundleError('bundle schemaVersion must be 1', {
      field: 'schemaVersion',
      value: document.schemaVersion,
      expected: 1,
      reason: 'unsupported_schema_version',
    })
  }
  if (typeof document.site !== 'string' || !SAFE_SLUG_PATTERN.test(document.site)) {
    throw bundleError('bundle site must be a safe site slug', {
      field: 'site',
      value: document.site,
      reason: 'invalid_site',
    })
  }
  if (!Array.isArray(document.workflows) || document.workflows.length === 0) {
    throw bundleError('bundle workflows must be a non-empty array', {
      field: 'workflows',
      reason: 'non_empty_array_required',
    })
  }

  const seen = new Set()
  const workflows = []
  for (let index = 0; index < document.workflows.length; index += 1) {
    const entry = validateEntry(document.workflows[index], index)
    if (seen.has(entry.name)) {
      throw bundleError(`bundle contains duplicate workflow "${entry.name}"`, {
        workflowName: entry.name,
        index,
        reason: 'duplicate_workflow_name',
      })
    }
    seen.add(entry.name)
    const sourcePath = resolveBundlePath(entry.source, 'source', entry.name)
    const schemaPath = resolveBundlePath(entry.paramsSchema, 'paramsSchema', entry.name)
    const [source, paramsSchema] = await Promise.all([
      readBundleSource(sourcePath, entry.name, 'source'),
      readBundleJson(schemaPath, `params schema for ${entry.name}`),
    ])
    if (!isPlainObject(paramsSchema) && typeof paramsSchema !== 'boolean') {
      throw bundleError(`params schema for "${entry.name}" must be a JSON object or boolean`, {
        workflowName: entry.name,
        field: 'paramsSchema',
        reason: 'schema_object_required',
      })
    }
    workflows.push({
      name: entry.name,
      version: 1,
      description: entry.description,
      risk: entry.risk,
      tags: entry.tags,
      source,
      paramsSchema,
    })
  }
  return { schemaVersion: 1, site: document.site, workflows }
}

function conflictReasons(existing, bundled) {
  const reasons = []
  if (!Buffer.from(existing.source, 'utf8').equals(bundled.source)) reasons.push('source')
  if (existing.manifest.description !== bundled.description) reasons.push('description')
  if (existing.manifest.risk !== bundled.risk) reasons.push('risk')
  if (!isDeepStrictEqual(existing.manifest.tags, bundled.tags)) reasons.push('tags')
  if (!isDeepStrictEqual(existing.manifest.paramsSchema, bundled.paramsSchema)) reasons.push('paramsSchema')
  return reasons
}

export async function installBundledWorkflows(manager) {
  const bundle = await loadBundle()
  if (manager.site !== bundle.site) {
    throw new XhsError('INVALID_PARAMS', `Bundled workflows target site "${bundle.site}", not "${manager.site}"`, {
      stage: 'validate_input',
      details: {
        field: 'site',
        requestedSite: manager.site,
        bundledSite: bundle.site,
        reason: 'bundle_site_mismatch',
      },
    })
  }

  const listed = await manager.list()
  const existingNames = new Set(listed.workflows.map((workflow) => workflow.name))
  const conflicts = []
  const existingMatches = new Map()

  for (const bundled of bundle.workflows) {
    if (!existingNames.has(bundled.name)) continue
    const versions = await manager.versions(bundled.name)
    if (!versions.some((manifest) => manifest.version === 1)) {
      conflicts.push({ name: bundled.name, reasons: ['missing_version_1'] })
      continue
    }
    const existing = await manager.show(bundled.name, { version: 1 })
    const reasons = conflictReasons(existing, bundled)
    if (reasons.length > 0) {
      conflicts.push({ name: bundled.name, reasons })
      continue
    }
    existingMatches.set(bundled.name, existing)
  }

  if (conflicts.length > 0) {
    throw new XhsError('BUNDLED_WORKFLOW_CONFLICT', `${conflicts.length} installed workflow version(s) differ from the bundled versions`, {
      details: {
        bundle: {
          site: bundle.site,
          schemaVersion: bundle.schemaVersion,
          workflowCount: bundle.workflows.length,
        },
        conflicts,
        storeRoot: manager.storeRoot,
        resolution: 'Review the installed workflow before using xhs replace or xhs save; xhs install never overwrites conflicts.',
      },
    })
  }

  const results = []
  for (const bundled of bundle.workflows) {
    const existing = existingMatches.get(bundled.name)
    if (existing) {
      results.push({
        name: bundled.name,
        version: 1,
        status: 'already_installed',
        path: existing.path,
        manifestPath: existing.manifestPath,
      })
      continue
    }
    const installed = await manager.save(bundled.name, {
      source: bundled.source,
      description: bundled.description,
      risk: bundled.risk,
      tags: bundled.tags,
      paramsSchema: bundled.paramsSchema,
    })
    results.push({
      name: installed.name,
      version: installed.version,
      status: 'installed',
      path: installed.path,
      manifestPath: installed.manifestPath,
    })
  }

  const installedCount = results.filter((result) => result.status === 'installed').length
  const skippedCount = results.length - installedCount
  return {
    status: 'ok',
    storeRoot: manager.storeRoot,
    site: manager.site,
    bundle: {
      schemaVersion: bundle.schemaVersion,
      workflowCount: bundle.workflows.length,
    },
    summary: {
      total: results.length,
      installed: installedCount,
      skipped: skippedCount,
    },
    workflows: results,
  }
}
