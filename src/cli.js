import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { installBundledWorkflows } from './bundled-workflows.js'
import { executeWorkflow } from './browser-executor.js'
import { resolveRuntimeConfig } from './config.js'
import {
  XhsError,
  createErrorEnvelope,
  createSuccessEnvelope,
  errorMessage,
  exitCodeForError,
  textPreview,
  truncateText,
} from './errors.js'
import { WorkflowManager } from './manager.js'
import { SAFE_SLUG_PATTERN, parseVersion } from './utils.js'

const PACKAGE_VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version
const SUPPORTED_COMMANDS = ['list', 'versions', 'show', 'save', 'replace', 'install', 'run', 'help']
const GLOBAL_OPTIONS = [
  'store-root',
  'site',
  'browser-code-tool',
  'playwright-cli',
  'playwright-session',
  'chrome-profile',
  'help',
]
const COMMAND_OPTIONS = {
  list: [],
  versions: [],
  show: ['version'],
  save: ['file', 'description', 'risk', 'tag', 'params-schema'],
  replace: ['version', 'file', 'description', 'risk', 'tag', 'params-schema'],
  install: [],
  run: ['version', 'params', 'params-file', 'timeout-ms', 'confirm-write'],
  help: [],
}
const OPTION_DEFINITIONS = {
  'store-root': { type: 'string' },
  site: { type: 'string' },
  'browser-code-tool': { type: 'string' },
  'playwright-cli': { type: 'string' },
  'playwright-session': { type: 'string' },
  'chrome-profile': { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'string' },
  file: { type: 'string' },
  description: { type: 'string' },
  risk: { type: 'string' },
  tag: { type: 'string', multiple: true },
  'params-schema': { type: 'string' },
  params: { type: 'string' },
  'params-file': { type: 'string' },
  'timeout-ms': { type: 'string' },
  'confirm-write': { type: 'boolean' },
}
const OPTIONS_WITH_VALUES = new Set([
  'store-root',
  'site',
  'browser-code-tool',
  'playwright-cli',
  'playwright-session',
  'chrome-profile',
  'version',
  'file',
  'description',
  'risk',
  'tag',
  'params-schema',
  'params',
  'params-file',
  'timeout-ms',
])

const HELP_TEXT = `xhs - versioned browser workflows for DeepSeek Harness

Usage:
  xhs [global options] list
  xhs [global options] versions <name>
  xhs [global options] show <name> [--version N]
  xhs [global options] save <name> --file <script.mjs> [options]
  xhs [global options] replace <name> --version N --file <script.mjs> [options]
  xhs [global options] install
  xhs [global options] run <name> [--version N] [--params <json> | --params-file <file>] [--timeout-ms <ms>] [--confirm-write]
  xhs --help
  xhs --version

Save and replace options:
  --description <text>       Version description
  --risk <read|write>        Declared side-effect risk (save default: read)
  --tag <tag>                Repeat to attach tags
  --params-schema <file>     JSON Schema for workflow params

Replace:
  Updates --version N from one replacement ES module and preserves its number.
  Omitted metadata options preserve existing description, risk, tags, and schema.
  This is an explicit development-time escape hatch; save remains append-only.

Install:
  Installs every bundled workflow into the configured Harness store. Matching
  versions are skipped and differing installed versions return a conflict.

Run:
  --confirm-write            Authorize a non-dry-run write workflow after exact
                             owner approval; it does not bypass workflow validation.
                             Never pass it without explicit owner approval for the
                             exact workflow, version, parameters, target, and effect.

Global options:
  --store-root <path>        Store root (default: $DSH_HOME/browser-workflows)
  --site <slug>              Site namespace (default: xiaohongshu)
  --browser-code-tool <path> Executor command or Node.js entry path
  --playwright-cli <path>    Playwright CLI executable (default: playwright-cli)
  --playwright-session <name> Persistent Chrome session name (default: xhs)
  --chrome-profile <path>    Dedicated Chrome user-data directory
  -h, --help                 Show this help

Environment:
  DSH_HOME                   Defaults to ~/.dsh
  XHS_STORE_ROOT             Overrides the default store root
  XHS_SITE                   Overrides the default site
  BROWSER_CODE_TOOL_BIN      Defaults to browser-code-tool
  PLAYWRIGHT_CLI_BIN         Defaults to playwright-cli
  PLAYWRIGHT_CLI_SESSION     Persistent session name, defaults to xhs
  XHS_CHROME_PROFILE         Overrides the dedicated Chrome profile directory

Output contract:
  Every command except help and --version writes exactly one JSON document to stdout.
  Success: {"ok":true,"command":...,"site":...,"data":...,"warnings":[]}
  Failure: {"ok":false,"command":...,"site":...,"error":{"code":...,"message":...,"stage":...,"retryable":...,"hint":...,"details":{}}}

Exit codes:
  0 success; 1 internal error; 2 usage/input; 3 not found; 4 source/manifest integrity;
  5 store I/O or lock; 6 executor launch/timeout/protocol; 7 workflow execution failed;
  8 write approval required (non-dry-run write workflow without --confirm-write).
`

