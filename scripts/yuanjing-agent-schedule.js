'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = 1;
const MAX_SCHEDULES = 32;
const MAX_INSTRUCTION = 2000;
const MAX_LABEL = 80;
const MAX_CRON = 64;

function safeError(code, message) {
  return Object.assign(new Error(message), { code });
}

function defaultFile(env) {
  const explicit = String(env.YUANJING_AGENT_SCHEDULE_FILE || '').trim();
  return path.resolve(explicit || path.join(os.homedir(), '.yuanjing-ai', 'agent-schedules.json'));
}

function fingerprint(baseUrl, apiKey) {
  if (!String(apiKey || '').trim()) {
    throw safeError('api_key_missing', 'Configure YUANJING_API_KEY before changing agent schedules.');
  }
  return crypto
    .createHash('sha256')
    .update(`${String(baseUrl || '').replace(/\/$/, '')}\n${String(apiKey).trim()}`)
    .digest('hex');
}

function clipText(value, max, name) {
  const text = String(value == null ? '' : value).trim();
  if (!text) throw safeError('agent_schedule_invalid', `${name} is required.`);
  if (text.length > max) throw safeError('agent_schedule_invalid', `${name} must be at most ${max} characters.`);
  return text;
}

function optionalClip(value, max, name) {
  const text = String(value == null ? '' : value).trim();
  if (text.length > max) throw safeError('agent_schedule_invalid', `${name} must be at most ${max} characters.`);
  return text;
}

function normalizeCapability(value) {
  const text = clipText(value, 128, 'capability');
  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(text)) {
    throw safeError('agent_schedule_invalid', 'capability format is invalid.');
  }
  return text;
}

function integerCredits(value) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 10000) {
    throw safeError('agent_schedule_invalid', 'max-credits must be between 1 and 10000.');
  }
  return parsed;
}

function parseStore(file) {
  if (!fs.existsSync(file)) return null;
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw safeError('agent_schedule_unsafe_path', 'Agent schedule path is not a regular file.');
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    throw safeError('agent_schedule_corrupt', 'Agent schedule file is unreadable.');
  }
  if (!parsed || parsed.version !== VERSION || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw safeError('agent_schedule_corrupt', 'Agent schedule version is unsupported.');
  }
  if (!Array.isArray(parsed.items)) parsed.items = [];
  return parsed;
}

