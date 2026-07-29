#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { createHash, randomUUID } = require('crypto');
const { createApprovalPolicyStore } = require('./yuanjing-approval-policy');
const { createAgentProfileStore } = require('./yuanjing-agent-profile');
const { createAgentScheduleStore } = require('./yuanjing-agent-schedule');
const { taskPollDelayMs } = require('./task-poll-delay');
const { recommendVideoModel } = require('./yuanjing-video-model-selector');

const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const baseUrl = String(process.env.YUANJING_API_BASE_URL || 'https://yuanjing-ai.com').replace(/\/$/, '');

function resolveApiKey() {
  const fromEnv = String(process.env.YUANJING_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  if (String(process.env.YUANJING_DISABLE_KEY_FILE || '') === '1') return '';
  const filePath = String(process.env.YUANJING_API_KEY_FILE || '').trim()
    || path.join(os.homedir(), '.yuanjing', 'api-key');
  try {
    if (!fs.existsSync(filePath)) return '';
    return String(fs.readFileSync(filePath, 'utf8') || '').trim().split(/\r?\n/)[0] || '';
  } catch (_err) {
    return '';
  }
}

const apiKey = resolveApiKey();
const approvalPolicy = createApprovalPolicyStore({ env: process.env, baseUrl, apiKey });
const agentProfile = createAgentProfileStore({ env: process.env, baseUrl, apiKey });
const agentSchedule = createAgentScheduleStore({ env: process.env, baseUrl, apiKey });

const GENERATION_MODELS = new Set(['gpt-image-2.0', 'gpt-image-2-vip', 'nano-banana-2', 'nano-banana-pro']);
const GENERATION_RATIOS = new Set(['1:1', '3:4', '4:3', '2:3', '3:2', '16:9', '9:16']);
const GENERATION_SIZES = new Set(['1K', '2K', '4K']);
const DOWNLOAD_TYPES = Object.freeze({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' });
const MAX_RESULT_BYTES = 25 * 1024 * 1024;
const DELIVERY_POLL_MS = 30 * 1000;
const DELIVERY_RETRY_MS = [5 * 60 * 1000, 15 * 60 * 1000, 60 * 60 * 1000];
const DELIVERY_DEADLINE_MS = 20 * 60 * 60 * 1000;
const DELIVERY_LOCK_LEASE_MS = 2 * 60 * 60 * 1000;
const WORKFLOW_BATCH_IDLE_CYCLES = 10;
const WORKFLOW_BATCH_MAX_JOBS = 100;
const NETWORK_REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
const WORKFLOW_TERMINAL_DELIVERY_STATUSES = new Set(['delivered', 'partial_delivered']);

const COMMANDS = [
  'compatibility matrix',
  'compatibility check --client <client-id> [--root <path>]',
  'auth status',
  'approval status',
  'approval enable --max-per-job <credits> --daily-limit <credits> --total-limit <credits> --max-outputs-per-job <n> --total-output-limit <n> (--days <1-90>|--until-end-of-day) --timezone <IANA> --capabilities <ids> --yes',
  'approval server-enable --max-per-job <credits> --daily-limit <credits> --total-limit <credits> --max-outputs-per-job <n> --total-output-limit <n> (--days <1-90>|--until-end-of-day) --timezone <IANA> --capabilities <ids> --yes',
  'approval batch-enable --items-json <json-array> [--expires-in-minutes <1-1440>] [--timezone <IANA>] --yes',
  'approval revoke --yes',
  'profile get',
  'profile set [--visual-style|--audience|--price-positioning|--model-policy|--clarification|--designer-id|--output-mix|--shop-label|--notes] --yes',
  'profile clear --yes',
  'schedule list',
  'schedule due',
  'schedule add (--at <ISO>|--cron <m h dom mon dow>) --capability <id> --instruction <text> --max-credits <n> [--label <name>] --yes',
  'schedule remove <schedule-id> --yes',
  'schedule mark-fired <schedule-id> --yes',
  'schedule clear --yes',
  'capabilities list',
  'capabilities get <capability-id>',
  'capabilities map [--category <id>] [--website-feature-id <id>] [--q <text>]',
  'capabilities form <capability-id>',
  'capabilities playbook',
  'advisor intake --instruction <text> [--asset-ids <ids>] [--observations-json <json>] [--client-request-id <id>]',
  'site-feature quote <feature-id> --body-json <json>',
  'site-feature submit <feature-id> --body-json <json> --expected-credits <n> --yes',
  'video options',
  'video recommend --instruction <text> [--duration <seconds>] [--quality <quality>] [--ratio <ratio>] [--asset-count <n>] [--reference-mode <mode>] [--preference <economy|balanced|quality|fast>]',
  'video quote --body-json <json>',
  'video submit --body-json <json> --expected-credits <n> --quote-fingerprint <sha256> --yes',
  'video task <job-id>',
  'one-click-video options',
  'one-click-video recommend --instruction <text> [--duration <seconds>] [--quality <quality>] [--ratio <ratio>] [--asset-count <n>] [--reference-mode <mode>] [--preference <economy|balanced|quality|fast>]',
  'one-click-video storyboard-quote --body-json <json>',
  'one-click-video storyboard-submit --body-json <json> --expected-credits <n> --quote-fingerprint <sha256> --yes',
  'one-click-video render-quote --body-json <json>',
  'one-click-video render-submit --body-json <json> --expected-credits <n> --quote-fingerprint <sha256> --yes',
  'one-click-video task <job-id>',
  'shop-panel prompt-reverse (...): deprecated for Agent; prefer references/prompt-presets.md',
  'shop-panel business-playbook (...): deprecated for Agent; prefer references/prompt-presets.md',
  'designer list',
  'designer get <designer-id>',
  'designer default',
  'custom-skill list',
  'custom-skill get <custom-skill-id>',
  'asset register --upload-key <completed-upload-key>',
  'asset upload --file <local-image-path>',
  'asset upload --file <local-image-path> --local-dev',
  'asset list',
  'asset get <asset-id>',
  'asset delete <asset-id> --yes',
  'job plan --instruction <text> [--inputs-json <json>]',
  'plan get <plan-id>',
  'plan update <plan-id> --expected-version <number> --inputs-json <json>',
  'job create --plan-id <plan-id>',
  'job list',
  'job status-batch --job-ids <ids>',
  'job get <job-id>',
  'job outputs <job-id>',
  'job submit <job-id> --quote-id <quote-id> --quote-version <number> --job-version <number> --expected-credits <number> (--yes|--use-approval-policy) [--background-delivery]',
  'job result <job-id>',
  'job manifest <job-id>',
  'job artifact <job-id> <artifact-id>',
  'job artifact-download <job-id> --artifact-id <artifact-id> --output <path>',
  'job package-download <job-id> [--artifact-ids <ids>] --output <path>',
  'job delivery-enqueue <job-id> [--label <name>] [--root <path>] [--no-background]',
  'job delivery-status <job-id> [--root <path>]',
  'job delivery-run <job-id> [--root <path>] [--once]',
  'job delivery-batch-run [--root <path>] [--once]',
  'quote create --job-id <job-id>',
  'quote get <quote-id>',
  'job recovery-plan <job-id>',
  'job manual-handoff <job-id> --yes',
  'job slot-retry <job-id> --yes --expected-credits 0',
  'models list',
  'balance',
  'usage',
  'generate image --prompt <text> [--yes|--use-approval-policy] [--expected-credits <preview-total>] [--wait|--download-dir|--background-delivery|--no-background-delivery]',
  'task get <task-id>',
  'task wait <task-id>',
  'task list',
  'task retry <task-id> --yes --expected-credits <original-confirmed-total>',
  'delivery enqueue <task-id> [--label <name>] [--root <path>] [--no-background]',
  'delivery status <task-id> [--root <path>]',
  'delivery run <task-id> [--root <path>] [--once]',
  'result download <https-url> --output <path>',
];

function value(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith('--') ? args[index + 1] : fallback;
}

function output(payload) {
  process.stdout.write(`${jsonMode ? JSON.stringify(payload) : JSON.stringify(payload, null, 2)}\n`);
}

function serverApprovalPolicyFile() {
  return String(process.env.YUANJING_SERVER_APPROVAL_POLICY_FILE || '').trim()
    || path.join(os.homedir(), '.yuanjing', 'server-approval-policy.json');
}

function readServerApprovalPolicy() {
  try {
    const parsed = JSON.parse(fs.readFileSync(serverApprovalPolicyFile(), 'utf8'));
    return parsed && /^apol_[A-Za-z0-9-]+$/.test(String(parsed.policy_id || '')) ? parsed : null;
  } catch (_err) {
    return null;
  }
}

function writeServerApprovalPolicy(policy, intentId) {
  const file = serverApprovalPolicyFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    policy_id: policy.id,
    connection_id: policy.connection_id,
    expires_at: policy.expires_at,
    intent_id: intentId,
    updated_at: new Date().toISOString(),
  }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  if (process.platform !== 'win32') {
    fs.chmodSync(path.dirname(file), 0o700);
    fs.chmodSync(file, 0o600);
  }
  return file;
}

function openApprovalBrowser(relativePath) {
  const resolved = new URL(String(relativePath || ''), baseUrl);
  if (resolved.origin !== new URL(baseUrl).origin) {
    throw Object.assign(new Error('Approval URL is outside the configured Yuanjing origin'), {
      code: 'unsafe_approval_url',
    });
  }
  const url = resolved.toString();
  try {
    if (process.platform === 'win32') spawn('explorer.exe', [url], { detached: true, stdio: 'ignore', windowsHide: true });
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' });
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    return true;
  } catch (_err) {
    return false;
  }
}

function exitCode(status, code) {
  if (code === 'api_key_missing' || status === 401 || status === 403) return 3;
  if (status === 402) return 4;
  if (status === 429) return 5;
  if (status >= 500) return 6;
  return 2;
}

function fail(message, code, status) {
  output({ ok: false, error: message, code: code || 'cli_error', status: status || 0 });
  process.exitCode = exitCode(Number(status || 0), code);
}

function required(valueToCheck, message, code) {
  const normalized = String(valueToCheck || '').trim();
  if (!normalized) {
    fail(message, code);
    return '';
  }
  return normalized;
}

function positional(index) {
  const candidate = String(args[index] || '');
  return candidate.startsWith('--') ? '' : candidate;
}

function integerOption(name, fallback, minimum, maximum) {
  const raw = value(name, String(fallback));
  if (!/^\d+$/.test(String(raw))) {
    fail(`${name} must be an integer`, 'invalid_argument');
    return null;
  }
  const parsed = Number(raw);
  if (parsed < minimum || parsed > maximum) {
    fail(`${name} must be between ${minimum} and ${maximum}`, 'invalid_argument');
    return null;
  }
  return parsed;
}

function csvOption(name) {
  const raw = String(value(name, '') || '').trim();
  return raw ? raw.split(',').map((item) => item.trim()).filter(Boolean) : [];
}

function stableRequestId(prefix, identifier) {
  return prefix + '_' + createHash('sha256').update(String(identifier)).digest('hex').slice(0, 32);
}

function validateJsonValue(valueToCheck, depth) {
  if (depth > 10) throw new Error('JSON nesting is too deep');
  if (Array.isArray(valueToCheck)) {
    valueToCheck.forEach((item) => validateJsonValue(item, depth + 1));
    return;
  }
  if (!valueToCheck || typeof valueToCheck !== 'object') return;
  for (const key of Object.keys(valueToCheck)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error(`Unsafe JSON key: ${key}`);
    validateJsonValue(valueToCheck[key], depth + 1);
  }
}

function jsonObjectOption(name, requiredOption) {
  const raw = String(value(name, '') || '');
  if (!raw) {
    if (requiredOption) fail(`${name} is required`, 'inputs_json_required');
    return null;
  }
  if (Buffer.byteLength(raw, 'utf8') > 32768) {
    fail(`${name} exceeds 32 KB`, 'inputs_json_too_large');
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('JSON value must be an object');
    validateJsonValue(parsed, 0);
    return parsed;
  } catch (err) {
    fail(`${name} must be safe valid JSON: ${err.message}`, 'invalid_inputs_json');
    return null;
  }
}

function jsonArrayOption(name, requiredOption) {
  const raw = String(value(name, '') || '');
  if (!raw) {
    if (requiredOption) fail(`${name} is required`, 'inputs_json_required');
    return null;
  }
  if (Buffer.byteLength(raw, 'utf8') > 65536) {
    fail(`${name} exceeds 64 KB`, 'inputs_json_too_large');
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('JSON value must be an array');
    validateJsonValue(parsed, 0);
    return parsed;
  } catch (err) {
    fail(`${name} must be safe valid JSON: ${err.message}`, 'invalid_inputs_json');
    return null;
  }
}

function planInputFlags() {
  const inputs = {};
  const productAssetIds = csvOption('--product-asset-ids');
  const referenceAssetIds = csvOption('--reference-asset-ids');
  const sellingPoints = csvOption('--selling-points');
  const platform = value('--platform', '');
  if (productAssetIds.length) inputs.product_asset_ids = productAssetIds;
  if (referenceAssetIds.length) inputs.reference_asset_ids = referenceAssetIds;
  if (sellingPoints.length) inputs.selling_points = sellingPoints;
  if (platform) inputs.platform = platform;
  return inputs;
}

async function request(endpoint, options) {
  if (!apiKey) {
    throw Object.assign(new Error('Set YUANJING_API_KEY before calling Yuanjing AI'), {
      code: 'api_key_missing',
    });
  }
  const requestBody = options && options.body;
  const isMultipart = typeof FormData !== 'undefined' && requestBody instanceof FormData;
  const response = await fetch(baseUrl + endpoint, {
    ...(options || {}),
    signal: options && options.signal
      ? options.signal
      : (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(NETWORK_REQUEST_TIMEOUT_MS) : undefined),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(isMultipart ? {} : { 'Content-Type': 'application/json' }),
      ...((options && options.headers) || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const retryHeader = response.headers && response.headers.get ? response.headers.get('retry-after') : null;
    throw Object.assign(new Error(body.error || 'Yuanjing API request failed'), {
      code: body.code || 'api_error',
      status: response.status,
      surface: 'api',
      retry_after_seconds: Number(body.retry_after_seconds || retryHeader || 0) || undefined,
      automatic_paid_retry: false,
    });
  }
  return body;
}

function workflowDownloadEndpoint(raw) {
  const valueToCheck = String(raw || '').trim();
  if (!/^\/api\/v1\/workflow-downloads\/[A-Za-z0-9_-]{43}$/.test(valueToCheck)) {
    throw Object.assign(new Error('Workflow download URL is not an opaque Yuanjing path'), { code: 'invalid_workflow_download_url' });
  }
  return valueToCheck;
}

async function downloadWorkflowFile(downloadUrl, outputPath, expectedPackage) {
  const endpoint = workflowDownloadEndpoint(downloadUrl);
  const target = path.resolve(required(outputPath, '--output is required', 'result_output_required'));
  if (fs.existsSync(target)) throw Object.assign(new Error('Output file already exists'), { code: 'result_output_exists' });
  ensureNoLinkDirectoryPath(path.dirname(target), false);
  const noFollow = Number(fs.constants.O_NOFOLLOW || 0);
  let handle;
  let openedStat;
  let completed = false;
  try {
    handle = fs.openSync(target, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | noFollow, 0o600);
    openedStat = fs.fstatSync(handle);
    ensureNoLinkDirectoryPath(path.dirname(target), false);
    const response = await fetch(baseUrl + endpoint, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(NETWORK_REQUEST_TIMEOUT_MS) : undefined,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw Object.assign(new Error(body.error || 'Workflow download failed'), {
        code: body.code || 'workflow_download_failed', status: response.status, surface: 'api',
      });
    }
    const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const allowed = expectedPackage ? contentType === 'application/zip' : Object.prototype.hasOwnProperty.call(DOWNLOAD_TYPES, contentType);
    if (!allowed) throw Object.assign(new Error('Workflow download has an unexpected content type'), { code: 'invalid_result_type' });
    const maximum = expectedPackage ? 200 * 1024 * 1024 : MAX_RESULT_BYTES;
    const announced = Number(response.headers.get('content-length') || 0);
    if (announced > maximum) throw Object.assign(new Error('Workflow download exceeds the size limit'), { code: 'result_too_large' });
    const data = Buffer.from(await response.arrayBuffer());
    if (!data.length) throw Object.assign(new Error('Workflow download is empty'), { code: 'invalid_result_size' });
    if (data.length > maximum) throw Object.assign(new Error('Workflow download exceeds the size limit'), { code: 'result_too_large' });
    fs.writeFileSync(handle, data);
    fs.fsyncSync(handle);
    completed = true;
    return { ok: true, path: target, bytes: data.length, content_type: contentType, sha256: createHash('sha256').update(data).digest('hex') };
  } finally {
    if (handle != null) fs.closeSync(handle);
    if (!completed && openedStat) {
      try {
        ensureNoLinkDirectoryPath(path.dirname(target), false);
        const current = fs.lstatSync(target);
        if (!current.isSymbolicLink() && current.isFile()
          && current.dev === openedStat.dev && current.ino === openedStat.ino) fs.unlinkSync(target);
      } catch (_cleanupErr) { /* never follow an unsafe replacement while cleaning up */ }
    }
  }
}

function localImageForUpload(filePath) {
  const supplied = required(filePath, '--file is required', 'asset_file_required');
  if (!supplied) return null;
  const absolute = path.resolve(supplied);
  const extension = path.extname(absolute).toLowerCase();
  const contentTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
  if (!contentTypes[extension]) {
    fail('--file must be a JPG, PNG or WEBP image', 'unsupported_asset_extension');
    return null;
  }
  let stat;
  let data;
  try {
    stat = fs.statSync(absolute);
    if (!stat.isFile()) throw new Error('not a file');
    if (!stat.size || stat.size > 20 * 1024 * 1024) {
      fail('--file must be between 1 byte and 20 MB', stat.size > 20 * 1024 * 1024 ? 'asset_too_large' : 'invalid_asset_size');
      return null;
    }
    data = fs.readFileSync(absolute);
  } catch (_err) {
    if (!process.exitCode) fail('Unable to read the local image file', 'asset_file_unreadable');
    return null;
  }
  return {
    data,
    name: path.basename(absolute),
    contentType: contentTypes[extension],
    size: stat.size,
    sha256: createHash('sha256').update(data).digest('hex'),
  };
}

function isLoopbackUrl(raw) {
  try {
    const hostname = new URL(raw).hostname.toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch (_err) {
    return false;
  }
}

function safeCompletedInit(payload) {
  const clean = { ...(payload || {}) };
  delete clean.upload_url;
  delete clean.required_headers;
  delete clean.object_key;
  delete clean.storage_key;
  delete clean.r2_key;
  if (clean.upload && typeof clean.upload === 'object') {
    const upload = { ...clean.upload };
    delete upload.upload_url;
    delete upload.required_headers;
    delete upload.object_key;
    delete upload.storage_key;
    delete upload.r2_key;
    clean.upload = upload;
  }
  return clean;
}

function signedHeaders(valueToCheck) {
  if (!valueToCheck || typeof valueToCheck !== 'object' || Array.isArray(valueToCheck)) {
    throw Object.assign(new Error('Upload authorization is missing required headers'), { code: 'invalid_upload_authorization' });
  }
  const headers = {};
  for (const [name, rawValue] of Object.entries(valueToCheck)) {
    const normalized = String(name || '').trim().toLowerCase();
    if (!/^[a-z0-9-]{1,64}$/.test(normalized)
      || ['authorization', 'cookie', 'proxy-authorization'].includes(normalized)) {
      throw Object.assign(new Error('Upload authorization contains an unsafe header'), { code: 'invalid_upload_authorization' });
    }
    headers[normalized] = String(rawValue);
  }
  return headers;
}

async function protectedTemporaryUpload(file, role, clientRequestId) {
  const initialized = await request('/api/v1/assets/uploads/init', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      content_type: file.contentType,
      size: file.size,
      sha256: file.sha256,
      role: role || 'product',
      client_request_id: clientRequestId,
    }),
  });
  const upload = initialized && initialized.upload;
  if (upload && upload.status === 'completed' && upload.asset) return safeCompletedInit(initialized);
  const uploadId = String(upload && upload.upload_id || '').trim();
  if (!/^aupl_[a-f0-9]{32}$/.test(uploadId)) {
    throw Object.assign(new Error('Upload initialization returned an invalid upload ID'), { code: 'invalid_upload_authorization' });
  }
  try {
    const uploadUrl = String(upload && upload.upload_url || '');
    const parsedUrl = new URL(uploadUrl);
    if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && isLoopbackUrl(uploadUrl) && isLoopbackUrl(baseUrl))) {
      throw Object.assign(new Error('Upload authorization URL must use HTTPS'), { code: 'invalid_upload_authorization' });
    }
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: signedHeaders(upload.required_headers),
      body: file.data,
      redirect: 'error',
    });
    if (!response.ok) {
      throw Object.assign(new Error('Private image upload failed'), { code: 'private_upload_failed', status: response.status });
    }
    return safeCompletedInit(await request('/api/v1/assets/uploads/complete', {
      method: 'POST',
      body: JSON.stringify({ upload_id: uploadId }),
    }));
  } catch (err) {
    try {
      await request('/api/v1/assets/uploads/abort', {
        method: 'POST',
        body: JSON.stringify({ upload_id: uploadId }),
      });
    } catch (_abortErr) { /* best effort; preserve the original safe error */ }
    throw err;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitTask(id) {
  const timeout = integerOption('--timeout', 600000, 100, 3600000);
  if (timeout === null) return null;
  const started = Date.now();
  const terminal = new Set([
    'completed', 'succeeded', 'partial_success', 'partial_completed',
    'failed', 'canceled', 'cancelled', 'refunded', 'reconciliation_required',
  ]);
  let attempt = 0;
  while (Date.now() - started < timeout) {
    let result;
    try {
      result = await request(`/api/v1/tasks/${encodeURIComponent(id)}`);
    } catch (err) {
      if (err && (err.code === 'rate_limit_exceeded' || err.code === 'daily_quota_exceeded' || Number(err.status) === 429)) {
        const retryAfterMs = Math.max(1000, Number(err.retry_after_seconds || err.retryAfterSeconds || 60) * 1000);
        await sleep(Math.min(retryAfterMs, Math.max(1, timeout - (Date.now() - started))));
        continue;
      }
      throw err;
    }
    const status = String((result.task && result.task.status) || '');
    if (terminal.has(status)) return result;
    const hinted = Number(result.poll_after_seconds || (result.task && result.task.poll_after_seconds) || 0);
    const delay = taskPollDelayMs(attempt, hinted);
    attempt += 1;
    await sleep(Math.min(delay, Math.max(1, timeout - (Date.now() - started))));
  }
  throw Object.assign(new Error(`Task ${id} wait timed out; keep this task ID and query it again. Do not resubmit.`), {
    code: 'task_timeout',
    task_id: id,
    automatic_paid_retry: false,
  });
}

function generationRequest() {
  const prompt = required(value('--prompt', ''), '--prompt is required', 'prompt_required');
  if (!prompt) return null;
  if (prompt.length > 4000) {
    fail('--prompt must be at most 4000 characters', 'invalid_prompt');
    return null;
  }
  const count = integerOption('--count', 1, 1, 4);
  if (count === null) return null;
  const model = String(value('--model', 'gpt-image-2.0'));
  const ratio = String(value('--ratio', '1:1'));
  const size = String(value('--size', '1K')).toUpperCase();
  if (!GENERATION_MODELS.has(model)) {
    fail('Unsupported generation model', 'invalid_model');
    return null;
  }
  if (!GENERATION_RATIOS.has(ratio)) {
    fail('Unsupported aspect ratio', 'invalid_aspect_ratio');
    return null;
  }
  if (!GENERATION_SIZES.has(size)) {
    fail('Unsupported image size', 'invalid_image_size');
    return null;
  }
  return {
    payload: {
      client_request_id: value('--client-request-id', `agent_${randomUUID()}`),
      prompt,
      model,
      aspect_ratio: ratio,
      image_size: size,
      n: count,
    },
  };
}

async function currentGenerationPrice(generation) {
  // The public models catalog is authoritative for the Yuanjing image-engine standalone
  // generation surface. Never fall back to a packaged price when the catalog fails.
  const catalog = await request('/api/v1/models');
  const rows = catalog && Array.isArray(catalog.data) ? catalog.data : [];
  const row = rows.find((item) => item && item.id === generation.payload.model);
  const creditsPerImage = Number(row && row.credits_per_image);
  if (!Number.isSafeInteger(creditsPerImage) || creditsPerImage < 1) {
    throw Object.assign(new Error('Current model pricing is unavailable; do not submit generation'), { code: 'model_pricing_unavailable' });
  }
  return { creditsPerImage, expectedCredits: creditsPerImage * generation.payload.n };
}

function generationApprovalBinding(generation, pricing) {
  const payload = generation && generation.payload || {};
  return createHash('sha256').update(JSON.stringify({
    client_request_id: payload.client_request_id,
    prompt: payload.prompt,
    model: payload.model,
    aspect_ratio: payload.aspect_ratio,
    image_size: payload.image_size,
    n: payload.n,
    expected_credits: pricing.expectedCredits,
  })).digest('hex');
}

function generationPreview(generation, pricing) {
  return {
    ok: true,
    object: 'generation_preview',
    confirmation_required: true,
    request_sent: false,
    model: generation.payload.model,
    aspect_ratio: generation.payload.aspect_ratio,
    image_size: generation.payload.image_size,
    count: generation.payload.n,
    approval_binding: generationApprovalBinding(generation, pricing),
    estimate: {
      credits_per_image: pricing.creditsPerImage,
      expected_credits: pricing.expectedCredits,
      currency: 'credits',
    },
    confirmation: { flags: ['--yes', '--expected-credits', String(pricing.expectedCredits)] },
    wait_after_confirmation: args.includes('--wait') || args.includes('--download-dir'),
    download_after_completion: args.includes('--download-dir') || (!args.includes('--wait') && !args.includes('--no-background-delivery')),
    background_delivery: !args.includes('--wait') && !args.includes('--download-dir') && !args.includes('--no-background-delivery'),
  };
}

function downloadableUrl(raw) {
  let parsed;
  try { parsed = new URL(String(raw || '')); } catch (_err) { return null; }
  if (parsed.username || parsed.password) return null;
  if (parsed.protocol === 'https:') return parsed;
  const allowLoopback = process.env.YUANJING_CLI_ALLOW_LOOPBACK_HTTP_DOWNLOADS === 'true'
    && isLoopbackUrl(baseUrl) && parsed.protocol === 'http:' && isLoopbackUrl(parsed.toString());
  return allowLoopback ? parsed : null;
}

function safeResultBaseName(image, parsedUrl, taskId, index) {
  let candidate = String(image && image.filename || '');
  if (!candidate) {
    try { candidate = decodeURIComponent(path.basename(parsedUrl.pathname)); } catch (_err) { candidate = ''; }
  }
  candidate = path.basename(candidate).replace(/\.[A-Za-z0-9]{1,8}$/, '');
  candidate = candidate.normalize('NFKC').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[._-]+|[._-]+$/g, '').slice(0, 64);
  const safeTask = String(taskId || 'task').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 32) || 'task';
  return candidate || `yuanjing-${safeTask}-${String(index).padStart(2, '0')}`;
}

