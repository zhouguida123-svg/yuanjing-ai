# One-sentence routing and forms

Use this layer to keep the Yuanjing workflow simple for users. Do not show English IDs or internal workflow terms unless the user asks or troubleshooting requires them.

## Chinese intent map

| User meaning | Internal route | Clarification mode |
|---|---|---|
| 一句话自由生图、自由生图、凭一句描述生成一张图 | Standalone free generation only when no owned asset, designer or skill canvas is required | Quick |
| 一句话白底商品图、一张白底图、白底商品图 | `image.free-generation` + `product_white_v1` | Quick |
| 一句话商品场景图、一张商品场景图、一张场景图、把商品放进某场景 | `image.free-generation` + `product_scene_v1` | Quick |
| 一句话商品卖点图、一张商品卖点图、一张卖点图、突出一个卖点 | `image.free-generation` + `product_selling_v1` | Quick |
| 一句话参考图复刻、参考图复刻、参考这张图重做、复刻构图/光影/背景 | `image.free-generation` + `image_recreate_v1` | Quick |
| 一套主图、5–10 张主图、主图套图 | `commerce.main-image` | Professional form |
| 主图、首图（未说一套/多张） | `image.free-generation` + `product_white_v1` | Quick |
| 详情页、10–16 屏详情 | `commerce.detail-page` | Professional form |
| 淘宝/拼多多上架图 | Matching platform capability + `listing_images` | Professional form |
| 淘宝/拼多多套图、完整套图、含详情页 | Matching platform capability + `full_listing` | Professional form |
| 用我的设计师 | Resolve the owned designer first, then use the requested image route | Same as output scope |
| 运行我的技能、用技能画布 | Resolve the owned custom skill, version and output node, then use its returned execution capability | Professional form unless clearly atomic |

When a sentence contains a platform word plus “一张/单张白底图、场景图、卖点图或复刻图”, route to the matching atomic recipe and use the platform only as form context. Do not expand one requested image into a listing package. Treat a bare “主图/首图” as **one hero** (white-background recipe). Only “一套主图 / 主图套图 / 多张主图 / 5–10 张主图” selects the main-image set. When the user says “套图/整套/完整套图”, do not shrink it to standalone generation.

Prefer the server's deterministic route evidence over locally reconstructed IDs. With image recipes enabled, `job plan` recognizes the four atomic Chinese intents, extracts an explicitly stated scene/selling point/material/platform when safe, and returns remaining required fields. Package, listing, detail-page and main-image-set wording takes precedence. Never invent a claim that the user did not state.

## Quick form

Ask only fields the live form requires. Group currently knowable missing fields into one short message.

- Common required input: product image or reference image, confirmation of ownership/authorization, and any live required material/category field.
- White background / bare 主图·首图: product image required; material optional (propose from image or leave empty).
- Scene: product image; desired scene. Style, lighting and mood are optional and may be “交给源景决定”.
- Selling point: product image; one factual selling point. Ask for supporting evidence when the claim is measurable, performance-related or otherwise not directly visible. Ask for the exact short headline only when in-image text is wanted.
- Recreation: owned product image plus reference image; which traits may be referenced (composition, lighting, background, color or hierarchy). Never copy logos, text, product identity or protected characters.

If the host can inspect the product image, propose visible properties as an explicitly labeled inference and fill optional form fields. Do not block planning solely to ask for material when a product image is already attached.

## Professional form

Present one compact grouped form. Mark optional fields and allow “交给源景决定”. Do not expose JSON field names.

1. Required: product images and confirmation of ownership/authorization.
2. Required when the live form asks: product category/material and factual selling points. Request evidence for specifications, performance or certification claims.
3. Output scope: main-image set, detail page, listing images, or full listing package. Infer this from clear wording; ask only when ambiguous.
4. Optional: exact brand/product text that must appear, target audience, price positioning, visual style, preferred scene, and model policy.
5. Optional: competitor or mood references. Ask what may be referenced and never invent a reference the user did not upload.
6. Optional: owned designer or saved skill canvas. If requested, resolve it from the API-key owner's account instead of asking for a raw ID.
7. Multiple SKUs: ask whether they belong in one package or separate packages. Do not mix distinct products without confirmation.

The API-returned `missing_fields`, input schema, output slots, counts and quote override this convenience form.

## Defaults and authorization

- Use the account's default designer only when the user asks for “默认设计师” or has an already established preference. If none exists or it is unavailable, explain that briefly and offer the authorized list; never silently substitute another designer.
- For “我的设计师” or “我的技能”, list only owner-authorized summaries. Never expose prompts, private workflow text or another account's objects.
- Treat “交给源景决定” as permission to choose only optional creative settings. It never supplies a required product asset, reference, factual claim, legal authorization or billing approval.
- Do not promise local desktop delivery until the current host proves it can run the Node CLI and write local files. Codex Desktop with a local Node host can use background delivery. Other clients remain compatibility candidates until that exact client/version passes the manual acceptance checklist.

## User-facing templates

Use concise Chinese and keep the technical details behind the scenes.

Before promising automatic desktop delivery, run `compatibility check --client <client-id> --root <chosen-root>`. Require `node_18_or_newer`, `local_filesystem_write` and `background_process_supported` to be true. If the check fails or the client is OpenAPI-only, say that background desktop delivery is unavailable on this host and offer the authenticated manual-delivery path; do not downgrade the image request itself.

Business form:

> 已识别为〈白底图/场景图/淘宝完整套图等〉。请一次补充：〈当前必填项〉；〈可选项〉可回复“交给源景决定”。生成前我会再给你确认计划模型、尺寸、数量和精确算力。

Quote:

> 已匹配源景 AI Agent Skill：〈中文能力〉｜计划模型〈model〉｜〈size〉｜〈count〉张｜需〈credits〉算力。当前未生图、未扣算力，确认后开始。
>
> 素材：〈商品图/参考图/关键字段一句话〉
> 可选下一步：1）确认按此生成 2）改数量或风格后再报价 3）先不生成

After local 反推 / 打法 draft (no charge):

> 已整理〈反推提示词 / 商业打法〉草稿（不扣算力）。
>
> 素材：〈附图情况 + 文案要点一句〉
> 可选下一步：1）用这份结果去报价生图 2）先改文案/卖点 3）再反推另一张 4）到此为止

Accepted and local delivery queued:

> 已调用源景 AI：〈中文能力〉｜提交模型〈planned model〉｜〈size〉｜〈count〉张｜已确认〈credits〉算力，最终以同一任务账本为准。任务正在后台生成，完成后会自动下载并整理。

Timeout:

> 源景 AI 任务仍在处理中；我会继续查询同一个任务，不会因等待超时产生新提交或重新生图，最终扣费以同一任务账本结算为准。

Download pending:

> 图片已经生成，当前仅本地下载未完成；正在继续下载同一个任务，不会重新生图，也不会重复提交。
>
> 可选下一步：1）继续下载同一任务 2）查进度

Completion:

> 源景 AI 已完成：〈delivered/requested〉张｜目录〈path〉｜实际模型〈effective model or API未证实〉｜实际算力〈ledger value or 账本未证实〉。
>
> 素材整理：〈按职责列出文件名；宿主可展示时附预览〉；清单见同目录 `manifest.json`。
> 可选下一步：1）〈按当前产出推荐，如场景图/卖点图/详情〉 2）只补失败或缺的一张 3）反推其中一张做成提示词 4）到此为止

Do not claim that the API was called before an executable request is accepted. Do not claim effective model, final credits, refund or completion without API/ledger/local-file evidence. Milestone replies must include both the material digest and next-path suggestions above.
