---
name: yuanjing-ai
description: Use Yuanjing AI through its Agent API for natural-language image generation, direct video generation, one-click storyboard-to-video creation, ecommerce visuals, exact quotes, safe task recovery, and organized local delivery. Also use for local prompt planning, prompt reverse-engineering and business playbooks without charging credits. Use when the user asks Yuanjing to make an image or video, create a product video, turn product references into a finished short video, improve prompts, or run an API-driven ecommerce visual workflow without opening the website.
---

# Yuanjing AI

When the user pastes the Developer Center “复制给 Agent” prompt, treat that message as explicit but narrow authorization to discover the official manifest, verify and install this Skill through the current host's native Skill, Connector, MCP or OpenAPI path, open the browser connection page, protect the local credential and run read-only self-tests. Do not ask for confirmation between those ordinary steps. Read `https://yuanjing-ai.com/.well-known/yuanjing-agent-skill.json` and verify the advertised source/version/integrity before installation. Prefer the official SHA-256 ZIP unless the repository source includes an immutable commit. If the host exposes local Node.js and filesystem access, run `scripts/yuanjing-agent-connect.cjs` from the installed Skill root; keep device/user codes and polling mechanics internal, and tell the user only to click “确认连接” in the opened browser. The script never overwrites an existing `~/.yuanjing/api-key`; it stores a new key without printing it, runs model/capability read-only probes, and only then activates write access. Unix uses directory 0700/file 0600, and Windows removes inherited ACLs, grants only the current user and verifies protection before self-test. Save or self-test failure removes only the newly written credential and aborts the pending server connection; an interrupted pending connection expires automatically. If the host cannot safely install, run Node.js, protect secrets or write local files, stop and explain the supported Connector/MCP/OpenAPI fallback instead of claiming success. ZIP and Cursor helpers are manual recovery adapters, not the primary user journey. Never ask the user to open a terminal, find hidden folders, copy codes or paste keys into chat.

When the user asks how to use this Skill, or speaks only in natural Chinese about ecommerce visuals, first read `references/usage-guide.md` and answer with that user-facing phrase guide. Keep command names, capability IDs and billing mechanics out of the default reply.

When the user wants free-form image creation, prompt improvement, multiple creative directions or post-generation visual review, read `references/prompt-planner.md` and `references/model-prompt-adapters.md`. Build an editable, model-independent SceneSpec before any quote and silently polish ordinary natural-language requests. Default ordinary and light-reference work to the cost-friendly Yuanjing G2; upgrade only for an explicit user preference or a task requirement documented by the live model adapter. Planning and read-only visual QA never authorize generation or a paid retry. Do not force free-form requests into a fixed recipe merely because they mention a product, white background, scene or poster.

When the user asks to generate a video, make a product short video, create a storyboard or produce a finished video in one click, read `references/video-generation.md`, `references/video-model-adapters.md` and `references/budget-recovery-policy.md`. Build a model-independent VideoSpec and run the read-only `video recommend` or `one-click-video recommend` command against live options. Prefer a currently compatible Veo model by default; use Omni, Sora or another model only when Veo does not satisfy the live specification or the user explicitly chooses it. Route an atomic video request to direct video generation; route “一键成片 / 从商品图做完整短片 / 先分镜再成片” to the storyboard then render flow. Quote each paid phase before submission, bind submission to the latest exact credits and quote fingerprint, reuse one stable client request ID, query the same task after acceptance, and apply the bounded budget-tolerance and automatic-recovery rules without repeatedly interrupting the user.

Use `scripts/yuanjing-cli.js` as the deterministic execution layer for file upload/download and direct command execution. On an MCP-capable host, read `references/mcp.md` and use the packaged `scripts/yuanjing-agent-mcp-server.cjs` for precise API tool discovery; do not reconstruct arbitrary HTTP requests when either adapter supports the operation.

This package is a protocol contract, not proof of product certification. Read `references/agent-compatibility.json` before integrating Codex Desktop, Claude Cowork, Tencent Marvis or Baidu DuMate. Keep every named client `compatible_unverified` until its current version passes the manual checklist in `references/agent-compatibility.md`.

## One-sentence interaction contract

Keep internal capability IDs, recipe IDs, Job versions and delivery mechanics out of the normal conversation. The user may speak only in Chinese, for example “做一张白底图”, “做淘宝完整套图” or “用我的设计师做详情页”. Infer the route, inspect the live public form, and present the supported target flow as four simple stages: 方案 → 精确报价与单次/批次/有界授权 → 后台生成 → 本地交付. If the current host or live API cannot support a later stage (including download), stop at the last supported stage and explain the safe alternative. Mention an internal ID only when diagnosing or when the user asks.


Use “一张/单张” as the strongest signal when it modifies 白底图、场景图、卖点图、复刻图或主图/首图, even when the sentence also contains a platform name. Use `quick` for one atomic image. Treat a bare “主图/首图” as **one hero image** (usually white-background product shot). Only expand to the 5–10 image main-image set when the user explicitly says “一套主图 / 主图套图 / 多张主图 / 5–10 张主图”. Use `professional_form` for a main-image **set**, detail page, listing set, full package, multiple SKUs or an ambiguous “整套”. Never ask the user to choose `product_white_v1`, `package_scope`, a capability ID or an English field name.

