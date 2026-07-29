# External Agent compatibility

This contract proves only that Yuanjing exposes a common OpenAPI/CLI protocol. It does not certify that any named client has completed an end-to-end product test.

Read `agent-compatibility.json` for the machine-readable matrix. A client is eligible for integration only when it can protect the bearer key, preserve stable request IDs, obtain initial budget approval, apply its bounded 30% tolerance without losing exact quote bindings, poll the same Job after timeout, redeem authenticated downloads, and write binary results locally.

One-sentence Chinese routing is an instruction-layer capability of this package; desktop auto-delivery is a host capability. A local Node host can use the packaged CLI to upload private files and organize verified results on the desktop. An OpenAPI-only client does not gain access to the user's desktop merely by importing this Skill. The packaged Agent-safe OpenAPI omits signed-upload and opaque-download-grant operations; protected file transfer stays in the local CLI. Until that exact client proves secure secret storage, local binary writes and same-Job recovery, describe it as a compatible candidate and offer authenticated manual delivery instead of promising automatic desktop folders.

## Manual client acceptance checklist

Run this checklist separately in Codex Desktop, Cursor, Claude Cowork, Tencent Marvis and Baidu DuMate:

Use `downloads/yuanjing-ai-agent-skill.zip` for the integrity-preferred download: ZIP root contains one folder `源景AI agentskill/` (SKILL.md, agents/, references/, scripts/, openapi.json inside it). Treat the public repository as mutable unless the live manifest supplies `repository_commit`; protocol discovery is not a release signature. Each host must use its native Skill, Connector, MCP or OpenAPI installation path. A host with local Node.js and filesystem access may run `scripts/yuanjing-agent-connect.cjs` from the installed or extracted Skill root for device-code pairing into the permission-protected local credential file `~/.yuanjing/api-key`. The script never overwrites an existing credential and activates the pending connection only after local protection and read-only probes succeed. This is not an operating-system keychain: Unix uses directory mode 0700 and file mode 0600; Windows synchronously removes inheritance, grants only the current user and verifies the ACL. Cursor-specific install helpers remain in the package as one optional adapter, not the generic installation contract. Claude Cowork uses the separate `downloads/yuanjing-ai-agent-skill-claude.zip`, whose ZIP root contains one `yuanjing-ai/` folder. Packaging compatibility is not credential compatibility: Cowork and every other named client still need an approved host secret/Connector path before the CLI or HTTP API can authenticate.

1. Import or expose the OpenAPI/CLI without placing the API key in a prompt, argument or log.
2. Run `auth status`, capability discovery, owner-bound designer discovery and owner-bound custom-skill discovery.
3. Create a plan and fill only server-reported missing fields.
4. Create a Job and quote; verify no generation or charge occurred.
5. Verify the client displays capability, planned model, dimensions, count and exact quote before asking for approval.
6. Refuse the first paid submission without explicit budget approval; allow same-task refreshed quotes and one settlement-backed recovery only within that approved bound.
7. Submit once with the exact quote/Job versions and stable request ID.
8. Simulate a local timeout and verify the client polls the same Job without creating another Job or Yuanjing image-engine attempt.
9. Handle `workflow_worker_not_ready`, `reconciliation_required`, partial success and price/version conflicts without creating a new paid task. Allow the server's one bounded same-Job zero-credit recovery for retryable failed slots; never race it from the client.
10. For the Node CLI route, submit a workflow Job with `--background-delivery`, verify the Agent turn returns immediately, and verify only the same Job is polled after the Agent continues with other work.
11. Stop and restart workflow delivery with `job delivery-run <job-id>`; verify completed Artifact files are re-hashed and preserved, missing files are fetched again from the same Artifact, corrupt files stop for attention, no submit/generation/retry POST occurs, images land directly in the selected date directory, and technical ZIP/Manifest evidence stays in the internal queue record.
12. Repeat standalone generation with its separate `--background-delivery` and `delivery run <task-id>` path; verify it keeps the same task ID and does not confuse standalone task state with workflow Job state.
13. Read Result and Manifest, then redeem an opaque authenticated workflow download into a new local file. Do not confuse grant issuance with confirmed local delivery.
14. Verify user-facing completion uses only API-proven effective model, ledger-proven settlement and an existing local delivery directory.
15. Inspect queue state, local manifest, logs and conversation output for API keys, signed/result URLs, internal object keys, prompts, unallowlisted server fields and internal generation-node diagnostics.

Record the client version, date, transport mode and evidence for every item. Only then may that specific version be described as client-tested.
