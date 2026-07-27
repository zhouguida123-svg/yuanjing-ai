'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = 1;
const CLARIFICATIONS = new Set(['auto', 'quick', 'professional_form']);
const FIELD_LIMITS = Object.freeze({
  visual_style: 200,
  target_audience: 200,
  price_positioning: 120,
  model_policy: 80,
  clarification: 32,
  default_designer_id: 128,
  preferred_output_mix: 200,
  shop_label: 80,
  notes: 500,
});

function safeError(code, message) {
  return Object.assign(new Error(message), { code });
}

function defaultFile(env) {
  const explicit = String(env.YUANJING_AGENT_PROFILE_FILE || '').trim();
  return path.resolve(explicit || path.join(os.homedir(), '.yuanjing-ai', 'agent-profile.json'));
}

function fingerprint(baseUrl, apiKey) {
  if (!String(apiKey || '').trim()) {
    throw safeError('api_key_missing', 'Configure YUANJING_API_KEY before changing the agent profile.');
  }
  return crypto
    .createHash('sha256')
    .update(`${String(baseUrl || '').replace(/\/$/, '')}\n${String(apiKey).trim()}`)
    .digest('hex');
}

function clipText(value, max, name) {
  const text = String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
  if (text.length > max) throw safeError('agent_profile_invalid', `${name} must be at most ${max} characters.`);
  return text;
}

function normalizeClarification(value) {
  const text = clipText(value, FIELD_LIMITS.clarification, 'clarification') || 'auto';
  if (!CLARIFICATIONS.has(text)) {
    throw safeError('agent_profile_invalid', 'clarification must be auto, quick, or professional_form.');
  }
  return text;
}

function normalizeDesignerId(value) {
  const text = clipText(value, FIELD_LIMITS.default_designer_id, 'default_designer_id');
  if (!text) return '';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(text)) {
    throw safeError('agent_profile_invalid', 'default_designer_id format is invalid.');
  }
  return text;
}

function emptyPreferences() {
  return {
    visual_style: '',
    target_audience: '',
    price_positioning: '',
    model_policy: '',
    clarification: 'auto',
    default_designer_id: '',
    preferred_output_mix: '',
    shop_label: '',
    notes: '',
  };
}

function normalizePreferences(input = {}, { mergeFrom } = {}) {
  const base = { ...emptyPreferences(), ...(mergeFrom && typeof mergeFrom === 'object' ? mergeFrom : {}) };
  const next = { ...base };
  if (Object.prototype.hasOwnProperty.call(input, 'visual_style')) {
    next.visual_style = clipText(input.visual_style, FIELD_LIMITS.visual_style, 'visual_style');
  }
  if (Object.prototype.hasOwnProperty.call(input, 'target_audience')) {
    next.target_audience = clipText(input.target_audience, FIELD_LIMITS.target_audience, 'target_audience');
  }
  if (Object.prototype.hasOwnProperty.call(input, 'price_positioning')) {
    next.price_positioning = clipText(input.price_positioning, FIELD_LIMITS.price_positioning, 'price_positioning');
  }
  if (Object.prototype.hasOwnProperty.call(input, 'model_policy')) {
    next.model_policy = clipText(input.model_policy, FIELD_LIMITS.model_policy, 'model_policy');
  }
  if (Object.prototype.hasOwnProperty.call(input, 'clarification')) {
    next.clarification = normalizeClarification(input.clarification);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'default_designer_id')) {
    next.default_designer_id = normalizeDesignerId(input.default_designer_id);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'preferred_output_mix')) {
    next.preferred_output_mix = clipText(input.preferred_output_mix, FIELD_LIMITS.preferred_output_mix, 'preferred_output_mix');
  }
  if (Object.prototype.hasOwnProperty.call(input, 'shop_label')) {
    next.shop_label = clipText(input.shop_label, FIELD_LIMITS.shop_label, 'shop_label');
  }
  if (Object.prototype.hasOwnProperty.call(input, 'notes')) {
    next.notes = clipText(input.notes, FIELD_LIMITS.notes, 'notes');
  }
  // Always re-normalize clarification on full objects from disk.
  next.clarification = normalizeClarification(next.clarification || 'auto');
  if (next.default_designer_id) next.default_designer_id = normalizeDesignerId(next.default_designer_id);
  return next;
}

