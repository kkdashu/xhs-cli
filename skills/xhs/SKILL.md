---
name: xhs
description: Use when installing, discovering, inspecting, saving, replacing, versioning, or running saved Xiaohongshu browser workflows through the DeepSeek Harness workflow manager.
---

# xhs

Use `xhs` as the only interface to stored browser workflows. Do not invent workflow paths, edit files under `$DSH_HOME/browser-workflows`, or invoke `browser-code-tool` directly for a saved workflow.

The `xhs-cli` repository bundles fifteen distinct Xiaohongshu workflows, each at version 1. On a fresh checkout run `xhs install` to populate the configured Harness store, then discover the live inventory with `xhs list` rather than assuming a workflow or version exists:

- **`authorize-session`** opens the Xiaohongshu creator login in the persistent Playwright CLI Chrome profile and verifies authorization. When login is required it returns `authorization_required`, `actionRequired: "scan_qr"`, and only the cropped QR element PNG in `qrCode.dataUrl`; it never returns a full-page screenshot or enters credentials. Send only the QR image to the owner, keep the Playwright CLI session open, then rerun `authorize-session` after scanning.
- **`check-session`** checks readiness, login or verification state, and an optional expected profile id. Expected states such as `login_required`, `verification_required`, and `account_mismatch` are structured success results, not crashes.
- **`search-keyword-posts-comments`** discovers and selects posts by keyword, returning complete uncapped media, metrics, comments, optional replies, and explicit limits.
- **`get-post-detail`** reopens exactly one known post from its required `postId` and `searchKeyword`, verifies the selected post id, and returns the same rich post schema as search without substituting another post.
- **`get-account-info`** reads identity fields for the currently logged-in account only. It accepts no parameters and returns account id, nickname, red id, small/large avatar URLs, normalized bio and display placeholder, gender code/label, profile location, IP location, profile URL, and account state without notes, stats, comments, cookies, or access tokens. Use `get-account-profile` when recent notes, public stats, or another profile are needed.
- **`get-account-profile`** reads one logged-in or public profile and its recent visible notes, with profile stats, note metadata, and explicit note limits.
- **`get-account-dashboard`** reads the current logged-in account's creator-center dashboard. Optional `period` is `7d` (default) or `30d`; optional `limit.notes` defaults to and caps at `1000`. It returns `rangeText`, normalized `startDateText` and `endDateText`, twelve account-level metrics with raw and parsed values, and own notes with views, comments, likes, collects, shares, publication text, URL, and count/truncation metadata. Unavailable values are `null`; period overview and note-manager metrics may update at different times, so report both instead of inferring one from the other.
- **`get-comment-inbox`** reads comments across recent own notes through the creator-center comment manager. Optional `limit.notes` defaults to `10` and caps at `30`; optional `limit.comments` defaults to and caps at `1000` for top-level comments and expanded replies together. Each note/thread includes exact `commentId`, author, content, date, location, likes, owner-reply status, `unreplied`, and reply completeness; pending comments are counted but not returned. Use its exact ids with `reply-to-comment`.