function writeUniqueResult(directory, baseName, extension, data) {
  for (let suffix = 1; suffix <= 1000; suffix += 1) {
    const name = baseName + (suffix === 1 ? '' : `-${suffix}`) + extension;
    const target = path.join(directory, name);
    if (path.dirname(target) !== directory) throw Object.assign(new Error('Unsafe result filename'), { code: 'unsafe_result_filename' });
    try {
      fs.writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
      return target;
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      throw err;
    }
  }
  throw Object.assign(new Error('Unable to allocate a unique result filename'), { code: 'result_filename_exhausted' });
}

async function downloadTaskImages(taskResult, directoryValue, options) {
  const directoryInput = required(directoryValue, '--download-dir requires a path', 'download_dir_required');
  if (!directoryInput) return null;
  const task = taskResult && taskResult.task;
  if (!task || !['completed', 'succeeded', 'partial_success', 'partial_completed', 'failed', 'canceled', 'cancelled', 'refunded', 'reconciliation_required'].includes(String(task.status || ''))) {
    throw Object.assign(new Error('Task is not in a terminal state'), { code: 'task_not_terminal' });
  }
  const images = Array.isArray(task.images) ? task.images : [];
  const seen = new Set();
  const completed = new Set(((options && options.existing) || []).map((item) => String(item && item.source_fingerprint || '')).filter(Boolean));
  const candidates = [];
  images.forEach((image, index) => {
    const rawUrl = typeof image === 'string' ? image : image && (image.download_url || image.url);
    const parsed = downloadableUrl(rawUrl);
    if (!parsed) throw Object.assign(new Error('Task contains an unsafe result URL'), { code: 'unsafe_result_url' });
    const sourceIdentity = String(image && (image.id || image.artifact_id || image.sha256) || `${parsed.origin}${parsed.pathname}`);
    if (seen.has(sourceIdentity)) return;
    seen.add(sourceIdentity);
    const sourceFingerprint = createHash('sha256').update(sourceIdentity).digest('hex');
    if (completed.has(sourceFingerprint)) return;
    candidates.push({ image: typeof image === 'object' && image ? image : {}, parsed, index: index + 1, sourceFingerprint });
  });

  const directory = path.resolve(directoryInput);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const downloaded = [];
  for (const candidate of candidates) {
    const response = await fetch(candidate.parsed, { redirect: 'error' });
    if (!response.ok) throw Object.assign(new Error('Result download failed'), { code: 'result_download_failed', status: response.status, surface: 'result' });
    const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const extension = DOWNLOAD_TYPES[contentType];
    if (!extension) {
      if (response.body) await response.body.cancel();
      throw Object.assign(new Error('Result is not a supported image'), { code: 'invalid_result_type' });
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_RESULT_BYTES) {
      if (response.body) await response.body.cancel();
      throw Object.assign(new Error('Result exceeds 25 MB'), { code: 'result_too_large' });
    }
    const data = Buffer.from(await response.arrayBuffer());
    if (!data.length || data.length > MAX_RESULT_BYTES) throw Object.assign(new Error('Result size is invalid'), { code: data.length > MAX_RESULT_BYTES ? 'result_too_large' : 'invalid_result_size' });
    const filenamePrefix = safeDeliverySegment(options && options.filenamePrefix, '');
    const baseName = filenamePrefix
      ? `${filenamePrefix}_${String(candidate.index).padStart(2, '0')}`
      : safeResultBaseName(candidate.image, candidate.parsed, task.id, candidate.index);
    const target = writeUniqueResult(directory, baseName, extension, data);
    const entry = { path: target, bytes: data.length, content_type: contentType, sha256: createHash('sha256').update(data).digest('hex'), source_fingerprint: candidate.sourceFingerprint };
    downloaded.push(entry);
    if (options && typeof options.onDownloaded === 'function') options.onDownloaded(entry);
  }
  return downloaded;
}

function publicDownloadEntries(entries) {
  return (entries || []).map((value) => {
    const entry = { ...value };
    delete entry.source_fingerprint;
    return entry;
  });
}

function safeDeliverySegment(raw, fallback) {
  const printable = Array.from(String(raw || '').normalize('NFKC')).filter((character) => character.charCodeAt(0) >= 32).join('');
  const normalized = printable.replace(/[<>:"/\\|?*]+/g, '-').replace(/\s+/g, '-').replace(/^[.\s_-]+|[.\s_-]+$/g, '').slice(0, 64);
  return normalized || fallback;
}

function deliveryRoot(rootValue) {
  const configured = String(rootValue || process.env.YUANJING_DELIVERY_ROOT || '').trim();
  return path.resolve(configured || path.join(os.homedir(), 'Desktop', '源景AI作品'));
}

function localDeliveryReadiness(rootValue) {
  const root = deliveryRoot(rootValue);
  const result = {
    node_18_or_newer: Number(process.versions.node.split('.')[0]) >= 18,
    local_filesystem_write: false,
    background_process_supported: Boolean(process.execPath && fs.existsSync(process.execPath)),
    delivery_root: root,
  };
  let handle;
  let probe = '';
  try {
    ensureSafeWorkflowDirectory(root, root, true);
    probe = path.join(root, `.yuanjing-write-probe-${process.pid}-${randomUUID()}`);
    const noFollow = Number(fs.constants.O_NOFOLLOW || 0);
    handle = fs.openSync(probe, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | noFollow, 0o600);
    fs.writeFileSync(handle, 'yuanjing-local-delivery-probe');
    fs.fsyncSync(handle);
    fs.closeSync(handle);
    handle = null;
    fs.unlinkSync(probe);
    probe = '';
    result.local_filesystem_write = true;
  } catch (err) {
    result.error_code = String(err && err.code || 'local_delivery_probe_failed');
  } finally {
    if (handle != null) fs.closeSync(handle);
    try { if (probe && fs.existsSync(probe)) fs.unlinkSync(probe); } catch (_err) { /* best-effort probe cleanup */ }
  }
  result.automatic_desktop_delivery_ready = result.node_18_or_newer
    && result.local_filesystem_write
    && result.background_process_supported;
  return result;
}

function deliveryStatePath(taskId, rootValue) {
  const safeTask = required(taskId, 'A task ID is required', 'task_id_required');
  if (!safeTask) return '';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(safeTask)) throw Object.assign(new Error('Task ID contains unsafe characters'), { code: 'invalid_task_id' });
  return path.join(deliveryRoot(rootValue), '.yuanjing-delivery-queue', `${safeTask}.json`);
}

function deliveryMetadataDirectory(kindValue, idValue, rootValue) {
  const kind = safeDeliverySegment(kindValue, 'task');
  const id = safeDeliverySegment(idValue, 'delivery');
  return path.join(deliveryRoot(rootValue), '.yuanjing-delivery-queue', 'records', `${kind}-${id}`);
}

function readDeliveryState(statePath, expectedTaskId, rootValue) {
  if (!fs.existsSync(statePath)) throw Object.assign(new Error('Delivery queue entry was not found'), { code: 'delivery_not_found' });
  const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  if (!parsed || parsed.version !== 1 || !parsed.task_id || !parsed.output_directory) {
    throw Object.assign(new Error('Delivery queue entry is invalid'), { code: 'invalid_delivery_state' });
  }
  const root = deliveryRoot(rootValue);
  const taskId = String(parsed.task_id);
  const outputDirectory = path.resolve(String(parsed.output_directory));
  const metadataDirectory = parsed.metadata_directory
    ? path.resolve(String(parsed.metadata_directory))
    : outputDirectory;
  const manifestPath = parsed.manifest_path
    ? path.resolve(String(parsed.manifest_path))
    : path.join(outputDirectory, 'manifest.json');
  if (taskId !== String(expectedTaskId || taskId)
    || !pathIsInside(root, outputDirectory)
    || !pathIsInside(root, metadataDirectory)
    || !pathIsInside(metadataDirectory, manifestPath)) {
    throw Object.assign(new Error('Delivery queue entry is invalid'), { code: 'invalid_delivery_state' });
  }
  ensureSafeWorkflowPathAncestors(root, outputDirectory);
  ensureSafeWorkflowPathAncestors(root, metadataDirectory);
  parsed.output_directory = outputDirectory;
  parsed.metadata_directory = metadataDirectory;
  parsed.manifest_path = manifestPath;
  return parsed;
}

function writeJsonAtomic(target, payload) {
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  const noFollow = Number(fs.constants.O_NOFOLLOW || 0);
  let handle;
  try {
    handle = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | noFollow, 0o600);
    fs.writeFileSync(handle, `${JSON.stringify(payload, null, 2)}\n`);
    fs.fsyncSync(handle);
    fs.closeSync(handle);
    handle = null;
    fs.renameSync(temporary, target);
  } finally {
    if (handle != null) fs.closeSync(handle);
    try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch (_err) { /* best-effort temp cleanup */ }
  }
}

