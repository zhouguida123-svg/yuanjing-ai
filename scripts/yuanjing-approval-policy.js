'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = 2;
const LEGACY_VERSION = 1;
const MAX_PER_JOB = 10000;
const MAX_DAILY = 50000;
const MAX_TOTAL = 500000;
const MAX_OUTPUTS_PER_JOB = 1000;
const MAX_TOTAL_OUTPUTS = 10000;
const MAX_DAYS = 90;
const MAX_BATCH_ITEMS = 256;
const LOCK_STALE_MS = 10 * 60 * 1000;

function safeError(code, message) {
  return Object.assign(new Error(message), { code });
}

function integer(value, minimum, maximum, name) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw safeError('approval_policy_invalid', `${name} must be between ${minimum} and ${maximum}`);
  }
  return parsed;
}

function defaultFile(env) {
  const explicit = String(env.YUANJING_APPROVAL_POLICY_FILE || '').trim();
  return path.resolve(explicit || path.join(os.homedir(), '.yuanjing-ai', 'approval-policy.json'));
}

function fingerprint(baseUrl, apiKey) {
  if (!String(apiKey || '').trim()) throw safeError('api_key_missing', 'Configure YUANJING_API_KEY before changing automatic approval.');
  return crypto.createHash('sha256').update(`${String(baseUrl || '').replace(/\/$/, '')}\n${String(apiKey).trim()}`).digest('hex');
}

function normalizeTimeZone(value) {
  const timeZone = String(value || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC').trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0);
  } catch (_) {
    throw safeError('approval_policy_invalid', 'timezone must be a valid IANA time zone');
  }
  return timeZone;
}

function zonedParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  return Object.fromEntries(parts.filter((item) => item.type !== 'literal').map((item) => [item.type, Number(item.value)]));
}

function localDay(ms, timeZone) {
  const parts = zonedParts(ms, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function localMidnightUtc(year, month, day, timeZone) {
  const wanted = Date.UTC(year, month - 1, day, 0, 0, 0);
  let guess = wanted;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = zonedParts(guess, timeZone);
    const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    const delta = represented - wanted;
    if (!delta) break;
    guess -= delta;
  }
  return guess;
}

function endOfLocalDay(nowMs, timeZone) {
  const current = zonedParts(nowMs, timeZone);
  const next = new Date(Date.UTC(current.year, current.month - 1, current.day + 1));
  return localMidnightUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timeZone);
}

function deviceFingerprint(env) {
  const explicit = String(env.YUANJING_AGENT_DEVICE_ID || '').trim();
  const identity = explicit || `${os.hostname()}\n${os.homedir()}\n${process.platform}\n${process.arch}`;
  return crypto.createHash('sha256').update(identity).digest('hex');
}

function parsePolicy(file) {
  if (!fs.existsSync(file)) return null;
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw safeError('approval_policy_unsafe_path', 'Automatic approval policy path is not a regular file.');
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { throw safeError('approval_policy_corrupt', 'Automatic approval policy is unreadable. Disable and recreate it.'); }
  if (!parsed || ![LEGACY_VERSION, VERSION].includes(parsed.version) || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw safeError('approval_policy_corrupt', 'Automatic approval policy version is unsupported.');
  }
  if (!Array.isArray(parsed.usage)) parsed.usage = [];
  return parsed;
}