- **`list-note-drafts`** lists every browser-local draft for the current Xiaohongshu account across video, image, article, and audio stores. It supports optional `kind` (`all`, `video`, `image`, `article`, `audio`), `limit.drafts` (default and cap `1000`), and `offset`, returning complete title/content/tags, inventory counts, pagination metadata, and uncapped media for every returned draft.
- **`delete-note`** permanently deletes one exact published note by required `noteId` and optional `expectedTitle`. `dryRun` defaults to `true` and locates the exact creator-center card and delete control without clicking; `dryRun:false` requires explicit approval plus `--confirm-write`, confirms the irreversible delete dialog once, and verifies the card remains absent for four seconds. Do not use it for browser-local drafts; use `delete-note-draft` for those, and never retry after an uncertain deletion without inspecting the manager and public post.
- **`delete-note-draft`** permanently deletes one exact browser-local draft by required `draftId` and optional `kind`. `dryRun` defaults to `true` and verifies the record, draft-box item, and delete control without clicking; `dryRun:false` requires explicit approval plus `--confirm-write` and confirms the irreversible Xiaohongshu prompt once. Do not use it for publishing or editing notes, or retry after `DRAFT_DELETE_FAILED` or `DRAFT_DELETE_REAPPEARED` without inspecting open creator tabs first.
- **`edit-note`** updates exactly one existing published image note by required `noteId`, `title`, and complete `content`, with optional replacement `tags`, while preserving media. `dryRun` defaults to `true` and reports the current title, content size, topics, topic-tail state, and media count without changing text; `dryRun:false` has a public side effect and requires explicit approval plus `--confirm-write`. It verifies the exact replacement before submission, requests the update action once, then reopens the same edit page and verifies persisted title/content/topics plus unchanged media count. Do not use it for new publication, draft saves, media replacement, video, long-form content, or comments.
- **`save-note-draft`** saves one new unpublished image note in the creator center's browser-local draft box from required `title`, complete `content`, optional `tags`, and 1-18 absolute local JPG/JPEG/PNG/WebP `media` paths. Upload inputs are renamed deterministically (`xhs-media-01.png`, `xhs-media-02.png`, and so on) so duplicate local basenames cannot collide. `dryRun` defaults to `true`; `dryRun:false` never publishes and requires explicit approval plus `--confirm-write`. Do not use it for publication, edits, video, long-form articles, or comments.
- **`publish-note`** immediately publishes one new image note from the same required note payload, using the same unique upload names to prevent Xiaohongshu from replacing one selected image with another. Optional `miniTool` is one object with required published `appId` (24 hex) and exact `expectedName` (1-14 chars), plus optional `expectedSlogan` (1-14 chars). Real execution verifies the published AppID from the creator list, selects the exact `添加小工具` option, and confirms both the selected value and `.redapp-card` preview; it fails with `MINI_TOOL_AVAILABILITY_UNAVAILABLE`, `MINI_TOOL_NOT_FOUND`, `MINI_TOOL_TARGET_MISMATCH`, or `MINI_TOOL_SELECTION_FAILED` instead of publishing a mismatched or silently unbound note. If QR identity verification appears after dispatch, it returns `verification_required`, `operation.formPrepared: true`, `operation.published: false`, and only the cropped QR PNG. `dryRun` defaults to `true`; `dryRun:false` has a public side effect and requires explicit approval plus `--confirm-write`. Do not use it for draft-only saves, edits, video, long-form content, or comments.
- **`reply-to-comment`** replies once to one exact top-level comment or nested reply id from `get-post-detail`, using required `postId`, `searchKeyword`, `commentId`, and `replyText`. `dryRun` defaults to `true` and verifies the target without clicking or typing; `dryRun:false` has a public side effect and requires explicit approval plus `--confirm-write`. Do not use it for top-level comments, likes, discovery, or approximate targets.

All bundled workflows pace browser interaction with jittered pauses, pointer movement before clicks, paced press/release timing, incremental wheel scrolling, and paced navigation or text entry. Allow several seconds per navigation or interaction-heavy step for dynamically rendered Xiaohongshu data to settle.

Every workflow also uses the same generated QR identity-verification guard. Any navigation, read, click, input, or write attempt can return a normal `status: "verification_required"` result when a visible Xiaohongshu verification container shows identity-verification instructions together with a visible `.qrcode-img`. Hidden or stale failure text does not trigger it, and a missing QR does not count as verification. The result states the workflow, phase, and incomplete operation; includes `verification.kind: "qr_identity_verification"`; and returns only the cropped QR PNG in `verification.qrCode` (`path`, dimensions, `bytes`, `sha256`, and `dataUrl`). Each capture uses a private temporary directory by default. Treat the PNG and data URL as sensitive. Existing paths, including symlinks, fail with `VERIFICATION_QR_SAVE_FAILED` and are preserved. Expired QR text triggers one QR-area click, then the guard waits for the expired message to clear and the QR image source or bytes to change before saving.

All workflows declare `pageMode = "existing"` so `browser-code-tool` keeps the persistent Playwright CLI page open after the call returns. The workflow never decides to message the owner, scan, or resume the operation. If the model chooses to send verification to the account owner, send only `verification.qrCode.path` or `dataUrl`, never a full-page screenshot. Keep the preserved Playwright CLI Chrome page open. Automatic continuation after scanning is unverified; inspect the page or operation target before rerunning a write so a post-scan continuation cannot become a duplicate publication, deletion, edit, save, or reply.

Choose the existing workflow matching the capability. Do not add aliases or duplicate a saved workflow under another name. The first nine workflows declare `risk: "read"`; the last six declare `risk: "write"`.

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