function writeDeliveryState(statePath, state) {
  state.updated_at = new Date().toISOString();
  writeJsonAtomic(statePath, state);
}

function publicDeliveryState(state, backgroundStarted) {
  return {
    ok: true,
    object: 'local_delivery',
    task_id: state.task_id,
    status: state.status,
    task_status: state.task_status || null,
    output_directory: state.output_directory,
    downloaded: publicDownloadEntries(state.files),
    background_started: Boolean(backgroundStarted),
    retry_count: Number(state.retry_count || 0),
    last_error_code: state.last_error_code || null,
    deadline_at: state.deadline_at,
  };
}

function createDeliveryState(taskId, rootValue, labelValue) {
  if (!apiKey) throw Object.assign(new Error('Set YUANJING_API_KEY before calling Yuanjing AI'), { code: 'api_key_missing' });
  const statePath = deliveryStatePath(taskId, rootValue);
  if (fs.existsSync(statePath)) {
    return { statePath, state: readDeliveryState(statePath, taskId, rootValue), created: false };
  }
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const label = safeDeliverySegment(labelValue, '源景任务');
  const outputDirectory = path.join(deliveryRoot(rootValue), date);
  const metadataDirectory = deliveryMetadataDirectory('task', taskId, rootValue);
  const state = {
    version: 1,
    task_id: taskId,
    label,
    status: 'queued',
    task_status: null,
    output_directory: outputDirectory,
    metadata_directory: metadataDirectory,
    manifest_path: path.join(metadataDirectory, 'manifest.json'),
    files: [],
    retry_count: 0,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    deadline_at: new Date(now.getTime() + DELIVERY_DEADLINE_MS).toISOString(),
    last_checked_at: null,
    last_error_code: null,
  };
  writeDeliveryState(statePath, state);
  return { statePath, state, created: true };
}

function startDeliveryWorker(taskId, rootValue) {
  const childArgs = [__filename, 'delivery', 'run', taskId, '--root', deliveryRoot(rootValue), '--json'];
  const child = spawn(process.execPath, childArgs, { detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
  child.unref();
}

function finalDeliveryManifest(state, task) {
  return {
    version: 1,
    source: 'yuanjing-ai-agent-skill',
    task_id: state.task_id,
    task_status: task.status,
    requested_count: Number(task.requested_count || 0),
    delivered_count: Number(task.delivered_count || state.files.length),
    effective_model: task.effective_model || null,
    actual_credits: task.charged_credits == null ? null : Number(task.charged_credits),
    completed_at: new Date().toISOString(),
    files: publicDownloadEntries(state.files),
  };
}

async function runDelivery(taskId, rootValue, once) {
  const statePath = deliveryStatePath(taskId, rootValue);
  const state = readDeliveryState(statePath, taskId, rootValue);
  let pollAttempt = 0;
  for (;;) {
    if (Date.now() >= Date.parse(state.deadline_at)) {
      state.status = 'attention_required';
      state.last_error_code = 'delivery_deadline_reached';
      writeDeliveryState(statePath, state);
      return state;
    }
    try {
      const taskResult = await request(`/api/v1/tasks/${encodeURIComponent(state.task_id)}`);
      const task = taskResult && taskResult.task;
      if (!task || !task.status) throw Object.assign(new Error('Task response is incomplete'), { code: 'invalid_task_response' });
      state.task_status = String(task.status);
      state.last_checked_at = new Date().toISOString();
      state.last_error_code = null;
      if (['queued', 'running', 'processing', 'submitted'].includes(state.task_status)) {
        state.status = 'waiting_for_generation';
        writeDeliveryState(statePath, state);
        if (once) return state;
        const hinted = Number(task.poll_after_seconds || taskResult.poll_after_seconds || 0);
        const delay = taskPollDelayMs(pollAttempt, hinted);
        pollAttempt += 1;
        await sleep(delay);
        continue;
      }
      if (state.task_status === 'reconciliation_required') {
        state.status = 'attention_required';
        state.last_error_code = 'reconciliation_required';
        writeDeliveryState(statePath, state);
        return state;
      }
      if (!['completed', 'succeeded', 'partial_success', 'partial_completed', 'failed', 'canceled', 'cancelled', 'refunded'].includes(state.task_status)) {
        state.status = 'attention_required';
        state.last_error_code = 'unsupported_task_status';
        writeDeliveryState(statePath, state);
        return state;
      }
      state.status = 'downloading';
      writeDeliveryState(statePath, state);
      const fresh = await downloadTaskImages(taskResult, state.output_directory, {
        existing: state.files,
        filenamePrefix: state.label,
        onDownloaded(entry) {
          state.files.push(entry);
          writeDeliveryState(statePath, state);
        },
      });
      if (!fresh.length && !state.files.length && ['completed', 'succeeded', 'partial_success', 'partial_completed'].includes(state.task_status)) {
        throw Object.assign(new Error('Completed task has no downloadable images'), { code: 'no_downloadable_images' });
      }
      state.status = ['partial_success', 'partial_completed'].includes(state.task_status) ? 'partial_delivered' : state.files.length ? 'delivered' : 'completed_no_files';
      state.last_error_code = null;
      writeDeliveryState(statePath, state);
      const manifestPath = state.manifest_path
        || path.join(state.output_directory, 'manifest.json');
      writeJsonAtomic(manifestPath, finalDeliveryManifest(state, task));
      return state;
    } catch (err) {
      state.retry_count = Number(state.retry_count || 0) + 1;
      state.last_error_code = err && err.code || 'delivery_failed';
      const isRateLimited = err && (
        err.code === 'rate_limit_exceeded'
        || err.code === 'daily_quota_exceeded'
        || Number(err.status) === 429
      );
      const requiresAttention = ['api_key_missing', 'invalid_task_response', 'unsafe_result_url', 'invalid_result_type', 'result_too_large']
        .includes(state.last_error_code) || (err && err.surface === 'api' && [401, 403, 404].includes(Number(err.status)));
      state.status = requiresAttention ? 'attention_required' : 'download_retry_scheduled';
      writeDeliveryState(statePath, state);
      if (once || requiresAttention) return state;
      const retryAfterMs = isRateLimited
        ? Math.max(1000, Number(err.retry_after_seconds || err.retryAfterSeconds || 60) * 1000)
        : DELIVERY_RETRY_MS[Math.min(state.retry_count - 1, DELIVERY_RETRY_MS.length - 1)];
      await sleep(retryAfterMs);
    }
  }
}

function workflowDeliveryStatePath(jobId, rootValue) {
  const safeJob = required(jobId, 'A workflow job ID is required', 'workflow_job_id_required');
  if (!safeJob) return '';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(safeJob)) {
    throw Object.assign(new Error('Workflow job ID contains unsafe characters'), { code: 'invalid_workflow_job_id' });
  }
  return path.join(deliveryRoot(rootValue), '.yuanjing-delivery-queue', `job-${safeJob}.json`);
}

function pathIsInside(parentValue, candidateValue) {
  const parent = path.resolve(parentValue);
  const candidate = path.resolve(candidateValue);
  const relative = path.relative(parent, candidate);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}

function ensureNoLinkDirectoryPath(directoryValue, createMissing) {
  const target = path.resolve(directoryValue);
  const parsed = path.parse(target);
  let current = parsed.root;
  const parts = target.slice(parsed.root.length).split(path.sep).filter(Boolean);
  for (const part of parts) {
    current = path.join(current, part);
    if (!fs.existsSync(current)) {
      if (!createMissing) {
        throw Object.assign(new Error('Workflow delivery directory is missing'), { code: 'unsafe_workflow_delivery_path' });
      }
      try { fs.mkdirSync(current, { mode: 0o700 }); } catch (err) {
        if (!err || err.code !== 'EEXIST') throw err;
      }
    }
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw Object.assign(new Error('Workflow delivery path contains a link or non-directory'), {
        code: 'unsafe_workflow_delivery_path',
      });
    }
  }
  return target;
}

function ensureSafeWorkflowDirectory(rootValue, directoryValue, createMissing) {
  const root = path.resolve(rootValue);
  const directory = path.resolve(directoryValue);
  if (directory !== root && !pathIsInside(root, directory)) {
    throw Object.assign(new Error('Workflow delivery path leaves its selected root'), { code: 'unsafe_workflow_delivery_path' });
  }
  ensureNoLinkDirectoryPath(root, createMissing);
  ensureNoLinkDirectoryPath(directory, createMissing);
  return directory;
}

function ensureSafeWorkflowPathAncestors(rootValue, candidateValue) {
  const root = path.resolve(rootValue);
  const candidate = path.resolve(candidateValue);
  if (candidate !== root && !pathIsInside(root, candidate)) {
    throw Object.assign(new Error('Workflow delivery path leaves its selected root'), { code: 'unsafe_workflow_delivery_path' });
  }
  let current = root;
  for (const segment of path.relative(root, candidate).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    if (!fs.existsSync(current)) break;
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw Object.assign(new Error('Workflow delivery path crosses an unsafe link'), {
        code: 'unsafe_workflow_delivery_path',
      });
    }
  }
  return candidate;
}

function assertSafeWorkflowFile(fileValue, rootValue, parentValue) {
  const file = path.resolve(fileValue);
  const parent = ensureSafeWorkflowDirectory(rootValue, parentValue, false);
  if (!pathIsInside(parent, file)) {
    throw Object.assign(new Error('Workflow delivery file is outside its directory'), { code: 'unsafe_workflow_delivery_path' });
  }
  if (!fs.existsSync(file)) {
    throw Object.assign(new Error('Workflow delivery file is missing'), { code: 'workflow_local_archive_incomplete' });
  }
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw Object.assign(new Error('Workflow delivery file is not a regular file'), {
      code: 'workflow_local_file_integrity_mismatch',
    });
  }
  return stat;
}

function safeWorkflowResponsibility(valueToCheck) {
  const source = valueToCheck && typeof valueToCheck === 'object' ? valueToCheck : {};
  const result = {};
  for (const key of ['artifact_role', 'index', 'code', 'label', 'purpose', 'selling_point', 'filename_stem']) {
    if (source[key] == null) continue;
    result[key] = key === 'index' ? Number(source[key]) : String(source[key]);
  }
  return Object.keys(result).length ? result : null;
}

function safeWorkflowCredits(valueToCheck) {
  const source = valueToCheck && typeof valueToCheck === 'object' ? valueToCheck : null;
  if (!source) return null;
  return {
    status: source.status == null ? null : String(source.status),
    reservation_status: source.reservation_status == null ? null : String(source.reservation_status),
    ledger_evidence_status: source.ledger_evidence_status == null ? null : String(source.ledger_evidence_status),
    estimated: source.estimated == null ? null : Number(source.estimated),
    reserved: source.reserved == null ? null : Number(source.reserved),
    charged: source.charged == null ? null : Number(source.charged),
    refunded: source.refunded == null ? null : Number(source.refunded),
    actual: source.actual == null ? null : Number(source.actual),
    evidenced_output_count: source.evidenced_output_count == null ? null : Number(source.evidenced_output_count),
  };
}

function safeWorkflowDeliveryFile(valueToCheck) {
  const source = valueToCheck && typeof valueToCheck === 'object' ? valueToCheck : {};
  return {
    artifact_id: String(source.artifact_id || ''),
    slot_id: String(source.slot_id || ''),
    index: Number(source.index || 0),
    artifact_type: String(source.artifact_type || 'generated_image'),
    responsibility: safeWorkflowResponsibility(source.responsibility),
    effective_model: source.effective_model == null ? null : String(source.effective_model),
    path: String(source.path || ''),
    bytes: Number(source.bytes || 0),
    content_type: String(source.content_type || ''),
    sha256: String(source.sha256 || '').toLowerCase(),
  };
}

function safeWorkflowDeliveryPackage(valueToCheck) {
  const source = valueToCheck && typeof valueToCheck === 'object' ? valueToCheck : null;
  if (!source) return null;
  return {
    path: String(source.path || ''),
    bytes: Number(source.bytes || 0),
    content_type: String(source.content_type || ''),
    sha256: String(source.sha256 || '').toLowerCase(),
  };
}

function readWorkflowDeliveryState(statePath, expectedJobId, rootValue) {
  const root = deliveryRoot(rootValue);
  ensureSafeWorkflowDirectory(root, path.dirname(statePath), false);
  if (!fs.existsSync(statePath)) {
    throw Object.assign(new Error('Workflow delivery queue entry was not found'), { code: 'workflow_delivery_not_found' });
  }
  const stateStat = fs.lstatSync(statePath);
  if (stateStat.isSymbolicLink() || !stateStat.isFile()) {
    throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch (_err) {
    throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
  }
  if (!parsed || parsed.version !== 1 || parsed.kind !== 'workflow_job'
    || !parsed.job_id || !parsed.output_directory || !Array.isArray(parsed.files)) {
    throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
  }
  if (parsed.manifest_sha256 != null && !/^[a-f0-9]{64}$/i.test(String(parsed.manifest_sha256))) {
    throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
  }
  const safeJob = String(parsed.job_id);
  const expected = String(expectedJobId || safeJob);
  const outputDirectory = path.resolve(String(parsed.output_directory));
  const metadataDirectory = parsed.metadata_directory
    ? path.resolve(String(parsed.metadata_directory))
    : outputDirectory;
  const manifestPath = parsed.manifest_path
    ? path.resolve(String(parsed.manifest_path))
    : path.join(outputDirectory, 'manifest.json');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(safeJob) || safeJob !== expected
    || !pathIsInside(root, outputDirectory)
    || !pathIsInside(root, metadataDirectory)
    || !pathIsInside(metadataDirectory, manifestPath)
    || !Number.isFinite(Date.parse(parsed.deadline_at))) {
    throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
  }
  ensureSafeWorkflowPathAncestors(root, outputDirectory);
  ensureSafeWorkflowPathAncestors(root, metadataDirectory);
  const seen = new Set();
  for (const entryValue of parsed.files) {
    const entry = entryValue && typeof entryValue === 'object' ? entryValue : {};
    const artifactId = String(entry.artifact_id || '');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(artifactId) || seen.has(artifactId)
      || !entry.path || !pathIsInside(outputDirectory, entry.path)
      || !Number.isInteger(Number(entry.bytes)) || Number(entry.bytes) <= 0
      || !/^[a-f0-9]{64}$/i.test(String(entry.sha256 || ''))) {
      throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
    }
    seen.add(artifactId);
  }
  if (parsed.package && (!parsed.package.path || !pathIsInside(metadataDirectory, parsed.package.path)
    || !Number.isInteger(Number(parsed.package.bytes)) || Number(parsed.package.bytes) <= 0
    || !/^[a-f0-9]{64}$/i.test(String(parsed.package.sha256 || '')))) {
    throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
  }
  parsed.output_directory = outputDirectory;
  parsed.metadata_directory = metadataDirectory;
  parsed.manifest_path = manifestPath;
  parsed.files = parsed.files.map(safeWorkflowDeliveryFile);
  parsed.package = safeWorkflowDeliveryPackage(parsed.package);
  return parsed;
}

