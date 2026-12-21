import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { executeWorkflow } from './browser-executor.js'
import { resolveRuntimeConfig } from './config.js'
import { XhscliError, errorMessage, serializeError } from './errors.js'
import { WorkflowManager } from './manager.js'
import { parseVersion } from './utils.js'

const GLOBAL_OPTIONS = [
  'store-root',
  'site',
  'browser-code-tool',
  'ego-browser',
  'profile-id',
  'json',
  'help',
]

const COMMAND_OPTIONS = {
  list: [],
  versions: [],
  show: ['version'],
  save: ['file', 'description', 'risk', 'tag', 'params-schema'],
  replace: ['version', 'file', 'description', 'risk', 'tag', 'params-schema'],
  run: ['version', 'params', 'params-file', 'timeout-ms'],
  help: [],
}

const OPTION_DEFINITIONS = {
  'store-root': { type: 'string' },
  site: { type: 'string' },
  'browser-code-tool': { type: 'string' },
  'ego-browser': { type: 'string' },
  'profile-id': { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
  version: { type: 'string' },
  file: { type: 'string' },
  description: { type: 'string' },
  risk: { type: 'string' },
  tag: { type: 'string', multiple: true },
  'params-schema': { type: 'string' },
  params: { type: 'string' },
  'params-file': { type: 'string' },
  'timeout-ms': { type: 'string' },
}

const HELP_TEXT = `xhscli - versioned browser workflows for DeepSeek Harness

Usage:
  xhscli [global options] list [--json]
  xhscli [global options] versions <name> [--json]
  xhscli [global options] show <name> [--version N] [--json]
  xhscli [global options] save <name> --file <script.mjs> [options]
  xhscli [global options] replace <name> --version N --file <script.mjs> [options]
  xhscli [global options] run <name> [--version N] [--params <json> | --params-file <file>] [--timeout-ms <ms>] [--json]

Save and replace options:
  --description <text>       Version description
  --risk <read|write>        Declared side-effect risk (save default: read)
  --tag <tag>                Repeat to attach tags
  --params-schema <file>     JSON Schema for workflow params

Replace:
  Updates --version N from one replacement ES module and preserves its number.
  Omitted metadata options preserve existing description, risk, tags, and schema.
  This is an explicit development-time escape hatch; save remains append-only.

Global options:
  --store-root <path>        Store root (default: $DSH_HOME/browser-workflows)
  --site <slug>              Site namespace (default: xiaohongshu)
  --browser-code-tool <path> Executor command or Node.js entry path
  --ego-browser <path>       Passed before the executor's run subcommand
  --profile-id <id>          Passed before the executor's run subcommand
  --json                     Emit one stable machine-readable JSON document

Environment:
  DSH_HOME                   Defaults to ~/.dsh
  XHSCLI_STORE_ROOT          Overrides the default store root
  XHSCLI_SITE                Overrides the default site
  BROWSER_CODE_TOOL_BIN      Defaults to browser-code-tool
  EGO_BROWSER_BIN            Optional ego-browser executable passed to the executor
  EGO_PROFILE_ID             Optional ego profile id passed to the executor
`

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

function parsePositiveInteger(value, label) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw new XhscliError('INVALID_ARGUMENT', `${label} must be a positive integer`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) {
    throw new XhscliError('INVALID_ARGUMENT', `${label} is outside the safe integer range`)
  }
  return parsed
}

function parseJsonText(text, code, label) {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new XhscliError(code, `${label} is not valid JSON: ${errorMessage(error)}`, { cause: error })
  }
}

async function readUtf8File(path, label) {
  try {
    return await readFile(resolve(path), 'utf8')
  } catch (error) {
    throw new XhscliError('INPUT_READ_FAILED', `Could not read ${label} ${path}: ${errorMessage(error)}`, {
      cause: error,
    })
  }
}

async function readBufferFile(path, label) {
  try {
    return await readFile(resolve(path))
  } catch (error) {
    throw new XhscliError('INPUT_READ_FAILED', `Could not read ${label} ${path}: ${errorMessage(error)}`, {
      cause: error,
    })
  }
}

async function readWorkflowInput(values) {
  if (values.file === undefined) {
    throw new XhscliError('INVALID_ARGUMENT', '--file <script.mjs> is required')
  }
  const source = await readBufferFile(values.file, 'workflow source')
  let paramsSchema
  if (values['params-schema'] !== undefined) {
    const schemaText = await readUtf8File(values['params-schema'], 'params schema')
    paramsSchema = parseJsonText(
      schemaText,
      'INVALID_PARAMS_SCHEMA',
      `params schema ${values['params-schema']}`,
    )
  }
  return { source, paramsSchema }
}

