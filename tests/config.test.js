import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { resolveRuntimeConfig } from '../src/config.js'

test('runtime config defaults the store under DSH_HOME and honors overrides', () => {
  const defaults = resolveRuntimeConfig({
    cwd: '/tmp/project',
    env: { HOME: '/tmp/home', DSH_HOME: '/tmp/dsh' },
  })
  assert.equal(defaults.dshHome, resolve('/tmp/dsh'))
  assert.equal(defaults.storeRoot, resolve('/tmp/dsh/browser-workflows'))
  assert.equal(defaults.site, 'xiaohongshu')
  assert.equal(defaults.browserCodeTool, 'browser-code-tool')
  assert.equal(defaults.playwrightCli, 'playwright-cli')
  assert.equal(defaults.playwrightSession, 'xhs')
  assert.equal(defaults.chromeProfilePath, resolve('/tmp/dsh/playwright/profiles/xiaohongshu'))

  const homeDefault = resolveRuntimeConfig({
    cwd: '/tmp/project',
    env: { HOME: '/tmp/home' },
  })
  assert.equal(homeDefault.storeRoot, resolve('/tmp/home/.dsh/browser-workflows'))

  const explicit = resolveRuntimeConfig({
    cwd: '/tmp/project',
    env: {
      HOME: '/tmp/home',
      DSH_HOME: '/tmp/dsh',
      XHSCLI_STORE_ROOT: 'env-store',
      XHSCLI_SITE: 'env-site',
      BROWSER_CODE_TOOL_BIN: 'env-executor.mjs',
      PLAYWRIGHT_CLI_BIN: '/env/playwright-cli',
      PLAYWRIGHT_CLI_SESSION: 'env-session',
      XHSCLI_CHROME_PROFILE: '/env/chrome-profile',
    },
    storeRoot: 'cli-store',
    site: 'cli-site',
    browserCodeTool: 'cli-executor.js',
    playwrightCli: '/cli/playwright-cli',
    playwrightSession: 'cli-session',
    chromeProfile: '/cli/chrome-profile',
  })
  assert.equal(explicit.storeRoot, resolve('/tmp/project/cli-store'))
  assert.equal(explicit.site, 'cli-site')
  assert.equal(explicit.browserCodeTool, 'cli-executor.js')
  assert.equal(explicit.playwrightCli, '/cli/playwright-cli')
  assert.equal(explicit.playwrightSession, 'cli-session')
  assert.equal(explicit.chromeProfilePath, '/cli/chrome-profile')
})