function parseProfile(file) {
  if (!fs.existsSync(file)) return null;
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw safeError('agent_profile_unsafe_path', 'Agent profile path is not a regular file.');
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    throw safeError('agent_profile_corrupt', 'Agent profile is unreadable. Clear and recreate it.');
  }
  if (!parsed || parsed.version !== VERSION || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw safeError('agent_profile_corrupt', 'Agent profile version is unsupported.');
  }
  parsed.preferences = normalizePreferences(parsed.preferences || {});
  return parsed;
}

function writeProfile(file, profile) {
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const parent = fs.lstatSync(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink()) {
    throw safeError('agent_profile_unsafe_path', 'Agent profile directory is unsafe.');
  }
  const temporary = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const handle = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
  try {
    fs.writeFileSync(handle, `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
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
  try { fs.chmodSync(file, 0o600); } catch (_) { /* Windows ACLs are host-managed */ }
}

function publicView(profile, credential) {
  if (!profile) {
    return {
      configured: false,
      usable: false,
      reason: 'not_configured',
      preferences: emptyPreferences(),
      plan_input_hints: {},
      updated_at: null,
    };
  }
  const credentialPresent = typeof credential === 'string' && credential.length > 0;
  const credentialMatches = credentialPresent && profile.credential_fingerprint === credential;
  const usable = credentialMatches === true;
  const preferences = usable ? normalizePreferences(profile.preferences || {}) : emptyPreferences();
  return {
    configured: true,
    usable,
    reason: usable ? 'active'
      : !credentialPresent ? 'api_key_missing'
        : 'credential_changed',
    preferences,
    plan_input_hints: planInputHints(preferences),
    updated_at: profile.updated_at || null,
  };
}

function planInputHints(preferences) {
  const hints = {};
  if (preferences.visual_style) hints.visual_style = preferences.visual_style;
  if (preferences.target_audience) hints.target_audience = preferences.target_audience;
  if (preferences.price_positioning) hints.price_positioning = preferences.price_positioning;
  if (preferences.model_policy) hints.model_policy = preferences.model_policy;
  return hints;
}

function createAgentProfileStore(options = {}) {
  const env = options.env || process.env;
  const file = options.file || defaultFile(env);
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const baseUrl = options.baseUrl || env.YUANJING_API_BASE_URL || 'https://yuanjing-ai.com';
  const apiKey = options.apiKey == null ? env.YUANJING_API_KEY : options.apiKey;
  const credential = () => fingerprint(baseUrl, apiKey);
  const optionalCredential = () => (String(apiKey || '').trim() ? credential() : null);

  function get() {
    const profile = parseProfile(file);
    return publicView(profile, optionalCredential());
  }

  function set(patch = {}) {
    const nowMs = now();
    const existing = parseProfile(file);
    const preferences = normalizePreferences(patch, {
      mergeFrom: existing && existing.preferences ? existing.preferences : emptyPreferences(),
    });
    const profile = {
      version: VERSION,
      credential_fingerprint: credential(),
      updated_at: new Date(nowMs).toISOString(),
      preferences,
    };
    writeProfile(file, profile);
    return publicView(profile, credential());
  }

  function clear() {
    if (!fs.existsSync(file)) {
      return publicView(null, optionalCredential());
    }
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw safeError('agent_profile_unsafe_path', 'Agent profile path is not a regular file.');
    }
    fs.unlinkSync(file);
    return publicView(null, optionalCredential());
  }

  return { file, get, set, clear, planInputHints: (prefs) => planInputHints(normalizePreferences(prefs || {})) };
}

module.exports = {
  createAgentProfileStore,
  FIELD_LIMITS,
  CLARIFICATIONS: Array.from(CLARIFICATIONS),
  emptyPreferences,
};
