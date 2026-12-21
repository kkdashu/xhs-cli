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
  assert.equal('egoBrowserPath' in defaults, false)
  assert.equal('profileId' in defaults, false)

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
      EGO_BROWSER_BIN: '/env/ego-browser',
      EGO_PROFILE_ID: 'env-profile',
    },
    storeRoot: 'cli-store',
    site: 'cli-site',
    browserCodeTool: 'cli-executor.js',
    egoBrowser: '/cli/ego-browser',
    profileId: 'cli-profile',
  })
  assert.equal(explicit.storeRoot, resolve('/tmp/project/cli-store'))
  assert.equal(explicit.site, 'cli-site')
  assert.equal(explicit.browserCodeTool, 'cli-executor.js')
  assert.equal(explicit.egoBrowserPath, '/cli/ego-browser')
  assert.equal(explicit.profileId, 'cli-profile')
})
