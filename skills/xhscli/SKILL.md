---
name: xhscli
description: Use when discovering, inspecting, saving, replacing, versioning, or running saved Xiaohongshu browser workflows through the DeepSeek Harness workflow manager.
---

# xhscli

Use `xhscli` as the only interface to stored browser workflows. Do not invent workflow paths, edit files under `$DSH_HOME/browser-workflows`, or invoke `browser-code-tool` directly for a saved workflow.

1. **Discover:** run `xhscli list --json`. Read each workflow's `name`, latest `version`, `description`, `risk`, and optional `paramsSchema`.
2. **Show:** run `xhscli show <name> --json`, adding `--version N` when selecting a non-latest saved version. Inspect `risk`, `paramsSchema`, and `source` before execution. Do not silently run a workflow whose `risk` is incompatible with the task.
3. **Run:** run `xhscli run <name> --json`. Pass `--params '<json>'` or `--params-file <file>` when the workflow accepts parameters, and pass `--version N` to pin a reviewed version. A successful response has `ok: true` with the workflow `result` and `logs`; failures preserve `error` and exit nonzero.

When browser runtime configuration is needed, put its global flags before the command, for example:

```sh
xhscli --browser-code-tool <path> --ego-browser <path> --profile-id <id> run <name> --json
```

To publish a changed workflow, save one complete executable ES module with `xhscli save <name> --file <script.mjs> --description <text> --risk <read|write> --json`. Saving an existing name is append-only and creates the next version.

`xhscli replace <name> --version N --file <script.mjs> [--description <text>] [--risk <read|write>] [--tag <tag>]... [--params-schema <file>] --json` is an explicit development-time escape hatch for a task that directly authorizes updating one existing version in place. It preserves the version number, validates the slug, version, existing manifest and source integrity, and new module syntax, and recomputes the source hash and byte count under the same lock and atomic-write path as save. Omitted metadata options preserve the existing manifest values. Do not use replace for normal workflow publication or to rewrite history silently; use save unless in-place iteration is explicitly requested.

Never encode credentials in workflow source, parameters, metadata, or logs.