function parseCommand(argv) {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      options: OPTION_DEFINITIONS,
      allowPositionals: true,
      strict: true,
    })
  } catch (error) {
    throw new XhscliError('INVALID_ARGUMENT', errorMessage(error), { cause: error })
  }

  const positionals = parsed.positionals
  const command = positionals[0] ?? 'help'
  if (!Object.hasOwn(COMMAND_OPTIONS, command)) {
    throw new XhscliError('UNKNOWN_COMMAND', `Unknown command "${command}"`)
  }
  const allowedOptions = new Set([...GLOBAL_OPTIONS, ...COMMAND_OPTIONS[command]])
  for (const key of Object.keys(parsed.values)) {
    if (!allowedOptions.has(key)) {
      throw new XhscliError('INVALID_ARGUMENT', `Option --${key} is not valid for command "${command}"`)
    }
  }

  const isHelp = command === 'help' || parsed.values.help === true
  const expectedMaximum = isHelp ? 2 : command === 'list' ? 1 : 2
  const expectedMinimum = isHelp
    ? 0
    : command === 'save' || command === 'replace' || command === 'versions' || command === 'show' || command === 'run'
      ? 2
      : 1
  if (positionals.length < expectedMinimum || positionals.length > expectedMaximum) {
    throw new XhscliError('INVALID_ARGUMENT', `Wrong number of positional arguments for command "${command}"`)
  }

  return { command, positionals, values: parsed.values }
}

function configFromValues(values) {
  return resolveRuntimeConfig({
    storeRoot: values['store-root'],
    site: values.site,
    browserCodeTool: values['browser-code-tool'],
    egoBrowser: values['ego-browser'],
    profileId: values['profile-id'],
  })
}

function renderList(result) {
  if (result.workflows.length === 0) return `No workflows for ${result.site}.\n`
  const lines = [`${result.workflows.length} workflow${result.workflows.length === 1 ? '' : 's'} for ${result.site}:`]
  for (const workflow of result.workflows) {
    const tags = workflow.tags.length > 0 ? `  [${workflow.tags.join(', ')}]` : ''
    lines.push(`  ${workflow.name}  v${workflow.version}  ${workflow.risk}${tags}`)
    if (workflow.description) lines.push(`    ${workflow.description}`)
  }
  return `${lines.join('\n')}\n`
}

function renderVersions(result) {
  const lines = [`${result.name} versions for ${result.site}:`]
  for (const manifest of result.versions) {
    lines.push(
      `  v${manifest.version}  ${manifest.risk}  sha256:${manifest.sourceSha256}  ${manifest.createdAt}`,
    )
    if (manifest.description) lines.push(`    ${manifest.description}`)
  }
  return `${lines.join('\n')}\n`
}

function renderShow(result) {
  const manifest = result.manifest
  const lines = [
    `Workflow: ${result.site}/${result.name}@${result.version}`,
    `Risk: ${manifest.risk}`,
    `Tags: ${manifest.tags.length > 0 ? manifest.tags.join(', ') : '(none)'}`,
    `SHA-256: ${manifest.sourceSha256}`,
    `Created: ${manifest.createdAt}`,
    `Path: ${result.path}`,
  ]
  if (manifest.description) lines.push(`Description: ${manifest.description}`)
  if (manifest.paramsSchema !== undefined) {
    lines.push('Params schema:', JSON.stringify(manifest.paramsSchema, null, 2))
  }
  lines.push('', '--- workflow.mjs ---', result.source.replace(/\n$/, ''))
  return `${lines.join('\n')}\n`
}

function runJson(result) {
  const { execution, workflow } = result
  return {
    ok: result.ok,
    site: workflow.site,
    name: workflow.name,
    version: workflow.version,
    sourceSha256: workflow.manifest.sourceSha256,
    result: execution.result,
    logs: execution.logs,
    ...(execution.error === undefined ? {} : { error: execution.error }),
    ...(execution.screenshot === undefined ? {} : { screenshot: execution.screenshot }),
  }
}

function renderRun(result) {
  const { execution, workflow } = result
  const lines = [
    `Workflow: ${workflow.site}/${workflow.name}@${workflow.version}`,
    `Status: ${result.ok ? 'succeeded' : 'failed'}`,
    'Result:',
    JSON.stringify(execution.result, null, 2),
  ]
  if (execution.logs.length > 0) {
    lines.push(`Logs (${execution.logs.length}):`)
    for (const entry of execution.logs) lines.push(`  ${entry.replace(/\n/g, '\n  ')}`)
  }
  if (execution.error !== undefined) {
    lines.push(`Error [${execution.error.code ?? 'EXECUTOR_ERROR'}]: ${execution.error.message ?? JSON.stringify(execution.error)}`)
  }
  if (execution.screenshot !== undefined) {
    lines.push(`Screenshot: ${execution.screenshot.mimeType ?? 'unknown'} (${execution.screenshot.bytes ?? 'unknown'} bytes)`)
  }
  return `${lines.join('\n')}\n`
}

