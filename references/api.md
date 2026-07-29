# Public Agent API

Base URL: `https://yuanjing-ai.com`. The CLI reads its bearer key only from `YUANJING_API_KEY`.

The `openapi.json` inside the downloadable Skill is an Agent-safe subset. It intentionally omits private signed-upload operations, opaque download-grant issuance and token redemption. Those file-transfer operations remain implemented by the packaged local CLI, which keeps temporary authorization data out of generic Agent tool output.

## Assets

| CLI | Endpoint | Contract |
|---|---|---|
| `asset upload --file <path>` | init → signed PUT → complete | Protected temporary upload and owner-scoped registration. |
| `asset upload --file <path> --local-dev` | `POST /api/v1/assets/upload` | Explicit loopback-only multipart development mode. Never a fallback. |
| `asset register --upload-key <key>` | `POST /api/v1/assets` | Register an already completed, owned site upload. This is not file upload. |
| `asset list` | `GET /api/v1/assets` | List active owned assets. |
| `asset get <id>` | `GET /api/v1/assets/{id}` | Read an active owned asset. |
| `asset delete <id> --yes` | `DELETE /api/v1/assets/{id}` | Soft-delete an owned asset record. |

`asset upload` computes SHA-256 locally and performs the protected upload sequence described in [protected-upload.md](protected-upload.md). It never prints the local path, API key, signed URL, signed headers or storage key. Pass a stable `--client-request-id`; reusing it with different bytes or metadata returns an idempotency conflict. `asset register` accepts only a server-known `uploads/users/...` key from the existing site upload flow. Never pass a remote URL. Asset and Job persistence is server-side and requires no client flags or local database access. Asset operations do not call a model or charge credits.

## Discovery and designers

- `capabilities list/get` maps to `GET /api/v1/capabilities[/{id}]`. Inspect `planning_status`, `standalone_generation_status` and `workflow_execution_status` before planning or choosing a paid surface. The top-level capability `execution_status` is deprecated. Each nested `image_recipes[].execution_status` is a separate, authoritative status for that exact recipe.
- `capabilities map|form|playbook` → `GET /api/v1/agent/capability-map`, `/forms/{capabilityId}`, `/playbook`. MCP: `yuanjing_capability_map_list`, `yuanjing_capability_form_get`, `yuanjing_playbook_get`. Use them to discover Chinese names, aliases and which existing executor each feature binds to. Capability map includes `advisor.product-intake` (识图补表参谋) and Skill-local `shop.*` presets — no paid shop-panel submit on the Agent path.
- `advisor intake --instruction ...` → `POST /api/v1/jobs/intake` (MCP: `yuanjing_advisor_intake`). **Never charges.**
- `site-feature quote|submit <feature-id> --body-json ...` → `POST /api/v1/agent/site-features/{featureId}/quote|submit` (MCP: `yuanjing_site_feature_quote|submit`). Flag-gated; echo `confirmation_echo` on submit. Ordinary website users are unaffected.
- **反推提示词 / 商业打法** are Skill-local presets in `references/prompt-presets.md` (no charge, no workflow). Do **not** call `shop-panel` CLI or `POST /api/v1/shop-panel/*` from the default Skill path.
- `designer list/default/get` maps to the owned designer read endpoints.
- `custom-skill list/get` maps to the owner-scoped skill-canvas read endpoints and requires `custom-skills:read`. Responses expose only names, input roles, effective delivery settings, version, enabled output-node IDs and the fixed `execution_capability_id`; they never expose node prompts or private designer instructions. The current execution capability is `image.free-generation`.
- To run a saved skill canvas, read it first, inspect `capabilities get image.free-generation`, then plan with its exact `custom_skill_id`, `custom_skill_version` and selected `canvas_output_node_id`. The server privately compiles the owned graph into per-screen requests. If the version changed, reread it instead of running an older canvas. A referenced designer must belong to the same account and requires `designers:read`. Never remove the canvas or asset fields and fall back to standalone generation.

## Versioned planning