function writeWorkflowDeliveryState(statePath, state) {
  const root = path.dirname(path.dirname(statePath));
  ensureSafeWorkflowDirectory(root, path.dirname(statePath), false);
  if (fs.existsSync(statePath)) {
    const stat = fs.lstatSync(statePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw Object.assign(new Error('Workflow delivery queue entry is invalid'), { code: 'invalid_workflow_delivery_state' });
    }
  }
  state.updated_at = new Date().toISOString();
  writeJsonAtomic(statePath, state);
}

function publicWorkflowDeliveryState(state, backgroundStarted) {
  return {
    ok: true,
    object: 'local_workflow_delivery',
    job_id: state.job_id,
    status: state.status,
    job_status: state.job_status || null,
    output_directory: state.output_directory,
    downloaded: (state.files || []).map(safeWorkflowDeliveryFile),
    package: safeWorkflowDeliveryPackage(state.package),
    requested_count: Number(state.requested_count || 0),
    delivered_count: Number(state.delivered_count || state.files.length || 0),
    background_started: Boolean(backgroundStarted),
    retry_count: Number(state.retry_count || 0),
    last_error_code: state.last_error_code || null,
    deadline_at: state.deadline_at,
  };
}

function createWorkflowDeliveryState(jobId, rootValue, labelValue) {
  if (!apiKey) throw Object.assign(new Error('Set YUANJING_API_KEY before calling Yuanjing AI'), { code: 'api_key_missing' });
  const statePath = workflowDeliveryStatePath(jobId, rootValue);
  const root = deliveryRoot(rootValue);
  ensureSafeWorkflowDirectory(root, path.dirname(statePath), true);
  if (fs.existsSync(statePath)) {
    return { statePath, state: readWorkflowDeliveryState(statePath, jobId, rootValue), created: false };
  }
  const now = new Date();
  const label = safeDeliverySegment(labelValue, '源景套图');
  const metadataDirectory = deliveryMetadataDirectory('job', jobId, rootValue);
  const state = {
    version: 1,
    kind: 'workflow_job',
    job_id: jobId,
    label,
    status: 'queued',
    job_status: null,
    output_directory: path.join(deliveryRoot(rootValue), now.toISOString().slice(0, 10)),
    metadata_directory: metadataDirectory,
    manifest_path: path.join(metadataDirectory, 'manifest.json'),
    files: [],
    package: null,
    manifest_sha256: null,
    worker_start_nonce: null,
    requested_count: 0,
    delivered_count: 0,
    retry_count: 0,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    deadline_at: new Date(now.getTime() + DELIVERY_DEADLINE_MS).toISOString(),
    last_checked_at: null,
    last_error_code: null,
  };
  writeWorkflowDeliveryState(statePath, state);
  return { statePath, state, created: true };
}

function workflowDeliveryLockPath(statePath) {
  return `${statePath}.lock`;
}

function localProcessIsAlive(pidValue) {
  const pid = Number(pidValue);
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return Boolean(err && err.code === 'EPERM'); }
}

function acquireWorkflowDeliveryLock(statePath) {
  const lockPath = workflowDeliveryLockPath(statePath);
  const root = path.dirname(path.dirname(statePath));
  ensureSafeWorkflowDirectory(root, path.dirname(lockPath), false);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const lock = {
      version: 1,
      pid: process.pid,
      hostname: os.hostname(),
      nonce: randomUUID(),
      startup_nonce: /^[0-9a-f-]{36}$/i.test(String(process.env.YUANJING_DELIVERY_START_NONCE || ''))
        ? String(process.env.YUANJING_DELIVERY_START_NONCE) : null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    let handle;
    try {
      const noFollow = Number(fs.constants.O_NOFOLLOW || 0);
      handle = fs.openSync(lockPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | noFollow, 0o600);
      fs.writeFileSync(handle, `${JSON.stringify(lock)}\n`);
      fs.fsyncSync(handle);
      fs.closeSync(handle);
      return { path: lockPath, nonce: lock.nonce };
    } catch (err) {
      if (handle != null) { try { fs.closeSync(handle); } catch (_closeErr) { void _closeErr; } }
      if (handle != null && err && err.code !== 'EEXIST' && fs.existsSync(lockPath)) {
        try { fs.unlinkSync(lockPath); } catch (_unlinkErr) { void _unlinkErr; }
      }
      if (!err || err.code !== 'EEXIST') throw err;
      const stat = fs.lstatSync(lockPath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw Object.assign(new Error('Workflow delivery lock is invalid'), { code: 'invalid_workflow_delivery_state' });
      }
      const firstRaw = fs.readFileSync(lockPath, 'utf8');
      let existing;
      try { existing = JSON.parse(firstRaw); } catch (_parseErr) { existing = null; }
      const lockTime = existing && (existing.updated_at || existing.created_at);
      const parsedTime = Date.parse(lockTime);
      const age = Number.isFinite(parsedTime) ? Date.now() - parsedTime : Date.now() - stat.mtimeMs;
      const sameHost = existing && String(existing.hostname || '') === os.hostname();
      const invalidLock = !existing || !/^[0-9a-f-]{36}$/i.test(String(existing.nonce || ''));
      const active = invalidLock ? age < DELIVERY_LOCK_LEASE_MS
        : (sameHost ? localProcessIsAlive(existing.pid) && age < DELIVERY_LOCK_LEASE_MS : age < DELIVERY_LOCK_LEASE_MS);
      if (active || age < 2000) {
        throw Object.assign(new Error('Workflow delivery is already running'), { code: 'workflow_delivery_runner_active' });
      }
      if (fs.readFileSync(lockPath, 'utf8') !== firstRaw) {
        throw Object.assign(new Error('Workflow delivery is already running'), { code: 'workflow_delivery_runner_active' });
      }
      fs.unlinkSync(lockPath);
    }
  }
  throw Object.assign(new Error('Workflow delivery is already running'), { code: 'workflow_delivery_runner_active' });
}

function releaseWorkflowDeliveryLock(lock) {
  if (!lock || !fs.existsSync(lock.path)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(lock.path, 'utf8'));
    if (parsed && parsed.nonce === lock.nonce) fs.unlinkSync(lock.path);
  } catch (_err) { /* never remove an unverified lock */ }
}

function heartbeatWorkflowDeliveryLock(lock) {
  if (!lock || !fs.existsSync(lock.path)) return;
  const parsed = JSON.parse(fs.readFileSync(lock.path, 'utf8'));
  if (!parsed || parsed.nonce !== lock.nonce) {
    throw Object.assign(new Error('Workflow delivery lock ownership changed'), { code: 'workflow_delivery_runner_active' });
  }
  parsed.updated_at = new Date().toISOString();
  writeJsonAtomic(lock.path, parsed);
}

function workflowDeliveryBatchRunnerPath(rootValue) {
  const root = deliveryRoot(rootValue);
  const queueDirectory = path.join(root, '.yuanjing-delivery-queue');
  ensureSafeWorkflowDirectory(root, queueDirectory, true);
  return path.join(queueDirectory, '.workflow-batch-runner');
}

function workflowDeliveryBatchWorkerStarted(rootValue, startupNonce) {
  const lockPath = workflowDeliveryLockPath(workflowDeliveryBatchRunnerPath(rootValue));
  if (fs.existsSync(lockPath)) {
    const stat = fs.lstatSync(lockPath);
    if (!stat.isSymbolicLink() && stat.isFile()) {
      try {
        const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        if (lock && lock.hostname === os.hostname() && localProcessIsAlive(lock.pid)
          && (!startupNonce || lock.startup_nonce === startupNonce)) return true;
      } catch (_err) { /* wait for a matching child acknowledgement */ }
    }
  }
  return false;
}

function sleepSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function startWorkflowDeliveryWorker(jobId, rootValue) {
  const statePath = workflowDeliveryStatePath(jobId, rootValue);
  readWorkflowDeliveryState(statePath, jobId, rootValue);
  if (workflowDeliveryBatchWorkerStarted(rootValue, '')) return true;
  const startupNonce = randomUUID();
  const childArgs = [__filename, 'job', 'delivery-batch-run', '--root', deliveryRoot(rootValue), '--json'];
  let spawnFailed = false;
  const child = spawn(process.execPath, childArgs, {
    detached: true, stdio: 'ignore', windowsHide: true,
    env: { ...process.env, YUANJING_DELIVERY_START_NONCE: startupNonce },
  });
  child.once('error', () => { spawnFailed = true; });
  child.unref();
  for (let waited = 0; waited < 1000 && !spawnFailed; waited += 25) {
    if (workflowDeliveryBatchWorkerStarted(rootValue, startupNonce)) return true;
    sleepSync(25);
  }
  return workflowDeliveryBatchWorkerStarted(rootValue, '');
}

function listWorkflowDeliveryBatchStates(rootValue) {
  const root = deliveryRoot(rootValue);
  const queueDirectory = path.join(root, '.yuanjing-delivery-queue');
  ensureSafeWorkflowDirectory(root, queueDirectory, true);
  const states = [];
  const names = fs.readdirSync(queueDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^job-[A-Za-z0-9_-]{1,128}\.json$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const name of names) {
    if (states.length >= WORKFLOW_BATCH_MAX_JOBS) break;
    const jobId = name.slice(4, -5);
    const statePath = path.join(queueDirectory, name);
    let state;
    try {
      state = readWorkflowDeliveryState(statePath, jobId, root);
      if (WORKFLOW_TERMINAL_DELIVERY_STATUSES.has(state.status)) {
        validateOrDowngradeTerminalWorkflowArchive(statePath, state, root);
        state = readWorkflowDeliveryState(statePath, jobId, root);
      }
    } catch (_err) {
      continue;
    }
    if (WORKFLOW_TERMINAL_DELIVERY_STATUSES.has(state.status) || state.status === 'attention_required') continue;
    states.push({ jobId, statePath });
  }
  return states;
}

function validateWorkflowDeliveryBatchResponse(payload, requestedIds) {
  if (!payload || payload.object !== 'workflow_job_batch' || !Array.isArray(payload.data)
    || !Array.isArray(payload.missing_job_ids)) {
    throw Object.assign(new Error('Workflow batch status response is incomplete'), {
      code: 'invalid_workflow_job_batch_response',
    });
  }
  const requested = new Set(requestedIds);
  const jobs = new Map();
  for (const job of payload.data) {
    const id = String(job && job.id || '');
    if (!requested.has(id) || jobs.has(id) || !job.status) {
      throw Object.assign(new Error('Workflow batch status response is inconsistent'), {
        code: 'invalid_workflow_job_batch_response',
      });
    }
    jobs.set(id, job);
  }
  const missing = new Set();
  for (const valueToCheck of payload.missing_job_ids) {
    const id = String(valueToCheck || '');
    if (!requested.has(id) || jobs.has(id) || missing.has(id)) {
      throw Object.assign(new Error('Workflow batch status response is inconsistent'), {
        code: 'invalid_workflow_job_batch_response',
      });
    }
    missing.add(id);
  }
  if (jobs.size + missing.size !== requested.size) {
    throw Object.assign(new Error('Workflow batch status response omitted a requested Job'), {
      code: 'invalid_workflow_job_batch_response',
    });
  }
  return { jobs, missing };
}

function updateWorkflowDeliveryBatchState(jobId, rootValue, updater) {
  const statePath = workflowDeliveryStatePath(jobId, rootValue);
  let lock;
  try {
    lock = acquireWorkflowDeliveryLock(statePath);
    const state = readWorkflowDeliveryState(statePath, jobId, rootValue);
    updater(state);
    writeWorkflowDeliveryState(statePath, state);
    return true;
  } catch (err) {
    if (err && err.code === 'workflow_delivery_runner_active') return false;
    throw err;
  } finally {
    releaseWorkflowDeliveryLock(lock);
  }
}

async function runWorkflowDeliveryBatch(rootValue, once) {
  const root = deliveryRoot(rootValue);
  const runnerPath = workflowDeliveryBatchRunnerPath(root);
  const runnerLock = acquireWorkflowDeliveryLock(runnerPath);
  let idleCycles = 0;
  let cycles = 0;
  let checked = 0;
  let terminal = 0;
  try {
    for (;;) {
      heartbeatWorkflowDeliveryLock(runnerLock);
      const queued = listWorkflowDeliveryBatchStates(root);
      if (!queued.length) {
        idleCycles += 1;
        if (once || idleCycles >= WORKFLOW_BATCH_IDLE_CYCLES) {
          return {
            ok: true,
            object: 'local_workflow_delivery_batch',
            status: 'idle',
            cycles,
            checked,
            terminal,
            background_singleton: true,
          };
        }
        await sleep(DELIVERY_POLL_MS);
        continue;
      }
      idleCycles = 0;
      const jobIds = queued.map((entry) => entry.jobId);
      let payload;
      try {
        payload = await request('/api/v1/jobs/status-batch', {
          method: 'POST',
          body: JSON.stringify({ job_ids: jobIds }),
        });
      } catch (err) {
        if (once) throw err;
        if (err && err.surface === 'api' && [401, 403].includes(Number(err.status))) {
          for (const jobId of jobIds) {
            updateWorkflowDeliveryBatchState(jobId, root, (state) => {
              state.status = 'attention_required';
              state.last_error_code = err.code || 'workflow_delivery_auth_failed';
              state.last_checked_at = new Date().toISOString();
            });
          }
          return {
            ok: true,
            object: 'local_workflow_delivery_batch',
            status: 'attention_required',
            cycles,
            checked,
            terminal,
            background_singleton: true,
          };
        }
        const delay = Number(err && err.status) === 429
          ? Math.max(1000, Number(err.retry_after_seconds || 60) * 1000)
          : DELIVERY_POLL_MS;
        await sleep(delay);
        continue;
      }
      heartbeatWorkflowDeliveryLock(runnerLock);
      const batch = validateWorkflowDeliveryBatchResponse(payload, jobIds);
      cycles += 1;
      checked += jobIds.length;
      for (const jobId of batch.missing) {
        updateWorkflowDeliveryBatchState(jobId, root, (state) => {
          state.status = 'attention_required';
          state.last_error_code = 'workflow_job_not_found';
          state.last_checked_at = new Date().toISOString();
        });
      }
      for (const [jobId, job] of batch.jobs) {
        heartbeatWorkflowDeliveryLock(runnerLock);
        if (['succeeded', 'partially_succeeded', 'failed', 'canceled', 'manual_action_required'].includes(String(job.status))) {
          try {
            await runWorkflowDelivery(jobId, root, true);
            terminal += 1;
          } catch (err) {
            if (!err || err.code !== 'workflow_delivery_runner_active') throw err;
          }
          continue;
        }
        updateWorkflowDeliveryBatchState(jobId, root, (state) => {
          state.job_status = String(job.status);
          state.last_checked_at = new Date().toISOString();
          if (Date.now() >= Date.parse(state.deadline_at)) {
            state.status = 'attention_required';
            state.last_error_code = 'workflow_delivery_deadline_reached';
          } else if (['awaiting_confirmation', 'confirmed', 'queued', 'running'].includes(state.job_status)) {
            state.status = 'waiting_for_generation';
            state.last_error_code = null;
          } else {
            state.status = 'attention_required';
            state.last_error_code = 'unsupported_workflow_job_status';
          }
        });
      }
      if (once) {
        return {
          ok: true,
          object: 'local_workflow_delivery_batch',
          status: 'checked',
          cycles,
          checked,
          terminal,
          background_singleton: true,
        };
      }
      await sleep(DELIVERY_POLL_MS);
    }
  } finally {
    releaseWorkflowDeliveryLock(runnerLock);
  }
}

