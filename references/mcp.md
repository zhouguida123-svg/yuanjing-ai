# MCP stdio adapter

`scripts/yuanjing-agent-mcp-server.cjs` is the dependency-free MCP stdio adapter packaged with the downloadable Skill and is also the canonical source implementation. The repository command `tools/yuanjing-agent-mcp-server.cjs` is only a thin launcher. It lets an MCP-capable Agent discover precise tools and call the configured Yuanjing API without opening the website.

This adapter is a local integration candidate, not evidence that any named Agent client has passed certification. Keep Codex Desktop, Claude Cowork, Tencent Marvis and Baidu DuMate `compatible_unverified` until each current client passes the manual checklist in `agent-compatibility.md`.

## Configuration

Configure the MCP host process, not the chat prompt:

```json
{
  "mcpServers": {
    "yuanjing-ai": {
      "command": "node",
      "args": ["<absolute-downloaded-skill-path>/scripts/yuanjing-agent-mcp-server.cjs"],
      "env": {
        "YUANJING_API_BASE_URL": "https://yuanjing-ai.com",
        "YUANJING_API_KEY": "<load-from-the-user's-secret-store>"
      }
    }
  }
}
```

Do not paste the API key into a conversation, Skill file, command argument or repository file. The adapter has no implicit third-party provider URL and refuses to start an API call until `YUANJING_API_BASE_URL` and `YUANJING_API_KEY` are supplied by the user environment. It accepts HTTPS, plus explicit HTTP loopback URLs for local development. `YUANJING_MCP_TIMEOUT_MS` may be set from 1000 through 120000; the default is 30000.

The process speaks newline-delimited UTF-8 JSON-RPC on stdin/stdout and implements `initialize`, `ping`, `tools/list` and `tools/call`. It negotiates MCP `2025-11-25` and retained compatible protocol versions. Stdout contains protocol messages only. It uses Node's built-in `fetch`; use a current Node runtime that provides it. If a configured API base URL contains a path prefix, that prefix is preserved when public `/api/v1/...` operations are resolved.

## Tool groups

- Capability and form discovery: `yuanjing_capabilities_list`, `yuanjing_capability_get`, `yuanjing_capability_map_list`, `yuanjing_capability_form_get`, `yuanjing_playbook_get`, `yuanjing_plan_create`, `yuanjing_plan_get`, `yuanjing_plan_update`.
- Advisor (no charge): `yuanjing_advisor_intake`.
- Website site features: `yuanjing_site_feature_quote`, `yuanjing_site_feature_submit` (flag-gated; confirm quote first).
- Owner-authorized context: `yuanjing_designers_list`, `yuanjing_designer_default`, `yuanjing_designer_get`, `yuanjing_custom_skills_list`, `yuanjing_custom_skill_get`, `yuanjing_assets_list`, `yuanjing_asset_get`, `yuanjing_asset_register`.
- Read-only account: `yuanjing_get_balance` (get_balance / get_account_summary), `yuanjing_get_usage` (get_usage).
- Workflow lifecycle: `yuanjing_job_create`, `yuanjing_jobs_list`, `yuanjing_jobs_status_batch`, `yuanjing_job_get`, `yuanjing_job_outputs`, `yuanjing_quote_create`, `yuanjing_quote_get`, `yuanjing_job_submit`.
- Result information (get_results): `yuanjing_job_result`, `yuanjing_job_outputs`, `yuanjing_job_manifest`, `yuanjing_artifact_get`, plus standalone `yuanjing_task_get` / `yuanjing_tasks_list`.
- Standalone generation: `yuanjing_models_list`, `yuanjing_image_generate`, `yuanjing_tasks_list`, `yuanjing_task_get`, `yuanjing_task_retry`.
- Prompt reverse / business playbook: use Skill-local presets in `references/prompt-presets.md` only. Paid `yuanjing_shop_panel_*` tools are **not** exposed on MCP.
- Local habit profile and timed schedules stay on the Node CLI (`profile *`, `schedule *`, same trust boundary as `approval *`). They are not MCP tools in this package; MCP hosts continue exact-price confirmation unless they add an equivalent trusted local adapter.

`tools/list` embeds the current OpenAPI request schemas for request-body tools and startup verifies every curated tool against a current `operationId`. Individual tools are intentional: the Agent can select a capability, form, plan, Job, quote, result or task action without a generic arbitrary-URL tool.

## Download boundary (MCP)

Opaque download-grant tools stay off MCP on purpose. For compliant downloads:

1. Read download entry points only from `yuanjing_job_result` / `yuanjing_job_outputs` / `yuanjing_task_get` response fields.
2. If download capability is closed or the API returns `capability_disabled` / insufficient scope, stop and tell the user — do not invent URLs.
3. Never concatenate storage, CDN or third-party provider URLs from task IDs or filenames.
4. When local file delivery is required and download is enabled, use the CLI authenticated delivery commands instead of MCP.

When a production capability flag is off, MCP must return the API's `capability_disabled` (or equivalent scope/403) error as-is. Seeing a tool in `tools/list` does not bypass closed flags.

## Safety boundary

- Planning, plan updates and Job creation do not generate images or charge credits.
- `yuanjing_job_submit`, `yuanjing_image_generate` and `yuanjing_task_retry` can start billable work. The Agent must still follow `SKILL.md`: show expected credits, obtain **explicit user confirmation**, then call with quote bindings / `confirmed=true`. Calling the tool is not evidence that the user already confirmed. Prompt reverse / business playbook use Skill-local presets (`references/prompt-presets.md`) and must not be the default paid MCP path.
- A local timeout is not a backend failure. Query the same Job or task; never resubmit automatically.
- Upload init is deliberately not exposed because it returns protected signed-storage material that must not enter Agent tool output. Use `scripts/yuanjing-cli.js asset upload` for the protected init/PUT/complete sequence. MCP can register only an already completed owner-bound site upload.
- Opaque download-grant and private signed-upload operations are deliberately absent from MCP and the packaged Agent-safe OpenAPI so temporary authorization material cannot enter generic Agent tool output. Use the CLI's protected upload and authenticated artifact/package delivery commands when local file transfer is required.
- Tool errors expose only a stable code, safe message, HTTP status, safe retry interval and documented unsupported-field names. Bearer keys, request URLs and raw headers are never returned.

The API remains authoritative for ownership, scopes, feature flags, workflow readiness, quote validity, credit reservation and result availability. Seeing a tool in `tools/list` does not mean its default-off server capability is enabled.


## Task and workflow Job polling quota

`GET /api/v1/tasks`, `GET /api/v1/tasks/{taskId}`, owner-bound workflow Job reads and `yuanjing_jobs_status_batch` remain audited and minute-rate-limited, but do not consume the Developer Key mutation daily quota. HTTP 429 responses include `retry_after_seconds` / `Retry-After` and `automatic_paid_retry=false`. Never create a new paid task or Job after 429 or timeout; resume the original task or Job IDs.