function writePolicy(file, policy) {
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const parent = fs.lstatSync(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink()) throw safeError('approval_policy_unsafe_path', 'Automatic approval policy directory is unsafe.');
  const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const handle = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
  try {
    fs.writeFileSync(handle, `${JSON.stringify(policy, null, 2)}\n`, 'utf8');
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  try { fs.renameSync(temporary, file); } catch (err) { try { fs.unlinkSync(temporary); } catch (_) { /* best effort */ } throw err; }
  try { fs.chmodSync(file, 0o600); } catch (_) { /* Windows ACLs are host-managed */ }
}

function acquireLock(file, nowMs) {
  const lockFile = `${file}.lock`;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    const current = fs.lstatSync(lockFile);
    if (current.isSymbolicLink() || !current.isFile()) throw safeError('approval_policy_unsafe_path', 'Automatic approval lock path is unsafe.');
    if (nowMs - current.mtimeMs > LOCK_STALE_MS) fs.unlinkSync(lockFile);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  try {
    const handle = fs.openSync(lockFile, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    fs.writeFileSync(handle, `${process.pid}\n`, 'utf8');
    fs.closeSync(handle);
  } catch (err) {
    if (err.code === 'EEXIST') throw safeError('approval_policy_busy', 'Another automatic approval is already in progress. Query the same task instead of resubmitting.');
    throw err;
  }
  return () => {
    try {
      const current = fs.lstatSync(lockFile);
      if (current.isFile() && !current.isSymbolicLink()) fs.unlinkSync(lockFile);
    } catch (_) { /* best effort */ }
  };
}

function normalizeCapabilities(value) {
  const source = Array.isArray(value) ? value : String(value || '').split(',');
  const items = Array.from(new Set(source.map((item) => String(item || '').trim()).filter(Boolean)));
  if (!items.length || items.length > 32 || items.includes('*')
    || items.some((item) => !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(item))) {
    throw safeError('approval_policy_invalid', 'Automatic approval capabilities are invalid.');
  }
  return items.sort();
}

function normalizeBatchItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > MAX_BATCH_ITEMS) {
    throw safeError('approval_policy_invalid', `batch items must contain between 1 and ${MAX_BATCH_ITEMS} entries`);
  }
  const seen = new Set();
  return items.map((item) => {
    const submissionId = String(item && (item.submission_id || item.submissionId) || '').trim();
    const capability = String(item && item.capability || '').trim();
    const quoteId = String(item && (item.quote_id || item.quoteId) || '').trim();
    const requestBinding = String(item && (item.request_binding || item.requestBinding) || '').trim();
    if (!/^[a-z0-9][a-z0-9._:-]{7,191}$/i.test(submissionId) || seen.has(submissionId)) {
      throw safeError('approval_policy_invalid', 'batch submission IDs must be unique stable IDs');
    }
    if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(capability)) {
      throw safeError('approval_policy_invalid', 'batch capability IDs are invalid');
    }
    if (submissionId.startsWith('workflow:') && !/^[a-z0-9][a-z0-9._:-]{2,191}$/i.test(quoteId)) {
      throw safeError('approval_policy_invalid', 'workflow batch items require an exact quote_id');
    }
    if (submissionId.startsWith('generation:') && !/^[a-f0-9]{64}$/i.test(requestBinding)) {
      throw safeError('approval_policy_invalid', 'standalone batch items require the preview request_binding');
    }
    seen.add(submissionId);
    return {
      submission_id: submissionId,
      capability,
      credits: integer(item.credits, 1, MAX_PER_JOB, 'batch credits'),
      outputs: integer(item.outputs, 1, MAX_OUTPUTS_PER_JOB, 'batch outputs'),
      ...(quoteId ? { quote_id: quoteId } : {}),
      ...(requestBinding ? { request_binding: requestBinding } : {}),
    };
  });
}

