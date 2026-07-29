# User journeys

## Complete a structured listing draft

1. Discover the exact capability, inspect its three explicit planning/standalone/workflow status fields, and, when requested, select an owned designer or read an owned skill canvas. Preserve the exact custom-skill version, output-node ID and returned `execution_capability_id`; saved canvases currently use `image.free-generation`. Stop before planning if `planning_status` is unavailable; never treat standalone availability as workflow availability.
2. Upload local source images with the default private `asset upload`, or register an already completed site upload. Use stable client request IDs and retain only returned asset IDs in conversation state. Never retain signed upload data.
3. Create a plan and inspect `missing_fields`, `status`, `version`, outputs and estimate.
4. Use `quick` mode for a simple one-off request and ask only missing required answers. For ecommerce sets, use `professional_form`: present one grouped form containing missing required answers and relevant optional choices (output mix such as white-background/scene/main/detail, competitor references, designer, style, audience, price positioning and model policy). Mark optional fields, accept “交给源景决定”, and never invent an uploaded reference. Patch supplied answers with `plan update --expected-version <latest> --inputs-json ...`.
5. Repeat until the plan is `ready_for_quote`.
6. Create a workflow Job using a stable `client_request_id`; this does not execute or charge.
7. Create and show an active quote. State its expiry, bound Job version/snapshot, zero reservation and `execution_allowed: false` before submission.
8. Reread the exact capability immediately before submission. Submit only when its live `workflow_execution_status=enabled`; main-image, detail-page, Taobao, Pinduoduo and commerce reference recreation also require their independent commerce execution gate and fresh capable Worker heartbeat. Keep disabled Jobs planning-only and never reroute them by dropping assets or output slots.
9. If workflow submit is explicitly enabled, obtain approval of the exact quote and run `job submit` with its unchanged quote version, Job version and credits. On a local Node host, add `--background-delivery --label <short-name>`. Only an accepted response plus successful local queue creation permits “已调用源景 AI，任务正在后台生成；完成后会自动下载并整理”. If local queue creation fails after acceptance, show the returned `job delivery-enqueue` recovery command and never submit again.
10. Query and deliver only the same Job. Use `job delivery-status` for progress and `job delivery-run` to resume after restart. The worker may read Job/Manifest and issue/redeem Artifact grants; it must never call submit, generation, retry or automatic recovery execution.
11. For terminal full or partial results, verify each visible local image and the internal ZIP/Manifest evidence. Report `delivered`/`partial_delivered`, the direct image directory, API-proven effective model and ledger-proven charged/refunded credits. Always append a short material digest (filenames / slot labels; preview when the host can show images) and 2–4 next-path suggestions. Keep technical records out of the user's normal browsing path. A transport problem is a download problem, not a generation failure.
12. Use manual `job artifact-download` or `job package-download` only when the host cannot run the local queue or the user explicitly requests one file. Never expose an opaque grant URL.

## Optional bounded automatic approval

1. Keep exact-price confirmation as the default, while supporting one summarized confirmation for a named batch or bounded time window. Example: `今天内，源景自由生图单任务不超过 100 算力、总计不超过 500 算力、最多 5 张，到本地 24:00 前不用逐次问我。`
2. Require capability scope, per-job/daily/total credits, per-job/total outputs and validity. Ask once for only genuinely missing bounds; never invent or enlarge them. When “最多 5 张” is the only output bound，安全地同时映射为 5 张/单任务和 5 张/累计上限。
3. If the host already knows the user's timezone, map “今天 / 到 24 点” to `--until-end-of-day --timezone <IANA timezone>` rather than a rolling `--days 1`. Shanghai example: `approval enable --max-per-job 100 --daily-limit 500 --total-limit 500 --max-outputs-per-job 5 --total-output-limit 5 --until-end-of-day --timezone Asia/Shanghai --capabilities image.free-generation --yes --json`.
4. When the live manifest advertises enabled server policies, use `approval server-enable` with those bounds. It creates a pending intent, opens the official account page and waits for one explicit browser confirmation; enabling itself never quotes, generates or charges. Otherwise use the local `approval enable` fallback and disclose its one-host scope.
5. Immediately run `approval status` and echo scope, five bounds, timezone and expiry, ending with `仅设置授权，当前未报价、未生成、未扣费。` Before each paid submission, the stored policy must remain active, bound to the current API base URL/API key/device, cover the exact quote or standalone request binding, and have enough allowance.
6. When covered, use `--use-approval-policy` instead of `--yes`. Before submission, notify rather than ask: `按你的免确认设置，正在调用源景 AI「<能力>」，使用 <模型>，生成 <数量> 张 <尺寸/比例> 图片，消耗 <算力> 算力。` Continue with the normal accepted/background-delivery update after the API accepts it.
7. Restore exact-price confirmation when the policy is missing, revoked, expired, bound to another key/base URL/device, outside scope, above any bound or rejected because the request changed. Summarize multiple affected items and ask once; never silently increase a limit.
8. Treat an uncertain network submission as consuming its allowance and query the same task/Job. Do not reuse its stable submission ID to submit again.
9. Use the policy for one settlement-backed failed-output retry only when the resulting net spend remains within its limits and the 30% tolerance. Never use it for manual handoff, payment, recharge, refund, balance adjustment or deployment. Revoke it with `approval revoke --yes` when requested.
10. Treat the local policy as one-client protection only. Cross-Agent commercial use requires the server-side policy advertised by the live API; never claim synchronization merely because the local file exists.