function workflowManifestEntries(manifest, job) {
  if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.outputs)) {
    throw Object.assign(new Error('Workflow manifest is incomplete'), { code: 'invalid_workflow_manifest' });
  }
  const requestedCount = Number(manifest.requested_count);
  const deliveredCount = Number(manifest.delivered_count);
  const artifactCount = Number(manifest.artifact_count);
  const jobOutputCount = Number(job && job.output_count);
  if (!Number.isInteger(requestedCount) || requestedCount <= 0
    || !Number.isInteger(deliveredCount) || deliveredCount < 0 || deliveredCount > requestedCount
    || !Number.isInteger(artifactCount) || artifactCount < 0
    || manifest.outputs.length !== requestedCount
    || !Number.isInteger(jobOutputCount) || jobOutputCount <= 0 || jobOutputCount !== requestedCount) {
    throw Object.assign(new Error('Workflow manifest counts are inconsistent'), { code: 'invalid_workflow_manifest' });
  }
  const entries = [];
  const seenArtifacts = new Set();
  const seenSlots = new Set();
  const seenTypeIndexes = new Set();
  let succeededCount = 0;
  const outputs = [...manifest.outputs].sort((left, right) => {
    const leftResponsibility = safeWorkflowResponsibility(left && left.responsibility);
    const rightResponsibility = safeWorkflowResponsibility(right && right.responsibility);
    return Number(leftResponsibility && leftResponsibility.index || left && left.index || 0)
      - Number(rightResponsibility && rightResponsibility.index || right && right.index || 0);
  });
  for (const outputValue of outputs) {
    const output = outputValue && typeof outputValue === 'object' ? outputValue : {};
    const slotId = String(output.slot_id || '');
    const artifactType = String(output.artifact_type || '');
    const outputIndex = Number(output.index);
    const outputStatus = String(output.status || '');
    const refs = Array.isArray(output.result_refs) ? output.result_refs : [];
    const typeIndex = `${artifactType}:${outputIndex}`;
    if (!/^[A-Za-z0-9_:-]{1,256}$/.test(slotId) || seenSlots.has(slotId)
      || !/^[a-z0-9_][a-z0-9_.-]{0,127}$/i.test(artifactType)
      || !Number.isInteger(outputIndex) || outputIndex <= 0 || seenTypeIndexes.has(typeIndex)
      || !['succeeded', 'failed', 'canceled', 'manual_action_required'].includes(outputStatus)
      || (outputStatus === 'succeeded' ? refs.length !== 1 : refs.length !== 0)) {
      throw Object.assign(new Error('Workflow manifest contains inconsistent output slots'), { code: 'invalid_workflow_manifest' });
    }
    seenSlots.add(slotId);
    seenTypeIndexes.add(typeIndex);
    if (outputStatus === 'succeeded') succeededCount += 1;
    for (const refValue of refs) {
      const ref = refValue && typeof refValue === 'object' ? refValue : {};
      const artifactId = String(ref.id || '').trim();
      const mediaType = String(ref.media_type || '').toLowerCase();
      const byteSize = Number(ref.byte_size);
      const artifactSha256 = String(ref.sha256 || '').toLowerCase();
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(artifactId) || !DOWNLOAD_TYPES[mediaType]
        || !Number.isInteger(byteSize) || byteSize <= 0 || byteSize > MAX_RESULT_BYTES) {
        throw Object.assign(new Error('Workflow manifest contains an invalid Artifact'), { code: 'invalid_workflow_manifest' });
      }
      if (!/^[a-f0-9]{64}$/.test(artifactSha256)) {
        throw Object.assign(new Error('Workflow manifest Artifact hash is missing'), { code: 'invalid_workflow_manifest' });
      }
      if (ref.download && ref.download.available === false) {
        throw Object.assign(new Error('Workflow Artifact download is not available'), { code: 'workflow_download_unavailable' });
      }
      if (seenArtifacts.has(artifactId)) {
        throw Object.assign(new Error('Workflow manifest repeats an Artifact'), { code: 'invalid_workflow_manifest' });
      }
      seenArtifacts.add(artifactId);
      entries.push({
        artifact_id: artifactId,
        slot_id: slotId,
        index: Number(output.index || entries.length + 1),
        artifact_type: artifactType,
        media_type: mediaType,
        byte_size: byteSize,
        sha256: artifactSha256,
        responsibility: output.responsibility && typeof output.responsibility === 'object'
          ? safeWorkflowResponsibility(output.responsibility) : null,
        effective_model: output.effective_model || null,
      });
    }
  }
  if (succeededCount !== deliveredCount || entries.length !== deliveredCount || artifactCount !== entries.length) {
    throw Object.assign(new Error('Workflow manifest delivery evidence is inconsistent'), { code: 'invalid_workflow_manifest' });
  }
  if (entries.length && (!manifest.download || manifest.download.available !== true)) {
    throw Object.assign(new Error('Workflow Artifact download is not available'), { code: 'workflow_download_unavailable' });
  }
  return { entries, requestedCount, deliveredCount };
}

function uniqueWorkflowOutputPath(directory, stemValue, extension) {
  const stem = safeDeliverySegment(stemValue, '源景图片');
  for (let suffix = 1; suffix <= 1000; suffix += 1) {
    const target = path.join(directory, `${stem}${suffix === 1 ? '' : `-${suffix}`}${extension}`);
    if (path.dirname(target) !== directory) {
      throw Object.assign(new Error('Unsafe workflow result filename'), { code: 'unsafe_result_filename' });
    }
    if (!fs.existsSync(target)) return target;
  }
  throw Object.assign(new Error('Unable to allocate a workflow result filename'), { code: 'result_filename_exhausted' });
}

async function downloadWorkflowArtifact(jobId, entry, directory, labelValue) {
  ensureNoLinkDirectoryPath(directory, false);
  const proposed = entry.responsibility && entry.responsibility.filename_stem;
  const fallback = `${String(entry.index).padStart(2, '0')}_${entry.artifact_type}`;
  const label = safeDeliverySegment(labelValue, '源景图片');
  const target = uniqueWorkflowOutputPath(
    directory,
    `${label}_${proposed || fallback}`,
    DOWNLOAD_TYPES[entry.media_type]
  );
  const issued = await request(`/api/v1/jobs/${encodeURIComponent(jobId)}/artifacts/${encodeURIComponent(entry.artifact_id)}/download`, {
    method: 'POST', body: '{}',
  });
  const downloaded = await downloadWorkflowFile(
    issued && issued.download && issued.download.download_url,
    target,
    false,
  );
  const integrityMismatch = (entry.byte_size > 0 && downloaded.bytes !== entry.byte_size)
    || (entry.sha256 && downloaded.sha256 !== entry.sha256);
  if (integrityMismatch) {
    try { fs.unlinkSync(downloaded.path); } catch (_err) { /* preserve the integrity failure */ }
    throw Object.assign(new Error('Workflow Artifact integrity verification failed'), { code: 'workflow_artifact_integrity_mismatch' });
  }
  return {
    artifact_id: entry.artifact_id,
    slot_id: entry.slot_id,
    index: entry.index,
    artifact_type: entry.artifact_type,
    responsibility: entry.responsibility,
    effective_model: entry.effective_model,
    path: downloaded.path,
    bytes: downloaded.bytes,
    content_type: downloaded.content_type,
    sha256: downloaded.sha256,
  };
}

function finalWorkflowDeliveryManifest(state, manifest) {
  return {
    version: 1,
    source: 'yuanjing-ai-agent-skill',
    kind: 'workflow_job',
    job_id: state.job_id,
    capability_id: String(manifest.capability_id || ''),
    job_status: state.job_status,
    completion_status: String(manifest.completion_status || ''),
    requested_count: Number(manifest.requested_count || state.requested_count || 0),
    delivered_count: Number(manifest.delivered_count || state.files.length || 0),
    planned_model: manifest.planned_model || null,
    effective_model: manifest.effective_model || null,
    effective_models: Array.isArray(manifest.effective_models) ? manifest.effective_models.slice() : [],
    effective_model_status: String(manifest.effective_model_status || 'not_reported_by_execution_evidence'),
    credits: safeWorkflowCredits(manifest.credits),
    completed_at: new Date().toISOString(),
    files: (state.files || []).map(safeWorkflowDeliveryFile),
    package: safeWorkflowDeliveryPackage(state.package),
  };
}

function verifySavedWorkflowFile(state, saved, rootValue) {
  assertSafeWorkflowFile(saved.path, deliveryRoot(rootValue), state.output_directory);
  const data = fs.readFileSync(saved.path);
  const digest = createHash('sha256').update(data).digest('hex');
  if (data.length !== Number(saved.bytes) || digest !== String(saved.sha256).toLowerCase()) {
    throw Object.assign(new Error('Local workflow delivery file failed integrity verification'), {
      code: 'workflow_local_file_integrity_mismatch',
    });
  }
  return { data, digest };
}

function validateTerminalWorkflowArchive(state, rootValue) {
  if (!WORKFLOW_TERMINAL_DELIVERY_STATUSES.has(state.status)) return;
  ensureSafeWorkflowDirectory(deliveryRoot(rootValue), state.output_directory, false);
  if (!state.files.length || state.files.length !== Number(state.delivered_count)
    || !Number.isInteger(Number(state.requested_count))
    || Number(state.requested_count) < Number(state.delivered_count) || !state.package) {
    throw Object.assign(new Error('Workflow delivery archive is incomplete'), { code: 'workflow_local_archive_incomplete' });
  }
  state.files.forEach((entry) => verifySavedWorkflowFile(state, entry, rootValue));
  assertSafeWorkflowFile(
    state.package.path,
    deliveryRoot(rootValue),
    state.metadata_directory || state.output_directory
  );
  const packageBytes = fs.readFileSync(state.package.path);
  const packageDigest = createHash('sha256').update(packageBytes).digest('hex');
  if (packageBytes.length !== Number(state.package.bytes)
    || packageDigest !== String(state.package.sha256).toLowerCase()) {
    throw Object.assign(new Error('Workflow delivery package failed integrity verification'), {
      code: 'workflow_local_file_integrity_mismatch',
    });
  }
  const manifestPath = state.manifest_path || path.join(state.output_directory, 'manifest.json');
  assertSafeWorkflowFile(
    manifestPath,
    deliveryRoot(rootValue),
    state.metadata_directory || state.output_directory
  );
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
  if (!/^[a-f0-9]{64}$/i.test(String(state.manifest_sha256 || ''))
    || manifestDigest !== String(state.manifest_sha256).toLowerCase()) {
    throw Object.assign(new Error('Workflow delivery manifest failed integrity verification'), {
      code: 'workflow_local_file_integrity_mismatch',
    });
  }
  let localManifest;
  try { localManifest = JSON.parse(manifestBytes.toString('utf8')); } catch (_err) {
    throw Object.assign(new Error('Workflow delivery manifest is invalid'), { code: 'workflow_local_archive_incomplete' });
  }
  const manifestFiles = Array.isArray(localManifest.files) ? localManifest.files : [];
  const expectedFiles = new Map(state.files.map((entry) => [entry.artifact_id, entry]));
  const manifestMatches = localManifest.kind === 'workflow_job'
    && String(localManifest.job_id || '') === state.job_id
    && Number(localManifest.requested_count) === Number(state.requested_count)
    && Number(localManifest.delivered_count) === Number(state.delivered_count)
    && manifestFiles.length === state.files.length
    && manifestFiles.every((entry) => {
      const expected = expectedFiles.get(String(entry && entry.artifact_id || ''));
      return expected && path.resolve(String(entry.path || '')) === path.resolve(expected.path)
        && Number(entry.bytes) === Number(expected.bytes)
        && String(entry.sha256 || '').toLowerCase() === String(expected.sha256).toLowerCase();
    })
    && localManifest.package
    && path.resolve(String(localManifest.package.path || '')) === path.resolve(state.package.path)
    && String(localManifest.package.sha256 || '').toLowerCase() === String(state.package.sha256).toLowerCase();
  if (!manifestMatches) {
    throw Object.assign(new Error('Workflow delivery manifest no longer matches local files'), {
      code: 'workflow_local_archive_incomplete',
    });
  }
}

function validateOrDowngradeTerminalWorkflowArchive(statePath, state, rootValue) {
  try {
    validateTerminalWorkflowArchive(state, rootValue);
    return true;
  } catch (err) {
    state.status = 'attention_required';
    state.last_error_code = err && err.code || 'workflow_local_archive_incomplete';
    writeWorkflowDeliveryState(statePath, state);
    return false;
  }
}

function reconcileWorkflowDeliveryFiles(state, entries, rootValue) {
  const manifestEntries = new Map(entries.map((entry) => [entry.artifact_id, entry]));
  const verified = [];
  for (const savedValue of state.files) {
    const saved = savedValue && typeof savedValue === 'object' ? savedValue : {};
    const expected = manifestEntries.get(String(saved.artifact_id || ''));
    if (!expected) {
      throw Object.assign(new Error('Local workflow delivery state no longer matches the manifest'), {
        code: 'workflow_local_file_integrity_mismatch',
      });
    }
    if (!fs.existsSync(saved.path)) continue;
    const { data, digest } = verifySavedWorkflowFile(state, saved, rootValue);
    const mismatch = data.length !== Number(saved.bytes)
      || digest !== String(saved.sha256).toLowerCase()
      || (expected.byte_size > 0 && data.length !== expected.byte_size)
      || (expected.sha256 && digest !== expected.sha256);
    if (mismatch) {
      throw Object.assign(new Error('Local workflow delivery file failed integrity verification'), {
        code: 'workflow_local_file_integrity_mismatch',
      });
    }
    verified.push(safeWorkflowDeliveryFile({
      ...saved,
      slot_id: expected.slot_id,
      index: expected.index,
      artifact_type: expected.artifact_type,
      responsibility: expected.responsibility,
      effective_model: expected.effective_model,
    }));
  }
  state.files = verified;
  if (state.package) {
    if (!fs.existsSync(state.package.path)) {
      state.package = null;
    } else {
      assertSafeWorkflowFile(
        state.package.path,
        deliveryRoot(rootValue),
        state.metadata_directory || state.output_directory
      );
      const data = fs.readFileSync(state.package.path);
      const digest = createHash('sha256').update(data).digest('hex');
      if (data.length !== Number(state.package.bytes) || digest !== String(state.package.sha256).toLowerCase()) {
        throw Object.assign(new Error('Local workflow delivery package failed integrity verification'), {
          code: 'workflow_local_file_integrity_mismatch',
        });
      }
    }
  }
}