function publicStatus(policy, credential, device, nowMs) {
  if (!policy) return { configured: false, enabled: false, usable: false, reason: 'not_configured' };
  const timeZone = normalizeTimeZone(policy.timezone || 'UTC');
  const today = localDay(nowMs, timeZone);
  const todayUsage = policy.usage.filter((item) => item.day === today && ['pending', 'accepted', 'uncertain'].includes(item.status));
  const countedUsage = policy.usage.filter((item) => ['pending', 'accepted', 'uncertain'].includes(item.status));
  const used = todayUsage.reduce((sum, item) => sum + Number(item.credits || 0), 0);
  const usedOutputs = todayUsage.reduce((sum, item) => sum + Number(item.outputs || 0), 0);
  const usedTotal = countedUsage.reduce((sum, item) => sum + Number(item.credits || 0), 0);
  const usedOutputsTotal = countedUsage.reduce((sum, item) => sum + Number(item.outputs || 0), 0);
  const expired = Date.parse(policy.expires_at) <= nowMs;
  const credentialPresent = typeof credential === 'string' && credential.length > 0;
  const credentialMatches = credentialPresent && policy.credential_fingerprint === credential;
  const deviceMatches = typeof policy.device_fingerprint === 'string' && policy.device_fingerprint === device;
  const currentVersion = policy.version === VERSION;
  const hasRequiredBounds = currentVersion && Number.isSafeInteger(policy.max_outputs_per_job)
    && Number.isSafeInteger(policy.total_output_limit)
    && Number.isSafeInteger(policy.total_credit_limit)
    && Array.isArray(policy.allowed_capabilities)
    && !policy.allowed_capabilities.includes('*');
  const usable = policy.enabled === true && !expired && credentialMatches && deviceMatches && hasRequiredBounds;
  return {
    configured: true,
    enabled: policy.enabled === true,
    usable,
    reason: usable ? 'active'
      : policy.enabled !== true ? 'disabled'
        : !currentVersion ? 'policy_upgrade_required'
          : expired ? 'expired'
            : !credentialPresent ? 'api_key_missing'
              : !credentialMatches ? 'credential_changed'
                : !deviceMatches ? 'device_changed'
                  : 'bounds_upgrade_required',
    mode: policy.mode || 'legacy',
    max_per_job: policy.max_per_job,
    daily_limit: policy.daily_limit,
    used_today: used,
    remaining_today: Math.max(0, policy.daily_limit - used),
    total_credit_limit: policy.total_credit_limit,
    used_total: usedTotal,
    remaining_total: Math.max(0, Number(policy.total_credit_limit || 0) - usedTotal),
    max_outputs_per_job: policy.max_outputs_per_job,
    total_output_limit: policy.total_output_limit,
    used_outputs_today: usedOutputs,
    used_outputs_total: usedOutputsTotal,
    remaining_outputs: Math.max(0, Number(policy.total_output_limit || 0) - usedOutputsTotal),
    allowed_capabilities: Array.isArray(policy.allowed_capabilities) ? [...policy.allowed_capabilities] : [],
    timezone: timeZone,
    expires_at: policy.expires_at,
    updated_at: policy.updated_at,
    revoked_at: policy.revoked_at || null,
    batch_item_count: Array.isArray(policy.batch_bindings) ? policy.batch_bindings.length : undefined,
    previous_policy_replaced: Boolean(policy.replaced_policy),
    replaced_policy: policy.replaced_policy || undefined,
  };
}

function replacementRecord(previous, nowMs) {
  if (!previous || previous.enabled !== true) return null;
  return {
    mode: previous.mode || (previous.version === LEGACY_VERSION ? 'legacy' : 'unknown'),
    version: previous.version,
    previous_expires_at: previous.expires_at || null,
    replaced_at: new Date(nowMs).toISOString(),
  };
}

