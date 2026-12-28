# xhs-cli

[![Check](https://github.com/kkdashu/xhs-cli/actions/workflows/check.yml/badge.svg)](https://github.com/kkdashu/xhs-cli/actions/workflows/check.yml)

`xhs-cli` provides the `xhs` command, an agent-first workflow manager and CLI for versioned Xiaohongshu browser automations owned by DeepSeek Harness. The CLI has one operating mode: every command except `help`, `--help`, and `--version` emits exactly one canonical JSON document on stdout, for both success and failure.

The repository bundles fifteen distinct Xiaohongshu workflows, each at version 1: nine read-only workflows and six explicitly approved write workflows. The executable sources live under `workflows/xiaohongshu/` and are declared by `workflows/bundle.json`. Run `xhs install` to populate an empty Harness store, then use `xhs list` to discover the live inventory instead of assuming a name or version exists:

| Workflow | Use it for | Boundary |
|---|---|---|
| `authorize-session` | Open the Xiaohongshu creator login through Playwright CLI in a dedicated persistent Chrome profile and return only the cropped QR-code PNG when authorization is required. | No credential entry or account changes; after scanning, rerun it to verify the authenticated creator session. |
| `check-session` | Check Xiaohongshu session readiness, login or verification state, and an optional expected profile id. | Readiness only; does not perform login, verification, or account switching. |
| `search-keyword-posts-comments` | Discover and select unique posts by keyword, including complete uncapped media, metrics, comments, replies, and explicit limits. | Keyword discovery and multi-post selection. |
| `get-post-detail` | Reopen exactly one known post from its search context and verify the selected post id. | One known post; it does not search many posts or accept a different post as a fallback. |
| `get-account-info` | Read identity fields for the currently logged-in account only, including avatar variants, nickname, red id, bio, gender, profile location, and IP location. | Self identity only; does not accept another profile, return notes/stats/comments, or expose cookies or tokens. |
| `get-account-profile` | Read one logged-in or public Xiaohongshu profile and its recent visible notes. | One profile and recent notes; it does not perform keyword discovery. |
| `get-account-dashboard` | Read creator-center period metrics for the logged-in account and per-note views, comments, likes, collects, and shares from the note manager. | Read-only creator analytics for the current account; period totals and note-manager metrics may update at different times, and unavailable analytics are returned as `null` with limitations. |
| `get-comment-inbox` | Read comments across recent own notes from the creator comment manager, expand reply threads, mark owner replies, and return exact comment ids. | Read-only comment triage for selected own notes; does not reply, like, delete, or inspect another account's inbox. |
| `list-note-drafts` | List every browser-local draft for the current Xiaohongshu account across video, image, article, and audio stores, with complete content, tags, uncapped media, kind filtering, newest-first sorting, and explicit draft pagination. | Read-only; does not boot the draft editor or autosave drafts. Media inside each returned draft is never independently capped. |
| `delete-note` | Permanently delete exactly one published Xiaohongshu note by exact `noteId` and optional `expectedTitle`, after locating the exact creator-center card and confirming its delete control. | Public removal side effect; `dryRun` defaults to `true`, and `dryRun:false` requires explicit approval plus `--confirm-write`. Not for browser-local drafts; use `delete-note-draft` for drafts. |
| `delete-note-draft` | Permanently delete exactly one draft by `draftId` and optional `kind`, after verifying the record, UI item, delete control, and post-delete absence window. | Browser-local destructive side effect; `dryRun` defaults to `true`, and `dryRun:false` requires explicit approval plus `--confirm-write`. Never publishes or edits a note. |
| `edit-note` | Edit exactly one published image note by exact `noteId`, replacing title, complete content, and topics while preserving its media. | Public update side effect; `dryRun` defaults to `true`, and `dryRun:false` requires explicit approval plus `--confirm-write`. Not for new publication, draft saves, media replacement, video/long-form content, or comments. |
| `save-note-draft` | Validate a complete image-note payload and save one unpublished draft in the creator center's browser-local draft box. | Never publishes; `dryRun` defaults to `true`, and `dryRun:false` requires explicit approval plus `--confirm-write`. Not for immediate publication, edits, video, long-form articles, or comments. |
| `publish-note` | Validate and immediately publish one new image note from the logged-in creator center, optionally attaching one published mini tool after exact AppID/name/slogan verification. | Public side effect; `dryRun` defaults to `true`, and `dryRun:false` requires explicit approval plus `--confirm-write`. If QR identity verification appears, returns `verification_required` with only the cropped QR PNG and never claims publication. Not for draft-only saves, edits, video/long-form content, or comments. |
| `reply-to-comment` | Reopen an exact post, verify one exact top-level comment or nested reply id, and reply with the supplied text. | Public side effect; `dryRun` defaults to `true`, and `dryRun:false` requires explicit approval plus `--confirm-write`. Not for top-level comments, likes, discovery, or approximate targets. |

Use the existing workflow that matches the capability instead of adding an alias or duplicating an existing workflow under another name. The nine read workflows declare `risk: "read"`; the six write workflows declare `risk: "write"`.

Each saved version is one executable JavaScript ES module with the `browser-code-tool` shape:

```js
export default async function run({ task, page, params, log }) {
  // Browser actions and assertions
  return { status: 'ok' }
}
```

There is no step engine, node graph, workflow DSL, run database, or model call in `xhs`. Browser execution remains owned by `browser-code-tool`; `xhs` validates the stored module and delegates its path to that executor.

## Install

Requires Node.js 20 or newer and Playwright CLI (`npm install -g @playwright/cli`).

```sh
git clone https://github.com/kkdashu/xhs-cli.git
cd xhs-cli
npm install
npm link
xhs install
xhs list
xhs --help
```

The package has no npm runtime dependencies. `npm link` exposes the `xhs` binary globally, and Playwright CLI owns the persistent Chrome process. `xhs install` imports every missing bundled workflow version into the configured Harness store. It is idempotent: matching installed versions are skipped, while an existing version with different source or metadata fails with `BUNDLED_WORKFLOW_CONFLICT` and is never overwritten.

## Configuration

The default store root is `$DSH_HOME/browser-workflows`, and `DSH_HOME` defaults to `~/.dsh`. Workflow data is never written into this repository or the browser executor repository.

| Setting | Global option | Environment | Default |
|---|---|---|---|
| Store root | `--store-root <path>` | `XHS_STORE_ROOT` | `$DSH_HOME/browser-workflows` |
| Site slug | `--site <slug>` | `XHS_SITE` | `xiaohongshu` |
| Browser executor | `--browser-code-tool <path>` | `BROWSER_CODE_TOOL_BIN` | `browser-code-tool` |
| Playwright CLI | `--playwright-cli <path>` | `PLAYWRIGHT_CLI_BIN` | `playwright-cli` |
| Playwright session | `--playwright-session <name>` | `PLAYWRIGHT_CLI_SESSION` | `xhs` |
| Chrome profile | `--chrome-profile <path>` | `XHS_CHROME_PROFILE` | `$DSH_HOME/playwright/profiles/<site>` |

Command-line options override environment variables. A `--browser-code-tool` or `BROWSER_CODE_TOOL_BIN` value ending in `.js`, `.mjs`, or `.cjs` is run with the current Node.js executable. Other values are launched as executables from `PATH` or by path.

`xhs` always selects the execution-only `playwright-cli` runtime and passes the session and dedicated Chrome profile before the executor's `run` subcommand:

```text
browser-code-tool --runtime playwright-cli --playwright-cli <path> \
  --playwright-session xhs --chrome-profile <profile-dir> run <workflow.mjs> ...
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
- Versions are positive contiguous integers. `save` is append-only and publishes the next version. `replace` is the explicit development-time command that updates one existing version in place.
- `metadata.json` stores schema version, site, workflow name, ordered versions, latest version, and timestamps.
- `manifest.json` records schema version, site, workflow name, version, description, `risk` (`read` or `write`), tags, optional `paramsSchema`, `sourceSha256`, `sourceBytes`, and timestamps.
- `workflow.mjs` is the exact saved source. Its byte count and SHA-256 digest are verified on every list, version, show, or run lookup.

Saves and replacements are serialized with a cross-process directory lock. New version content is written durably to a staging directory, swapped into place, and published with an atomic metadata update. Sources are syntax-checked as ES modules before publication. Missing workflows or versions, invalid source, malformed manifests, and source integrity failures are rejected instead of silently repaired.

The store contains no credentials, run history, parameters, or execution logs.

## JSON Contract

Every operational command writes exactly one JSON object to stdout and nothing to stderr. The process exits `0` only on a success envelope.

### Success

```json
{
  "ok": true,
  "command": "run",
  "site": "xiaohongshu",
  "data": {},
  "warnings": []
}
```

The top-level fields are always present in the order `ok`, `command`, `site`, `data`, and `warnings`.

### Failure

```json
{
  "ok": false,
  "command": "run",
  "site": "xiaohongshu",
  "error": {
    "code": "WORKFLOW_EXECUTION_FAILED",
    "message": "Workflow execution failed",
    "stage": "execute_workflow",
    "retryable": false,
    "hint": "Inspect error.details.executorError, bounded logs, and screenshot context; retry if appropriate, or repair the workflow source and use `xhs replace` for this version.",
    "details": {}
  }
}
```

Every error object contains stable `code`, concise `message`, `stage`, boolean `retryable`, actionable `hint`, and machine-readable `details`. Handled failures are serialized to stdout as this envelope; no stack trace is written to stderr. Executor previews, logs, and error values are bounded and common credential patterns are redacted.

### Exit Codes

| Exit | Error codes |
|---:|---|
| `0` | Success |
| `1` | `INTERNAL_ERROR` |
| `2` | `USAGE_ERROR`, `INVALID_WORKFLOW_NAME`, `INVALID_PARAMS` |
| `3` | `WORKFLOW_NOT_FOUND`, `VERSION_NOT_FOUND` |
| `4` | `INVALID_WORKFLOW_SOURCE`, `MANIFEST_INVALID`, `SOURCE_HASH_MISMATCH`, `BUNDLED_WORKFLOW_CONFLICT` |
| `5` | `STORE_IO_ERROR`, `LOCK_TIMEOUT` |
| `6` | `EXECUTOR_NOT_FOUND`, `EXECUTOR_SPAWN_FAILED`, `EXECUTOR_TIMEOUT`, `EXECUTOR_PROTOCOL_ERROR` |
| `7` | `WORKFLOW_EXECUTION_FAILED` |
| `8` | `APPROVAL_REQUIRED` |

### Error Codes

| Code | Retryable | Agent action |
|---|---|---|
| `USAGE_ERROR` | `false` | Correct the invocation from `error.details` or `xhs --help`. |
| `INVALID_WORKFLOW_NAME` | `false` | Use the slug pattern in `details`, or list valid names. |
| `INVALID_PARAMS` | `false` | Correct the option, JSON, schema, or file path identified in `details`. |
| `WORKFLOW_NOT_FOUND` | `false` | Run `xhs list`; `details.availableWorkflows` contains safe available names. |
| `VERSION_NOT_FOUND` | `false` | Run `xhs versions <name>`; `details.availableVersions` lists valid versions. |
| `INVALID_WORKFLOW_SOURCE` | `false` | Fix the reported syntax line or source-size issue, then retry. |
| `MANIFEST_INVALID` | `false` | Do not execute. Repair or restore the manifest, then verify with `xhs show`. |
| `SOURCE_HASH_MISMATCH` | `false` | Do not execute. Repair or restore source or manifest, then verify with `xhs show`. |
| `BUNDLED_WORKFLOW_CONFLICT` | `false` | Inspect `details.conflicts`; do not overwrite automatically. Review the installed workflow before using `xhs replace` or `xhs save`. |
| `STORE_IO_ERROR` | `false` | Check the operation, path, permissions, and OS code in `details`, then retry. |
| `LOCK_TIMEOUT` | `true` | Retry after the active writer finishes; reduce concurrency if needed. |
| `EXECUTOR_NOT_FOUND` | `false` | Configure an existing executor command or entry path from `details.executor`. |
| `EXECUTOR_SPAWN_FAILED` | `false` | Inspect `details.executor` and the OS error, verify executability, then retry. |
| `EXECUTOR_TIMEOUT` | `true` | Increase `--timeout-ms` or reduce workflow scope, then retry. |
| `EXECUTOR_PROTOCOL_ERROR` | `false` | Repair the executor to emit one valid JSON result object; inspect bounded previews in `details`. |
| `WORKFLOW_EXECUTION_FAILED` | executor-defined, default `false` | Inspect `details.executorError`, result, bounded logs, and screenshot context, then retry or repair with `replace`. |
| `APPROVAL_REQUIRED` | `false` | Show the exact workflow, version, parameters, and target in `details` to the owner; rerun with `--confirm-write` only after explicit approval, or use `dryRun:true`. |

## Commands

```sh
xhs list
xhs versions <name>
xhs show <name> [--version N]
xhs save <name> --file script.mjs \
  [--description text] [--risk read|write] \
  [--tag <tag>]... [--params-schema file]
xhs replace <name> --version N --file script.mjs \
  [--description text] [--risk read|write] \
  [--tag <tag>]... [--params-schema file]
xhs install
xhs run <name> [--version N] \
  [--params '<json>' | --params-file file] [--timeout-ms N] \
  [--confirm-write]
xhs help
xhs --help
xhs --version
```

There is no output-mode switch. JSON is the only format for operational commands. Running without a command is a `USAGE_ERROR`; `help`, `--help`, and `--version` remain ordinary discovery output.

### List, Versions, And Show

```sh
xhs list
xhs versions get-account-profile
xhs show get-account-profile --version 1
```

- `list.data` contains `{ storeRoot, workflows }`. Each workflow is its validated latest manifest plus stored `path`.
- `versions.data` contains `{ name, versions }` with validated manifests in ascending version order.
- `show.data` contains `{ name, version, manifest, source, path, manifestPath }`.

### Install Bundled Workflows

```sh
xhs install
```

`install.data` contains the configured `storeRoot` and `site`, bundle metadata, a `summary` with `total`, `installed`, and `skipped`, and one result per bundled workflow with `name`, `version`, `status` (`installed` or `already_installed`), `path`, and `manifestPath`.

Installation is all-or-nothing for conflicts: `xhs` checks every installed bundled name before writing anything. If a matching version is present it is skipped. If the same workflow has a different version-1 source, description, risk, tags, or params schema, the command exits with `BUNDLED_WORKFLOW_CONFLICT` and installs nothing.

### Save

```sh
xhs save search-keyword-posts-comments \
  --file ./workflow.mjs \
  --description "Search Xiaohongshu by keyword and return posts, media, comments, and replies" \
  --risk read \
  --tag xiaohongshu --tag search --tag comments --tag keyword \
  --params-schema migrations/xhs-weekend-script.params.schema.json
```

`risk` defaults to `read`. Tags are repeatable, trimmed, and deduplicated. `--file` bytes are stored unchanged and syntax-checked. Saving an existing name allocates and publishes the next version without overwriting history. `save.data` contains `{ name, version, manifest, path, manifestPath }`.

### Replace

```sh
xhs replace search-keyword-posts-comments \
  --version 1 \
  --file ./workflow.mjs \
  --description "Updated development baseline"
```

`replace` is an explicit development-time escape hatch, not normal publication. It requires an existing version, verifies the existing manifest and source integrity, syntax-checks the replacement, preserves the version number and `createdAt`, recomputes source hash and bytes, and updates manifest/metadata `updatedAt`. Omitted description, risk, tag, and params-schema options preserve existing values. The swapped version is staged under the same lock and durable-write rules as `save`. `replace.data` has the same shape as `save.data`.

### Run

```sh
xhs run check-session --params '{}'

xhs run get-account-profile \
  --params '{"limit":{"notes":3}}'

xhs run get-account-dashboard --version 1 \
  --params '{"period":"7d","limit":{"notes":20}}' \
  --timeout-ms 180000

xhs run get-comment-inbox --version 1 \
  --params '{"limit":{"notes":10,"comments":1000}}' \
  --timeout-ms 180000

xhs run authorize-session --version 1 \
  --params '{}' \
  --timeout-ms 180000

xhs run search-keyword-posts-comments --version 1 \
  --params '{"keyword":"周末去哪玩"}' \
  --timeout-ms 180000

xhs run get-post-detail --version 1 \
  --params '{"postId":"<returned id>","searchKeyword":"周末去哪玩","limit":{"comments":2,"replies":2}}' \
  --timeout-ms 180000

xhs run list-note-drafts --version 1 \
  --params '{"kind":"image","limit":{"drafts":10}}' \
  --timeout-ms 180000

xhs run delete-note --version 1 \
  --params '{"noteId":"<exact published note id>","expectedTitle":"<exact title>","dryRun":true}' \
  --timeout-ms 180000

xhs run delete-note-draft --version 1 \
  --params '{"draftId":"<exact returned draft id>","kind":"image","dryRun":true}' \
  --timeout-ms 180000
```

`xhs` validates the stored source and passes its path to the executor. On success, `run.data` contains:

```json
{
  "name": "search-keyword-posts-comments",
  "version": 1,
  "sourceSha256": "<resolved source hash>",
  "path": "<stored workflow.mjs path>",
  "result": {},
  "logs": ["..."],
  "screenshot": {}
}
```

`screenshot` is omitted when the executor does not provide it. The executor receives `--timeout-ms` when supplied. `xhs` also enforces a parent-side hard timeout five seconds beyond that value to contain a hung executor.

If the executor reports `ok: false`, exits unsuccessfully despite reporting success, or reports `RUN_TIMEOUT`, `xhs` returns a structured error envelope. `WORKFLOW_EXECUTION_FAILED` details preserve the resolved workflow identity, exit code, signal, executor result, downstream error, bounded/redacted logs, `logsTruncated`, and optional screenshot context. `EXECUTOR_TIMEOUT` includes timeout settings and bounded stdout/stderr previews when the parent had to terminate the process.

Workflow business failures set `error.details.executorError.code` and a clear `error.details.executorError.message` that an agent can branch on without parsing prose. The saved read workflows use `AUTH_REQUIRED`, `CAPTCHA_REQUIRED`, `CREATOR_ACCESS_REQUIRED`, `POST_NOT_FOUND`, `ACCOUNT_NOT_FOUND`, `INVALID_PROFILE_URL`, `DRAFT_STORAGE_UNAVAILABLE`, `DRAFT_READ_FAILED`, `QR_CODE_UNAVAILABLE`, `PAGE_CHANGED`, and `UNAVAILABLE` for actionable browser states. `check-session` returns expected login, verification, account-mismatch, and unavailable states as a successful structured result instead of treating them as crashes.

`authorize-session` uses the dedicated Playwright CLI Chrome profile and returns either `authorized:true` or `authorization_required` with `actionRequired:"scan_qr"`. When a QR is required it returns only the QR element's cropped PNG as `qrCode.dataUrl`; it never returns a full-page screenshot and never enters credentials. Keep the Playwright CLI session open after scanning, then rerun `authorize-session` to verify the creator session.

All fifteen bundled workflows embed the same generated verification guard from `workflows/shared/verification-guard.mjs`. The store-compatible copy is synchronized by `npm run sync:verification-guard`; installed workflow files stay standalone. At navigation, read, input, click, and write boundaries the guard checks for a visible identity-verification container whose visible heading/instructions accompany a visible `.qrcode-img`. Hidden or stale DOM text such as `发布失败` cannot preempt a visible verification modal, and a missing QR element does not count as verification.

When a valid verification QR is captured, the workflow returns a successful execution result with `status: "verification_required"` and `completed: false`; the requested operation did not complete. The result includes `operation.workflow`, `operation.phase`, `operation.completed`, `verification.kind: "qr_identity_verification"`, a one-minute expiry hint, refresh status, and `verification.qrCode` with the cropped PNG's local `path`, dimensions, byte count, SHA-256, and `dataUrl`. Each capture gets a new private temporary directory and a PNG readable only by its owner on POSIX. For `publish-note`, the optional top-level `verificationQrOut` must be a fresh absolute path on a filesystem supporting hard links. Existing files and symlinks are never replaced. Treat the file and data URL as sensitive and remove the PNG after use. If the modal says the QR expired, the workflow clicks the QR area once, waits for the expired text to clear and a changed valid QR PNG, then saves it atomically. `VERIFICATION_QR_UNAVAILABLE`, `VERIFICATION_QR_REFRESH_FAILED`, and `VERIFICATION_QR_SAVE_FAILED` prevent returning a missing, empty, unchanged, or unwritable QR file.

All bundled workflows export `pageMode = "existing"` so `browser-code-tool` reuses the persistent Playwright CLI page and does not close it when the workflow returns. The workflow therefore leaves the page open on the verification modal. The model decides whether to deliver the QR to the account owner; if it does, send only the cropped QR PNG (`verification.qrCode.path` or `dataUrl`), never a full-page screenshot. The workflow does not scan, message, close the page, or continue the requested operation. Whether Xiaohongshu automatically resumes the operation after scanning is unverified, so inspect the preserved page or operation target before retrying a write and avoid duplicate publication or mutation.

`get-post-detail` requires both `postId` and `searchKeyword`. It finds that exact id in search results, opens it, verifies the selected id, and returns the same rich post schema as `search-keyword-posts-comments@1`, including complete uncapped media. When a result is stale or missing, the workflow fails with `POST_NOT_FOUND`; rerun `search-keyword-posts-comments` for a fresh id and keyword instead of substituting another post.

`get-account-profile` accepts no `profileUrl` to resolve the logged-in account, or a Xiaohongshu profile URL/profile id to read one account. It returns visible profile fields, complete displayed stats as strings or `null`, recent notes with covers and metrics, and `noteCounts` containing `limit`, `returned`, `displayed`, `total`, and `truncated` where the page exposes counts.

`get-account-info` accepts no parameters and reads only the currently logged-in account. It returns the account id, nickname, red id, small/large avatar URLs, normalized bio plus display placeholder, gender code/label, profile location, IP location, profile URL, and account state. Use `get-account-profile` when recent notes, public stats, or another user's profile are needed.

`get-account-dashboard` reads the current logged-in account's creator-center dashboard. Optional `period` is `7d` (default) or `30d`; optional `limit.notes` defaults to and caps at `1000`. It returns `period.rangeText`, normalized `startDateText` and `endDateText`, twelve account-level metrics with raw and parsed values, and each selected note's id, title, publication text, URL, views, comments, likes, collects, and shares. A metric that Xiaohongshu does not expose is `null`; `noteCounts` includes `limit`, `returned`, `total`, and `truncated`. Period overview values and note-manager values can update at different times, so agents should report both and not infer that every overview zero means the notes have no activity.

`get-comment-inbox` reads the creator-center comment manager for recent own notes. Optional `limit.notes` defaults to `10` and caps at `30`; optional `limit.comments` defaults to and caps at `1000`, counting top-level comments and expanded replies together. Each returned note has its note context and comment threads; each comment includes exact `commentId`, level, author, content, date, location, likes, reply count, displayed reply metadata, `repliedByOwner`, `unreplied`, and expanded replies. When the total comment-node limit truncates a thread or the selection, `truncated` and reply-completeness fields are explicit. Pending comments are counted but not included in the returned list. Use the exact returned `commentId` with `reply-to-comment` when an owner-approved reply is required.

All bundled workflows pace browser interactions with jittered pauses, pointer movement before clicks, paced press/release timing, incremental wheel scrolling, and paced navigation or text entry instead of firing instantaneous action bursts. Runs therefore take several seconds per navigation or interaction-heavy step while allowing asynchronously rendered creator-center data to settle. This pacing is an interaction-quality rule, not a guarantee about any platform-side detection system.

### Write Workflows And Explicit Approval

The six `risk: "write"` workflows default to `dryRun: true` inside their parameter contracts. A dry-run validates parameters, opens the real Xiaohongshu surface only as needed, and checks required controls/readiness without deleting, editing, replying, saving, or publishing.

The CLI adds a separate authorization gate before executor launch. After resolving and validating the stored workflow, a `risk: "write"` execution returns exit `8` and non-retryable `APPROVAL_REQUIRED` when `params.dryRun !== true` and `--confirm-write` is absent. `error.details` contains the exact workflow, version, source hash, sanitized parameters, target, and required flag so an agent can show the complete action to the owner. Nothing from the browser executor runs on this path. A read workflow is unaffected, and `save`/`replace` retain their existing behavior.

Never pass `--confirm-write` on the agent's own initiative. It is permitted only after the owner explicitly approves the exact workflow, version, parameters, target, content, and side effect. `--confirm-write` authorizes execution; it does not bypass parameter checks, readiness checks, or post-action verification. Explicit `dryRun:true` may run without `--confirm-write`:

```sh
xhs run save-note-draft --version 1 \
  --params '{"title":"周末记录","content":"完整正文","tags":["周末去哪玩"],"media":["/absolute/image.png"],"dryRun":true}' \
  --timeout-ms 180000

xhs run delete-note --version 1 \
  --params '{"noteId":"<exact published note id>","expectedTitle":"<exact published title>","dryRun":true}' \
  --timeout-ms 180000

xhs run delete-note-draft --version 1 \
  --params '{"draftId":"<exact returned draft id>","kind":"image","dryRun":true}' \
  --timeout-ms 180000

xhs run edit-note --version 1 \
  --params '{"noteId":"<exact published note id>","title":"修正后的标题","content":"完整修正正文","tags":["AI"],"dryRun":true}' \
  --timeout-ms 180000

xhs run publish-note --version 1 \
  --params '{"title":"周末记录","content":"完整正文","tags":["周末去哪玩"],"media":["/absolute/image.png"],"miniTool":{"appId":"6b2a1a2cbdb45500156010e0","expectedName":"转转护盾","expectedSlogan":"转手机，守住中心"},"dryRun":true}' \
  --timeout-ms 180000

xhs run reply-to-comment --version 1 \
  --params '{"postId":"<exact post id>","searchKeyword":"<matching keyword>","commentId":"comment-<exact id>","replyText":"<exact reply>","dryRun":true}' \
  --timeout-ms 180000
```

- `save-note-draft` requires `title` (1-20 characters), complete `content` (1-1000 characters), optional unique `tags` (up to 10, 30 characters each, without `#`), and 1-18 absolute local JPG/JPEG/PNG/WebP `media` paths (nonzero, at most 32 MiB each). Real execution uploads the files under unique names (`xhs-media-01.png`, `xhs-media-02.png`, and so on) so duplicate local basenames cannot overwrite each other, fills the exact form, requests the creator center's `暂存离开` action, and verifies a matching IndexedDB record in `draft-database-v1/image-draft` before returning `status: "draft_saved"`. Xiaohongshu stores these image drafts in the current browser profile, up to 100 drafts, not on the server; `draft.url` is `null`.
- `list-note-drafts` reads `draft-database-v1` object stores (`video-draft`, `image-draft`, `article-draft`, `audio-draft`) and `new-article-drafts/documents` for the current account. Optional `kind` is `all`, `video`, `image`, `article`, or `audio`; `limit.drafts` defaults to `1000` and caps at `1000`; `offset` defaults to `0` and caps at `100000`. It returns `inventory.byKind`, `selection` pagination metadata, full title/content/tags, and complete uncapped media for every returned draft.
- `delete-note` requires an exact published `noteId` and accepts optional `expectedTitle` plus `dryRun`. Dry-run locates the exact card in the creator note manager and verifies its delete control without clicking. Real execution clicks that exact card's delete control once, confirms only the irreversible delete dialog, and verifies the exact note card remains absent from the creator note manager for four seconds. `NOTE_NOT_FOUND`, `NOTE_TARGET_MISMATCH`, `NOTE_DELETE_UNAVAILABLE`, and `NOTE_DELETE_FAILED` prevent deletion of the wrong note or blind retries.
- `delete-note-draft` requires an exact `draftId` from `list-note-drafts` and accepts optional `kind` plus `dryRun`. It checks the exact browser-local record and creator-center draft-box item, clicks the delete control only for `dryRun:false`, confirms the irreversible Xiaohongshu prompt once, and verifies the record and UI item remain absent for five seconds. `DRAFT_NOT_FOUND`, `DRAFT_TARGET_AMBIGUOUS`, `DRAFT_DELETE_UNAVAILABLE`, `DRAFT_DELETE_FAILED`, and `DRAFT_DELETE_REAPPEARED` prevent blind deletion retries.
- `edit-note` requires an exact published `noteId`, replacement `title`, complete `content`, optional unique `tags`, and `dryRun`. Dry-run opens the exact creator edit page and reports the current title, content size, topics, topic-tail state, and preserved media count without changing text. Real execution clears and refills title/content/topics, verifies the exact replacement before submission, requests the `发布` update action once, supports one normal update confirmation when the platform presents it, then reopens the same edit page and verifies persisted title/content/topics plus an unchanged media count before returning `status: "updated"`. Media files are preserved and cannot be replaced by this workflow.
- `publish-note` accepts the same payload shape and validates local media before navigating. Optional `miniTool` accepts exactly one published tool as `{ "appId": "<24 hex>", "expectedName": "<1-14 chars>", "expectedSlogan": "<optional 1-14 chars>" }`. Real execution captures the published mini-tool list, refuses an unknown AppID or name/slogan mismatch, opens the publish page's `添加小工具` selector, selects the exact option, and verifies both the selected form value and the `.redapp-card` note preview before publication. `MINI_TOOL_AVAILABILITY_UNAVAILABLE`, `MINI_TOOL_NOT_FOUND`, `MINI_TOOL_TARGET_MISMATCH`, and `MINI_TOOL_SELECTION_FAILED` prevent attaching the wrong tool or silently publishing without it. Real execution uploads media under unique names, fills the editor and optional mini tool, requests the creator center's `发布` action once, refuses to auto-confirm any additional platform prompt, then verifies a new matching note title/id and an explicit `已发布` status in the creator note manager before returning `status: "published"` with post id/url and verification fields. If a visible QR identity-verification modal appears after dispatch, it returns `status: "verification_required"`, `operation.formPrepared: true`, `operation.published: false`, and only the cropped QR PNG; it does not navigate away or claim publication. It never invokes `save-note-draft` and is not a draft-only workflow.
- `reply-to-comment` requires exact `postId`, `searchKeyword`, `commentId` from `get-post-detail` or `get-comment-inbox`, and `replyText` (at most 1000 characters). It reopens the exact post from search, verifies the exact top-level comment or nested reply DOM id, and confirms the reply control exists in dry-run without clicking it. Real execution opens that exact inline editor, fills `replyText`, submits once, and waits for the new reply node or an authoritative success state before returning `status: "replied"`. Missing post/comment ids return `COMMENT_NOT_FOUND` with a hint to refresh the post detail or comment inbox before asking for fresh approval.

Write workflows emit actionable business codes in `error.details.executorError.code`, including `AUTH_REQUIRED`, `CAPTCHA_REQUIRED`, `CREATOR_ACCESS_REQUIRED`, `MEDIA_REQUIRED`, `INVALID_MEDIA_PATH`, `MINI_TOOL_AVAILABILITY_UNAVAILABLE`, `MINI_TOOL_NOT_FOUND`, `MINI_TOOL_TARGET_MISMATCH`, `MINI_TOOL_SELECTION_FAILED`, `DRAFT_NOT_FOUND`, `DRAFT_TARGET_AMBIGUOUS`, `DRAFT_DELETE_UNAVAILABLE`, `DRAFT_DELETE_FAILED`, `DRAFT_DELETE_REAPPEARED`, `NOTE_NOT_FOUND`, `NOTE_TARGET_MISMATCH`, `NOTE_DELETE_UNAVAILABLE`, `NOTE_DELETE_FAILED`, `NOTE_UPDATE_FAILED`, `NOTE_UPDATE_VERIFY_FAILED`, `DRAFT_SAVE_FAILED`, `PUBLISH_FAILED`, `VERIFICATION_QR_UNAVAILABLE`, `VERIFICATION_QR_REFRESH_FAILED`, `VERIFICATION_QR_SAVE_FAILED`, `COMMENT_NOT_FOUND`, and `REPLY_FAILED`. They never return success for a login wall, captcha, missing selector, rejected upload, wrong delete target, reappearing deleted draft, rejected edit, changed media count, unverified mini-tool attachment, missing/empty verification QR, or unverified side effect.

With a local JavaScript executor checkout:

```sh
xhs --browser-code-tool /path/to/browser-code-tool/packages/cli/dist/index.js \
  run search-keyword-posts-comments
```

## Agent Flow

The repository copy of the DSH skill is [skills/xhs/SKILL.md](skills/xhs/SKILL.md). Install or refresh it with:

```sh
mkdir -p "${DSH_HOME:-$HOME/.dsh}/skills/xhs"
cp skills/xhs/SKILL.md "${DSH_HOME:-$HOME/.dsh}/skills/xhs/SKILL.md"
```

Agents should:

1. Discover with `xhs list` and inspect `data.workflows`.
2. Inspect risk, parameter schema, version, and source with `xhs show <name> [--version N]`.
3. Run with `xhs run <name> [--version N] [--params <json> | --params-file <file>] [--timeout-ms <ms>]`. Use `dryRun:true` for write preflight. Add `--confirm-write` only with explicit owner approval for the exact action, target, contents, and side effect.
4. On failure, branch on `error.code`, `error.retryable`, `error.hint`, and `error.details` instead of parsing prose.
5. Never edit the Harness store directly or invoke `browser-code-tool` for a saved workflow.

Never place credentials in workflow source, parameters, metadata, logs, or error reports.

## Migration And Current Baseline

The repository ships these fifteen distinct workflows at version 1 through `workflows/bundle.json`: the nine read workflows `authorize-session`, `check-session`, `search-keyword-posts-comments`, `get-post-detail`, `get-account-info`, `get-account-profile`, `get-account-dashboard`, `get-comment-inbox`, and `list-note-drafts`; and the six write workflows `delete-note`, `delete-note-draft`, `edit-note`, `save-note-draft`, `publish-note`, and `reply-to-comment`. Use `xhs install` for a fresh store; the equivalent manual `xhs save` baseline is:

```sh
xhs save authorize-session \
  --file workflows/xiaohongshu/authorize-session.mjs \
  --description "Open Xiaohongshu creator authorization in the persistent Playwright CLI Chrome profile, return only the cropped QR-code PNG when login is required, and report an authorized creator session without submitting credentials" \
  --risk read \
  --tag xiaohongshu --tag session --tag auth --tag qr \
  --params-schema migrations/authorize-session.params.schema.json

xhs save check-session \
  --file workflows/xiaohongshu/check-session.mjs \
  --description "Check Xiaohongshu session readiness, login or verification state, and optional expected account profile id" \
  --risk read \
  --tag xiaohongshu --tag session --tag readiness --tag auth \
  --params-schema migrations/check-session.params.schema.json

xhs save search-keyword-posts-comments \
  --file workflows/xiaohongshu/search-keyword-posts-comments.mjs \
  --description "Search Xiaohongshu by keyword and extract up to five unique posts with rich content, complete uncapped media, metrics, comments, replies, and limits for posts, comments, and replies" \
  --risk read \
  --tag xiaohongshu --tag search --tag comments --tag keyword \
  --params-schema migrations/xhs-weekend-script.params.schema.json

xhs save get-post-detail \
  --file workflows/xiaohongshu/get-post-detail.mjs \
  --description "Reopen exactly one known Xiaohongshu post from search results and return rich content, complete uncapped media, comments, and replies" \
  --risk read \
  --tag xiaohongshu --tag post --tag detail --tag comments --tag media \
  --params-schema migrations/get-post-detail.params.schema.json

xhs save get-account-profile \
  --file workflows/xiaohongshu/get-account-profile.mjs \
  --description "Read one Xiaohongshu profile and its recent notes with complete visible stats, metadata, and explicit note limits" \
  --risk read \
  --tag xiaohongshu --tag profile --tag account --tag notes \
  --params-schema migrations/get-account-profile.params.schema.json

xhs save get-account-info \
  --file workflows/xiaohongshu/get-account-info.mjs \
  --description "Read identity fields for the currently logged-in Xiaohongshu account only, including account id, nickname, red id, avatar variants, bio, gender, profile location, IP location, and account state without notes, stats, comments, cookies, or access tokens" \
  --risk read \
  --tag xiaohongshu --tag account --tag info --tag identity \
  --params-schema migrations/get-account-info.params.schema.json

xhs save get-account-dashboard \
  --file workflows/xiaohongshu/get-account-dashboard.mjs \
  --description "Read the current logged-in account's creator-center dashboard period metrics and own note metrics from the creator home and note manager, including impressions, views, rates, likes, comments, collects, shares, follower changes, visitors, and per-note views/comments/likes/collects/shares" \
  --risk read \
  --tag xiaohongshu --tag account --tag dashboard --tag analytics \
  --params-schema migrations/get-account-dashboard.params.schema.json

xhs save get-comment-inbox \
  --file workflows/xiaohongshu/get-comment-inbox.mjs \
  --description "Read comments across recent own Xiaohongshu notes from the creator comment manager, expanding visible reply threads and returning post context, commenter, content, owner reply status, and exact comment ids" \
  --risk read \
  --tag xiaohongshu --tag comments --tag inbox --tag account \
  --params-schema migrations/get-comment-inbox.params.schema.json

xhs save list-note-drafts \
  --file workflows/xiaohongshu/list-note-drafts.mjs \
  --description "List every browser-local Xiaohongshu creator draft for the current account with complete title, content, tags, and uncapped media, explicit kind filtering, newest-first sorting, and draft pagination" \
  --risk read \
  --tag xiaohongshu --tag draft --tag list --tag media \
  --params-schema migrations/list-note-drafts.params.schema.json

xhs save delete-note \
  --file workflows/xiaohongshu/delete-note.mjs \
  --description "Permanently delete one exact published Xiaohongshu note by noteId and optional expectedTitle; dryRun defaults true and inspects the exact creator note card and delete control without clicking, while dryRun:false requires explicit owner approval plus --confirm-write and verifies the card remains absent from the creator note manager" \
  --risk write \
  --tag xiaohongshu --tag note --tag delete --tag unpublished \
  --params-schema migrations/delete-note.params.schema.json

xhs save delete-note-draft \
  --file workflows/xiaohongshu/delete-note-draft.mjs \
  --description "Permanently delete exactly one browser-local Xiaohongshu creator draft by exact draftId and optional kind; dryRun defaults true and verifies the record and creator-center delete control without clicking, dryRun:false requires explicit owner approval plus --confirm-write, and never publishes or edits notes" \
  --risk write \
  --tag xiaohongshu --tag draft --tag delete --tag write \
  --params-schema migrations/delete-note-draft.params.schema.json

xhs save edit-note \
  --file workflows/xiaohongshu/edit-note.mjs \
  --description "Edit exactly one existing published Xiaohongshu image note identified by exact noteId, replacing title, complete content, and topics while preserving media; dryRun defaults true and verifies the exact edit page without changing text, dryRun:false requires explicit approval plus --confirm-write, and this is not for new publication, draft saves, media replacement, video, long-form content, or comments" \
  --risk write \
  --tag xiaohongshu --tag note --tag edit --tag update \
  --params-schema migrations/edit-note.params.schema.json

xhs save save-note-draft \
  --file workflows/xiaohongshu/save-note-draft.mjs \
  --description "Save one new unpublished image note in the Xiaohongshu creator center's browser-local draft box from required title, complete content, optional tags, and absolute local media; dryRun defaults true, dryRun:false never publishes, and this is not for immediate publishing, edits, video, long-form articles, or comments" \
  --risk write \
  --tag xiaohongshu --tag note --tag draft --tag media \
  --params-schema migrations/save-note-draft.params.schema.json

xhs save publish-note \
  --file workflows/xiaohongshu/publish-note.mjs \
  --description "Immediately publish one new image note in the Xiaohongshu creator center from required title, complete content, optional tags, optional one published miniTool specified by exact AppID/name/slogan, and 1-18 absolute local media paths; dryRun defaults true and performs a read-only preflight, dryRun:false is a public write requiring --confirm-write and owner approval; do not use for draft save, edits, video, long-form content, or comments" \
  --risk write \
  --tag xiaohongshu --tag note --tag publish --tag media \
  --params-schema migrations/publish-note.params.schema.json

xhs save reply-to-comment \
  --file workflows/xiaohongshu/reply-to-comment.mjs \
  --description "Reply once to one exact Xiaohongshu top-level comment or nested reply identified by postId, searchKeyword, exact commentId, and required replyText; dryRun defaults true and verifies the target without clicking or typing, dryRun:false is a public write requiring --confirm-write and owner approval, and this is not for top-level comments, likes, discovery, or approximate targets" \
  --risk write \
  --tag xiaohongshu --tag comment --tag reply --tag write \
  --params-schema migrations/reply-to-comment.params.schema.json
```

The optional `keyword`, `expandReplies`, and `limit` parameters for search are documented by [the search params schema](migrations/xhs-weekend-script.params.schema.json). `limit` defaults to `{ "posts": 5, "comments": 10, "replies": 20 }` and caps at `{ "posts": 10, "comments": 30, "replies": 50 }`. `limit.media` is intentionally absent and rejected because media is never capped. `get-post-detail` requires `postId` and `searchKeyword`, defaults to `{ "comments": 10, "replies": 20 }`, and uses the same `comments: 30` and `replies: 50` caps. `get-account-profile` accepts an optional Xiaohongshu profile URL or id and defaults `limit.notes` to `10` with a cap of `30`. `get-account-dashboard` accepts `period` (`7d` or `30d`, default `7d`) and `limit.notes` (default and cap `1000`). `get-comment-inbox` accepts `limit.notes` (default `10`, cap `30`) and `limit.comments` (default and cap `1000`). `check-session` accepts only optional `expectedProfileId`. `list-note-drafts` defaults `kind` to `all`, `limit.drafts` to `1000`, and `offset` to `0`; its media arrays are complete and never independently capped. `delete-note` requires `noteId`, accepts optional `expectedTitle`, and defaults `dryRun` to `true`. `delete-note-draft` requires `draftId`, accepts optional `kind`, and defaults `dryRun` to `true`. `edit-note` requires exact `noteId`, `title`, and `content`, accepts optional replacement `tags`, preserves media, and defaults `dryRun` to `true`. `publish-note` accepts the same note fields plus optional `miniTool` with required `appId` and `expectedName`, optional `expectedSlogan`. The separate top-level `verificationQrOut` sets an absolute path for the cropped verification QR PNG. Dry-run defers availability checking until editor execution because the published-tool list is loaded only after media opens the editor.

Posts, top-level comments, and replies are the only limited collections. Every selected post returns its complete media collection: `media.returned` equals `media.total`, `media.truncated` is `false`, and no `media.limit` field is emitted. Each media item includes an absolute URL, index, type (`image`, `video`, or `live-photo`), media ID, poster/thumbnail URLs when exposed, dimensions, duration when available, and live-photo status, using `null` for genuinely absent metadata. Reply expansion completeness is reported separately from reply limit truncation.

Authorized development iteration of an existing baseline uses `xhs replace <name> --version N --file <script.mjs>` and preserves the version number. Normal changes should use `xhs save` so history remains append-only.

By default, the CLI stores runtime data under `~/.dsh/browser-workflows/sites/xiaohongshu/workflows/`. Repository-owned bundled sources and schemas live under `workflows/` and `migrations/`; runtime manifests, metadata, run output, and credentials remain untracked.

A matching title already visible before upload stops `publish-note` with `PUBLISH_DUPLICATE_TITLE`. A sanitized response receipt can help identify a rejection (`PUBLISH_RESTRICTED` or `PUBLISH_FAILED`). A confirmation prompt requires owner review (`PUBLISH_CONFIRMATION_REQUIRED`). A response ID alone cannot establish publication. Pending review, rejection, missing status, ambiguous matches or a conflicting ID cannot produce `published`. On `PUBLISH_UNCONFIRMED`, inspect the preserved session, creator manager and review queue. Never automatically resend a write.

## Verification

Run `node --test tests/verification-guard.test.js` from the repository root to simulate QR interruption, expiry, login, and publication signals offline. Fixtures use synthetic image bytes and simulated pages. A live read-only check is `xhs run check-session --version 1 --params '{}'`. A ready session returns `data.result.status = "ready"`. Only a visible identity challenge triggers `verification_required`, and neither detection nor a scan proves the original operation resumed.

```sh
npm run check
```

The suite uses Node's built-in test runner. It covers store isolation, append-only save, explicit in-place replace, bundled-workflow installation and conflict handling, atomic publication, cross-process locking, source syntax checks, manifest and hash integrity, JSON-only envelopes, all stable error categories and exit mappings, credential redaction, bounded executor failures, timeout handling, `--confirm-write` pre-executor gating, unique media upload names, and the fifteen-workflow real Harness store and schema contracts.