function writeJsonDocument(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

function errorCode(error) {
  return error && typeof error === 'object' && 'code' in error ? error.code : undefined
}

function inputValue(value) {
  if (typeof value === 'string') return truncateText(value, 200)
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  return { type: typeof value }
}

function parsePositiveInteger(value, label, stage = 'validate_input') {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw new XhsError('INVALID_PARAMS', `${label} must be a positive integer`, {
      stage,
      details: { field: label, value: inputValue(value), reason: 'positive_integer_required' },
    })
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) {
    throw new XhsError('INVALID_PARAMS', `${label} is outside the safe integer range`, {
      stage,
      details: { field: label, value: inputValue(value), reason: 'safe_integer_required' },
    })
  }
  return parsed
}

function parseJsonText(text, label, details = {}) {
  try {
    return JSON.parse(text)
  } catch (error) {
    const parseMessage = errorMessage(error)
    const positionMatch = parseMessage.match(/position\s+(\d+)/i)
    const lineMatch = parseMessage.match(/line\s+(\d+)\s+column\s+(\d+)/i)
    throw new XhsError('INVALID_PARAMS', `${label} is not valid JSON`, {
      cause: error,
      stage: details.stage ?? 'validate_params',
      details: {
        field: label,
        reason: 'invalid_json',
        ...details,
        parsePosition: positionMatch === null ? null : Number(positionMatch[1]),
        parseLine: lineMatch === null ? null : Number(lineMatch[1]),
        parseColumn: lineMatch === null ? null : Number(lineMatch[2]),
        parseMessage: textPreview(parseMessage, 1024),
      },
    })
  }
}

async function readUtf8File(path, label, option, code = 'USAGE_ERROR') {
  const resolvedPath = resolve(path)
  try {
    return await readFile(resolvedPath, 'utf8')
  } catch (error) {
    throw new XhsError(code, `Could not read ${label}`, {
      cause: error,
      details: {
        option,
        path: resolvedPath,
        reason: 'input_unreadable',
        osCode: errorCode(error) ?? null,
      },
    })
  }
}

async function readBufferFile(path, label, option) {
  const resolvedPath = resolve(path)
  try {
    return await readFile(resolvedPath)
  } catch (error) {
    throw new XhsError('USAGE_ERROR', `Could not read ${label}`, {
      cause: error,
      details: {
        option,
        path: resolvedPath,
        reason: 'input_unreadable',
        osCode: errorCode(error) ?? null,
      },
    })
  }
}

async function readWorkflowInput(values) {
  if (values.file === undefined) {
    throw new XhsError('USAGE_ERROR', '--file <script.mjs> is required', {
      details: { option: '--file', reason: 'required' },
    })
  }
  const source = await readBufferFile(values.file, 'workflow source', '--file')
  let paramsSchema
  if (values['params-schema'] !== undefined) {
    const schemaPath = resolve(values['params-schema'])
    const schemaText = await readUtf8File(
      schemaPath,
      'params schema',
      '--params-schema',
      'INVALID_PARAMS',
    )
    paramsSchema = parseJsonText(schemaText, '--params-schema', {
      option: '--params-schema',
      path: schemaPath,
      stage: 'validate_input',
    })
  }
  return { source, paramsSchema }
}