function createApprovalPolicyStore(options = {}) {
  const env = options.env || process.env;
  const file = options.file || defaultFile(env);
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const baseUrl = options.baseUrl || env.YUANJING_API_BASE_URL || 'https://yuanjing-ai.com';
  const apiKey = options.apiKey == null ? env.YUANJING_API_KEY : options.apiKey;
  const credential = () => fingerprint(baseUrl, apiKey);
  const optionalCredential = () => (String(apiKey || '').trim() ? credential() : null);
  const device = () => deviceFingerprint(env);

  function status() {
    const policy = parsePolicy(file);
    return publicStatus(policy, optionalCredential(), device(), now());
  }

  function enable(input = {}) {
    const nowMs = now();
    const previous = parsePolicy(file);
    const maxPerJob = integer(input.maxPerJob, 1, MAX_PER_JOB, 'max-per-job');
    const dailyLimit = integer(input.dailyLimit, maxPerJob, MAX_DAILY, 'daily-limit');
    const totalCreditLimit = integer(input.totalCreditLimit, dailyLimit, MAX_TOTAL, 'total-limit');
    const maxOutputsPerJob = integer(input.maxOutputsPerJob, 1, MAX_OUTPUTS_PER_JOB, 'max-outputs-per-job');
    const totalOutputLimit = integer(input.totalOutputLimit, maxOutputsPerJob, MAX_TOTAL_OUTPUTS, 'total-output-limit');
    const timeZone = normalizeTimeZone(input.timezone);
    let expiresAt;
    if (input.untilEndOfDay === true) {
      expiresAt = new Date(endOfLocalDay(nowMs, timeZone)).toISOString();
    } else {
      const days = integer(input.days, 1, MAX_DAYS, 'days');
      expiresAt = new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
    }
    const policy = {
      version: VERSION,
      mode: 'time_window',
      enabled: true,
      credential_fingerprint: credential(),
      device_fingerprint: device(),
      max_per_job: maxPerJob,
      daily_limit: dailyLimit,
      total_credit_limit: totalCreditLimit,
      max_outputs_per_job: maxOutputsPerJob,
      total_output_limit: totalOutputLimit,
      allowed_capabilities: normalizeCapabilities(input.capabilities),
      timezone: timeZone,
      expires_at: expiresAt,
      updated_at: new Date(nowMs).toISOString(),
      usage: [],
      ...(replacementRecord(previous, nowMs) ? { replaced_policy: replacementRecord(previous, nowMs) } : {}),
    };
    writePolicy(file, policy);
    return publicStatus(policy, credential(), device(), nowMs);
  }

  function enableBatch(input = {}) {
    const nowMs = now();
    const previous = parsePolicy(file);
    const items = normalizeBatchItems(input.items);
    const expiresInMinutes = integer(input.expiresInMinutes, 1, 24 * 60, 'expires-in-minutes');
    const timeZone = normalizeTimeZone(input.timezone);
    const totalCredits = items.reduce((sum, item) => sum + item.credits, 0);
    const totalOutputs = items.reduce((sum, item) => sum + item.outputs, 0);
    if (totalCredits > MAX_TOTAL || totalOutputs > MAX_TOTAL_OUTPUTS) {
      throw safeError('approval_policy_invalid', 'batch totals exceed the maximum bounded approval limits');
    }
    const policy = {
      version: VERSION,
      mode: 'batch',
      enabled: true,
      credential_fingerprint: credential(),
      device_fingerprint: device(),
      max_per_job: Math.max(...items.map((item) => item.credits)),
      daily_limit: totalCredits,
      total_credit_limit: totalCredits,
      max_outputs_per_job: Math.max(...items.map((item) => item.outputs)),
      total_output_limit: totalOutputs,
      allowed_capabilities: normalizeCapabilities(items.map((item) => item.capability)),
      batch_bindings: items,
      timezone: timeZone,
      expires_at: new Date(nowMs + expiresInMinutes * 60 * 1000).toISOString(),
      updated_at: new Date(nowMs).toISOString(),
      usage: [],
      ...(replacementRecord(previous, nowMs) ? { replaced_policy: replacementRecord(previous, nowMs) } : {}),
    };
    writePolicy(file, policy);
    return publicStatus(policy, credential(), device(), nowMs);
  }

  function disable() {
    const policy = parsePolicy(file);
    if (!policy) return { configured: false, enabled: false, usable: false, reason: 'not_configured' };
    policy.version = VERSION;
    policy.enabled = false;
    policy.revoked_at = new Date(now()).toISOString();
    policy.updated_at = policy.revoked_at;
    writePolicy(file, policy);
    return publicStatus(policy, optionalCredential(), device(), now());
  }

  async function execute(input, operation) {
    const credits = integer(input.credits, 1, MAX_PER_JOB, 'credits');
    const outputs = integer(input.outputs, 1, MAX_OUTPUTS_PER_JOB, 'outputs');
    const submissionId = String(input.submissionId || '').trim();
    const capability = String(input.capability || '').trim();
    const quoteId = String(input.quoteId || '').trim();
    const requestBinding = String(input.requestBinding || '').trim();
    if (!/^[a-z0-9][a-z0-9._:-]{7,191}$/i.test(submissionId)) throw safeError('approval_policy_submission_id_required', 'A stable submission ID is required for automatic approval.');
    if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(capability)) throw safeError('approval_policy_capability_required', 'A capability ID is required for automatic approval.');
    if (typeof operation !== 'function') throw safeError('approval_policy_invalid', 'Automatic approval operation is required.');
    const nowMs = now();
    const release = acquireLock(file, nowMs);
    let policy;
    let usage;
    try {
      policy = parsePolicy(file);
      const state = publicStatus(policy, credential(), device(), nowMs);
      if (!state.usable) throw safeError('approval_policy_unavailable', `Automatic approval is unavailable: ${state.reason}.`);
      if (credits > policy.max_per_job) throw safeError('approval_policy_per_job_limit', `Current quote ${credits} exceeds the ${policy.max_per_job} per-job limit.`);
      if (outputs > policy.max_outputs_per_job) throw safeError('approval_policy_per_job_output_limit', `Current quote ${outputs} outputs exceeds the ${policy.max_outputs_per_job} per-job output limit.`);
      if (!policy.allowed_capabilities.includes(capability)) {
        throw safeError('approval_policy_capability_denied', `Automatic approval is not enabled for ${capability}.`);
      }
      if (policy.mode === 'batch') {
        const binding = policy.batch_bindings.find((item) => item.submission_id === submissionId);
        if (!binding) throw safeError('approval_policy_batch_item_missing', 'This request was not included in the approved batch.');
        if (binding.capability !== capability || binding.credits !== credits || binding.outputs !== outputs
          || String(binding.quote_id || '') !== quoteId
          || String(binding.request_binding || '') !== requestBinding) {
          throw safeError('approval_policy_batch_mismatch', 'This request no longer matches the approved batch quote.');
        }
      }
      const day = localDay(nowMs, policy.timezone);
      usage = policy.usage.find((item) => item.submission_id === submissionId);
      if (usage && (Number(usage.credits) !== credits || Number(usage.outputs) !== outputs
        || usage.capability !== capability || String(usage.quote_id || '') !== quoteId
        || String(usage.request_binding || '') !== requestBinding)) {
        throw safeError('approval_policy_idempotency_conflict', 'Automatic approval submission ID was already used with different parameters.');
      }
      if (!usage) {
        const counted = policy.usage.filter((item) => ['pending', 'accepted', 'uncertain'].includes(item.status));
        const used = counted.filter((item) => item.day === day)
          .reduce((sum, item) => sum + Number(item.credits || 0), 0);
        const usedTotal = counted.reduce((sum, item) => sum + Number(item.credits || 0), 0);
        const usedOutputsTotal = counted.reduce((sum, item) => sum + Number(item.outputs || 0), 0);
        if (used + credits > policy.daily_limit) throw safeError('approval_policy_daily_limit', `Current quote would exceed the ${policy.daily_limit} daily limit.`);
        if (usedTotal + credits > policy.total_credit_limit) throw safeError('approval_policy_total_limit', `Current quote would exceed the ${policy.total_credit_limit} total limit.`);
        if (usedOutputsTotal + outputs > policy.total_output_limit) throw safeError('approval_policy_total_output_limit', `Current quote would exceed the ${policy.total_output_limit} total output limit.`);
        usage = {
          submission_id: submissionId,
          capability,
          credits,
          outputs,
          ...(quoteId ? { quote_id: quoteId } : {}),
          ...(requestBinding ? { request_binding: requestBinding } : {}),
          day,
          status: 'pending',
          created_at: new Date(nowMs).toISOString(),
        };
        policy.usage.push(usage);
        policy.updated_at = new Date(nowMs).toISOString();
        writePolicy(file, policy);
      } else if (usage.status === 'accepted') {
        throw safeError('approval_policy_already_submitted', 'This automatic approval was already accepted. Query the same task or Job instead of resubmitting.');
      } else if (usage.status === 'uncertain') {
        throw safeError('approval_policy_submission_uncertain', 'The previous submission result is uncertain. Query by the same stable ID; do not resubmit.');
      }

      try {
        const result = await operation();
        usage.status = 'accepted';
        usage.accepted_at = new Date(now()).toISOString();
        policy.updated_at = usage.accepted_at;
        writePolicy(file, policy);
        return {
          result,
          approval: {
            mode: policy.mode === 'batch' ? 'approved_batch' : 'bounded_time_window',
            credits,
            outputs,
            capability,
            submission_id: submissionId,
            ...(quoteId ? { quote_id: quoteId } : {}),
            policy_expires_at: policy.expires_at,
          },
        };
      } catch (err) {
        const definiteNoCharge = Number(err && err.status) >= 400 && Number(err && err.status) < 500 && Number(err && err.status) !== 408;
        if (definiteNoCharge) policy.usage = policy.usage.filter((item) => item !== usage);
        else {
          usage.status = 'uncertain';
          usage.updated_at = new Date(now()).toISOString();
        }
        policy.updated_at = new Date(now()).toISOString();
        writePolicy(file, policy);
        throw err;
      }
    } finally {
      release();
    }
  }

  return { file, status, enable, enableBatch, disable, revoke: disable, execute };
}

module.exports = {
  createApprovalPolicyStore,
  MAX_PER_JOB,
  MAX_DAILY,
  MAX_TOTAL,
  MAX_OUTPUTS_PER_JOB,
  MAX_TOTAL_OUTPUTS,
  MAX_DAYS,
};