1. **Install:** run `xhs install` when the store is empty or missing bundled workflows. Matching installed versions are skipped; differing versions return `BUNDLED_WORKFLOW_CONFLICT` and are never overwritten.
2. **List:** run `xhs list`. Read `data.workflows` and each workflow's `name`, latest `version`, `description`, `risk`, and optional `paramsSchema`.
3. **Versions:** run `xhs versions <name>` when history matters. Inspect `data.versions`.
4. **Show:** run `xhs show <name>` or `xhs show <name> --version N`. Inspect `data.manifest`, `data.sourceSha256`, `data.path`, `data.manifestPath`, `risk`, `paramsSchema`, and `source` before execution. Do not silently run a workflow whose `risk` is incompatible with the task.

## Run

Run `xhs run <name>` and pin a reviewed version with `--version N`. Supply parameters with `--params '<json>'` or `--params-file <file>`, and set a budget with `--timeout-ms <ms>` when appropriate:

```sh
xhs install

xhs run check-session --version 1 --params '{}'

xhs run authorize-session --version 1 \
  --params '{}' \
  --timeout-ms 180000

xhs run get-account-profile --version 1 \
  --params '{"limit":{"notes":3}}' \
  --timeout-ms 180000

xhs run get-account-dashboard --version 1 \
  --params '{"period":"7d","limit":{"notes":20}}' \
  --timeout-ms 180000

xhs run get-comment-inbox --version 1 \
  --params '{"limit":{"notes":10,"comments":1000}}' \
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
  --params '{"noteId":"<exact published note id>","expectedTitle":"<exact published title>","dryRun":true}' \
  --timeout-ms 180000

xhs run get-account-info --version 1 \
  --timeout-ms 180000

xhs run delete-note-draft --version 1 \
  --params '{"draftId":"<exact returned draft id>","kind":"image","dryRun":true}' \
  --timeout-ms 180000

xhs run edit-note --version 1 \
  --params '{"noteId":"<exact published note id>","title":"修正后的标题","content":"完整修正正文","tags":["AI"],"dryRun":true}' \
  --timeout-ms 180000

xhs run save-note-draft --version 1 \
  --params '{"title":"周末记录","content":"完整正文","tags":["周末去哪玩"],"media":["/absolute/image.png"],"dryRun":true}' \
  --timeout-ms 180000

xhs run publish-note --version 1 \
  --params '{"title":"周末记录","content":"完整正文","tags":["周末去哪玩"],"media":["/absolute/image.png"],"miniTool":{"appId":"6b2a1a2cbdb45500156010e0","expectedName":"转转护盾","expectedSlogan":"转手机，守住中心"},"dryRun":true}' \
  --timeout-ms 180000

xhs run reply-to-comment --version 1 \
  --params '{"postId":"<exact post id>","searchKeyword":"<matching keyword>","commentId":"comment-<exact id>","replyText":"<exact reply>","dryRun":true}' \
  --timeout-ms 180000
```

On success, `data` includes resolved workflow `name`, `version`, `sourceSha256`, `path`, executor `result`, `logs`, and `screenshot` when provided. Exit code `0` means both the executor and the CLI reported success.

`status: "verification_required"` is an expected structured result, not a content rejection or page failure. Read `result.operation.workflow`, `result.operation.phase`, `result.operation.completed`, `result.verification.kind`, `result.verification.qrCode.path`, `result.verification.expiresInSeconds`, and `result.verification.pagePreserved`. Do not describe the requested read/write as completed, do not call `verification.qrCode.dataUrl` a full-page screenshot, and do not retry a write until the owner scans and the preserved operation state has been checked.

Use `get-account-profile` without `profileUrl` to read the logged-in account, or pass one Xiaohongshu `https://www.xiaohongshu.com/user/profile/<id>` URL or profile id. Never use keyword search to duplicate this single-profile read. Use `get-account-dashboard` for creator-center period analytics and own-note operational metrics, and `get-comment-inbox` for comment triage across recent own notes. Use `get-post-detail` only after obtaining a current `postId` and its matching `searchKeyword`; do not pass an unrelated fallback post id. For a reply, use an exact `commentId` from `get-comment-inbox` or `get-post-detail`, and do not reuse prior approval if the comment thread changed.

## Write Authorization

For `publish-note`, check `error.details.executorError.code` and the sanitized `details.receipt` on that error. `PUBLISH_RESTRICTED` means the platform explicitly prohibited posting. Stop and report the reason without guessing its duration. `PUBLISH_UNCONFIRMED` requires checking the creator manager, review queue and own profile before any new attempt. `PUBLISH_CONFIRMATION_REQUIRED` preserves the platform prompt for owner review. `PUBLISH_DUPLICATE_TITLE` stops before upload when a matching title is visible. Only a new exact title and ID match with manager status `已发布` can establish publication. Pending review, rejection and blank states remain unconfirmed. Never retry a write automatically on timeout or an uncertain result.