When the live image-recipe feature is available, submit the user's original Chinese instruction plus owned assets and known public form answers. The server deterministically infers the atomic white-background, scene, selling-point or recreation recipe and returns the resolved recipe as evidence. Do not make client-side English IDs the only routing mechanism. Use an explicit recipe/capability ID only for a deliberate backward-compatible or diagnostic override.

Before asking questions, inspect any attached or explicitly named local image when the host permits it, then discover the live capability/form when authentication is already configured. Ask one compact grouped business form containing all currently knowable missing fields. The later exact-price confirmation is a separate billing approval, not a second business-information form. If authentication is not configured, ask the user to configure `YUANJING_API_KEY` in the host secret/environment settings and to reply only “已配置”; never ask them to paste the key into chat.

Read `references/usage-guide.md` for the user-facing natural-language phrase guide. Read `references/one-sentence-routing.md` for the Chinese intent map, compact forms, defaults and user-facing response templates. The live API form and quote remain authoritative.

## Standard workflow

1. Run `auth status`. Authentication must already be available through `YUANJING_API_KEY` or the permission-protected local credential file created by the packaged connection script.
1b. **Local agent profile (habits / soft identity):** Run `profile get`. When `usable: true`, treat `preferences` and `plan_input_hints` as optional defaults for style, audience, price positioning, model policy, clarification style, preferred output mix, shop label and default designer id. Prefill optional form fields from these hints, tell the user in one short line what was recalled, and still ask only for truly missing required fields. Never treat profile values as proven commercial facts. When the user says “记住这些 / 设为默认 / 下次按这个”, run `profile set ... --yes` with only the fields they confirmed. Profile never bypasses quote confirmation or approval bounds. It is local to one Node CLI host (same trust boundary as approval policy) and does not sync across clients.
1c. **Scheduled generation (local queue):** When the user asks to “定时生图 / 每天自动出图 / 到点直接生成”, first ensure a usable bounded `approval` policy covers the capability and max credits. Then `schedule add` with `--at` or `--cron`, `--capability`, `--instruction`, `--max-credits` and `--yes`. On “跑定时 / 有没有到期任务”, run `schedule due`. For each due item: plan → quote; submit **only** with `--use-approval-policy` when the quote ≤ `max-credits` and policy covers it; then `schedule mark-fired <id> --yes`. If approval is missing or the quote is outside the approved 30% tolerance or stored ceiling, **do not submit** — notify and keep the schedule. There is no server daemon in P1; the Agent (or a local host loop the user starts) must poll `schedule due`. A terminal refunded failure may use the single bounded recovery in `references/budget-recovery-policy.md`; never schedule payment/refund.
2. Run `capabilities list`, then use `capabilities get` if routing is unclear. Inspect these status fields before planning. `planning_status` gates planning, `standalone_generation_status` gates only the separate standalone paid endpoint, and `workflow_execution_status` gates workflow execution. The deprecated `execution_status` field never proves readiness. This is distinct from each entry's nested `image_recipes[].execution_status`, which says whether that exact server-side recipe may be planned.
2b. Prefer `capabilities map` / `GET /api/v1/agent/capability-map` (and `capabilities form` / `capabilities playbook`) when matching a Chinese website feature name or alias to the correct executor. On MCP hosts use `yuanjing_capability_map_list` / `yuanjing_capability_form_get` / `yuanjing_playbook_get`. Do not invent backends; follow the mapped plan→quote→submit or site-feature quote/submit path (`site-feature quote|submit` / `yuanjing_site_feature_*`).
2c. **Advisor intake (no charge):** When the user attaches a product image or asks to “先参谋 / 识图补表 / 帮我看看缺什么”, inspect the image locally when the host allows, then run `advisor intake --instruction ... --asset-ids ... --observations-json '{"agent_visual_observations":[...]}'`. Send only visible attributes (color/shape/packaging). Never treat material, capacity, efficacy, price or ownership as proven facts. Ask **only** for server-returned `missing_fields` / `uncertain_fields`. Present the `confirmation_card` / `plan_summary` as planning advice. **Stop before Job create / quote / submit** when those routes are closed or the user only asked for advice. Paid quote/submit readiness is **live capability/console status**, not a hardcoded allowlist assumption — check `workflow_execution_status` / `submit_allowed` before promising paid generation.
2d. **反推提示词 / 商业打法（Skill 本地预设，不扣费）：** When the user asks to反推提示词 or提炼商业打法, read `references/prompt-presets.md` and run the matching preset in-chat (inspect attached images locally when the host allows). **Do not** call a remote workflow or deprecated paid panel adapter. These presets never charge credits. After the user accepts the draft prompt/playbook, only then may you route into normal paid `job plan` → quote → submit if they want images generated.
3. When the user asks to use “我的设计师”, run `designer list` or `designer default`. Read only designer summaries authorized for the API-key owner. The plan resolves the selected owned designer and its version into the immutable execution snapshot; if the designer changes or becomes unavailable before projection/submission, rebuild the plan and ask again when the visible result or quote changed instead of silently substituting another designer. When the user asks to run “我的技能” or a skill-canvas workflow, run `custom-skill list/get`, preserve the returned skill `version` and output `node_id`, and plan with those exact values. Saved skill canvases execute only through their returned `execution_capability_id`, currently `image.free-generation`; inspect that exact capability before planning and again before submission. Never route them to a commerce capability or the standalone generation endpoint.
4. Confirm that the user owns or is authorized to use each supplied product/reference image. Use `asset upload --file ...` to transfer a local JPG, PNG or WEBP through the protected temporary upload flow and receive an owned asset ID. The CLI must complete init, signed PUT and complete as one operation. Use `asset register` only for an already completed site `upload_key`. Prefer running Advisor intake after upload when the user wants a filled plan card before questioning.
5. Run `job plan --instruction ...` to create a versioned planning draft. Planning does **not** start generation or charge credits. When `capabilities get image.free-generation` advertises an available image recipe, send its public form answers through `--inputs-json`; do not ask for or reconstruct internal workflow definitions. After a Job exists, `job outputs` may return each slot's **produced generation prompt** for inspection; that is an output artifact, not a license to bypass quote/submit or to invent a new paid path.
6. Choose the clarification style from the user's requested output count and scope. Use `quick` for a single white-background, scene, selling-point or recreation image. Use `professional_form` for 主图套图、详情页、淘宝/拼多多上架图或完整套图. Present one compact form covering required fields plus useful optional choices such as white-background/scene/detail/main-image outputs, competitor references, owned designer, visual style, audience, price positioning and model policy. Mark optional items and allow “交给源景决定”. Apply answers with `plan update` using the latest `version`, then read the plan again when needed.
7. Planning may remain available while execution is disabled. When `planning_status` allows it and the selected nested recipe reports `execution_status=available`, finish the plan. A ready plan may be converted to a Job and authoritative quote only when those routes are available; quote creation does not reserve credits or permit execution.
8. Treat workflow execution as unavailable unless the selected capability reports `workflow_execution_status=enabled`. This is a live snapshot requiring Provider-query recovery and a fresh fully capable Worker heartbeat; submit must still recheck readiness. **Quote → user confirm → submit contract (mandatory):**
   1. Call quote (`quote create` / `yuanjing_quote_create`) and read the authoritative quote.
   2. Show the user the exact model, output count, and expected credits from that quote.
   3. Wait for user confirmation of that exact quote (shown price/count/model). Clear yes words count: “确认 / 可以 / 好的 / 行 / 行吧 / 就按这个 / 开始”. Vague assent that does not bind to the shown price/count/model (e.g. “随便 / 看着办”) is not confirmation. Soft browse-only phrases do **not** count: “继续看看 / 再想想 / 先别生成”. If the user already enabled a bounded approval policy that covers this quote, use it instead of asking again.
   4. Only after that confirmation may you call submit (`job submit ... --yes` / `yuanjing_job_submit`) with the exact `quote_id`, quote/job versions, `expected_credits`, and stable `client_request_id`.
   5. If initial confirmation is missing or ambiguous, **do not submit**. When an approved task needs a fresh quote, read `references/budget-recovery-policy.md`: continue without asking when the same task remains within the 30% budget tolerance; otherwise summarize the material difference and ask once.
   Calling submit is **not** proof the user already confirmed. Server-side `confirmed=true` plus quote bindings enforce the billing edge; there is no separate confirmation-receipt platform — responsibility boundary is: Skill/Agent must obtain human confirmation; API rejects expired/mismatched quotes and idempotently binds `client_request_id`. On a local Node host, add `--background-delivery --label <short-name>` so accepted submission immediately queues same-Job delivery. The submit transaction reserves credits and queues dispatch. On a disabled status, stale readiness or `workflow_submit_disabled`, stop before submit and keep any existing plan/Job/quote state. Never reinterpret execution-disabled as planning-disabled.