- `job plan --instruction ... [--inputs-json '{...}']` → `POST /api/v1/jobs/plan`
- `plan get <plan-id>` → `GET /api/v1/plans/{planId}`
- `plan update <plan-id> --expected-version N --inputs-json '{...}'` → `PATCH /api/v1/plans/{planId}/inputs`

Planning and updates do not execute, freeze or charge. Always use the newest returned `version`. A stale version returns `plan_version_conflict`; reread before deciding whether to reapply user input. `--inputs-json` is available on both `job plan` and `plan update`, is parsed in memory, must be an object, is capped at 32 KB and is never read from or written to a file. Common input flags can be used alongside it and take precedence. For an image recipe, obtain its public form from `capabilities get image.free-generation`, then send the original Chinese instruction, owned assets and known `recipe_inputs`; never invent internal workflow definitions. Slot **produced** prompts on `job outputs` are readable after the Job exists; they must not be used to silently open a new billable path.

When the image-recipe feature is live and no explicit capability/recipe override is supplied, `job plan` infers the atomic recipe from the original Chinese instruction: white-background, product scene, one selling-point visual, or compliant reference recreation. It may reuse an explicitly stated scene, selling point, material and platform as public form answers. Package/listing/detail/main-image wording has higher precedence and never collapses into one atomic recipe. Treat the returned `capability_id`, `selection_reason`, `image_recipe`, `resolved_inputs` and `missing_fields` as authoritative; do not rely only on client-side keyword guessing.

Commerce count contracts are fixed before quote: `commerce.main-image` accepts 5–10 outputs and `commerce.detail-page` accepts 10–16 screens. Platform listing plans additionally require a resolved `package_scope`: `listing_images` permits zero detail screens and defaults to five main images, while `full_listing` requires 10–16 detail screens and defaults to five main images plus ten detail screens. A scope/count conflict is rejected before Job creation or charging.

Commerce and platform plans also return `proposed_output_slots`. Each item has a stable slot identity, public code/label/purpose, optional exact selling-point binding and a safe filename stem. The server compiler verifies this array again before execution; clients must preserve it and must not invent or reorder responsibilities. Detail pages keep the standard core ten screens first and may append up to six advertised extension screens.

Image recipe forms may additionally require `reference_assets`. Upload product assets with `--role product` and visual references with `--role reference`; the plan rejects conflicting or mismatched roles. Current recipe IDs are `product_white_v1`, `product_scene_v1`, `product_selling_v1` and `image_recreate_v1`. These owned-asset recipes are nested under `image.free-generation`, not the standalone paid generation endpoint and not the older `commerce.white-background`/`commerce.scene-image` contracts. Availability is runtime-controlled, so read the nested recipe `execution_status` before planning and reread the capability before submit.

## Workflow Jobs

- `job create --plan-id <id> [--client-request-id <id>]` → `POST /api/v1/jobs`
- `job list [--limit N]` → `GET /api/v1/jobs`
- `job status-batch --job-ids <id1,id2,...>` → `POST /api/v1/jobs/status-batch`. It reads up to 100 existing owned Jobs in one query, returns owned Jobs in first-seen order, and reports missing or non-owned IDs together in `missing_job_ids`. It never creates, submits, retries or charges.
- `job get <job-id>` → `GET /api/v1/jobs/{jobId}`
- `job outputs <job-id>` → `GET /api/v1/jobs/{jobId}/outputs`. Each slot may include the **produced generation `prompt`** (the text used for that output) and a public `responsibility` summary. This is not the internal workflow graph or compiler template source. Do not treat a returned prompt as authorization to standalone-resubmit; keep Job/quote recovery rules.
- Retired `job confirm` returns `410 workflow_confirm_replaced_by_submit` and cannot change state.

Create converts a ready plan into an `awaiting_confirmation` record without execution or charge. Use quote → explicit approval → atomic submit as the only confirmation path.

## Quotes and recovery