For a `risk: "write"` workflow, `xhs run` returns exit `8` and non-retryable `APPROVAL_REQUIRED` before executor invocation whenever `params.dryRun !== true` and `--confirm-write` is absent. Read `error.details.workflow`, `error.details.params`, and `error.details.target`, show the exact workflow/version/parameters/target/contents to the owner, and rerun with `--confirm-write` only after explicit owner approval for that exact action. Never add `--confirm-write` proactively or reuse approval for a changed parameter or target.

`dryRun:true` may run without approval because all six write workflows validate locally and inspect the exact real target without deleting, editing, uploading, replying, saving, or publishing. `--confirm-write` does not replace workflow validation or post-action verification. For `publish-note`, optional `miniTool.appId` and exact `expectedName` are verified against the creator list after media opens the editor; the selected value and preview must both match before dispatch. Use a fresh absolute path for the optional top-level `verificationQrOut` or omit it for a private temporary path. For `delete-note`, use an exact published `noteId` and preferably its exact `expectedTitle`; `dryRun:false` is permanent, confirms the dialog once, and succeeds only after the card remains absent for four seconds. For `delete-note-draft`, use the exact `draftId` and optional `kind` returned by `list-note-drafts`; `dryRun:false` is permanent for the current browser profile and returns success only after IndexedDB and the draft-box UI remain absent for five seconds. `DRAFT_DELETE_REAPPEARED` means another open creator editor is likely auto-saving the draft, so close conflicting tabs and obtain fresh approval rather than retrying blindly. For `edit-note`, use an exact published `noteId`; `dryRun:false` updates public text and topics but preserves media, and success requires reopening the same note edit page after the update signal with exact persisted title/content/topics and an unchanged media count. For `save-note-draft`, Xiaohongshu stores image drafts in the current browser profile's IndexedDB, not on the server; return data has `draft.url: null` and states that limitation. For `reply-to-comment`, use the exact `commentId` returned by `get-post-detail`; when the target is missing, rerun `get-post-detail --version 1` with the same `postId` and `searchKeyword` before requesting fresh approval.

The browser runtime is Playwright CLI with a dedicated persistent Chrome profile. When browser runtime configuration is needed, put global flags before the command:

```sh
xhs --browser-code-tool <path> --playwright-cli <path> \
  --playwright-session <name> --chrome-profile <dir> run <name>
```

## Handle Errors

Use the stable error contract and deterministic exit codes:

- Exit `2`: `USAGE_ERROR`, `INVALID_WORKFLOW_NAME`, `INVALID_PARAMS`. Correct the option, slug, JSON, schema, or file path in `details`.
- Exit `3`: `WORKFLOW_NOT_FOUND`, `VERSION_NOT_FOUND`. Run `xhs list` or `xhs versions <name>` and use `details.availableWorkflows` or `details.availableVersions`.
- Exit `4`: `INVALID_WORKFLOW_SOURCE`, `MANIFEST_INVALID`, `SOURCE_HASH_MISMATCH`, `BUNDLED_WORKFLOW_CONFLICT`. Fix source syntax or repair/restore the store from a trusted copy. For a bundled conflict, inspect `details.conflicts` and never overwrite automatically. Never execute a workflow with invalid manifest or source integrity.
- Exit `5`: `STORE_IO_ERROR`, `LOCK_TIMEOUT`. For `STORE_IO_ERROR`, inspect `details.operation`, `details.path`, and `details.osCode`. `LOCK_TIMEOUT` is retryable; retry after the active writer finishes, or reduce concurrency.
- Exit `6`: `EXECUTOR_NOT_FOUND`, `EXECUTOR_SPAWN_FAILED`, `EXECUTOR_TIMEOUT`, `EXECUTOR_PROTOCOL_ERROR`. Inspect `details.executor` without exposing secrets. `EXECUTOR_TIMEOUT` is retryable with a larger timeout or smaller workflow scope. Protocol errors describe invalid or missing executor JSON through bounded previews.
- Exit `7`: `WORKFLOW_EXECUTION_FAILED`. Inspect `details.executorError`, `details.result`, bounded `details.logs`, `details.logsTruncated`, workflow identity, exit code, and optional screenshot context. Retry only when the failure is transient; otherwise repair the workflow source and use `replace` when explicitly authorized.
- Exit `8`: `APPROVAL_REQUIRED`. Do not execute browser code. Show the exact workflow, version, sanitized params, and target in `details` to the owner, then rerun with `--confirm-write` only after explicit approval or use `dryRun:true`.