async function dispatch(parsed) {
  const { command, positionals, values } = parsed
  if (command === 'help' || values.help === true) {
    process.stdout.write(HELP_TEXT)
    return 0
  }

  const config = configFromValues(values)
  const manager = new WorkflowManager({ storeRoot: config.storeRoot, site: config.site })
  const json = values.json === true

  if (command === 'list') {
    const result = await manager.list()
    if (json) printJson({ ok: true, ...result })
    else process.stdout.write(renderList(result))
    return 0
  }

  const name = positionals[1]

  if (command === 'versions') {
    const versions = await manager.versions(name)
    const result = { site: config.site, name, versions }
    if (json) printJson({ ok: true, ...result })
    else process.stdout.write(renderVersions(result))
    return 0
  }

  if (command === 'show') {
    const version = values.version === undefined ? undefined : parseVersion(values.version)
    const result = await manager.show(name, { version })
    if (json) {
      printJson({
        ok: true,
        site: result.site,
        name: result.name,
        version: result.version,
        manifest: result.manifest,
        source: result.source,
        path: result.path,
      })
    } else {
      process.stdout.write(renderShow(result))
    }
    return 0
  }

  if (command === 'save') {
    const { source, paramsSchema } = await readWorkflowInput(values)
    const saved = await manager.save(name, {
      source,
      description: values.description,
      risk: values.risk,
      tags: values.tag ?? [],
      paramsSchema,
    })
    if (json) {
      printJson({
        ok: true,
        site: saved.site,
        name: saved.name,
        version: saved.version,
        manifest: saved.manifest,
        path: saved.path,
      })
    } else {
      process.stdout.write(`Saved ${saved.site}/${saved.name} as v${saved.version}\n${saved.path}\n`)
    }
    return 0
  }

  if (command === 'replace') {
    if (values.version === undefined) {
      throw new XhscliError('INVALID_ARGUMENT', 'replace requires --version <N>')
    }
    const version = parseVersion(values.version)
    const { source, paramsSchema } = await readWorkflowInput(values)
    const replaced = await manager.replace(name, {
      version,
      source,
      description: values.description,
      risk: values.risk,
      tags: values.tag,
      paramsSchema,
    })
    if (json) {
      printJson({
        ok: true,
        site: replaced.site,
        name: replaced.name,
        version: replaced.version,
        manifest: replaced.manifest,
        path: replaced.path,
      })
    } else {
      process.stdout.write(`Replaced ${replaced.site}/${replaced.name} at v${replaced.version}\n${replaced.path}\n`)
    }
    return 0
  }

  if (command === 'run') {
    if (values.params !== undefined && values['params-file'] !== undefined) {
      throw new XhscliError('INVALID_ARGUMENT', 'Pass either --params or --params-file, not both')
    }
    if (values.params !== undefined) {
      parseJsonText(values.params, 'INVALID_PARAMS', '--params')
    }
    const version = values.version === undefined ? undefined : parseVersion(values.version)
    const timeoutMs = values['timeout-ms'] === undefined
      ? undefined
      : parsePositiveInteger(values['timeout-ms'], '--timeout-ms')
    const result = await executeWorkflow({
      manager,
      name,
      version,
      params: values.params,
      paramsFile: values['params-file'],
      timeoutMs,
      browserCodeTool: config.browserCodeTool,
      egoBrowserPath: config.egoBrowserPath,
      profileId: config.profileId,
    })
    if (json) printJson(runJson(result))
    else process.stdout.write(renderRun(result))
    return result.ok ? 0 : 1
  }

  throw new XhscliError('UNKNOWN_COMMAND', `Unknown command "${command}"`)
}

export async function runCli(argv) {
  const jsonRequested = argv.includes('--json')
  try {
    const parsed = parseCommand(argv)
    process.exitCode = await dispatch(parsed)
  } catch (error) {
    if (jsonRequested) {
      printJson({ ok: false, error: serializeError(error) })
    } else {
      const code = error instanceof XhscliError ? error.code : 'INTERNAL_ERROR'
      process.stderr.write(`xhscli: ${code}: ${errorMessage(error)}\n`)
    }
    process.exitCode = 1
  }
}