- `quote create --job-id <id> [--client-request-id <id>]` maps to `POST /api/v1/jobs/{jobId}/quotes`.
- `quote get <quote-id>` maps to `GET /api/v1/quotes/{quoteId}`.
- `job recovery-plan <job-id> [--client-request-id <id>]` maps to `POST /api/v1/jobs/{jobId}/recovery-plan`.
- `job slot-retry <job-id> --yes --expected-credits 0 [--slot-ids id1,id2] [--client-request-id <id>]` maps to `POST /api/v1/jobs/{jobId}/slot-retry`. This is an operator fallback: the Worker normally re-queues retryable failed slots automatically once under the same open (`reserved`) reservation, with zero added credits and successful slots preserved. Do not race the automatic recovery. The fallback rejects settled/refunded reservations (`workflow_slot_retry_settled`) and does not accept client prompts.
- `job manual-handoff <job-id> --yes [--reason operator_review]` maps to `POST /api/v1/jobs/{jobId}/manual-handoff`.

Quotes are authoritative for price and the immutable Job version/snapshot until expiry. Creating one reserves zero credits and supersedes an older active quote for the same Job. Recovery planning persists a diagnostic snapshot but makes zero image-engine calls, starts no execution and performs no retry. Slot retry re-opens the handler outbox and starts a `manual_recovery` attempt using the server-stored `slot_requests`. Manual handoff changes Job/output-slot state, so the CLI requires explicit `--yes`.

## Bounded local automatic approval

The Node CLI may persist an optional local approval policy. It is disabled by default; the live API may additionally advertise a server-side policy for atomic enforcement across Agents.

- `approval status` reads its current usability and today's reserved/accepted/uncertain allowance.
- `approval server-enable ... --yes` uses the same required bounds, creates a pending intent, opens the official account confirmation page, polls the approved intent and stores only the returned non-secret policy ID. It never quotes, generates or charges while enabling.
- `approval enable --max-per-job <credits> --daily-limit <credits> --total-limit <credits> --max-outputs-per-job <count> --total-output-limit <count> (--days <1-90> | --until-end-of-day --timezone <IANA>) --capabilities <ids> --yes` requires explicit user-selected bounds and stores only one-way credential/device bindings.
- `approval revoke --yes` revokes the active local policy without changing balance or prior tasks.
- `job submit ... --use-approval-policy` and `generate image ... --use-approval-policy --client-request-id <stable-id>` may replace the ordinary per-request `--yes` only when the exact quote is covered.

Changing the API key/base URL/device, expiry, a capability mismatch, any credit/output excess or a changed exact request binding fails closed and restores confirmation. Accepted, pending and network-uncertain submissions count against the limits. The same stable submission ID cannot be submitted twice; query the same task/Job after an uncertain response. Definite no-charge 4xx rejection releases the local reservation. This policy never applies to retries, manual handoff, payments, refunds, balance changes or deployment. A local policy does not synchronize to another host or Agent client; use the live API's server-side policy only when that capability is explicitly advertised.

## Local agent profile (habits / soft identity)

Optional local preferences for backfilling Skill forms. Not an account API; same host-local trust boundary as approval.

- `profile get` returns `preferences`, `plan_input_hints`, and whether the stored fingerprint matches the current key/base URL.
- `profile set --visual-style|--audience|--price-positioning|--model-policy|--clarification|--designer-id|--output-mix|--shop-label|--notes --yes` merges allowlisted fields only.
- `profile clear --yes` deletes the local file.
- Never store API keys, prompts that claim efficacy/price facts, or billing bypass flags in the profile. Profile hints never skip quote confirmation.

## Local agent schedules (timed generation queue)

Local one-shot (`--at`) or 5-field UTC cron schedules. The store does **not** submit or charge by itself.

- `schedule list` / `schedule due` inspect configured and currently due items.
- `schedule add (--at <ISO>|--cron <m h dom mon dow>) --capability <id> --instruction <text> --max-credits <n> [--label <name>] --yes` requires a later usable approval policy for unattended submit.
- After Agent completes plan→quote→`--use-approval-policy` submit for a due item, call `schedule mark-fired <id> --yes`.
- `schedule remove <id> --yes` / `schedule clear --yes`.
- Fail closed when approval is missing, quote exceeds `max_credits`, or credentials changed. No auto-retry.

