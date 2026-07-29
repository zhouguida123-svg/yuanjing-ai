# 视频生成与一键成片

## 用户怎么说

- “用这张图生成一段视频”“首尾帧做视频”“做一条 8 秒商品视频”：走直接视频生成。
- “把这些商品图做成完整短片”“一键成片”“先设计分镜再生成视频”：走一键成片。
- 用户不需要说模型名、接口名或工作流名。先读取当前可用选项，再根据原话和素材补齐最少字段。

## 直接视频生成

1. 素材不是源景资产时，先用受保护上传获得归属当前账户的 `asset_id`。
2. 读取 `video options`，不要凭记忆编造模型或时长。
3. 用 `video quote --body-json ...` 获取零扣费报价。
4. 向用户汇总模型、时长、预计算力和任务数。用户明确确认后，使用同一份请求体、报价返回的 `quote_fingerprint`、精确 `expected_credits` 和稳定 `client_request_id` 提交。
5. 提交成功后先查询同一任务。需要刷新报价或恢复失败时，执行 `budget-recovery-policy.md`：同一任务在已确认预算的 130% 内不重复询问，确定未扣费或退款到账后可自动补跑一次。

## 一键成片

1. 上传并登记主体图与可选参考图。
2. 读取 `one-click-video options`。
3. 分镜阶段先 `storyboard-quote`，用户确认精确报价后再 `storyboard-submit`。Agent 主路径固定只生成一组候选，避免意外扩大费用。
4. 分镜完成后向用户展示可读的分镜摘要。只有用户希望继续成片时，才进入渲染报价。
5. 渲染阶段重新 `render-quote`，获得该阶段的独立精确报价；用户确认后再 `render-submit`。
6. 全程复用稳定的 `client_request_id`。先恢复同一任务；终态失败且结算明确时，才按 `budget-recovery-policy.md` 自动补跑一次。

## 确认与失败

- 报价不扣费；提交可能扣费。
- 每个付费阶段都必须同时提交 `confirmed=true`、精确 `expected_credits`、该请求的 `quote_fingerprint` 和稳定 `client_request_id`。
- 任一提交都使用最新精确报价字段。相同任务的新报价不超过已确认预算的 130% 时直接继续；超过或任务实质变化时再汇总确认。
- 技术超时先查原任务。成功结果不得丢弃；确定失败先核对服务端结算，未扣费或退款到账后自动补跑失败部分一次。
- 生成成功但下载失败时只恢复同一成片下载，不重新生成。
- Skill 不把“继续看看”“再想想”“先预览”理解为付费确认。

## MCP 对应工具

- 直接视频：`yuanjing_video_options` → `yuanjing_video_quote` → `yuanjing_video_submit` → `yuanjing_video_task_get`
- 一键成片：`yuanjing_one_click_video_options` → `yuanjing_one_click_storyboard_quote` → `yuanjing_one_click_storyboard_submit` → `yuanjing_one_click_render_quote` → `yuanjing_one_click_render_submit` → `yuanjing_one_click_video_task_get`