async function readParamsInput(values) {
  if (values.params !== undefined && values['params-file'] !== undefined) {
    throw new XhsError('INVALID_PARAMS', 'Pass either --params or --params-file, not both', {
      details: {
        fields: ['--params', '--params-file'],
        reason: 'mutually_exclusive',
      },
    })
  }
  if (values.params !== undefined) {
    const parsedParams = parseJsonText(values.params, '--params', { option: '--params' })
    return { params: values.params, parsedParams }
  }
  if (values['params-file'] !== undefined) {
    const paramsPath = resolve(values['params-file'])
    const paramsText = await readUtf8File(
      paramsPath,
      'params file',
      '--params-file',
      'INVALID_PARAMS',
    )
    const parsedParams = parseJsonText(paramsText, '--params-file', {
      option: '--params-file',
      path: paramsPath,
    })
    return { paramsFile: values['params-file'], parsedParams }
  }
  return { parsedParams: {} }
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
    throw new XhsError('USAGE_ERROR', 'Invalid command-line options', {
      cause: error,
      details: {
        reason: 'option_parse_failed',
        parseMessage: textPreview(errorMessage(error), 1024),
      },
    })
  }

  const positionals = parsed.positionals
  if (positionals.length === 0 && parsed.values.help !== true) {
    throw new XhsError('USAGE_ERROR', 'A command is required', {
      details: { reason: 'command_required', supportedCommands: SUPPORTED_COMMANDS },
    })
  }

  const command = positionals[0] ?? 'help'
  if (!Object.hasOwn(COMMAND_OPTIONS, command)) {
    throw new XhsError('USAGE_ERROR', `Unknown command "${truncateText(command, 100)}"`, {
      details: {
        reason: 'unknown_command',
        command: truncateText(command, 100),
        supportedCommands: SUPPORTED_COMMANDS,
      },
    })
  }
  const allowedOptions = new Set([...GLOBAL_OPTIONS, ...COMMAND_OPTIONS[command]])
  for (const key of Object.keys(parsed.values)) {
    if (!allowedOptions.has(key)) {
      throw new XhsError('USAGE_ERROR', `Option --${key} is not valid for command "${command}"`, {
        details: {
          reason: 'option_not_allowed_for_command',
          option: `--${key}`,
          command,
        },
      })
    }
  }

  const isHelp = command === 'help' || parsed.values.help === true
  if (isHelp) {
    if (positionals.length > 2) {
      throw new XhsError('USAGE_ERROR', 'Too many arguments for help', {
        details: { reason: 'wrong_positional_count', command: 'help', maximum: 2, actual: positionals.length },
      })
    }
    return { command: 'help', positionals, values: parsed.values, isHelp }
  }

  const requiresName = ['versions', 'show', 'save', 'replace', 'run'].includes(command)
  const expectedMinimum = requiresName ? 2 : 1
  const expectedMaximum = requiresName ? 2 : 1
  if (positionals.length < expectedMinimum || positionals.length > expectedMaximum) {
    throw new XhsError(
      'USAGE_ERROR',
      requiresName && positionals.length < 2
        ? `Command "${command}" requires a workflow name`
        : `Wrong number of positional arguments for command "${command}"`,
      {
        details: {
          reason: requiresName && positionals.length < 2 ? 'workflow_name_required' : 'wrong_positional_count',
          command,
          minimum: expectedMinimum,
          maximum: expectedMaximum,
          actual: positionals.length,
        },
      },
    )
  }
  return { command, positionals, values: parsed.values, isHelp }
}

function configFromValues(values) {
  return resolveRuntimeConfig({
    storeRoot: values['store-root'],
    site: values.site,
    browserCodeTool: values['browser-code-tool'],
    playwrightCli: values['playwright-cli'],
    playwrightSession: values['playwright-session'],
    chromeProfile: values['chrome-profile'],
  })
}

function inferOptionValue(argv, name) {
  const flag = `--${name}`
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === flag && index + 1 < argv.length) return argv[index + 1]
    if (argument.startsWith(`${flag}=`)) return argument.slice(flag.length + 1)
  }
  return undefined
}

function inferCommand(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--') {
      return argv[index + 1] ?? 'xhs'
    }
    if (argument === '-h' || argument === '--help') continue
    if (argument.startsWith('--')) {
      const equalsIndex = argument.indexOf('=')
      const name = equalsIndex < 0 ? argument.slice(2) : argument.slice(2, equalsIndex)
      if (equalsIndex < 0 && OPTIONS_WITH_VALUES.has(name)) index += 1
      continue
    }
    if (argument.startsWith('-')) continue
    return truncateText(argument, 100)
  }
  return 'xhs'
}