9. Do not use retired `job confirm`; it returns `410 workflow_confirm_replaced_by_submit`. Use quote → explicit user approval → atomic `job submit` as the only confirmation path.
10. Query one accepted workflow with `job get`, or query up to 100 known Job IDs with `job status-batch --job-ids ...`; both are read-only and must never become a replacement submission. Then use `job result` and `job manifest` only when the default-off result candidate is enabled. Background workflow delivery uses one singleton batch runner per local delivery root: it batch-queries up to 100 queued Job IDs, and only terminal Jobs enter the existing per-Job manifest/download/integrity lock. Prefer `job delivery-status` and `job delivery-run` for inspection or manual same-Job recovery; they redeem fresh owner-bound grants, preserve verified per-Artifact progress, write technical ZIP/Manifest evidence to the internal queue record, and never generate or retry. Use `job artifact-download` or `job package-download` only for intentional manual delivery; keep the API key on the opaque, single-use redemption request.
11. For a Job that already has execution state, keep querying the same Job. The server automatically requeues retryable failed slots exactly once while the original reservation remains open; it preserves succeeded outputs, adds zero reserved credits and never retries reconciliation-pending slots. Do not ask the user to approve this ordinary technical recovery and do not call `job slot-retry` in parallel with it. After that single recovery is exhausted, the server settles once, keeps delivered Artifacts and refunds undelivered slot credits. Use `job recovery-plan` and manual `job slot-retry ... --yes --expected-credits 0` only as an operator diagnostic/recovery fallback when automatic recovery did not queue. Never turn this same-Job recovery into standalone generation. Use `job manual-handoff --yes` only after explicit approval when operator review is required.
12. Use standalone generation/task commands only when the user explicitly requests that separate paid surface. Preview the current credits first. Only after the user explicitly approves that exact price may you run `generate image ... --yes --expected-credits <preview-total>`; keep the same task ID and client request ID for status checks and transport recovery. On a local Node host, **background delivery is the default** after acceptance (omit `--wait` / `--download-dir`; use `--no-background-delivery` only to opt out). Submission returns immediately and the same task is polled outside the Agent turn. Deliver verified images **directly** under `~/Desktop/源景AI作品/<date>/` using `<short-label>_<sequence>.<ext>`; never create one visible folder per task or per image. Keep queue state, Manifest, ZIP, locks and recovery evidence in the internal `.yuanjing-delivery-queue` area instead of the user-facing date directory.
13. **Concurrent execution (default):** After one or more generation tasks are confirmed, submit their generation requests **concurrently**. Do not wait for task A to finish (or download) before submitting task B. Prefer non-blocking background delivery for each accepted task. Use `--wait` only when the user explicitly asks the Agent to block on that one task. Billing confirmation may still be one quote at a time unless a usable approval policy covers the batch; concurrency applies to **execution after accept**, not to skipping confirmation.

