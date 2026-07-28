# 源景 AI Agent Skill

在支持 [Skills CLI](https://skills.sh/) 的 Agent 宿主中安装：

```bash
npx skills add zhouguida123-svg/yuanjing-ai
```

普通用户不需要自己打开终端。更简单的方式是访问源景 AI 开发者中心，点击“复制给 Agent，自动安装并连接”，把复制内容粘贴到 Agent 对话框。Agent 会完成客户端识别、完整性校验、安装和授权页打开；用户只需在网页确认连接一次。

本 Skill 支持自然语言生图、直接视频生成、一键成片、电商视觉方案、精确报价、任务恢复和本地交付。自由提示词规划与只读质检不扣费；图片、视频分镜和成片渲染等真实生成阶段仍须分别获得精确确认，或处于用户已确认的有界授权范围内。

安全边界：

- 密钥只保存在本机受保护的凭据文件或宿主密钥存储中，禁止粘贴到聊天。
- 超时只查询原任务，不自动创建新的付费任务。
- 有界授权不包含退款、充值、支付、调账或自动付费重跑。
- Codex、Cursor、Claude 等命名客户端在完成当前版本实机清单前均按 `compatible_unverified` 管理。

完整使用合同见 [SKILL.md](./SKILL.md)，许可见 [LICENSE](./LICENSE)。