function envelopeContext(argv, parsed) {
  const command = parsed?.positionals?.[0] ?? inferCommand(argv)
  const requestedSite = parsed?.values?.site ?? inferOptionValue(argv, 'site') ?? process.env.XHS_SITE
  const site = typeof requestedSite === 'string' &&
    requestedSite.length <= 100 &&
    SAFE_SLUG_PATTERN.test(requestedSite)
    ? requestedSite
    : 'xiaohongshu'
  return { command: textPreview(command, 100), site }
}

async function dispatch(parsed) {
  const { command, positionals, values } = parsed
  const config = configFromValues(values)
  const manager = new WorkflowManager({ storeRoot: config.storeRoot, site: config.site })

  if (command === 'list') {
    const result = await manager.list()
    return {
      command,
      site: config.site,
      data: { storeRoot: result.storeRoot, workflows: result.workflows },
    }
  }

  if (command === 'install') {
    const installed = await installBundledWorkflows(manager)
    return { command, site: config.site, data: installed }
  }

  const name = positionals[1]

  if (command === 'versions') {
    const versions = await manager.versions(name)
    return { command, site: config.site, data: { name, versions } }
  }

  if (command === 'show') {
    const version = values.version === undefined ? undefined : parseVersion(values.version)
    const result = await manager.show(name, { version })
    return {
      command,
      site: config.site,
      data: {
        name: result.name,
        version: result.version,
        manifest: result.manifest,
        source: result.source,
        path: result.path,
        manifestPath: result.manifestPath,
      },
    }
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
    return {
      command,
      site: config.site,
      data: {
        name: saved.name,
        version: saved.version,
        manifest: saved.manifest,
        path: saved.path,
        manifestPath: saved.manifestPath,
      },
    }
  }

  if (command === 'replace') {
    if (values.version === undefined) {
      throw new XhsError('INVALID_PARAMS', 'replace requires --version <N>', {
        stage: 'validate_input',
        details: { field: '--version', command: 'replace', reason: 'required' },
      })
    }
    const version = parseVersion(values.version, '--version')
    const { source, paramsSchema } = await readWorkflowInput(values)
    const replaced = await manager.replace(name, {
      version,
      source,
      description: values.description,
      risk: values.risk,
      tags: values.tag,
      paramsSchema,
    })
    return {
      command,
      site: config.site,
      data: {
        name: replaced.name,
        version: replaced.version,
        manifest: replaced.manifest,
        path: replaced.path,
        manifestPath: replaced.manifestPath,
      },
    }
  }

  if (command === 'run') {
    const paramsInput = await readParamsInput(values)
    const version = values.version === undefined ? undefined : parseVersion(values.version, '--version')
    const timeoutMs = values['timeout-ms'] === undefined
      ? undefined
      : parsePositiveInteger(values['timeout-ms'], '--timeout-ms', 'validate_params')
    const result = await executeWorkflow({
      manager,
      name,
      version,
      ...paramsInput,
      timeoutMs,
      confirmWrite: values['confirm-write'] === true,
      browserCodeTool: config.browserCodeTool,
      playwrightCli: config.playwrightCli,
      playwrightSession: config.playwrightSession,
      chromeProfilePath: config.chromeProfilePath,
    })
    const { execution, workflow } = result
    return {
      command,
      site: config.site,
      data: {
        name: workflow.name,
        version: workflow.version,
        sourceSha256: workflow.manifest.sourceSha256,
        path: workflow.path,
        result: execution.result,
        logs: execution.logs,
        ...(execution.screenshot === undefined ? {} : { screenshot: execution.screenshot }),
        ...(execution.error === undefined ? {} : { error: execution.error }),
      },
    }
  }

  throw new XhsError('USAGE_ERROR', `Unknown command "${truncateText(command, 100)}"`, {
    details: { reason: 'unknown_command', command: truncateText(command, 100), supportedCommands: SUPPORTED_COMMANDS },
  })
}

export async function runCli(argv) {
  if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-v')) {
    process.stdout.write(`${PACKAGE_VERSION}\n`)
    process.exitCode = 0
    return
  }

  let parsed
  try {
    parsed = parseCommand(argv)
    if (parsed.isHelp) {
      process.stdout.write(HELP_TEXT)
      process.exitCode = 0
      return
    }
    const outcome = await dispatch(parsed)
    writeJsonDocument(createSuccessEnvelope(outcome.command, outcome.site, outcome.data))
    process.exitCode = 0
  } catch (error) {
    const context = envelopeContext(argv, parsed)
    writeJsonDocument(createErrorEnvelope(context.command, context.site, error))
    process.exitCode = exitCodeForError(error)
  }
}