## Bounded automatic approval

Keep exact-price confirmation for the first paid submission, but let the user use a “汇总批次” approval or a bounded time window once instead of interrupting a long task at every item. After showing a quote or batch summary, accept clear go-ahead including “确认 / 可以 / 好的 / 行 / 行吧 / 就按这个 / 开始”. Do not treat “继续看看 / 再想想 / 先别生成” as approval. Treat that confirmation as approval of the same task up to 130% of the shown budget unless the user sets a different ceiling. Offer concise examples such as: `这批最多 5 张、预算 500 算力；同一批实际报价不超过 650 算力直接执行，确定失败自动补跑失败项一次。` or `今天内，源景自由生图单任务不超过 100 算力、总计不超过 500 算力、最多 5 张，到本地 24:00 前不用逐次问我。` Do not enable a policy merely because the user says “以后不用确认”; collect only genuinely missing bounds in one compact question.

Enable only after the user explicitly chooses the allowed capability scope, per-job credits, daily credits, total credits, per-job outputs, total outputs, and validity window. Never choose or enlarge limits for the user. “今天 / 到 24 点” is a complete validity instruction when the user's IANA timezone is already known from the host; use `--until-end-of-day --timezone <IANA timezone>` instead of asking for validity days. If “最多 N 张” does not distinguish per-job from total, apply N to both so the policy cannot exceed the stated total. For example, in Shanghai: `approval enable --max-per-job 100 --daily-limit 500 --total-limit 500 --max-outputs-per-job 5 --total-output-limit 5 --until-end-of-day --timezone Asia/Shanghai --capabilities image.free-generation --yes --json`. For a rolling window use `--days <1-90>` with the other bounds. The policy stores only a one-way fingerprint of the current API base URL/API key and current device, not the key itself; credential/device changes, expiry, any exceeded bound or leaving the allowed capability scope restores exact-price confirmation.

When the live manifest advertises enabled server approval policies, prefer the same bounds with `approval server-enable ... --yes`. The CLI creates only a pending intent, opens the official account page, waits for the user to click one final “确认设置此授权”, then stores a non-secret policy ID. It must not claim success before that browser approval. Server enforcement binds the policy to the current active connection and atomically reserves the exact workflow quote or standalone request; the local policy remains a second fail-closed check. If the feature is disabled, use the local `approval enable` fallback and state that it does not synchronize across Agent clients.

Immediately run `approval status` after enabling and echo the capability, all five credit/output bounds, timezone and `expires_at`; say explicitly that this only saved authorization and has not quoted, generated or charged anything. Before every paid submit, run `approval status`. When it reports `usable: true` and the current quote/request binding is covered, replace the normal `--yes` with `--use-approval-policy`, while preserving the exact quote or standalone request binding, credits and stable request ID. Tell the user before submission: `按你的免确认设置，正在调用源景 AI「<能力>」，使用 <模型>，生成 <数量> 张 <尺寸/比例> 图片，消耗 <算力> 算力。` 这是通知，不是再次确认. If price or policy checks fail, summarize all affected items and ask once.

Apply stored approval to a terminal failed-slot retry only when `references/budget-recovery-policy.md` proves the original outcome and refund, the same task intent remains in scope, and the resulting net spend remains within its bounds. Never apply stored approval to `job manual-handoff`, deployment, payment, recharge, refund or balance adjustment. A network-uncertain submission consumes its allowance and blocks reuse of the same submission ID until the same task/Job is reconciled; never resubmit it. Revoke on request with `approval revoke --yes`.

The fallback policy is local to one Node CLI host and does not synchronize across Codex Desktop, Claude Cowork, Tencent Marvis or Baidu DuMate. Cross-Agent automatic approval is available only when the live API advertises its server-side policy capability and atomically accepts that policy ID with the exact quote/request binding. Otherwise MCP/OpenAPI-only hosts continue exact-price confirmation. Never infer cross-client synchronization from a local file.