## Default-off workflow execution candidate

Only proceed from an existing plan/Job/quote to workflow submit when the selected capability reports `workflow_execution_status=enabled`. Enabled is fail-closed: all runtime flags, Provider-query reconciliation and a fresh fully capable Worker heartbeat must be present. It is a point-in-time snapshot, and atomic submit rechecks heartbeat freshness. A disabled workflow status stops execution, but does not override a separately available `planning_status`; planning-only work may continue without charge when the selected nested recipe itself is available.

- `job submit <job-id> ... --yes` maps to `POST /api/v1/jobs/{jobId}/submit`.
- Copy `quote_id`, `quote.version`, `quote.job_version` and `quote.amount.credits` into the CLI flags without modification.
- Require explicit approval of that exact quote. The accepted transaction reserves credits, confirms the Job and activates its staged dispatch atomically.
- Use this command only when the exact capability currently reports `workflow_execution_status=enabled`. Commerce and platform capabilities additionally require their independent commerce execution gate; all stores must remain on the same SQLite file.
- Treat `workflow_submit_disabled` or another 404 as unavailable. Do not fall back to standalone generation when the plan contains assets or a designer, and do not silently remove those inputs.
- On a response timeout, query the same Job. Reuse the exact binding only for an idempotent transport replay; never create a new Job or quote automatically.
- Require the enabled Worker runtime to have Reservation settlement injected. Internal recovery may reconcile an `unknown` acceptance receipt, but it must query the same stable Yuanjing task and never resubmit image-engine work.

Do not infer commerce readiness from planning success or from the existence of A01/A02 adapters. Main image, detail page, Taobao, Pinduoduo and reference recreation use the same durable Job/Worker/Artifact chain only when the live capability directory reports workflow execution enabled; otherwise stop after planning and quoting without charge.

## Default-off workflow results and downloads

- `job result <job-id>` maps to `GET /api/v1/jobs/{jobId}/result`.
- `job manifest <job-id>` maps to `GET /api/v1/jobs/{jobId}/manifest`.
- `job artifact <job-id> <artifact-id>` maps to the owner-bound Artifact route.
- `job artifact-download ... --output <path>` issues and immediately redeems an opaque single-image grant.
- `job package-download ... --output <path>` issues and redeems a ZIP for all available Artifacts or an explicit `--artifact-ids` subset.
- `job submit ... --background-delivery --label <name>` returns after the accepted submit and queues non-blocking local delivery for that same Job. Queue creation failure is returned beside the accepted submit with `recovery_command`; it never means the caller should submit again.
- Background workflow delivery uses one singleton runner per delivery root, not one process per Job. Each pass scans at most 100 validated local Job records and performs one `POST /api/v1/jobs/status-batch`; nonterminal Jobs only update local status, while terminal Jobs reuse the existing per-Job lock, Manifest, authenticated download and SHA-256 verification path.
- `job delivery-status <job-id>` reads one local workflow queue record. `job delivery-run <job-id> --once` preserves the manual same-Job recovery path. `job delivery-batch-run --once` runs one bounded singleton batch pass for diagnosis; without `--once` it is the background runner. `job delivery-enqueue` recovers local queue creation without creating or charging a Job.
- `job status-batch` is the preferred remote progress query when several accepted Jobs are in flight. A timeout or 429 means query those same Job IDs again after `Retry-After`; it never authorizes creating or submitting replacement Jobs.
- Workflow delivery defaults to `~/Desktop/源景AI作品/<date>/`. It writes images directly in that directory as `<label>_<responsibility-filename>.<ext>` and never creates a visible folder per Job or Artifact. It requires the Job output count and every public Manifest Artifact's immutable SHA-256, verifies byte size plus SHA-256, and writes progress after every file. The Artifact ZIP, allowlisted Manifest, locks and settlement evidence stay in the internal `.yuanjing-delivery-queue/records/<job>/` area. The queue binds the complete local manifest by SHA-256, so later edits to credits, models, responsibilities or delivery evidence invalidate completion.
- `waiting_for_generation` means the Job remains nonterminal. `delivered` and `partial_delivered` require verified local files. `download_retry_scheduled` concerns transport only. `attention_required` stops on ownership/authentication, unsafe local queue paths, invalid Manifest/grants/types, deadline or local/remote integrity mismatch. None of these states invokes generation or recovery execution.

