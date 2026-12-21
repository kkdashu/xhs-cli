# xhscli

`xhscli` is a DeepSeek Harness workflow manager and command-line interface for site-aggregated browser automations. It currently targets the `xiaohongshu` site while keeping its storage and manager core generic over site slug.

The manager owns workflow definitions, metadata, versioned history, discovery, and replay. Normal publication is append-only, with an explicit development-time escape hatch for replacing one named version in place. Every version is one complete executable JavaScript ES module with the `browser-code-tool` shape:

```js
export default async function run({ task, page, params, log }) {
  // Browser actions and assertions
  return { status: 'ok' }
}
```

There is no step engine, node graph, workflow DSL, run database, or model call in `xhscli`. Browser execution remains owned by the separate execution-only `browser-code-tool` repository. `xhscli` loads one complete saved module and delegates that file to `browser-code-tool run`.

## Install

Requires Node.js 20 or newer.

```sh
npm install
npm link
xhscli --help
```

The package has no runtime dependencies. `npm link` exposes the `xhscli` binary globally.

## Configuration

The default store root is `$DSH_HOME/browser-workflows`, and `DSH_HOME` defaults to `~/.dsh`. Workflow data is never written into this repository or the browser executor repository.

| Setting | Global option | Environment | Default |
|---|---|---|---|
| Store root | `--store-root <path>` | `XHSCLI_STORE_ROOT` | `$DSH_HOME/browser-workflows` |
| Site slug | `--site <slug>` | `XHSCLI_SITE` | `xiaohongshu` |
| Browser executor | `--browser-code-tool <path>` | `BROWSER_CODE_TOOL_BIN` | `browser-code-tool` |
| ego executable | `--ego-browser <path>` | `EGO_BROWSER_BIN` | executor default |
| ego profile | `--profile-id <id>` | `EGO_PROFILE_ID` | existing default profile |

Command-line options override environment variables. A `--browser-code-tool` or `BROWSER_CODE_TOOL_BIN` value ending in `.js`, `.mjs`, or `.cjs` is run with the current Node.js executable. Other values are launched as executables from `PATH` or by path.

When an ego executable or profile is configured, `xhscli` passes the flags before the executor's `run` subcommand, as required:

```text
browser-code-tool --ego-browser <path> --profile-id <id> run <workflow.mjs> ...
```

## Store Format

```text
$DSH_HOME/browser-workflows/
  sites/
    <site>/
      .locks/
      workflows/
        <name>/
          metadata.json
          versions/
            <n>/
              manifest.json
              workflow.mjs
```

- The site, workflow names, and stored names use `^[a-z0-9]+(?:-[a-z0-9]+)*$`.
- Versions are positive contiguous integers. Saving an existing name publishes the next version and never overwrites an old one. `xhscli replace` is the only command that deliberately updates an existing version.
- `metadata.json` stores the site, workflow name, ordered version list, latest version, and timestamps.
- `manifest.json` records `schemaVersion`, `site`, `name`, `version`, `description`, `risk` (`read` or `write`), `tags`, optional `paramsSchema`, `sourceSha256`, `sourceBytes`, `createdAt`, and `updatedAt` for versions modified through `replace`.
- `workflow.mjs` is the complete workflow source. Its exact bytes are SHA-256 checked against the manifest on every list, version, show, or run lookup.

Saves and replacements are serialized with the same cross-process directory lock. Version files are written durably into a staging directory, swapped into place, and then published by an atomic metadata-file replacement. A source is syntax-checked as an ES module before publication. Missing versions, invalid sources, and missing, mismatched, or corrupt manifests or source hashes are rejected instead of silently repaired.

This store contains no credentials, run history, params, or execution logs.

## Commands

```sh
xhscli list [--json]
xhscli versions <name> [--json]
xhscli show <name> [--version N] [--json]
xhscli save <name> --file script.mjs \
  [--description text] [--risk read|write] \
  [--tag <tag>]... [--params-schema file] [--json]
xhscli replace <name> --version N --file script.mjs \
  [--description text] [--risk read|write] \
  [--tag <tag>]... [--params-schema file] [--json]
xhscli run <name> [--version N] \
  [--params '<json>' | --params-file file] \
  [--timeout-ms N] [--json]
```

### Discover

```sh
xhscli list --json
xhscli versions xhs-workflow-name --json
xhscli show xhs-workflow-name --version 1 --json
```

`list --json` and `versions --json` return manifests with validation applied. `show --json` additionally returns the exact `source` and stored file `path`.

### Save

```sh
xhscli save xhs-workflow-name \
  --file ./workflow.mjs \
  --description "Search Xiaohongshu and extract posts" \
  --risk read \
  --tag xiaohongshu --tag search \
  --params-schema ./params.schema.json \
  --json
```

`risk` defaults to `read`. Tags are repeatable and deduplicated. The `--file` bytes are stored unchanged, and every call creates a new version.

### Replace