## Image recipe routing

- Owned-asset white-background, product-scene, selling-point and compliant recreation requests use nested recipes under `image.free-generation`. Do not route them to the separate legacy `commerce.white-background` or `commerce.scene-image` capability contracts, and never fall back to standalone generation by dropping assets.
- Use `product_white_v1` for a clean ecommerce product cutout or a bare “主图/首图” hero. Upload every `product_assets` item with role `product`. **Material is optional** when a product image is present: if the host can inspect the image, propose a short material guess labeled as uncertain and fill it; if unsure, leave material empty and proceed from the image. Do not block planning just to ask for material.
- Use `product_scene_v1` when the user wants the product placed in a real scene; require the scene, keep product assets as `product`, and upload optional mood references as `reference`.
- Use `product_selling_v1` for one factual selling point per image. Ask for the single selling point and optional supporting fact. If text is requested, require the exact short headline.
- Use `image_recreate_v1` only for compliant visual adaptation. Require separate `product` and `reference` assets and choose the public recreation scope; never copy reference branding, text, product identity or protected characters.
- Treat each nested recipe's `image_recipes[].execution_status` and `input_schema` as authoritative. A disabled recipe cannot be planned or executed even if this package documents it. This nested status is not the deprecated top-level capability field.
- Accept material as a short free-text description of the visible product parts, such as “透明玻璃瓶身、金属喷头、塑料瓶盖”. Prefer proposing from the image over interrogating the user.

## Commerce package scope

- `commerce.main-image` is a 5–10 image set. Use it only for “一套主图 / 主图套图 / 多张主图”. A bare “主图/首图” stays a single hero via the white-background recipe.
- `commerce.detail-page` is a 10–16 screen page. Do not quote or submit an 8-screen or single-screen page as a complete detail page.
- For `platform.taobao-listing` and `platform.pinduoduo-listing`, set `package_scope=listing_images` when the user asks only for 上架图; the default plan is five main images and zero detail screens.
- Set `package_scope=full_listing` when the user asks for 套图、整套 or explicitly includes a detail page; the default plan is five main images plus ten detail screens. Always show the resulting counts and exact quote before approval.
- For a commerce or platform plan, read `proposed_output_slots` in sequence. Use each public `label`, `purpose`, bound selling point and `filename_stem` to explain what that image will do, diagnose one failed slot and organize delivery. Never replace this server plan with locally invented image duties. The fixed core ten detail screens may be followed by up to six selected extension screens.

## User-facing generation updates

Keep each update to one line by default. Expand technical details or the task ID only when the user asks or diagnosis requires it. Follow the exact state boundary in `references/user-journeys.md`:

1. Before submission, say that the Yuanjing AI Agent Skill was matched and is planned for use. Show capability, **planned model**, size, count and estimated credits. This is a preview, not an API call or generation claim.
2. Say the concise “已调用源景 AI，正在生成” only after the executable API accepts the request. When it also returns a submitted/running task and local background delivery is successfully queued, prefer “已调用源景 AI，任务正在后台生成；完成后会自动下载并整理，您可以继续处理其他事情。” A workflow plan, quote or retired confirmation route never permits either wording.
3. Say completion only after `job delivery-status` for a workflow Job, or `delivery status` for a standalone task, reports `delivered` or `partial_delivered`, the visible image files exist, and the internal Manifest evidence exists. Report delivered/requested count, the exact user-facing image directory, API-proven **effective model**, and ledger-proven actual credits. Never make the user open technical record folders, and never substitute the planned model or estimated credits for actual values; mark unavailable evidence as unconfirmed.
4. If generation has completed but local delivery is temporarily unavailable, say “图片已经生成，当前仅本地下载未完成；正在继续下载同一个任务，不会重新生图，也不会重复扣费。” Do not collapse generation state and download state into one “失败”.
5. On a local wait timeout, say the same task is still being queried. Do not call it failed and do not submit another generation.

## Material digest + next-path suggestions (mandatory)

Every user-facing milestone reply must do two things: **整理当前素材**，并给出 **2–4 条后续路径建议**. Do not end a milestone with only a raw dump or a bare “完成”.

Milestone triggers:

1. **方案 / 参谋 / 反推 / 打法完成后**：先整理已有输入（商品图、参考图、已填字段、产出文案要点），再列下一步。反推/打法默认下一步含「用这份提示词/卖点去报价生图」与「先改文案」；不要自动扣费。
2. **精确报价出示后**：整理「能力｜模型｜尺寸｜张数｜算力」；下一步固定含「确认按此生成」「改数量/风格后再报价」「先不生成」。
3. **生图完成且本机已交付**（或宿主仅能展示结果、不能落盘时）：整理交付物——直接可见的本地图片目录、张数和职责名；不要把 Manifest、ZIP、Job ID 或恢复目录当成用户必须打开的交付物。宿主若能读本地图或结果图，**尽量附预览**（聊天内嵌或按文件打开），不要只报路径。下一步按当前产出推荐（例如已出白底→场景/卖点；已出主图套图→详情/上架；失败槽位→只补那一张），并保留「到此为止」。
4. **仅生成成功、本地下载未完成**：仍整理「已生成张数 / 正在下载同一任务」；下一步只给「继续下载」「查进度」，不要诱导重新提交。

