import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { XhscliError } from './errors.js'
import { assertSafeSlug } from './utils.js'

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

function expandHome(value, homeDirectory) {
  if (value === '~') return homeDirectory
  if (value.startsWith('~/')) return join(homeDirectory, value.slice(2))
  return value
}

function resolveUserPath(value, cwd, homeDirectory) {
  const expanded = expandHome(value, homeDirectory)
  return isAbsolute(expanded) ? expanded : resolve(cwd, expanded)
}

export function resolveRuntimeConfig(options = {}) {
  const env = options.env ?? process.env
  const cwd = resolve(options.cwd ?? process.cwd())
  const homeDirectory = env.HOME?.trim() ? resolve(cwd, env.HOME) : homedir()
  const dshHomeValue = firstNonEmpty(env.DSH_HOME) ?? join(homeDirectory, '.dsh')
  const dshHome = resolveUserPath(dshHomeValue, cwd, homeDirectory)
  const storeRootValue = firstNonEmpty(options.storeRoot, env.XHSCLI_STORE_ROOT) ?? join(dshHome, 'browser-workflows')
  const storeRoot = resolveUserPath(storeRootValue, cwd, homeDirectory)
  const site = assertSafeSlug(firstNonEmpty(options.site, env.XHSCLI_SITE) ?? 'xiaohongshu', 'site')
  const browserCodeTool = expandHome(
    firstNonEmpty(options.browserCodeTool, env.BROWSER_CODE_TOOL_BIN) ?? 'browser-code-tool',
    homeDirectory,
  )
  const playwrightCli = firstNonEmpty(options.playwrightCli, env.PLAYWRIGHT_CLI_BIN) ?? 'playwright-cli'
  const playwrightSession = firstNonEmpty(options.playwrightSession, env.PLAYWRIGHT_CLI_SESSION) ?? 'xhs'
  const chromeProfileValue = firstNonEmpty(options.chromeProfile, env.XHSCLI_CHROME_PROFILE)
    ?? join(dshHome, 'playwright', 'profiles', site)
  const chromeProfilePath = resolveUserPath(chromeProfileValue, cwd, homeDirectory)

  if (browserCodeTool === '') {
    throw new XhscliError('INVALID_PARAMS', 'browser-code-tool command must not be empty', {
      stage: 'validate_input',
      details: { field: 'browser-code-tool', reason: 'non_empty_required' },
    })
  }
  return {
    dshHome,
    storeRoot,
    site,
    browserCodeTool,
    playwrightCli,
    playwrightSession,
    chromeProfilePath,
  }
}