```sh
xhscli replace xhs-workflow-name \
  --version 1 \
  --file ./workflow.mjs \
  --description "Updated development baseline" \
  --json
```

`replace` is an explicit development-time escape hatch, not the normal publication path. It validates the workflow slug, requires an existing `--version N`, validates the existing manifest and source integrity, syntax-checks the new module, preserves the version number, recomputes `sourceSha256` and `sourceBytes`, adds or updates the manifest `updatedAt`, and updates metadata `updatedAt` while preserving `createdAt`. Omitted description, risk, tag, and params-schema options preserve the existing manifest values. The updated version directory is staged and swapped under the same cross-process lock and durable atomic-write rules as `save`. Saving changed workflows should still use `xhscli save` so history remains append-only.

### Run

```sh
xhscli run xhs-workflow-name --json
xhscli run xhs-workflow-name --version 1 \
  --params '{"keyword":"周末去哪玩"}' \
  --timeout-ms 120000 --json
```

`xhscli` passes the persisted `workflow.mjs` path to the execution-only executor and preserves the executor's canonical `result`, `logs`, optional `error`, and optional `screenshot`. `run --json` emits those fields at the top level with the resolved site, name, version, and `sourceSha256`. The process exits `0` only when the executor exits `0` and reports `ok: true`.

With a local JavaScript executor checkout, configure it explicitly:

```sh
xhscli --browser-code-tool /path/to/browser-code-tool/packages/cli/dist/index.js \
  run xhs-workflow-name --json
```

## Agent Flow

The included DSH skill at [skills/xhscli/SKILL.md](skills/xhscli/SKILL.md) implements this flow:

1. Discover with `xhscli list --json`.
2. Inspect risk, params schema, version, and source with `xhscli show <name> --json`.
3. Execute with `xhscli run <name> --json`, optionally pinning `--version` and supplying JSON params.

Install the skill into a Harness home with:

```sh
mkdir -p "${DSH_HOME:-$HOME/.dsh}/skills/xhscli"
cp skills/xhscli/SKILL.md "${DSH_HOME:-$HOME/.dsh}/skills/xhscli/SKILL.md"
```

Agents should not write the workflow store directly or call `browser-code-tool` directly for a saved workflow.

## Migration

Existing generated workflows are imported into the real user store, not committed here. The preferred migration commands are:

```sh
xhscli save search-popular-first-level-comments \
  --file /tmp/bct-xhs-acceptance-20261221/scripts/xiaohongshu-popular-first-level-comments/v1.mjs \
  --description "Search Xiaohongshu popular posts and extract five unique notes with first-level comments" \
  --risk read \
  --tag xiaohongshu --tag search --tag comments --tag popular \
  --json

xhscli save search-keyword-posts-comments \
  --file /tmp/xhs-weekend-script.mjs \
  --description "Search Xiaohongshu by keyword and extract five unique posts with post content and first-level comments" \
  --risk read \
  --tag xiaohongshu --tag search --tag comments --tag keyword \
  --params-schema migrations/xhs-weekend-script.params.schema.json \
  --json
```

The first source has SHA-256 `cceecbbe1d9469d48a812d97c700955612424e41c987ec4c199ad3ab7649f2e6` and is stored byte-for-byte unchanged. The second is optional when its `/tmp` source exists; its schema documents the optional `keyword`, `expandReplies`, and `limit` parameters, with normalized `limit` defaults `{posts: 5, comments: 10, replies: 20}` and caps `{posts: 10, comments: 30, replies: 50}`, plus the workflow's `周末去哪玩` default. `limit.media` is intentionally absent and rejected by the schema because media is never capped.

Posts, top-level comments, and replies are the only limited collections and each reports its effective limit, returned count, known total or displayed count, and truncation flag. Every selected post returns its complete media collection: `media.returned` equals `media.total`, `media.truncated` is `false`, and no `media.limit` field is emitted. Each media item includes an absolute full URL, index, type (`image`, `video`, or `live-photo`), media ID, poster and thumbnail URLs when exposed, width, height, duration when available, and the live-photo flag, with `null` for genuinely absent metadata. Reply expansion completeness is reported separately from reply limit truncation so a fully expanded comment can still have a deliberately capped reply array.

An explicitly authorized development iteration of an existing baseline can be applied in place with `xhscli replace <name> --version N --file <script.mjs> --json`; this preserves the version number instead of creating a new one.

By default these commands write beneath `~/.dsh/browser-workflows/sites/xiaohongshu/workflows/`. No migrated `workflow.mjs`, manifest, metadata, run output, or credential belongs in Git.

## Verification

```sh
npm run check
```

The suite uses Node's built-in test runner. Store tests cover root/site isolation, slug and version validation, append-only allocation, explicit in-place replacement, atomic publication, cross-process locking, syntax validation, and manifest/hash integrity. CLI tests use a fake JavaScript `browser-code-tool` entry to cover save, replace, list, versions, show, run, params files, ego/profile flag order, stable JSON, preserved failure output, and exit codes.