Rules:

- Keep the digest short (bullet list). Prefer server `proposed_output_slots` labels / `filename_stem` over invented names.
- Next-path lines are suggestions, not new charges. A new paid goal needs initial budget confirmation or a covering approval policy; refreshed quotes and one failed-output recovery follow `references/budget-recovery-policy.md`.
- If a later stage is closed on this host/API, say so and offer the last safe alternative instead of a dead link.
- Chinese templates live in `references/one-sentence-routing.md` and `references/usage-guide.md`.

## Non-negotiable safety

- Read the key only from `YUANJING_API_KEY`. Never place it in prompts, CLI arguments, logs, files or output.
- Never print, persist or send a temporary signed upload URL, its required headers or an internal object key anywhere except the signed PUT. Do not add the API bearer token to that PUT.
- Never fall back from the protected temporary upload flow to multipart/local upload. `--local-dev` is explicit, loopback-only development behavior.
- Task polling uses 5s → 10s → 20s → 30s backoff and honors `Retry-After`. `GET /api/v1/tasks` polling is audited but does not consume Developer Key dailyQuota; minute rate limits still apply.
- Workflow Job reads and `POST /api/v1/jobs/status-batch` are audited but do not consume the Developer Key mutation daily quota; minute rate limits still apply. Batch status accepts at most 100 known Job IDs and never authorizes submitting replacements.
- A polling or Agent timeout is not proof that generation failed. Query the same task again; never resubmit automatically.
- HTTP 429 and transport disconnects must never create a new paid task. Resume the original `task_id` / `client_request_id` only.
- On `partial_success`, download delivered images, report actual count/credits/refunds, preserve successful slots, and apply the bounded failed-slot recovery in `references/budget-recovery-policy.md`.
- On `reconciliation_required`, only query/recover the original task; never create a new paid generation.
- Treat standalone `reconciliation_required` as terminal for CLI waiting but unresolved for business outcome. Continue querying the same task or request operator reconciliation; never call retry because the Yuanjing image engine's original outcome and charge are unknown.
- Treat `planned_model` as the preview/request choice and `effective_model` as the model proven by the task/result API. Never relabel one as the other.
- First standalone generation requires `confirmed=true` and the current exact `expected_credits`, backed by the user's approved budget or a usable bounded local approval policy. On `generation_confirmation_required`, ask for initial approval. On `generation_price_changed`, refresh the authoritative quote and continue without asking when the same task remains within the 30% tolerance; otherwise ask once.
- Stored local approval is not a blanket billing bypass. Require a usable policy bound to the current API base URL/API key, the exact current quote, an allowed capability, a stable submission ID and remaining per-job/daily allowance. Never edit its file to bypass a failed check.
- Standalone `POST /api/v1/images/generations` accepts only its documented `GenerationRequest` fields. Do not add `asset_ids`, `designer_id`, `capability_id` or other workflow fields: the server returns `422 unsupported_field` instead of silently ignoring them.
- `generate image` without `--yes` may use only read-only `GET /api/v1/models` pricing, which requires `models:read`, and never submits a generation POST. Do not promise undocumented `generation_preview` fields. `--download-dir` implies the legacy blocking `--wait`; background delivery is the default after acceptance (use `--no-background-delivery` to opt out). `--timeout` limits only local polling and never authorizes resubmission.
- A background delivery worker may only read the accepted task/Job, its public Manifest and owner-bound download grants. It must never call generation or retry endpoints. It persists a local queue without API keys or result URLs, resumes only files whose bytes and SHA-256 still match, and stops for manual attention on reconciliation, authentication/ownership failures, unsafe paths, unexpected types or integrity mismatch.
- `task retry` intentionally creates another attempt and may charge again. Use it only after the original attempt is terminal and its charge/refund is known. The original approval may cover one automatic failed-output retry when the resulting net spend stays within the 30% tolerance; still pass the retry's exact `--expected-credits`.
- Workflow Job creation does not execute images. Retired confirm cannot change state. Only an accepted, explicitly enabled `image.free-generation` submit may reserve credits, confirm the Job and queue workflow execution.
- Quote creation locks price and the Job snapshot until expiry. It reserves zero credits by itself and does not authorize execution.
- Treat workflow submit, result projection and Artifact download readiness as **live API status**, not a hardcoded offline assumption. Inspect `workflow_execution_status`, `submit_allowed`, and download capability errors before promising generation or desktop delivery. Never claim they are online merely because they appear in OpenAPI or this Skill.
- Prefer local CLI delivery (`job delivery-run` / artifact-download) when download grants are enabled; if the API returns `capability_disabled` / download closed, stop and tell the user instead of inventing URLs. MCP never exposes opaque download grants.
- Website site features (海报 / 穿搭 / 自媒体 / 抠图精修) use `site-feature quote|submit` / MCP `yuanjing_site_feature_*` and are gated by the live capability response. When the map shows `quote_allowed`/`submit_allowed`, they may be used after exact-price confirmation; when disabled, stop at discovery and do not invent website-only private routes.
- Submit main-image, detail-page, Taobao, Pinduoduo or reference-recreation Jobs only when that exact live capability reports `workflow_execution_status=enabled`; planning success alone is not execution permission. These capabilities share the durable workflow Worker when enabled and remain planning-only when the independent commerce gate is off.
- Recovery planning is diagnostic evidence. Turn only terminal, settlement-backed failed outputs into the single bounded automatic recovery allowed by `references/budget-recovery-policy.md`; never retry uncertain or reconciliation-pending work.
- Manual handoff changes Job and slot status and requires explicit confirmation before `--yes`.
- Designer APIs expose user-owned summaries and IDs, not private prompts, workflow text, internal generation-node settings or another user's data.
- Never call admin, payment, balance mutation, deployment, generation-node, persistence or other internal-only endpoints.
- Do not claim a refund, zero charge or completed output unless the API response/ledger proves it.
- Never expose an API key, internal generation-node/model metadata, protected signed-storage data, internal workflow prompts or raw internal diagnostics in a user-facing status line.
- Never expose Provider metadata or identity; describe the execution surface as a Yuanjing generation node.
- **Downloads:** take compliant download entry points only from result/task/Job API responses (`job result`, `job outputs`, `task get`). If download permission is closed (`capability_disabled` / insufficient scope), stop and tell the user. Never invent or concatenate storage, CDN or supplier URLs. Opaque download grants stay on CLI, not MCP.
- **Account read tools (MCP):** use `yuanjing_get_balance`, `yuanjing_get_usage`, `yuanjing_tasks_list`, `yuanjing_task_get`, `yuanjing_job_result` / `yuanjing_job_outputs` for balance, usage, tasks and full results. Closed capabilities must surface as `capability_disabled` / 403 — never bypass.

