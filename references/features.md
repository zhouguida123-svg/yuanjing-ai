# Capability routing

Always prefer the live capability directory over this summary.

Keep this routing internal. Users may describe the outcome entirely in Chinese and must not be asked to choose a capability ID, recipe ID or `package_scope`. “一张/单张白底图、场景图、卖点图或复刻图” selects an atomic recipe even when the request mentions 淘宝/拼多多; a bare “主图/首图” selects one hero (white-background recipe); “一套主图/主图套图” selects the 5–10 image main-image set; “上架图” selects the platform listing-image set; “套图/整套/包含详情页” selects the full listing package. See `one-sentence-routing.md` for the conversation layer.

The server, not only the Agent prompt, enforces this distinction when image recipes are enabled. Send the original instruction and known form answers, then verify the returned route. An explicit ID remains an override for diagnostics and backward compatibility.

- For new Agent requests with owned product assets, use `product_white_v1`, `product_scene_v1`, `product_selling_v1` or `image_recreate_v1` from the nested `image_recipes` directory under `image.free-generation`. The older `commerce.white-background` and `commerce.scene-image` entries describe separate commerce contracts and are not a fallback for these atomic recipes.
- Use a main-image-set capability when the user wants several main images but not a full listing package.
- Use a detail-page capability when the requested deliverable is a detail page or multiple detail screens.
- Use a reference/recreate capability when the user supplies an image and specifies which composition, lighting, background or style traits to reference.
- Use a platform listing workflow for a complete Taobao, Pinduoduo or other platform package.
- Use an account-owned designer ID for stable visual preferences; a designer is not itself a generation capability.
- When the user selects an account-owned skill canvas, read its safe summary first and submit the exact skill ID, version and enabled output-node ID. Use only its returned `execution_capability_id`, currently `image.free-generation`; do not reinterpret a two-screen skill as a detail-page or commerce capability. Treat its advertised input-role minimums and maximums as the authoritative form; never invent a missing product or reference asset.

If more than one capability is plausible, plan first and ask the clarification returned by the API. Do not route “完整淘宝上架素材” to generic free generation.

Main-image sets contain 5–10 outputs and detail pages contain 10–16 screens. Platform listing capabilities expose `package_scope`: `listing_images` means the five-image listing set without detail screens, while `full_listing` means the listing set plus a 10–16 screen detail page. The live form and returned plan remain authoritative; show the selected scope, counts and quote before submission.

For commerce plans, `proposed_output_slots` is the authoritative delivery sequence. Present its labels and purposes in a compact plan, retain its exact selling-point bindings, use its filename stems for organized delivery, and identify recovery by stable slot identity rather than array position.

The designer summary is safe routing metadata. The server privately applies its versioned rules. Never request or expose its internal prompt.

The custom-skill summary is also safe routing metadata. The server privately compiles node prompts and designer instructions. If its version changes after discovery, read it again and rebuild the plan instead of submitting the stale version.

Treat discovery, recipe planning and execution readiness as separate facts. `planning_status` controls planning. Nested `image_recipes[].execution_status` controls whether one exact recipe may be compiled into a plan. `standalone_generation_status` controls only the separate paid generation endpoint. `workflow_execution_status` controls workflow submit/worker/query/result delivery. The deprecated top-level capability `execution_status` is compatibility data and is never sufficient by itself. Planning may be available while workflow execution is disabled or `contract_only`; in either case a plan may be completed but it must not be submitted. Free-image workflow execution requires all common runtime flags, Provider-query recovery and a fresh fully capable Worker heartbeat. Main image, detail page, reference recreation and platform listing additionally require the separately controlled commerce execution flag. Atomic submit rechecks the capability, staged request and Worker freshness before reserving credits.

In a generation preview, report the selected directory entry as the capability and label the requested choice as `planned_model`. Report `effective_model` only after the task/result API proves the model actually used; an API-reported fallback must not be hidden behind the planned label.