Result projection and download availability are authoritative only when the live capability response advertises them. Public responses expose `artifact:<id>` references, dimensions, hashes, model evidence and finalized ledger values, never storage locators or internal generation-node URLs. The opaque download path remains bearer-authenticated, expires in about five minutes and is single-use. The CLI rejects a non-Yuanjing token path, unexpected content type, oversized bytes or an existing output file.

## Standalone generation

The `/api/v1/images/generations` and `/api/v1/tasks` surface remains separate and may be billable. Before the first request, run `generate image ...` without `--yes`: it may call only the read-only `GET /api/v1/models` pricing endpoint, which requires `models:read`; it returns `generation_preview` and never submits a generation POST. Use it to show the current request and credits, but do not depend on undocumented preview fields. After initial budget approval, reuse the preview-provided `--yes --expected-credits <preview-total>` flags; the request sends `confirmed: true` and the current exact `expected_credits`. Missing approval returns `generation_confirmation_required`. A changed authoritative price requires a new preview; the Agent may continue without asking when the same task remains within the approved budget's 30% tolerance.

Standalone generation is fail-closed. Its JSON body accepts only `client_request_id`, `prompt`, `model`, `aspect_ratio`, `image_size`, `n`, `confirmed` and `expected_credits`. Workflow-only fields such as `asset_ids`, `designer_id` and `capability_id` return `422 unsupported_field` with `unsupported_fields`; they are never silently ignored. Do not remove those fields and resubmit as though the requested material or designer had been applied. Only the separately enabled free-image workflow submit candidate can execute such a plan.

After a confirmed `generate image ... --yes`, **background delivery is the default** on a local Node host (creates a local delivery record, returns immediately, and starts a detached worker that only polls the same task). Pass `--no-background-delivery` to opt out, or `--wait` / `--download-dir` for intentional blocking. The default root is `~/Desktop/源景AI作品`; use `--root` to override it and `--label` for readable image filenames. Images land directly in the date directory. Inspect with `delivery status <task-id>` or resume the same record with `delivery run <task-id>`. The queue stores neither the API key nor result URLs, downloads each file atomically with content and size checks, and keeps Manifest evidence inside its internal record directory.

When multiple independent generation tasks are confirmed, submit them **concurrently**; do not wait for one task to finish before submitting the next. Each task keeps its own stable `client_request_id`.

Use `--wait` only for intentional blocking polling and `--timeout <milliseconds>` to bound only that client-side wait. Task polling uses 5s → 10s → 20s → 30s backoff, honors `Retry-After`, and never creates a new paid task on timeout or HTTP 429. `GET /api/v1/tasks` polling is audited but does not consume Developer Key dailyQuota; minute rate limits still apply. Legacy `--download-dir <directory>` implies waiting and saves currently available images from a `completed`, `succeeded`, `partial_success`, or `partial_completed` task. Result URLs are deduplicated, filenames are sanitized, and existing files are never overwritten. A wait or delivery timeout is not a generation failure: query the same task ID. A `reconciliation_required` task means the Yuanjing image engine is still reconciling an original submission; keep querying that same task or request operator reconciliation, and never retry it because the original outcome and charge are still unknown. For a terminal failure, `task retry --yes --expected-credits <current-exact-total>` may reuse the original approval once when settlement and the 30% net-budget tolerance are satisfied.

Treat preview capability/model/size/count/credits as planned values. “正在生成” requires an accepted executable generation response, not a plan, quote or workflow confirmation. At completion, report the task's delivered/requested count, the actual download directory, the API-proven effective model and the ledger-proven actual credits. If either actual value is absent, label it unconfirmed instead of substituting the plan or estimate. Never expose the API key, signed upload data, internal generation-node metadata, internal workflow prompts or raw internal diagnostics.