For `WORKFLOW_EXECUTION_FAILED`, branch on `error.details.executorError.code` and read `error.details.executorError.message` directly. The read workflows emit actionable business codes:

- `AUTH_REQUIRED`: run `authorize-session`, send only its QR image to the owner with permission, keep the Playwright CLI Chrome session open, then recheck the session after scanning.
- `CAPTCHA_REQUIRED`: complete a non-QR Xiaohongshu verification challenge in the Playwright CLI Chrome session, then check the original operation before considering another attempt.
- `VERIFICATION_QR_UNAVAILABLE`, `VERIFICATION_QR_REFRESH_FAILED`, `VERIFICATION_QR_SAVE_FAILED`: identity verification was visible but a valid cropped QR PNG could not be captured, refreshed, or saved. Inspect the preserved page and output path; never substitute a full-page screenshot or retry a write blindly.
- `POST_NOT_FOUND`: rerun `search-keyword-posts-comments` for a fresh post id and keyword; never substitute another post.
- `ACCOUNT_NOT_FOUND`: verify the Xiaohongshu profile URL or id before retrying `get-account-profile`.
- `INVALID_PROFILE_URL`: pass only a Xiaohongshu profile URL or profile id, or omit `profileUrl` for the logged-in account.
- `CREATOR_ACCESS_REQUIRED`: the current account cannot access the creator-center surface required by the workflow; verify creator access before retrying.
- `DRAFT_STORAGE_UNAVAILABLE`: the Playwright CLI browser context does not expose IndexedDB enumeration; repair the browser runtime before retrying draft workflows.
- `DRAFT_READ_FAILED`: inspect the bounded error message and Chrome profile storage state before rerunning `list-note-drafts`.
- `QR_CODE_UNAVAILABLE`: the login page did not expose a scannable QR element or QR-mode switch; inspect the Playwright CLI Chrome page and retry `authorize-session`.
- `PAGE_CHANGED`: the Xiaohongshu layout or selectors changed; repair the saved workflow before retrying.
- `UNAVAILABLE`: Xiaohongshu could not be reached or resolved; check Playwright CLI Chrome connectivity and retry.

The write workflows additionally emit `DRAFT_NOT_FOUND`, `DRAFT_TARGET_AMBIGUOUS`, `DRAFT_DELETE_UNAVAILABLE`, `DRAFT_DELETE_FAILED`, `DRAFT_DELETE_REAPPEARED`, `NOTE_NOT_FOUND`, `NOTE_TARGET_MISMATCH`, `NOTE_DELETE_UNAVAILABLE`, `NOTE_DELETE_FAILED`, `NOTE_UPDATE_FAILED`, `NOTE_UPDATE_VERIFY_FAILED`, `MEDIA_REQUIRED`, `INVALID_MEDIA_PATH`, `DRAFT_SAVE_FAILED`, `PUBLISH_FAILED`, `VERIFICATION_QR_UNAVAILABLE`, `VERIFICATION_QR_REFRESH_FAILED`, `VERIFICATION_QR_SAVE_FAILED`, `COMMENT_NOT_FOUND`, and `REPLY_FAILED` in `error.details.executorError.code`. Correct the local file or page state named in the concise message. Never retry a failed or unverified write automatically when the response says it may have executed; inspect the account/thread first and obtain fresh owner approval before another attempt.

## Save And Replace

`xhs install` imports every missing bundled version from `workflows/bundle.json`. Existing matching versions are skipped, and any installed version-1 conflict fails before missing workflows are written. Use `xhs save` or `xhs replace` only for deliberate workflow development.

Publish a complete executable ES module with:

```sh
xhs save <name> --file <script.mjs> \
  --description <text> --risk <read|write> \
  [--tag <tag>]... [--params-schema <file>]
```

`save` is append-only and creates the next version. `risk` defaults to `read`; tags are repeatable and deduplicated.

`xhs replace <name> --version N --file <script.mjs> [--description <text>] [--risk <read|write>] [--tag <tag>]... [--params-schema <file>]` is only an explicit development-time escape hatch for a task that authorizes in-place iteration. It preserves the version number, verifies existing manifest and source integrity, validates the replacement, recomputes source hash and bytes, and preserves omitted metadata fields. Do not use `replace` for normal publication or silent history rewrites.

Never encode credentials in workflow source, parameters, metadata, logs, or error reports.