## Local profile backfill

1. After `auth status`, run `profile get`. When usable, merge `plan_input_hints` into optional plan fields and mention the recall in one line.
2. Persist only after the user asks to remember defaults (`profile set ... --yes`). Clear on request with `profile clear --yes`.
3. Profile never replaces missing required assets or billing confirmation.

## Local scheduled generation

1. Require a usable approval policy before accepting “到点直接生成 / 不用每次确认”.
2. Create with `schedule add` (`--at` or UTC `--cron`) plus capability, instruction and `max-credits`.
3. On due: plan → quote → submit only under `--use-approval-policy` when quote ≤ max-credits; then `schedule mark-fired`.
4. If approval/quote/credentials fail, notify and do not submit. No background server daemon in this package.

## Failed or incomplete workflow Job

1. Read the Job before taking action.
2. Create a recovery plan with the same stable request ID. Treat it as diagnosis only: no image-engine call, automatic retry or charge occurs.
3. Preserve succeeded slots and wait for in-flight slots. Do not resubmit failed slots automatically.
4. When `retry_slot_ids` is non-empty and the reservation is still open, run `job slot-retry --yes --expected-credits 0` (optionally `--slot-ids`) without interrupting the user when the original task approval covers this zero-added-credit recovery. Do not paste produced prompts into standalone generation.
5. If the plan requires operator review, explain the state change and request approval before `job manual-handoff --yes`.
6. If reservation is already settled/refunded, explain that a new Job is required; do not call slot-retry.

## Reference recreation

Clarify which composition, lighting, background, color or hierarchy traits may be referenced. Do not copy another brand's logo, text or protected identity.

## Timeout

If a standalone `task wait` times out, continue querying the same task. Never create another paid task merely because the Agent stopped waiting.

## Standalone free-image generation

1. Run `generate image ...` without `--yes`; it may query only read-only `GET /api/v1/models` pricing and therefore requires `models:read`, never submits a generation POST, and returns `generation_preview`. Show one concise line: `已匹配源景 AI Agent Skill，计划使用：<capability>｜计划模型 <planned_model>｜<size>｜<count> 张｜预计 <expected_credits> 算力。确认后开始。` Do not say the API has been called.
2. Ask the user to explicitly approve that price. Do not treat the initial image request as billing confirmation.
3. After approval, reuse the preview-provided `generate image ... --yes --expected-credits <preview-total>` flags. On a local Node host, background delivery is the **default** (returns immediately; delivery continues outside the Agent turn). Pass `--no-background-delivery` only to opt out, or `--wait` only when the user explicitly wants the Agent to keep polling. Only after the API accepts the request and local queue creation succeeds, say `已调用源景 AI，任务正在后台生成；完成后会自动下载并整理，您可以继续处理其他事情。` Append `任务 <task_id>` only on request or when needed for diagnosis.
4. When the user confirms multiple independent image tasks, **submit them concurrently** after each has its own accepted confirmation (or a covering approval policy). Do not serialize “wait for A to finish, then submit B”. Keep one stable `client_request_id` per task and never reuse another task’s ID.
5. If the server returns `generation_price_changed`, fetch a new preview. For the same task, continue with the exact new price without asking when it is no more than 130% of the approved budget; otherwise show the difference and ask once.
6. Background delivery defaults to `~/Desktop/源景AI作品/<date>/`, with images named `<label>_<sequence>.<ext>` directly in that date directory. It creates no visible per-task or per-image folders, preserves completed files across restarts, and writes Manifest/queue evidence only inside `.yuanjing-delivery-queue`. Use `delivery status <task-id>` for progress and `delivery run <task-id>` to resume the same local queue. `--root` changes only the local delivery root.
7. The local queue must never contain the API key or result URLs and must never call generation/retry endpoints. Its delivery safety window is 20 hours, leaving margin before the temporary 24-hour object lifecycle; reaching the deadline changes the state to `attention_required`, not a new generation.
8. For `completed`, `succeeded`, `partial_success`, or `partial_completed`, verify the delivered/requested count and report completion only after `delivery status` is `delivered` or `partial_delivered` and the local files plus manifest exist: `源景 AI 已完成：<delivered>/<requested> 张｜下载目录 <path>｜实际模型 <effective_model-or-API未证实>｜实际算力 <charged_credits-or-账本未证实>。` Use “已部分完成” for partial results. Never replace an unconfirmed actual value with `planned_model` or `expected_credits`.
9. If the backend task is complete but download temporarily fails, say `图片已经生成，当前仅本地下载未完成；正在继续下载同一个任务，不会重新生图，也不会重复扣费。` Do not say generation failed.
10. On timeout, query the same task ID and say `源景 AI 任务仍在处理中；本地等待已超时，将继续查询同一任务，不会重复提交。` Do not say failed. If that task later becomes terminal failed and the ledger proves no charge or a completed refund, use `task retry --yes --expected-credits <current-exact-total>` once without asking when net spend remains within the approved 30% tolerance.
11. On `reconciliation_required`, stop local delivery and report the outcome as unresolved, not failed. Query the same task or request operator reconciliation; never call retry because the Yuanjing image engine may already have accepted the original task and charge.

`planned_model` is the preview/request choice. `effective_model` is the model the task/result API proves was actually used, including an API-reported fallback. Keep both labels when they differ. Default to one-line updates; expand task ID, timestamps or recovery detail only when useful.