async function runWorkflowDelivery(jobId, rootValue, once) {
  const statePath = workflowDeliveryStatePath(jobId, rootValue);
  readWorkflowDeliveryState(statePath, jobId, rootValue);
  const lock = acquireWorkflowDeliveryLock(statePath);
  try {
    const state = readWorkflowDeliveryState(statePath, jobId, rootValue);
    const startupNonce = String(process.env.YUANJING_DELIVERY_START_NONCE || '');
    if (/^[0-9a-f-]{36}$/i.test(startupNonce) && state.worker_start_nonce !== startupNonce) {
      state.worker_start_nonce = startupNonce;
      writeWorkflowDeliveryState(statePath, state);
    }
    if (WORKFLOW_TERMINAL_DELIVERY_STATUSES.has(state.status)) {
      const validArchive = validateOrDowngradeTerminalWorkflowArchive(statePath, state, rootValue);
      if (validArchive || state.last_error_code !== 'workflow_local_archive_incomplete') return state;
    }
    const waitingStatuses = new Set(['awaiting_confirmation', 'confirmed', 'queued', 'running']);
    const deliverableStatuses = new Set(['succeeded', 'partially_succeeded', 'failed', 'canceled', 'manual_action_required']);
    for (;;) {
    heartbeatWorkflowDeliveryLock(lock);
    if (Date.now() >= Date.parse(state.deadline_at)) {
      state.status = 'attention_required';
      state.last_error_code = 'workflow_delivery_deadline_reached';
      writeWorkflowDeliveryState(statePath, state);
      return state;
    }
    try {
      const jobResult = await request(`/api/v1/jobs/${encodeURIComponent(state.job_id)}`);
      heartbeatWorkflowDeliveryLock(lock);
      const job = jobResult && jobResult.job;
      if (!job || !job.status || String(job.id || '') !== state.job_id) {
        throw Object.assign(new Error('Workflow Job response is incomplete'), { code: 'invalid_workflow_job_response' });
      }
      state.job_status = String(job.status);
      state.last_checked_at = new Date().toISOString();
      state.last_error_code = null;
      if (waitingStatuses.has(state.job_status)) {
        state.status = 'waiting_for_generation';
        writeWorkflowDeliveryState(statePath, state);
        if (once) return state;
        await new Promise((resolve) => setTimeout(resolve, DELIVERY_POLL_MS));
        continue;
      }
      if (!deliverableStatuses.has(state.job_status)) {
        state.status = 'attention_required';
        state.last_error_code = 'unsupported_workflow_job_status';
        writeWorkflowDeliveryState(statePath, state);
        return state;
      }
      const manifestResult = await request(`/api/v1/jobs/${encodeURIComponent(state.job_id)}/manifest`);
      heartbeatWorkflowDeliveryLock(lock);
      const manifest = manifestResult && manifestResult.manifest;
      if (!manifest || String(manifest.job_id || '') !== state.job_id) {
        throw Object.assign(new Error('Workflow manifest does not match the queued Job'), { code: 'invalid_workflow_manifest' });
      }
      const validatedManifest = workflowManifestEntries(manifest, job);
      const entries = validatedManifest.entries;
      reconcileWorkflowDeliveryFiles(state, entries, rootValue);
      state.requested_count = validatedManifest.requestedCount;
      state.delivered_count = validatedManifest.deliveredCount;
      if (!entries.length) {
        state.status = 'attention_required';
        state.last_error_code = `workflow_job_${state.job_status}`;
        writeWorkflowDeliveryState(statePath, state);
        return state;
      }
      ensureSafeWorkflowDirectory(deliveryRoot(rootValue), state.output_directory, true);
      const completed = new Set(state.files.map((entry) => String(entry.artifact_id || '')));
      state.status = 'downloading';
      writeWorkflowDeliveryState(statePath, state);
      for (const entry of entries) {
        if (completed.has(entry.artifact_id)) continue;
        heartbeatWorkflowDeliveryLock(lock);
        const downloaded = await downloadWorkflowArtifact(
          state.job_id,
          entry,
          state.output_directory,
          state.label
        );
        heartbeatWorkflowDeliveryLock(lock);
        state.files.push(downloaded);
        completed.add(entry.artifact_id);
        writeWorkflowDeliveryState(statePath, state);
      }
      if (!state.package) {
        heartbeatWorkflowDeliveryLock(lock);
        const metadataDirectory = state.metadata_directory || state.output_directory;
        ensureSafeWorkflowDirectory(deliveryRoot(rootValue), metadataDirectory, true);
        const artifactIds = entries.map((entry) => entry.artifact_id);
        const issued = await request(`/api/v1/jobs/${encodeURIComponent(state.job_id)}/download-package`, {
          method: 'POST', body: JSON.stringify({ artifact_ids: artifactIds }),
        });
        heartbeatWorkflowDeliveryLock(lock);
        const packagePath = uniqueWorkflowOutputPath(metadataDirectory, `${state.label}_交付包`, '.zip');
        state.package = await downloadWorkflowFile(
          issued && issued.package && issued.package.download_url,
          packagePath,
          true,
        );
        heartbeatWorkflowDeliveryLock(lock);
        writeWorkflowDeliveryState(statePath, state);
      }
      const partial = state.job_status !== 'succeeded'
        || String(manifest.completion_status || '') !== 'complete'
        || state.files.length < state.requested_count;
      state.status = partial ? 'partial_delivered' : 'delivered';
      state.last_error_code = ['manual_action_required', 'failed', 'canceled'].includes(state.job_status)
        ? `workflow_job_${state.job_status}`
        : null;
      const metadataDirectory = state.metadata_directory || state.output_directory;
      ensureSafeWorkflowDirectory(deliveryRoot(rootValue), metadataDirectory, true);
      const localManifestPath = state.manifest_path || path.join(state.output_directory, 'manifest.json');
      writeJsonAtomic(localManifestPath, finalWorkflowDeliveryManifest(state, manifest));
      state.manifest_sha256 = createHash('sha256').update(fs.readFileSync(localManifestPath)).digest('hex');
      writeWorkflowDeliveryState(statePath, state);
      return state;
    } catch (err) {
      state.retry_count = Number(state.retry_count || 0) + 1;
      state.last_error_code = err && err.code || 'workflow_delivery_failed';
      const requiresAttention = [
        'api_key_missing', 'invalid_workflow_job_response', 'invalid_workflow_manifest',
        'invalid_workflow_download_url', 'workflow_download_unavailable', 'invalid_result_type',
        'invalid_result_size', 'result_too_large', 'workflow_artifact_integrity_mismatch',
        'workflow_local_file_integrity_mismatch', 'workflow_local_archive_incomplete',
        'unsafe_workflow_delivery_path',
      ].includes(state.last_error_code)
        || (err && err.surface === 'api' && [401, 403, 404].includes(Number(err.status)));
      state.status = requiresAttention ? 'attention_required' : 'download_retry_scheduled';
      writeWorkflowDeliveryState(statePath, state);
      if (once || requiresAttention) return state;
      const delay = DELIVERY_RETRY_MS[Math.min(state.retry_count - 1, DELIVERY_RETRY_MS.length - 1)];
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    }
  } finally {
    releaseWorkflowDeliveryLock(lock);
  }
}

function help() {
  output({
    ok: true,
    commands: COMMANDS,
    apiKeyEnvironmentVariable: 'YUANJING_API_KEY',
    capabilityStatusContract: {
      planning: 'planning_status',
      standalone: 'standalone_generation_status',
      workflow: 'workflow_execution_status',
      deprecated: 'execution_status',
    },
  });
}

function compatibilityMatrix() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'agent-compatibility.json'), 'utf8'));
}