## Core commands

```bash
node scripts/yuanjing-cli.js auth status --json
node scripts/yuanjing-cli.js approval status --json
node scripts/yuanjing-cli.js approval server-enable --max-per-job 100 --daily-limit 500 --total-limit 500 --max-outputs-per-job 5 --total-output-limit 5 --until-end-of-day --timezone Asia/Shanghai --capabilities image.free-generation --yes --json
node scripts/yuanjing-cli.js approval enable --max-per-job 100 --daily-limit 500 --total-limit 500 --max-outputs-per-job 5 --total-output-limit 5 --until-end-of-day --timezone Asia/Shanghai --capabilities image.free-generation --yes --json
node scripts/yuanjing-cli.js approval revoke --yes --json
node scripts/yuanjing-cli.js profile get --json
node scripts/yuanjing-cli.js profile set --visual-style "棚拍白底" --audience "年轻妈妈" --clarification quick --yes --json
node scripts/yuanjing-cli.js profile clear --yes --json
node scripts/yuanjing-cli.js schedule list --json
node scripts/yuanjing-cli.js schedule add --cron "0 9 * * *" --capability image.free-generation --instruction "出一张白底图" --max-credits 120 --label "晨间白底" --yes --json
node scripts/yuanjing-cli.js schedule due --json
node scripts/yuanjing-cli.js schedule mark-fired sch_001 --yes --json
# Use only after approval status reports usable and the exact quote is within the stored bounds:
node scripts/yuanjing-cli.js generate image --prompt "商品摄影图" --client-request-id product_photo_001 --use-approval-policy --expected-credits 100 --background-delivery --label "商品摄影图" --json
node scripts/yuanjing-cli.js job submit wjob_001 --quote-id wquote_001 --quote-version 1 --job-version 1 --expected-credits 100 --use-approval-policy --background-delivery --label "淘宝套图" --json
node scripts/yuanjing-cli.js compatibility matrix --json
node scripts/yuanjing-cli.js compatibility check --client codex-desktop --root ~/Desktop/源景AI作品 --json
node scripts/yuanjing-cli.js capabilities list --json
node scripts/yuanjing-cli.js capabilities get platform.taobao-listing --json
node scripts/yuanjing-cli.js advisor intake --instruction "帮我做一张白底商品图" --asset-ids asset_001 --observations-json "{\"agent_visual_observations\":[{\"field\":\"product_color\",\"value\":\"磨砂银\",\"confidence\":0.9,\"evidence\":\"visible body\",\"evidence_type\":\"vision\",\"source_asset_id\":\"asset_001\"}]}" --json
node scripts/yuanjing-cli.js designer list --json
node scripts/yuanjing-cli.js designer default --json
node scripts/yuanjing-cli.js designer get designer_001 --json
node scripts/yuanjing-cli.js custom-skill list --json
node scripts/yuanjing-cli.js custom-skill get custom-11111111-2222-3333-4444-555555555555 --json
node scripts/yuanjing-cli.js asset register --upload-key uploads/users/me/batch/product/1-image.jpg --role product --json
node scripts/yuanjing-cli.js asset upload --file ./product.png --role product --client-request-id upload_001 --json
# Explicit loopback development only; never use as an automatic fallback:
node scripts/yuanjing-cli.js asset upload --file ./product.png --local-dev --json
node scripts/yuanjing-cli.js asset list --json
node scripts/yuanjing-cli.js job plan --instruction "用我的设计师做一套淘宝上架图" --asset-ids asset_001,asset_002 --designer-id designer_001 --json
node scripts/yuanjing-cli.js job plan --instruction "用我的设计师做淘宝上架图" --inputs-json '{"product_assets":["asset_001"],"selling_points":["轻便耐用"],"package_scope":"listing_images"}' --designer-id designer_001 --json
node scripts/yuanjing-cli.js job plan --instruction "用我的设计师做淘宝完整套图，包含详情页" --inputs-json '{"product_assets":["asset_001"],"selling_points":["轻便耐用"],"package_scope":"full_listing"}' --designer-id designer_001 --json
node scripts/yuanjing-cli.js job plan --instruction "运行我的两屏户外商品技能" --inputs-json '{"custom_skill_id":"custom-11111111-2222-3333-4444-555555555555","custom_skill_version":3,"canvas_output_node_id":"output","product_assets":["asset_001"]}' --json
node scripts/yuanjing-cli.js job plan --instruction "把我的商品做成一张淘宝白底商品图" --inputs-json '{"product_assets":["asset_001"],"recipe_inputs":{"material":"磨砂不锈钢"}}' --json
node scripts/yuanjing-cli.js job plan --instruction "把我的香水放在暖金梳妆台场景里，做一张场景图" --inputs-json '{"product_assets":["asset_001"],"recipe_inputs":{"mood":"warm","lighting":"natural_daylight"}}' --json
node scripts/yuanjing-cli.js job plan --instruction "做一张突出方形玻璃瓶身卖点的卖点图" --inputs-json '{"product_assets":["asset_001"],"recipe_inputs":{"supporting_fact":"用户确认的商品材质与外形","include_text":true,"headline":"方形玻璃瓶身"}}' --json
node scripts/yuanjing-cli.js job plan --instruction "用我的商品参考这张图的构图和光影重新创作一张复刻图" --inputs-json '{"product_assets":["asset_001"],"reference_assets":["asset_002"],"recipe_inputs":{"adaptation_strength":"balanced"}}' --json
node scripts/yuanjing-cli.js plan get plan_001 --json
node scripts/yuanjing-cli.js plan update plan_001 --expected-version 1 --inputs-json '{"selling_points":["大容量","低油健康"]}' --json
node scripts/yuanjing-cli.js job create --plan-id plan_001 --client-request-id order_001 --json
node scripts/yuanjing-cli.js job status-batch --job-ids wjob_001,wjob_002 --json
node scripts/yuanjing-cli.js job outputs wjob_001 --json
node scripts/yuanjing-cli.js quote create --job-id wjob_001 --client-request-id quote_001 --json
node scripts/yuanjing-cli.js quote get wquote_001 --json
node scripts/yuanjing-cli.js job submit wjob_001 --quote-id wquote_001 --quote-version 1 --job-version 1 --expected-credits 100 --yes --background-delivery --label "淘宝套图" --json
node scripts/yuanjing-cli.js job get wjob_001 --json
node scripts/yuanjing-cli.js job result wjob_001 --json
node scripts/yuanjing-cli.js job manifest wjob_001 --json
node scripts/yuanjing-cli.js job delivery-status wjob_001 --json
node scripts/yuanjing-cli.js job delivery-run wjob_001 --once --json
node scripts/yuanjing-cli.js job delivery-batch-run --once --json
node scripts/yuanjing-cli.js job delivery-enqueue wjob_001 --label "淘宝套图" --json
node scripts/yuanjing-cli.js job artifact wjob_001 artifact_001 --json
node scripts/yuanjing-cli.js job artifact-download wjob_001 --artifact-id artifact_001 --output ./results/image.png --json
node scripts/yuanjing-cli.js job package-download wjob_001 --output ./results/package.zip --json
node scripts/yuanjing-cli.js job recovery-plan wjob_001 --client-request-id recovery_001 --json
node scripts/yuanjing-cli.js job slot-retry wjob_001 --yes --expected-credits 0 --json
node scripts/yuanjing-cli.js job manual-handoff wjob_001 --reason operator_review --yes --json
node scripts/yuanjing-cli.js models list --json
node scripts/yuanjing-cli.js task get <task-id> --json
node scripts/yuanjing-cli.js task wait <task-id> --json
node scripts/yuanjing-cli.js generate image --prompt "商品摄影图" --yes --expected-credits 100 --background-delivery --label "商品摄影图" --json
node scripts/yuanjing-cli.js delivery enqueue <task-id> --label "商品摄影图" --json
node scripts/yuanjing-cli.js delivery status <task-id> --json
node scripts/yuanjing-cli.js delivery run <task-id> --once --json
node scripts/yuanjing-cli.js generate image --prompt "商品摄影图" --yes --expected-credits 100 --wait --timeout 600000 --download-dir ./results --json
node scripts/yuanjing-cli.js result download <https-url> --output ./result.png --json
```

Read `references/one-sentence-routing.md` for the user-facing interaction layer. Read `references/protected-upload.md` before implementing or diagnosing uploads. Read `references/api.md` for other command contracts, `references/features.md` for routing, `references/user-journeys.md` for conversation behavior, `references/errors.md` for safe recovery, and `references/agent-compatibility.md` for external-client manual acceptance.
