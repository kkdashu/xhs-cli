---
name: xhscli
description: Use when discovering, inspecting, saving, replacing, versioning, or running saved Xiaohongshu browser workflows through the DeepSeek Harness workflow manager.
---

# xhscli

Use `xhscli` as the only interface to stored browser workflows. Do not invent workflow paths, edit files under `$DSH_HOME/browser-workflows`, or invoke `browser-code-tool` directly for a saved workflow.

The current Harness store contains four distinct read-only Xiaohongshu workflows, each at version 1. Discover the live inventory with `xhscli list` rather than assuming a workflow or version exists:

- **`check-session`** checks readiness, login or verification state, and an optional expected profile id. Expected states such as `login_required`, `verification_required`, and `account_mismatch` are structured success results, not crashes.
- **`search-keyword-posts-comments`** discovers and selects posts by keyword, returning complete uncapped media, metrics, comments, optional replies, and explicit limits.
- **`get-post-detail`** reopens exactly one known post from its required `postId` and `searchKeyword`, verifies the selected post id, and returns the same rich post schema as search without substituting another post.
- **`get-account-profile`** reads one logged-in or public profile and its recent visible notes, with profile stats, note metadata, and explicit note limits.

Choose the existing workflow matching the capability. Do not add aliases or duplicate a saved workflow under another name.

## Output Contract

Every operational command emits exactly one JSON document on stdout for both success and failure. Do not expect tables, colors, prose, or a JSON mode flag. `help`, `--help`, and `--version` are the only non-JSON discovery outputs.

Success:

```json
{
  "ok": true,
  "command": "list",
  "site": "xiaohongshu",
  "data": {},
  "warnings": []
}
```

Failure:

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
    "hint": "Inspect error.details...",
    "details": {}
  }
}
```

Always branch on `ok`, `error.code`, `error.retryable`, `error.hint`, and `error.details`. Successful data is under `data`. The CLI writes no stack trace to stderr.

## Discover And Inspect

1. **List:** run `xhscli list`. Read `data.workflows` and each workflow's `name`, latest `version`, `description`, `risk`, and optional `paramsSchema`.
2. **Versions:** run `xhscli versions <name>` when history matters. Inspect `data.versions`.
3. **Show:** run `xhscli show <name>` or `xhscli show <name> --version N`. Inspect `data.manifest`, `data.sourceSha256`, `data.path`, `data.manifestPath`, `risk`, `paramsSchema`, and `source` before execution. Do not silently run a workflow whose `risk` is incompatible with the task.

## Run

Run `xhscli run <name>` and pin a reviewed version with `--version N`. Supply parameters with `--params '<json>'` or `--params-file <file>`, and set a budget with `--timeout-ms <ms>` when appropriate:

```sh
xhscli run check-session --version 1 --params '{}'

xhscli run get-account-profile --version 1 \
  --params '{"limit":{"notes":3}}' \
  --timeout-ms 180000

xhscli run search-keyword-posts-comments --version 1 \
  --params '{"keyword":"周末去哪玩"}' \
  --timeout-ms 180000

xhscli run get-post-detail --version 1 \
  --params '{"postId":"<returned id>","searchKeyword":"周末去哪玩","limit":{"comments":2,"replies":2}}' \
  --timeout-ms 180000
```

On success, `data` includes resolved workflow `name`, `version`, `sourceSha256`, `path`, executor `result`, `logs`, and `screenshot` when provided. Exit code `0` means both the executor and the CLI reported success.

Use `get-account-profile` without `profileUrl` to read the logged-in account, or pass one Xiaohongshu `https://www.xiaohongshu.com/user/profile/<id>` URL or profile id. Never use keyword search to duplicate this single-profile read. Use `get-post-detail` only after obtaining a current `postId` and its matching `searchKeyword`; do not pass an unrelated fallback post id.

When browser runtime configuration is needed, put global flags before the command:

```sh
xhscli --browser-code-tool <path> --ego-browser <path> --profile-id <id> run <name>
```

## Handle Errors

Use the stable error contract and deterministic exit codes:

- Exit `2`: `USAGE_ERROR`, `INVALID_WORKFLOW_NAME`, `INVALID_PARAMS`. Correct the option, slug, JSON, schema, or file path in `details`.
- Exit `3`: `WORKFLOW_NOT_FOUND`, `VERSION_NOT_FOUND`. Run `xhscli list` or `xhscli versions <name>` and use `details.availableWorkflows` or `details.availableVersions`.
- Exit `4`: `INVALID_WORKFLOW_SOURCE`, `MANIFEST_INVALID`, `SOURCE_HASH_MISMATCH`. Fix source syntax or repair/restore the store from a trusted copy. Never execute a workflow with invalid manifest or source integrity.
- Exit `5`: `STORE_IO_ERROR`, `LOCK_TIMEOUT`. For `STORE_IO_ERROR`, inspect `details.operation`, `details.path`, and `details.osCode`. `LOCK_TIMEOUT` is retryable; retry after the active writer finishes, or reduce concurrency.
- Exit `6`: `EXECUTOR_NOT_FOUND`, `EXECUTOR_SPAWN_FAILED`, `EXECUTOR_TIMEOUT`, `EXECUTOR_PROTOCOL_ERROR`. Inspect `details.executor` without exposing secrets. `EXECUTOR_TIMEOUT` is retryable with a larger timeout or smaller workflow scope. Protocol errors describe invalid or missing executor JSON through bounded previews.
- Exit `7`: `WORKFLOW_EXECUTION_FAILED`. Inspect `details.executorError`, `details.result`, bounded `details.logs`, `details.logsTruncated`, workflow identity, exit code, and optional screenshot context. Retry only when the failure is transient; otherwise repair the workflow source and use `replace` when explicitly authorized.

For `WORKFLOW_EXECUTION_FAILED`, branch on `error.details.executorError.code` and read `error.details.executorError.message` directly. The read workflows emit actionable business codes:

- `AUTH_REQUIRED`: log in through ego lite, then retry `get-post-detail`, `get-account-profile`, or the requested session action.
- `CAPTCHA_REQUIRED`: complete the Xiaohongshu verification challenge in ego lite, then rerun the workflow.
- `POST_NOT_FOUND`: rerun `search-keyword-posts-comments` for a fresh post id and keyword; never substitute another post.
- `ACCOUNT_NOT_FOUND`: verify the Xiaohongshu profile URL or id before retrying `get-account-profile`.
- `INVALID_PROFILE_URL`: pass only a Xiaohongshu profile URL or profile id, or omit `profileUrl` for the logged-in account.
- `PAGE_CHANGED`: the Xiaohongshu layout or selectors changed; repair the saved workflow before retrying.
- `UNAVAILABLE`: Xiaohongshu could not be reached or resolved; check ego lite connectivity and retry.

## Save And Replace

Publish a complete executable ES module with:

```sh
xhscli save <name> --file <script.mjs> \
  --description <text> --risk <read|write> \
  [--tag <tag>]... [--params-schema <file>]
```

`save` is append-only and creates the next version. `risk` defaults to `read`; tags are repeatable and deduplicated.

`xhscli replace <name> --version N --file <script.mjs> [--description <text>] [--risk <read|write>] [--tag <tag>]... [--params-schema <file>]` is only an explicit development-time escape hatch for a task that authorizes in-place iteration. It preserves the version number, verifies existing manifest and source integrity, validates the replacement, recomputes source hash and bytes, and preserves omitted metadata fields. Do not use `replace` for normal publication or silent history rewrites.

Never encode credentials in workflow source, parameters, metadata, logs, or error reports.