function writeStore(file, store) {
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const parent = fs.lstatSync(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink()) {
    throw safeError('agent_schedule_unsafe_path', 'Agent schedule directory is unsafe.');
  }
  const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const handle = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
  try {
    fs.writeFileSync(handle, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  try {
    fs.renameSync(temporary, file);
  } catch (err) {
    try { fs.unlinkSync(temporary); } catch (_) { /* best effort */ }
    throw err;
  }
  try { fs.chmodSync(file, 0o600); } catch (_) { /* Windows ACLs */ }
}

function parseCronParts(expr) {
  const parts = String(expr || '').trim().split(/\s+/);
  if (parts.length !== 5) throw safeError('agent_schedule_invalid', 'cron must have 5 fields: m h dom mon dow.');
  return parts;
}

/** Minimal cron matcher: supports *, N, and comma lists for 5-field cron (minute hour dom mon dow). */
function cronMatches(expr, date) {
  const parts = parseCronParts(expr);
  const values = [
    date.getUTCMinutes(),
    date.getUTCHours(),
    date.getUTCDate(),
    date.getUTCMonth() + 1,
    date.getUTCDay(),
  ];
  return parts.every((part, index) => {
    if (part === '*') return true;
    return part.split(',').some((token) => {
      const n = Number(token);
      return Number.isInteger(n) && n === values[index];
    });
  });
}

function nextAtMs(item) {
  if (item.kind === 'at') {
    const at = Date.parse(item.at);
    if (!Number.isFinite(at)) return null;
    return at;
  }
  return null;
}

function isDue(item, nowMs) {
  if (item.enabled === false) return false;
  if (item.kind === 'at') {
    const at = Date.parse(item.at);
    if (!Number.isFinite(at)) return false;
    if (at > nowMs) return false;
    if (item.last_fired_at && Date.parse(item.last_fired_at) >= at) return false;
    return true;
  }
  if (item.kind === 'cron') {
    const date = new Date(nowMs);
    // Fire at most once per UTC minute bucket.
    const bucket = `${date.toISOString().slice(0, 16)}Z`;
    if (item.last_fired_bucket === bucket) return false;
    return cronMatches(item.cron, date);
  }
  return false;
}

function publicItem(item) {
  return {
    id: item.id,
    kind: item.kind,
    at: item.at || null,
    cron: item.cron || null,
    capability: item.capability,
    instruction: item.instruction,
    max_credits: item.max_credits,
    label: item.label || '',
    enabled: item.enabled !== false,
    created_at: item.created_at,
    last_fired_at: item.last_fired_at || null,
    last_fired_bucket: item.last_fired_bucket || null,
  };
}

function createAgentScheduleStore(options = {}) {
  const env = options.env || process.env;
  const file = options.file || defaultFile(env);
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const baseUrl = options.baseUrl || env.YUANJING_API_BASE_URL || 'https://yuanjing-ai.com';
  const apiKey = options.apiKey == null ? env.YUANJING_API_KEY : options.apiKey;
  const credential = () => fingerprint(baseUrl, apiKey);
  const optionalCredential = () => (String(apiKey || '').trim() ? credential() : null);

  function ensureStore() {
    const existing = parseStore(file);
    if (existing) return existing;
    return {
      version: VERSION,
      credential_fingerprint: credential(),
      updated_at: new Date(now()).toISOString(),
      items: [],
    };
  }

  function assertCredential(store) {
    const fp = optionalCredential();
    if (!fp) throw safeError('api_key_missing', 'Configure YUANJING_API_KEY before using agent schedules.');
    if (store.credential_fingerprint && store.credential_fingerprint !== fp) {
      throw safeError('agent_schedule_credential_changed', 'API key or base URL changed. Clear schedules and recreate them.');
    }
  }

  function list() {
    const store = parseStore(file);
    if (!store) {
      return { configured: false, usable: false, reason: 'not_configured', items: [], due: [] };
    }
    const fp = optionalCredential();
    const usable = Boolean(fp && store.credential_fingerprint === fp);
    const items = usable ? store.items.map(publicItem) : [];
    const due = usable ? items.filter((item) => isDue(store.items.find((row) => row.id === item.id), now())) : [];
    return {
      configured: true,
      usable,
      reason: usable ? 'active' : (!fp ? 'api_key_missing' : 'credential_changed'),
      items,
      due,
      updated_at: store.updated_at || null,
    };
  }

  function add(input = {}) {
    const store = ensureStore();
    assertCredential(store);
    store.credential_fingerprint = credential();
    if (store.items.length >= MAX_SCHEDULES) {
      throw safeError('agent_schedule_limit', `At most ${MAX_SCHEDULES} schedules are allowed.`);
    }
    const capability = normalizeCapability(input.capability);
    const instruction = clipText(input.instruction, MAX_INSTRUCTION, 'instruction');
    const maxCredits = integerCredits(input.maxCredits);
    const label = optionalClip(input.label, MAX_LABEL, 'label');
    let item;
    if (input.at) {
      const atMs = Date.parse(input.at);
      if (!Number.isFinite(atMs)) throw safeError('agent_schedule_invalid', 'at must be an ISO datetime.');
      item = {
        id: `sch_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        kind: 'at',
        at: new Date(atMs).toISOString(),
        capability,
        instruction,
        max_credits: maxCredits,
        label,
        enabled: true,
        created_at: new Date(now()).toISOString(),
      };
    } else if (input.cron) {
      const cron = clipText(input.cron, MAX_CRON, 'cron');
      parseCronParts(cron);
      item = {
        id: `sch_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        kind: 'cron',
        cron,
        capability,
        instruction,
        max_credits: maxCredits,
        label,
        enabled: true,
        created_at: new Date(now()).toISOString(),
      };
    } else {
      throw safeError('agent_schedule_invalid', 'Provide either --at <ISO> or --cron <m h dom mon dow>.');
    }
    store.items.push(item);
    store.updated_at = new Date(now()).toISOString();
    writeStore(file, store);
    return { ok: true, item: publicItem(item), ...list() };
  }

  function remove(id) {
    const store = parseStore(file);
    if (!store) throw safeError('agent_schedule_not_found', 'No schedules configured.');
    assertCredential(store);
    const before = store.items.length;
    store.items = store.items.filter((item) => item.id !== id);
    if (store.items.length === before) throw safeError('agent_schedule_not_found', `Schedule ${id} was not found.`);
    store.updated_at = new Date(now()).toISOString();
    writeStore(file, store);
    return list();
  }

  function due() {
    const state = list();
    return {
      ...state,
      due: state.usable
        ? state.items.filter((item) => {
          const raw = parseStore(file).items.find((row) => row.id === item.id);
          return raw && isDue(raw, now());
        })
        : [],
    };
  }

  /**
   * Mark a due schedule as fired after the Agent completed plan→quote→submit under approval.
   * Does not itself submit or charge.
   */
  function markFired(id) {
    const store = parseStore(file);
    if (!store) throw safeError('agent_schedule_not_found', 'No schedules configured.');
    assertCredential(store);
    const item = store.items.find((row) => row.id === id);
    if (!item) throw safeError('agent_schedule_not_found', `Schedule ${id} was not found.`);
    if (!isDue(item, now())) throw safeError('agent_schedule_not_due', `Schedule ${id} is not due.`);
    const nowMs = now();
    item.last_fired_at = new Date(nowMs).toISOString();
    if (item.kind === 'cron') {
      item.last_fired_bucket = `${new Date(nowMs).toISOString().slice(0, 16)}Z`;
    }
    if (item.kind === 'at') item.enabled = false;
    store.updated_at = item.last_fired_at;
    writeStore(file, store);
    return { ok: true, item: publicItem(item), ...list() };
  }

  function clear() {
    if (!fs.existsSync(file)) return list();
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw safeError('agent_schedule_unsafe_path', 'Agent schedule path is not a regular file.');
    }
    fs.unlinkSync(file);
    return list();
  }

  return { file, list, add, remove, due, markFired, clear, isDue, nextAtMs };
}

module.exports = {
  createAgentScheduleStore,
  cronMatches,
  MAX_SCHEDULES,
};
