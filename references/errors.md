# Errors and recovery

- `api_key_missing`: ask the user to configure `YUANJING_API_KEY`; never request that they paste it into chat.
- `instruction_required`, `capability_id_required`, `designer_id_required`, `asset_id_required`, `plan_id_required`, `workflow_job_id_required`: fix local command arguments before retrying.
- `invalid_inputs_json`: provide a JSON object under 32 KB without unsafe prototype keys.
- `plan_version_conflict`: fetch the plan, compare the latest version and reapply only the user's still-current answers.
- `upload_not_found`: the key is not a completed site upload owned by this API-key user. Do not substitute a remote URL.
- `asset_file_required`, `asset_file_unreadable`, `unsupported_asset_extension`: correct the local file argument. Do not print the absolute path or substitute a URL.
- `idempotency_conflict`: the upload request ID was already used for different image bytes. Stop and choose a new ID only for an intentionally different upload.
- `r2_temporary_upload_unavailable`, `r2_upload_presign_failed`: stop and retry the same init request ID later. Never fall back to multipart upload.
- `private_upload_failed`: the signed PUT failed. The CLI attempts abort; retry the same request ID only after checking the returned state.
- `upload_expired`, `upload_aborted`, `upload_metadata_mismatch`, `upload_checksum_mismatch`: do not call complete repeatedly or invent headers. Start a new upload only when the prior state is terminal and use a new request ID when required.
- `invalid_upload_authorization`: stop. Do not print or manually repair the signed URL/headers.
- `local_upload_requires_loopback`: remove `--local-dev` or point the explicit development command at a loopback API. Never weaken this guard.
- `workflow_quote_not_quotable`: reread the Job; only an awaiting-confirmation Job can receive a quote.
- `workflow_quote_idempotency_conflict`: keep the original quote request associated with that request ID; do not silently retarget it.
- `workflow_submit_disabled`: the default-off execution candidate is unavailable. Keep the plan/Job/quote and do not fall back to another billable surface.
- `workflow_confirm_replaced_by_submit`: the old confirmation route is retired and made no state change. Use an active quote, explicit approval and atomic `job submit`.
- `workflow_submit_confirmation_required`: show the exact active quote and obtain explicit approval before `job submit ... --yes`.
- `approval_policy_confirmation_required`: enabling or disabling the local policy requires explicit consent and `--yes`.
- `approval_policy_capabilities_required`: ask the user which capability IDs may use the policy; never default to all capabilities.
- `approval_policy_unavailable`, `approval_policy_per_job_limit`, `approval_policy_daily_limit`, `approval_policy_capability_denied`: show the current exact quote and return to one-time confirmation; never enlarge the stored bounds.
- `approval_policy_already_submitted`, `approval_policy_submission_uncertain`: query the same stable task/Job and do not submit again.
- `approval_policy_idempotency_conflict`: stop and inspect the stable request/quote binding; never reuse one ID for different credits or capability.
- `workflow_quote_version_changed`, `workflow_job_version_changed`, `workflow_quote_price_changed`, `workflow_job_snapshot_changed`: fetch the same Job and quote state. If the same task remains within the approved budget's 30% tolerance, use the fresh exact quote without asking again. Ask once only for a larger or material change.
- `workflow_submit_idempotency_conflict`: the Job already has a Reservation with different bindings. Stop; never create or charge another Job automatically.
- `workflow_credit_reservation_unavailable`, `workflow_dispatch_not_staged`: the atomic same-SQLite or staged-dispatch boundary is unavailable. Nothing new may be claimed; inspect the same Job before any action.
- `workflow_results_disabled`, `workflow_artifact_download_disabled`: the default-off result or download candidate is unavailable. Do not invent a URL or expose an internal locator.
- `workflow_artifact_not_found`, `workflow_result_not_found`, `workflow_manifest_not_found`: verify the same owner-bound Job and Artifact IDs. Do not try another user's identifier.
- `workflow_artifact_object_gone`, `workflow_download_gone`: the object or single-use token is expired/consumed. Reissue a grant for the same Artifact only after confirming it still exists; never rerun generation.
- `workflow_artifact_integrity_mismatch`: stop delivery. Stored bytes no longer match immutable Artifact evidence; do not save or relabel them.
- `workflow_local_file_integrity_mismatch`: stop workflow delivery. A previously saved file or ZIP no longer matches the local queue or current Manifest; do not mark completion or silently trust it.
- `workflow_local_archive_incomplete`: the local image set, ZIP, or `manifest.json` is missing or no longer matches the completed queue. Resume the same Job so missing files can be fetched again; never resubmit generation.
- `workflow_delivery_runner_active`: another local delivery process already owns this Job, or the delivery root already has its singleton batch runner. Wait for it or inspect `job delivery-status`; do not start a second downloader.
- `unsafe_workflow_delivery_path`: the selected delivery root, queue, output directory, or file crosses an unsafe link/junction or leaves the chosen root. Stop and select a normal local directory.
- `invalid_workflow_delivery_state`: the local queue is malformed, redirected outside its selected root or bound to another Job. Stop before network or file writes; do not repair it by submitting a new Job.
- `workflow_delivery_deadline_reached`: the 20-hour local workflow-delivery window ended. Inspect the same Job and reissue delivery only if its Artifacts remain available; never regenerate.
- `workflow_download_grant_expired`, `workflow_download_gone`: issue a fresh owner-bound grant for the same Artifact and resume the same local queue. Never rerun generation.
- `invalid_workflow_download_url`, `invalid_result_size`, `invalid_result_type`, `result_too_large`, `result_output_exists`: fail locally without redeeming an untrusted path, accepting empty/unexpected bytes or overwriting a local file.
- `workflow_job_not_recoverable`: the Job has no execution state to diagnose. Do not execute it to make recovery available.
- `manual_handoff_confirmation_required`: obtain explicit user confirmation before adding `--yes`.
- `401`/`403`: authentication, scope or ownership failure. Do not try another user's ID.
- `402`: insufficient credits. Do not generate until the user resolves it.
- `generation_confirmation_required`: preview the exact current credits and obtain explicit user approval before adding `--yes`. Do not infer approval from the original prompt.
- `generation_price_changed`: fetch the new authoritative credits. For the same task, continue with the new exact `expected_credits` when it is at most 130% of the approved budget; ask once only when it exceeds that ceiling or changes the task materially.
- `unsupported_field` (`422`): stop and report the names in `unsupported_fields`. Do not delete `asset_ids`, `designer_id`, `capability_id` or another requested workflow field and then submit standalone generation as if that feature had been applied; the workflow surface remains non-executing.
- `429` / `rate_limit_exceeded`: wait for `Retry-After` / `retry_after_seconds` and retry the same safe request; never create a new paid task.
- `429` / `daily_quota_exceeded`: the mutation quota is exhausted. Read-only discovery, task polling, workflow Job polling, batch status and existing-result delivery do not consume this daily quota. Wait for `Retry-After` or the next UTC day; never resubmit a generation to bypass the limit.
- `task_timeout`: `--timeout` stopped local waiting, not the backend task. Keep the same `task_id`, say the task is still being queried, set `automatic_paid_retry=false`, and never submit a new generation.
- `delivery_deadline_reached`: the local 20-hour delivery safety window ended before verified delivery. Inspect the same task and local queue; never create a replacement generation.
- Background delivery `download_retry_scheduled`: generation and local delivery are separate. Continue the same task's bounded local retry and say only that download is pending; never report the generation as failed or call `task retry`.
- Background delivery `attention_required`: inspect authentication/ownership, reconciliation, URL and file-integrity evidence. Resume only the same delivery record after the cause is corrected; never enqueue a new generation.
- `engine_reconciliation_required` or task status `reconciliation_required`: stop local waiting and keep the same task ID. The Yuanjing image engine may still be processing or reconciling the original task; do not retry or create another task until the same task reaches an evidence-backed outcome.
- Technical request uncertainty: keep the client request ID and inspect the original task before any new submission.
- `retry_confirmation_required`: standalone retry is a new attempt and may charge again. First prove the original attempt is terminal and its refund/no-charge outcome is known. The original budget approval covers one automatic failed-output retry when net spend stays within 130%; otherwise obtain one new confirmation. Always send the retry's exact `--expected-credits`. This does not apply to the workflow Worker's same-Job zero-credit recovery.

Workflow Job creation is non-executing; retired confirm cannot change state. Quote and recovery-plan creation reserve zero credits and execute nothing. Only an explicitly enabled, accepted free-image submit may reserve credits, confirm the Job and queue workflow work. Manual handoff only records an operator-review state. The workflow Worker automatically re-queues retryable failed slots once under an open (`reserved`) reservation, adds zero credits, preserves successful slots and excludes reconciliation-pending outcomes. After that bounded recovery is exhausted, undelivered slot credits are refunded during one idempotent settlement. `job slot-retry` is the operator fallback. Standalone first generation requires initial budget approval; one settlement-backed failed-output retry may reuse it within the 30% tolerance.

For user-facing recovery, keep the default response to one line. Never include bearer keys, signed upload URLs/headers, internal generation-node metadata, internal workflow prompts or raw internal diagnostics.