async function main() {
  const area = args[0] || 'help';
  const action = args[1] || '';

  if (area === 'help' || area === '--help' || area === '-h') return help();
  if (area === 'compatibility' && action === 'matrix') return output({ ok: true, matrix: compatibilityMatrix() });
  if (area === 'compatibility' && action === 'check') {
    const clientId = required(value('--client', ''), '--client is required', 'compatibility_client_required');
    if (!clientId) return;
    const matrix = compatibilityMatrix();
    const client = matrix.clients.find((item) => item.id === clientId);
    if (!client) return fail('Unknown compatibility client ID', 'compatibility_client_unknown');
    return output({
      ok: true,
      claim_scope: matrix.claim_scope,
      client,
      local_checks: {
        ...localDeliveryReadiness(value('--root', '')),
        api_key_configured: Boolean(apiKey),
      },
      client_certification_performed: false,
      next_action: 'complete_manual_client_acceptance',
    });
  }
  if (area === 'auth' && action === 'status') {
    return output({ ok: Boolean(apiKey), configured: Boolean(apiKey), baseUrl, keyHint: apiKey ? 'configured' : '' });
  }
  if (area === 'approval' && action === 'status') {
    return output({
      ok: true,
      object: 'local_approval_policy',
      ...approvalPolicy.status(),
      server_policy: readServerApprovalPolicy(),
    });
  }
  if (area === 'approval' && action === 'server-enable') {
    if (!args.includes('--yes')) {
      return fail('Requesting a server approval policy requires the user-authored bounded instruction and --yes.',
        'approval_policy_confirmation_required', 409);
    }
    const maxPerJob = integerOption('--max-per-job', 0, 1, 10000);
    const dailyLimit = integerOption('--daily-limit', 0, 1, 50000);
    const totalCreditLimit = integerOption('--total-limit', 0, 1, 500000);
    const maxOutputsPerJob = integerOption('--max-outputs-per-job', 0, 1, 1000);
    const totalOutputLimit = integerOption('--total-output-limit', 0, 1, 10000);
    const untilEndOfDay = args.includes('--until-end-of-day');
    if (untilEndOfDay && args.includes('--days')) return fail('Use either --days or --until-end-of-day, not both.', 'approval_policy_expiry_conflict', 409);
    if (!untilEndOfDay && !args.includes('--days')) return fail('Server approval requires --days or --until-end-of-day.', 'approval_policy_expiry_required', 409);
    const days = untilEndOfDay ? undefined : integerOption('--days', 0, 1, 90);
    if ([maxPerJob, dailyLimit, totalCreditLimit, maxOutputsPerJob, totalOutputLimit].includes(null) || days === null) return;
    const capabilities = csvOption('--capabilities');
    if (!capabilities.length) return fail('Server approval requires explicit --capabilities.', 'approval_policy_capabilities_required', 409);
    const options = {
      maxPerJob,
      dailyLimit,
      totalCreditLimit,
      maxOutputsPerJob,
      totalOutputLimit,
      days,
      untilEndOfDay,
      timezone: value('--timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
      capabilities,
    };
    const previewFile = path.join(os.tmpdir(), 'yuanjing-approval-preview-' + randomUUID() + '.json');
    let preview;
    try {
      preview = createApprovalPolicyStore({
        env: process.env,
        baseUrl,
        apiKey,
        file: previewFile,
      }).enable(options);
    } finally {
      try { fs.unlinkSync(previewFile); } catch (_err) { /* ignore */ }
    }
    const created = await request('/api/v1/agent-approval-policy-intents', {
      method: 'POST',
      body: JSON.stringify({
        capabilities,
        max_credits_per_job: maxPerJob,
        daily_credit_limit: dailyLimit,
        total_credit_limit: totalCreditLimit,
        max_outputs_per_job: maxOutputsPerJob,
        total_output_limit: totalOutputLimit,
        timezone: options.timezone,
        valid_from: new Date().toISOString(),
        expires_at: preview.expires_at,
      }),
    });
    const intent = created && created.intent;
    if (!intent || !intent.id || !intent.approval_path) {
      return fail('Server did not return a browser approval intent.', 'approval_policy_intent_invalid', 503);
    }
    const browserOpened = openApprovalBrowser(intent.approval_path);
    process.stderr.write('[yuanjing] Waiting for one browser confirmation; no quote, generation, or charge has started.\n');
    const deadline = Math.min(Date.parse(intent.expires_at) || (Date.now() + 10 * 60_000), Date.now() + 10 * 60_000);
    let current = intent;
    while (Date.now() < deadline && current.status === 'pending') {
      await sleep(2000);
      const polled = await request('/api/v1/agent-approval-policy-intents/' + encodeURIComponent(intent.id));
      current = polled && polled.intent || current;
    }
    if (current.status !== 'approved' || !current.policy_id) {
      return fail('Browser approval was not completed before the intent expired.',
        'approval_policy_intent_not_approved', 409);
    }
    const local = approvalPolicy.enable(options);
    const policyFile = writeServerApprovalPolicy({
      id: current.policy_id,
      connection_id: current.connection_id || intent.connection_id,
      expires_at: local.expires_at,
    }, intent.id);
    return output({
      ok: true,
      object: 'server_approval_policy',
      policy_id: current.policy_id,
      expires_at: local.expires_at,
      browser_opened: browserOpened,
      local_policy_file: policyFile,
      quote_created: false,
      generation_started: false,
      credits_charged: 0,
    });
  }
  if (area === 'approval' && action === 'enable') {
    if (!args.includes('--yes')) return fail('Enabling automatic approval requires explicit user consent and --yes.', 'approval_policy_confirmation_required', 409);
    const maxPerJob = integerOption('--max-per-job', 0, 1, 10000);
    const dailyLimit = integerOption('--daily-limit', 0, 1, 50000);
    const totalCreditLimit = integerOption('--total-limit', 0, 1, 500000);
    const maxOutputsPerJob = integerOption('--max-outputs-per-job', 0, 1, 1000);
    const totalOutputLimit = integerOption('--total-output-limit', 0, 1, 10000);
    const untilEndOfDay = args.includes('--until-end-of-day');
    if (untilEndOfDay && args.includes('--days')) return fail('Use either --days or --until-end-of-day, not both.', 'approval_policy_expiry_conflict', 409);
    if (!untilEndOfDay && !args.includes('--days')) return fail('Automatic approval requires --days or --until-end-of-day.', 'approval_policy_expiry_required', 409);
    const days = untilEndOfDay ? undefined : integerOption('--days', 0, 1, 90);
    if ([maxPerJob, dailyLimit, totalCreditLimit, maxOutputsPerJob, totalOutputLimit].includes(null) || days === null) return;
    const capabilities = csvOption('--capabilities');
    if (!capabilities.length) return fail('Automatic approval requires an explicit --capabilities scope.', 'approval_policy_capabilities_required', 409);
    const enabled = approvalPolicy.enable({
      maxPerJob,
      dailyLimit,
      totalCreditLimit,
      maxOutputsPerJob,
      totalOutputLimit,
      days,
      untilEndOfDay,
      timezone: value('--timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
      capabilities,
    });
    return output({ ok: true, object: 'local_approval_policy', ...enabled });
  }
  if (area === 'approval' && action === 'batch-enable') {
    if (!args.includes('--yes')) return fail('Approving a batch requires explicit user consent and --yes.', 'approval_policy_confirmation_required', 409);
    const items = jsonArrayOption('--items-json', true);
    const expiresInMinutes = integerOption('--expires-in-minutes', 60, 1, 1440);
    if (!items || expiresInMinutes === null) return;
    const enabled = approvalPolicy.enableBatch({
      items,
      expiresInMinutes,
      timezone: value('--timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
    });
    return output({ ok: true, object: 'local_approval_policy', ...enabled });
  }
  if (area === 'approval' && ['disable', 'revoke'].includes(action)) {
    if (!args.includes('--yes')) return fail('Revoking automatic approval requires --yes.', 'approval_policy_confirmation_required', 409);
    return output({ ok: true, object: 'local_approval_policy', ...approvalPolicy.revoke() });
  }
  if (area === 'profile' && action === 'get') {
    return output({ ok: true, object: 'local_agent_profile', ...agentProfile.get() });
  }
  if (area === 'profile' && action === 'set') {
    if (!args.includes('--yes')) return fail('Updating the agent profile requires explicit consent and --yes.', 'agent_profile_confirmation_required', 409);
    const patch = {};
    if (args.includes('--visual-style')) patch.visual_style = value('--visual-style', '');
    if (args.includes('--audience')) patch.target_audience = value('--audience', '');
    if (args.includes('--price-positioning')) patch.price_positioning = value('--price-positioning', '');
    if (args.includes('--model-policy')) patch.model_policy = value('--model-policy', '');
    if (args.includes('--clarification')) patch.clarification = value('--clarification', 'auto');
    if (args.includes('--designer-id')) patch.default_designer_id = value('--designer-id', '');
    if (args.includes('--output-mix')) patch.preferred_output_mix = value('--output-mix', '');
    if (args.includes('--shop-label')) patch.shop_label = value('--shop-label', '');
    if (args.includes('--notes')) patch.notes = value('--notes', '');
    if (!Object.keys(patch).length) {
      return fail('Provide at least one profile field flag to set.', 'agent_profile_empty_patch', 409);
    }
    try {
      return output({ ok: true, object: 'local_agent_profile', ...agentProfile.set(patch) });
    } catch (err) {
      return fail(err.message || 'Failed to update agent profile.', err.code || 'agent_profile_invalid', 409);
    }
  }
  if (area === 'profile' && action === 'clear') {
    if (!args.includes('--yes')) return fail('Clearing the agent profile requires --yes.', 'agent_profile_confirmation_required', 409);
    try {
      return output({ ok: true, object: 'local_agent_profile', ...agentProfile.clear() });
    } catch (err) {
      return fail(err.message || 'Failed to clear agent profile.', err.code || 'agent_profile_invalid', 409);
    }
  }
  if (area === 'schedule' && action === 'list') {
    return output({ ok: true, object: 'local_agent_schedules', ...agentSchedule.list() });
  }
  if (area === 'schedule' && action === 'due') {
    return output({ ok: true, object: 'local_agent_schedules', ...agentSchedule.due() });
  }
  if (area === 'schedule' && action === 'add') {
    if (!args.includes('--yes')) return fail('Adding a schedule requires explicit consent and --yes.', 'agent_schedule_confirmation_required', 409);
    const maxCredits = integerOption('--max-credits', 0, 1, 10000);
    if (maxCredits === null) return;
    try {
      return output({
        ok: true,
        object: 'local_agent_schedules',
        ...agentSchedule.add({
          at: value('--at', ''),
          cron: value('--cron', ''),
          capability: value('--capability', ''),
          instruction: value('--instruction', ''),
          maxCredits,
          label: value('--label', ''),
        }),
      });
    } catch (err) {
      return fail(err.message || 'Failed to add schedule.', err.code || 'agent_schedule_invalid', 409);
    }
  }
  if (area === 'schedule' && action === 'remove') {
    if (!args.includes('--yes')) return fail('Removing a schedule requires --yes.', 'agent_schedule_confirmation_required', 409);
    const scheduleId = required(positional(2), 'A schedule ID is required', 'schedule_id_required');
    if (!scheduleId) return;
    try {
      return output({ ok: true, object: 'local_agent_schedules', ...agentSchedule.remove(scheduleId) });
    } catch (err) {
      return fail(err.message || 'Failed to remove schedule.', err.code || 'agent_schedule_invalid', 409);
    }
  }
  if (area === 'schedule' && action === 'mark-fired') {
    if (!args.includes('--yes')) return fail('Marking a schedule fired requires --yes.', 'agent_schedule_confirmation_required', 409);
    const scheduleId = required(positional(2), 'A schedule ID is required', 'schedule_id_required');
    if (!scheduleId) return;
    try {
      return output({ ok: true, object: 'local_agent_schedules', ...agentSchedule.markFired(scheduleId) });
    } catch (err) {
      return fail(err.message || 'Failed to mark schedule fired.', err.code || 'agent_schedule_invalid', 409);
    }
  }
  if (area === 'schedule' && action === 'clear') {
    if (!args.includes('--yes')) return fail('Clearing schedules requires --yes.', 'agent_schedule_confirmation_required', 409);
    try {
      return output({ ok: true, object: 'local_agent_schedules', ...agentSchedule.clear() });
    } catch (err) {
      return fail(err.message || 'Failed to clear schedules.', err.code || 'agent_schedule_invalid', 409);
    }
  }
  if (area === 'delivery' && ['enqueue', 'status', 'run'].includes(action)) {
    const taskId = required(positional(2), 'A task ID is required', 'task_id_required');
    if (!taskId) return;
    const rootValue = value('--root', '');
    if (action === 'enqueue') {
      const queued = createDeliveryState(taskId, rootValue, value('--label', ''));
      const background = !args.includes('--no-background');
      const startBackground = background && queued.created;
      if (startBackground) startDeliveryWorker(taskId, rootValue);
      return output(publicDeliveryState(queued.state, startBackground));
    }
    if (action === 'status') {
      const state = readDeliveryState(deliveryStatePath(taskId, rootValue), taskId, rootValue);
      return output(publicDeliveryState(state, false));
    }
    const state = await runDelivery(taskId, rootValue, args.includes('--once'));
    return output(publicDeliveryState(state, false));
  }
  if (area === 'capabilities' && action === 'list') return output(await request('/api/v1/capabilities'));
  if (area === 'capabilities' && action === 'get') {
    const id = required(positional(2), 'A capability ID is required', 'capability_id_required');
    if (!id) return;
    return output(await request(`/api/v1/capabilities/${encodeURIComponent(id)}`));
  }
  if (area === 'capabilities' && action === 'map') {
    const query = {};
    const category = value('--category', '');
    const websiteFeatureId = value('--website-feature-id', '');
    const q = value('--q', '');
    if (category) query.category = category;
    if (websiteFeatureId) query.website_feature_id = websiteFeatureId;
    if (q) query.q = q;
    const qs = Object.keys(query).length
      ? `?${new URLSearchParams(query).toString()}`
      : '';
    return output(await request(`/api/v1/agent/capability-map${qs}`));
  }
  if (area === 'capabilities' && action === 'form') {
    const id = required(positional(2), 'A capability ID is required', 'capability_id_required');
    if (!id) return;
    return output(await request(`/api/v1/agent/forms/${encodeURIComponent(id)}`));
  }
  if (area === 'capabilities' && action === 'playbook') {
    return output(await request('/api/v1/agent/playbook'));
  }
  if (area === 'site-feature' && action === 'quote') {
    const featureId = required(positional(2), 'A website feature id is required', 'site_feature_id_required');
    if (!featureId) return;
    const body = jsonObjectOption('--body-json', true);
    if (!body) return;
    return output(await request(`/api/v1/agent/site-features/${encodeURIComponent(featureId)}/quote`, {
      method: 'POST',
      body: JSON.stringify(body),
    }));
  }
  if (area === 'site-feature' && action === 'submit') {
    if (!args.includes('--yes')) {
      return fail(
        'site-feature submit charges credits. Re-run with --yes and --expected-credits after user approval of the quote.',
        'site_feature_confirmation_required',
        409,
      );
    }
    const featureId = required(positional(2), 'A website feature id is required', 'site_feature_id_required');
    if (!featureId) return;
    const expectedCredits = integerOption('--expected-credits', 0, 1, 1000000000);
    if (expectedCredits === null) return;
    const body = jsonObjectOption('--body-json', true);
    if (!body) return;
    const payload = Object.assign({}, body, {
      confirmed: true,
      expected_credits: expectedCredits,
    });
    return output(await request(`/api/v1/agent/site-features/${encodeURIComponent(featureId)}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }));
  }
  if (area === 'video' && action === 'options') {
    return output(await request('/api/v1/agent/videos/options'));
  }
  if (area === 'video' && action === 'recommend') {
    const instruction = required(value('--instruction', ''), '--instruction is required', 'instruction_required');
    if (!instruction) return;
    const options = await request('/api/v1/agent/videos/options');
    return output(recommendVideoModel({
      mode: 'direct',
      options,
      instruction,
      duration: value('--duration', ''),
      quality: value('--quality', ''),
      aspectRatio: value('--ratio', ''),
      assetCount: value('--asset-count', ''),
      referenceMode: value('--reference-mode', ''),
      preference: value('--preference', 'balanced'),
    }));
  }
  if (area === 'video' && action === 'quote') {
    const body = jsonObjectOption('--body-json', true);
    if (!body) return;
    return output(await request('/api/v1/agent/videos/quote', {
      method: 'POST',
      body: JSON.stringify(body),
    }));
  }
  if (area === 'video' && action === 'submit') {
    if (!args.includes('--yes')) {
      return fail('video submit can charge credits. Show the quote and obtain user approval first.', 'video_confirmation_required', 409);
    }
    const expectedCredits = integerOption('--expected-credits', 0, 0, 1000000000);
    if (expectedCredits === null) return;
    const quoteFingerprint = required(value('--quote-fingerprint', ''), '--quote-fingerprint is required', 'quote_fingerprint_required');
    if (!quoteFingerprint) return;
    const body = jsonObjectOption('--body-json', true);
    if (!body) return;
    return output(await request('/api/v1/agent/videos/submit', {
      method: 'POST',
      body: JSON.stringify(Object.assign({}, body, {
        confirmed: true,
        expected_credits: expectedCredits,
        quote_fingerprint: quoteFingerprint,
      })),
    }));
  }
  if (area === 'video' && action === 'task') {
    const jobId = required(positional(2), 'A video job id is required', 'video_job_id_required');
    if (!jobId) return;
    return output(await request(`/api/v1/agent/videos/tasks/${encodeURIComponent(jobId)}`));
  }
  if (area === 'one-click-video' && action === 'options') {
    return output(await request('/api/v1/agent/one-click-video/options'));
  }
  if (area === 'one-click-video' && action === 'recommend') {
    const instruction = required(value('--instruction', ''), '--instruction is required', 'instruction_required');
    if (!instruction) return;
    const options = await request('/api/v1/agent/one-click-video/options');
    return output(recommendVideoModel({
      mode: 'one-click',
      options,
      instruction,
      duration: value('--duration', ''),
      quality: value('--quality', ''),
      aspectRatio: value('--ratio', ''),
      assetCount: value('--asset-count', ''),
      referenceMode: value('--reference-mode', ''),
      preference: value('--preference', 'balanced'),
    }));
  }
  if (area === 'one-click-video' && ['storyboard-quote', 'render-quote'].includes(action)) {
    const body = jsonObjectOption('--body-json', true);
    if (!body) return;
    const phase = action === 'storyboard-quote' ? 'storyboard' : 'render';
    return output(await request(`/api/v1/agent/one-click-video/${phase}/quote`, {
      method: 'POST',
      body: JSON.stringify(body),
    }));
  }
  if (area === 'one-click-video' && ['storyboard-submit', 'render-submit'].includes(action)) {
    if (!args.includes('--yes')) {
      return fail('one-click-video submit can charge credits. Show the exact phase quote and obtain user approval first.', 'video_confirmation_required', 409);
    }
    const expectedCredits = integerOption('--expected-credits', 0, 0, 1000000000);
    if (expectedCredits === null) return;
    const quoteFingerprint = required(value('--quote-fingerprint', ''), '--quote-fingerprint is required', 'quote_fingerprint_required');
    if (!quoteFingerprint) return;
    const body = jsonObjectOption('--body-json', true);
    if (!body) return;
    const phase = action === 'storyboard-submit' ? 'storyboard' : 'render';
    return output(await request(`/api/v1/agent/one-click-video/${phase}/submit`, {
      method: 'POST',
      body: JSON.stringify(Object.assign({}, body, {
        confirmed: true,
        expected_credits: expectedCredits,
        quote_fingerprint: quoteFingerprint,
      })),
    }));
  }
  if (area === 'one-click-video' && action === 'task') {
    const jobId = required(positional(2), 'A one-click video job id is required', 'video_job_id_required');
    if (!jobId) return;
    return output(await request(`/api/v1/agent/one-click-video/tasks/${encodeURIComponent(jobId)}`));
  }
  if (area === 'advisor' && action === 'intake') {
    if (args.includes('--yes') || args.includes('--expected-credits') || value('--quote-id', '') || value('--job-id', '')) {
      return fail(
        'advisor intake is planning-only and never quotes, submits, or charges. Remove paid flags.',
        'advisor_intake_paid_flags_forbidden',
        409,
      );
    }
    const instruction = required(
      value('--instruction', '') || value('--user-text', ''),
      '--instruction is required',
      'instruction_required',
    );
    if (!instruction) return;
    const payload = { user_text: instruction };
    const assetIds = csvOption('--asset-ids');
    if (assetIds.length) payload.asset_ids = assetIds;
    const observations = jsonObjectOption('--observations-json', false);
    if (observations) {
      if (Array.isArray(observations.agent_visual_observations)) {
        payload.agent_visual_observations = observations.agent_visual_observations;
      } else if (Array.isArray(observations.observations)) {
        payload.agent_visual_observations = observations.observations;
      } else {
        return fail(
          '--observations-json must be an object with agent_visual_observations or observations array',
          'observations_json_invalid',
        );
      }
    }
    const clientRequestId = value('--client-request-id', '');
    if (clientRequestId) payload.client_request_id = clientRequestId;
    return output(await request('/api/v1/jobs/intake', { method: 'POST', body: JSON.stringify(payload) }));
  }
  if (area === 'shop-panel' && action === 'prompt-reverse') {
    if (!args.includes('--yes')) {
      return fail(
        'Shop Panel prompt-reverse charges credits. Re-run with --yes and --expected-credits after user approval.',
        'shop_panel_confirmation_required',
        409,
      );
    }
    const expectedCredits = integerOption('--expected-credits', 0, 1, 1000000000);
    if (expectedCredits === null) return;
    const payload = {
      confirmed: true,
      expected_credits: expectedCredits,
      client_request_id: value('--client-request-id', 'shop_prompt_' + randomUUID()),
    };
    const decomposeGoal = value('--decompose-goal', '');
    if (decomposeGoal) payload.decompose_goal = decomposeGoal;
    const marketCountry = value('--market-country', '');
    if (marketCountry) payload.market_country = marketCountry;
    const imageUrls = csvOption('--image-urls');
    const base64Json = value('--images-base64-json', '');
    const filePath = value('--file', '');
    if (imageUrls.length) {
      payload.imageUrls = imageUrls;
    } else if (base64Json) {
      let parsed;
      try {
        parsed = JSON.parse(base64Json);
      } catch (_err) {
        return fail('--images-base64-json must be valid JSON', 'images_base64_json_invalid', 400);
      }
      payload.imagesBase64 = Array.isArray(parsed) ? parsed : [parsed];
    } else if (filePath) {
      const file = localImageForUpload(filePath);
      if (!file) return;
      payload.imagesBase64 = [{ data: file.data.toString('base64'), contentType: file.contentType }];
    } else {
      return fail(
        'Provide --image-urls, --file, or --images-base64-json for prompt-reverse',
        'shop_panel_images_required',
        400,
      );
    }
    return output(await request('/api/v1/shop-panel/prompt-reverse', {
      method: 'POST',
      body: JSON.stringify(payload),
    }));
  }
  if (area === 'shop-panel' && action === 'business-playbook') {
    if (!args.includes('--yes')) {
      return fail(
        'Shop Panel business-playbook charges credits. Re-run with --yes and --expected-credits after user approval.',
        'shop_panel_confirmation_required',
        409,
      );
    }
    const expectedCredits = integerOption('--expected-credits', 0, 1, 1000000000);
    if (expectedCredits === null) return;
    const title = required(value('--title', ''), '--title is required', 'shop_panel_title_required');
    if (!title) return;
    const payload = {
      confirmed: true,
      expected_credits: expectedCredits,
      title,
      client_request_id: value('--client-request-id', 'shop_playbook_' + randomUUID()),
    };
    const imageUrls = csvOption('--image-urls');
    if (imageUrls.length) payload.imageUrls = imageUrls;
    const category = value('--category', '');
    if (category) payload.category = category;
    const attributesText = value('--attributes-text', '');
    if (attributesText) payload.attributes_text = attributesText;
    const audienceHint = value('--audience-hint', '');
    if (audienceHint) payload.audience_hint = audienceHint;
    return output(await request('/api/v1/shop-panel/business-playbook', {
      method: 'POST',
      body: JSON.stringify(payload),
    }));
  }
  if (area === 'designer' && action === 'list') return output(await request('/api/v1/designers'));
  if (area === 'designer' && action === 'default') return output(await request('/api/v1/designers/default'));
  if (area === 'designer' && action === 'get') {
    const id = required(positional(2), 'A designer ID is required', 'designer_id_required');
    if (!id) return;
    return output(await request(`/api/v1/designers/${encodeURIComponent(id)}`));
  }
  if (area === 'custom-skill' && action === 'list') {
    return output(await request('/api/v1/custom-skills'));
  }
  if (area === 'custom-skill' && action === 'get') {
    const id = required(positional(2), 'A custom skill ID is required', 'custom_skill_id_required');
    if (!id) return;
    return output(await request(`/api/v1/custom-skills/${encodeURIComponent(id)}`));
  }
  if (area === 'asset' && action === 'register') {
    const uploadKey = required(value('--upload-key', ''), '--upload-key is required', 'upload_key_required');
    if (!uploadKey) return;
    if (uploadKey.includes('..') || uploadKey.includes('\\') || !/^uploads\/users\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+$/.test(uploadKey)) {
      return fail('--upload-key must be an existing safe uploads/users/... key, not a URL or local path', 'invalid_upload_key');
    }
    const payload = { upload_key: uploadKey };
    const role = value('--role', '');
    if (role) payload.role = role;
    return output(await request('/api/v1/assets', { method: 'POST', body: JSON.stringify(payload) }));
  }
  if (area === 'asset' && action === 'upload') {
    const file = localImageForUpload(value('--file', ''));
    if (!file) return;
    const role = value('--role', 'product');
    const clientRequestId = value('--client-request-id', 'asset_upload_' + randomUUID());
    if (!args.includes('--local-dev')) {
      return output(await protectedTemporaryUpload(file, role, clientRequestId));
    }
    if (!isLoopbackUrl(baseUrl)) {
      return fail('--local-dev multipart upload is restricted to a loopback API base URL', 'local_upload_requires_loopback');
    }
    const form = new FormData();
    form.append('image', new Blob([file.data], { type: file.contentType }), file.name);
    if (role) form.append('role', role);
    form.append('client_request_id', clientRequestId);
    return output(await request('/api/v1/assets/upload', { method: 'POST', body: form }));
  }
  if (area === 'asset' && action === 'list') {
    const limit = integerOption('--limit', 30, 1, 100);
    if (limit === null) return;
    return output(await request(`/api/v1/assets?limit=${encodeURIComponent(limit)}`));
  }
  if (area === 'asset' && ['get', 'delete'].includes(action)) {
    const id = required(positional(2), 'An asset ID is required', 'asset_id_required');
    if (!id) return;
    if (action === 'get') return output(await request(`/api/v1/assets/${encodeURIComponent(id)}`));
    if (!args.includes('--yes')) return fail('Asset deletion is a soft delete. Re-run with --yes after user confirmation.', 'asset_delete_confirmation_required', 409);
    return output(await request(`/api/v1/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }));
  }
  if (area === 'job' && action === 'plan') {
    const instruction = required(value('--instruction', ''), '--instruction is required', 'instruction_required');
    if (!instruction) return;
    const payload = { instruction };
    const assetIds = csvOption('--asset-ids');
    if (assetIds.length) payload.asset_ids = assetIds;
    const capabilityId = value('--capability-id', '');
    const designerId = value('--designer-id', '');
    if (capabilityId) payload.capability_id = capabilityId;
    if (designerId) payload.designer_id = designerId;
    const parsedInputs = jsonObjectOption('--inputs-json', false) || {};
    const inputs = { ...parsedInputs, ...planInputFlags() };
    if (Object.keys(inputs).length) payload.inputs = inputs;
    const modelMode = value('--model-mode', '');
    const preference = value('--preference', '');
    if (modelMode || preference) {
      payload.preferences = {};
      if (modelMode) payload.preferences.model_mode = modelMode;
      if (preference) payload.preferences.preference = preference;
    }
    return output(await request('/api/v1/jobs/plan', { method: 'POST', body: JSON.stringify(payload) }));
  }
  if (area === 'plan' && action === 'get') {
    const id = required(positional(2), 'A plan ID is required', 'plan_id_required');
    if (!id) return;
    return output(await request(`/api/v1/plans/${encodeURIComponent(id)}`));
  }
  if (area === 'plan' && action === 'update') {
    const id = required(positional(2), 'A plan ID is required', 'plan_id_required');
    if (!id) return;
    const expectedVersion = integerOption('--expected-version', 0, 1, 2147483647);
    if (expectedVersion === null) return;
    const parsedInputs = jsonObjectOption('--inputs-json', true);
    if (!parsedInputs) return;
    const inputs = { ...parsedInputs, ...planInputFlags() };
    if (!Object.keys(inputs).length) return fail('--inputs-json must contain at least one field', 'inputs_json_required');
    return output(await request(`/api/v1/plans/${encodeURIComponent(id)}/inputs`, {
      method: 'PATCH',
      body: JSON.stringify({ expected_version: expectedVersion, inputs }),
    }));
  }
  if (area === 'job' && action === 'create') {
    const planId = required(value('--plan-id', ''), '--plan-id is required', 'plan_id_required');
    if (!planId) return;
    const payload = {
      plan_id: planId,
      client_request_id: value('--client-request-id', `agent_job_${randomUUID()}`),
    };
    return output(await request('/api/v1/jobs', { method: 'POST', body: JSON.stringify(payload) }));
  }
  if (area === 'job' && action === 'list') {
    const limit = integerOption('--limit', 50, 1, 100);
    if (limit === null) return;
    return output(await request(`/api/v1/jobs?limit=${encodeURIComponent(limit)}`));
  }
  if (area === 'job' && action === 'status-batch') {
    const jobIds = csvOption('--job-ids');
    if (!jobIds.length) return fail('--job-ids is required', 'workflow_job_ids_required');
    if (jobIds.length > 100) return fail('--job-ids accepts at most 100 workflow Job IDs', 'invalid_argument');
    return output(await request('/api/v1/jobs/status-batch', {
      method: 'POST',
      body: JSON.stringify({ job_ids: jobIds }),
    }));
  }
  if (area === 'job' && action === 'delivery-batch-run') {
    const state = await runWorkflowDeliveryBatch(value('--root', ''), args.includes('--once'));
    return output(state);
  }
  if (area === 'job' && ['delivery-enqueue', 'delivery-status', 'delivery-run'].includes(action)) {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    if (!id) return;
    const rootValue = value('--root', '');
    if (action === 'delivery-enqueue') {
      const queued = createWorkflowDeliveryState(id, rootValue, value('--label', ''));
      const background = !args.includes('--no-background');
      const shouldStart = background && queued.created;
      const backgroundStarted = shouldStart ? startWorkflowDeliveryWorker(id, rootValue) : false;
      const response = publicWorkflowDeliveryState(queued.state, backgroundStarted);
      if (shouldStart && !backgroundStarted) response.recovery_command = `job delivery-run ${id}`;
      return output(response);
    }
    if (action === 'delivery-status') {
      const state = readWorkflowDeliveryState(workflowDeliveryStatePath(id, rootValue), id, rootValue);
      if (WORKFLOW_TERMINAL_DELIVERY_STATUSES.has(state.status)) {
        validateOrDowngradeTerminalWorkflowArchive(workflowDeliveryStatePath(id, rootValue), state, rootValue);
      }
      return output(publicWorkflowDeliveryState(state, false));
    }
    const state = await runWorkflowDelivery(id, rootValue, args.includes('--once'));
    return output(publicWorkflowDeliveryState(state, false));
  }
  if (area === 'job' && ['get', 'outputs'].includes(action)) {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    if (!id) return;
    if (action === 'get') return output(await request(`/api/v1/jobs/${encodeURIComponent(id)}`));
    return output(await request(`/api/v1/jobs/${encodeURIComponent(id)}/outputs`));
  }
  if (area === 'job' && action === 'confirm') return fail('job confirm is retired. Use an active quote and the atomic job submit command after explicit approval.', 'workflow_confirm_replaced_by_submit', 410);
  if (area === 'job' && action === 'submit') {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    if (!id) return;
    const explicitApproval = args.includes('--yes');
    const storedApproval = args.includes('--use-approval-policy');
    if (explicitApproval && storedApproval) return fail('Use either --yes or --use-approval-policy, not both.', 'conflicting_approval_mode', 409);
    if (!explicitApproval && !storedApproval) return fail('Workflow submission reserves credits and may start execution. Re-run with --yes after approving the active quote, or use an active bounded approval policy.', 'workflow_submit_confirmation_required', 409);
    const quoteId = required(value('--quote-id', ''), '--quote-id is required', 'workflow_quote_id_required');
    if (!quoteId) return;
    const quoteVersion = integerOption('--quote-version', 0, 1, 2147483647);
    const jobVersion = integerOption('--job-version', 0, 1, 2147483647);
    const expectedCredits = integerOption('--expected-credits', -1, 0, 1000000000);
    if (quoteVersion === null || jobVersion === null || expectedCredits === null) return;
    const serverPolicy = storedApproval ? readServerApprovalPolicy() : null;
    const submitOperation = () => request(`/api/v1/jobs/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        confirmed: serverPolicy ? false : true,
        ...(serverPolicy ? { approval_policy_id: serverPolicy.policy_id } : {}),
        quote_id: quoteId,
        quote_version: quoteVersion,
        job_version: jobVersion,
        expected_credits: expectedCredits,
      }),
    });
    let submitted;
    let automaticApproval = null;
    if (storedApproval) {
      const [current, quoted] = await Promise.all([
        request(`/api/v1/jobs/${encodeURIComponent(id)}`),
        request(`/api/v1/quotes/${encodeURIComponent(quoteId)}`),
      ]);
      const capability = String(current && current.job && current.job.capability_id || '');
      const quote = quoted && quoted.quote;
      const outputs = Number(quote && quote.output_count);
      if (!Number.isSafeInteger(outputs) || outputs < 1) {
        return fail('The active quote does not prove its output count. Exact confirmation is required.', 'approval_policy_quote_output_count_required', 409);
      }
      const approved = await approvalPolicy.execute({
        credits: expectedCredits,
        outputs,
        submissionId: `workflow:${id}:${quoteId}`,
        capability,
        quoteId,
      }, submitOperation);
      submitted = approved.result;
      automaticApproval = approved.approval;
    } else submitted = await submitOperation();
    if (automaticApproval) submitted = { ...submitted, automatic_approval: automaticApproval };
    if (!args.includes('--background-delivery')) return output(submitted);
    try {
      const rootValue = value('--root', '');
      const queued = createWorkflowDeliveryState(id, rootValue, value('--label', ''));
      const shouldStart = !args.includes('--no-background') && queued.created;
      const backgroundStarted = shouldStart ? startWorkflowDeliveryWorker(id, rootValue) : false;
      const delivery = publicWorkflowDeliveryState(queued.state, backgroundStarted);
      if (shouldStart && !backgroundStarted) delivery.recovery_command = `job delivery-run ${id}`;
      return output({ ...submitted, delivery });
    } catch (err) {
      // Submission may already have reserved credits and started the Job. Return
      // the accepted response plus a safe recovery command; never turn a local
      // queue failure into a signal that the caller should submit again.
      return output({
        ...submitted,
        delivery: {
          ok: false,
          object: 'local_workflow_delivery',
          job_id: id,
          status: 'attention_required',
          last_error_code: err && err.code || 'workflow_delivery_queue_failed',
          background_started: false,
          recovery_command: `job delivery-enqueue ${id}`,
        },
      });
    }
  }
  if (area === 'job' && ['result', 'manifest'].includes(action)) {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    if (!id) return;
    return output(await request(`/api/v1/jobs/${encodeURIComponent(id)}/${action}`));
  }
  if (area === 'job' && action === 'artifact') {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    const artifactId = required(positional(3), 'A workflow artifact ID is required', 'workflow_artifact_id_required');
    if (!id || !artifactId) return;
    return output(await request(`/api/v1/jobs/${encodeURIComponent(id)}/artifacts/${encodeURIComponent(artifactId)}`));
  }
  if (area === 'job' && action === 'artifact-download') {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    const artifactId = required(value('--artifact-id', ''), '--artifact-id is required', 'workflow_artifact_id_required');
    const outputPath = required(value('--output', ''), '--output is required', 'result_output_required');
    if (!id || !artifactId || !outputPath) return;
    const issued = await request(`/api/v1/jobs/${encodeURIComponent(id)}/artifacts/${encodeURIComponent(artifactId)}/download`, { method: 'POST', body: '{}' });
    return output(await downloadWorkflowFile(issued && issued.download && issued.download.download_url, outputPath, false));
  }
  if (area === 'job' && action === 'package-download') {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    const outputPath = required(value('--output', ''), '--output is required', 'result_output_required');
    if (!id || !outputPath) return;
    const artifactIds = csvOption('--artifact-ids');
    const payload = artifactIds.length ? { artifact_ids: artifactIds } : {};
    const issued = await request(`/api/v1/jobs/${encodeURIComponent(id)}/download-package`, { method: 'POST', body: JSON.stringify(payload) });
    return output(await downloadWorkflowFile(issued && issued.package && issued.package.download_url, outputPath, true));
  }
  if (area === 'quote' && action === 'create') {
    const jobId = required(value('--job-id', ''), '--job-id is required', 'workflow_job_id_required');
    if (!jobId) return;
    return output(await request(`/api/v1/jobs/${encodeURIComponent(jobId)}/quotes`, {
      method: 'POST',
      body: JSON.stringify({ client_request_id: value('--client-request-id', 'quote_' + randomUUID()) }),
    }));
  }
  if (area === 'quote' && action === 'get') {
    const quoteId = required(positional(2), 'A workflow quote ID is required', 'workflow_quote_id_required');
    if (!quoteId) return;
    return output(await request(`/api/v1/quotes/${encodeURIComponent(quoteId)}`));
  }
  if (area === 'job' && action === 'recovery-plan') {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    if (!id) return;
    return output(await request(`/api/v1/jobs/${encodeURIComponent(id)}/recovery-plan`, {
      method: 'POST',
      body: JSON.stringify({ client_request_id: value('--client-request-id', stableRequestId('recovery', id)) }),
    }));
  }
  if (area === 'job' && action === 'manual-handoff') {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    if (!id) return;
    if (!args.includes('--yes')) return fail('Manual handoff changes job and slot status. Re-run with --yes after explicit user confirmation.', 'manual_handoff_confirmation_required', 409);
    return output(await request(`/api/v1/jobs/${encodeURIComponent(id)}/manual-handoff`, {
      method: 'POST',
      body: JSON.stringify({
        client_request_id: value('--client-request-id', stableRequestId('handoff', id)),
        reason: value('--reason', 'operator_review'),
      }),
    }));
  }
  if (area === 'job' && action === 'slot-retry') {
    const id = required(positional(2), 'A workflow job ID is required', 'workflow_job_id_required');
    if (!id) return;
    if (!args.includes('--yes')) {
      return fail('Slot retry re-dispatches failed outputs under the open reservation. Re-run intentionally with --yes when the original approval or bounded recovery policy covers it.', 'workflow_slot_retry_confirmation_required', 409);
    }
    if (!args.includes('--expected-credits')) {
      return fail('--expected-credits 0 is required for slot retry', 'workflow_slot_retry_expected_credits_invalid', 409);
    }
    const expectedCredits = integerOption('--expected-credits', 0, 0, 0);
    if (expectedCredits === null) return;
    const payload = {
      client_request_id: value('--client-request-id', stableRequestId('slot_retry', id)),
      confirmed: true,
      expected_credits: 0,
    };
    const slotIds = csvOption('--slot-ids');
    if (slotIds.length) payload.slot_ids = slotIds;
    return output(await request(`/api/v1/jobs/${encodeURIComponent(id)}/slot-retry`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }));
  }
  if (area === 'models' && action === 'list') return output(await request('/api/v1/models'));
  if (area === 'balance') return output(await request('/api/v1/balance'));
  if (area === 'usage') return output(await request('/api/v1/usage'));
  if (area === 'generate' && action === 'image') {
    const generation = generationRequest();
    if (!generation) return;
    const blockingWait = args.includes('--wait') || args.includes('--download-dir');
    const disableBackground = args.includes('--no-background-delivery');
    if (args.includes('--background-delivery') && blockingWait) {
      return fail('--background-delivery cannot be combined with --wait or --download-dir', 'conflicting_delivery_mode');
    }
    if (disableBackground && args.includes('--background-delivery')) {
      return fail('Use either --background-delivery or --no-background-delivery, not both.', 'conflicting_delivery_mode');
    }
    // Default: queue non-blocking local delivery so multiple accepted tasks can run concurrently.
    const backgroundDelivery = !blockingWait && !disableBackground;
    const explicitApproval = args.includes('--yes');
    const storedApproval = args.includes('--use-approval-policy');
    if (explicitApproval && storedApproval) return fail('Use either --yes or --use-approval-policy, not both.', 'conflicting_approval_mode', 409);
    let confirmedCredits = null;
    if (explicitApproval || storedApproval) {
      if (!args.includes('--expected-credits')) {
        return fail('Generation approval requires --expected-credits from the latest preview.', 'generation_confirmation_required', 409);
      }
      confirmedCredits = integerOption('--expected-credits', 0, 1, 1000000000);
      if (confirmedCredits === null) return;
    }
    const pricing = await currentGenerationPrice(generation);
    if (!explicitApproval && !storedApproval) return output(generationPreview(generation, pricing));
    if (confirmedCredits !== pricing.expectedCredits) {
      return fail(`Generation price changed from ${confirmedCredits} to ${pricing.expectedCredits} credits. Run preview again; the same task may continue without another question when the new exact price is within the approved 30% budget tolerance.`, 'generation_price_changed', 409);
    }
    const serverPolicy = storedApproval ? readServerApprovalPolicy() : null;
    const payload = {
      ...generation.payload,
      confirmed: serverPolicy ? false : true,
      ...(serverPolicy ? { approval_policy_id: serverPolicy.policy_id } : {}),
      expected_credits: pricing.expectedCredits,
    };
    const submitOperation = () => request('/api/v1/images/generations', { method: 'POST', body: JSON.stringify(payload) });
    let submitted;
    if (storedApproval) {
      if (!args.includes('--client-request-id')) return fail('Automatic approval requires an explicit stable --client-request-id.', 'approval_policy_submission_id_required', 409);
      const approved = await approvalPolicy.execute({
        credits: pricing.expectedCredits,
        outputs: generation.payload.n,
        submissionId: `generation:${generation.payload.client_request_id}`,
        capability: 'image.free-generation',
        requestBinding: generationApprovalBinding(generation, pricing),
      }, submitOperation);
      submitted = { ...approved.result, automatic_approval: approved.approval };
    } else submitted = await submitOperation();
    const submittedTaskId = required(submitted && submitted.task_id, 'Generation response did not include a task ID', 'task_id_missing');
    if (!submittedTaskId) return;
    if (backgroundDelivery) {
      const queued = createDeliveryState(submittedTaskId, value('--root', ''), value('--label', generation.payload.prompt));
      const startBackground = !args.includes('--no-background') && queued.created;
      if (startBackground) startDeliveryWorker(submittedTaskId, value('--root', ''));
      return output({ ...submitted, delivery: publicDeliveryState(queued.state, startBackground) });
    }
    const shouldWait = blockingWait;
    if (!shouldWait) return output(submitted);
    const completed = await waitTask(submittedTaskId);
    if (!args.includes('--download-dir')) return output({ ...completed, submission: submitted });
    const downloaded = await downloadTaskImages(completed, value('--download-dir', ''));
    return output({ ...completed, submission: submitted, downloaded: publicDownloadEntries(downloaded) });
  }
  if (area === 'task' && ['get', 'wait', 'retry'].includes(action)) {
    const id = required(positional(2), 'A task ID is required', 'task_id_required');
    if (!id) return;
    if (action === 'get') return output(await request(`/api/v1/tasks/${encodeURIComponent(id)}`));
    if (action === 'wait') {
      const result = await waitTask(id);
      if (result) return output(result);
      return;
    }
    if (!args.includes('--yes') || !args.includes('--expected-credits')) {
      return fail('Retry may charge again. Re-run with --yes and the current exact --expected-credits only after terminal settlement; one failed-output recovery may reuse the original approval within the 30% net-budget tolerance.', 'retry_confirmation_required', 409);
    }
    const expectedCredits = integerOption('--expected-credits', 0, 1, 1000000000);
    if (expectedCredits === null) return;
    return output(await request(`/api/v1/tasks/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: JSON.stringify({
        confirmed: true,
        expected_credits: expectedCredits,
        client_request_id: value('--client-request-id', `retry_${randomUUID()}`),
      }),
    }));
  }
  if (area === 'task' && action === 'list') {
    const limit = integerOption('--limit', 30, 1, 100);
    if (limit === null) return;
    return output(await request(`/api/v1/tasks?limit=${encodeURIComponent(limit)}`));
  }
  if (area === 'result' && action === 'download') {
    const url = String(args[2] || '');
    if (!/^https:\/\//i.test(url)) return fail('A HTTPS result URL is required', 'result_url_required');
    const target = path.resolve(value('--output', './yuanjing-result.png'));
    const response = await fetch(url);
    if (!response.ok) throw Object.assign(new Error('Download failed'), { status: response.status });
    const type = String(response.headers.get('content-type') || '');
    if (!/^image\//i.test(type)) throw Object.assign(new Error('Result is not an image'), { code: 'invalid_result_type' });
    const length = Number(response.headers.get('content-length') || 0);
    if (length > 25 * 1024 * 1024) throw Object.assign(new Error('Result exceeds 25 MB'), { code: 'result_too_large' });
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > 25 * 1024 * 1024) throw Object.assign(new Error('Result exceeds 25 MB'), { code: 'result_too_large' });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    return output({ ok: true, path: target, bytes: data.length, contentType: type });
  }
  fail('Unknown command. Run `yuanjing-cli.js help` for available commands.', 'unknown_command');
}

main().catch((err) => fail(err.message, err.code, err.status));
