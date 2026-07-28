#!/usr/bin/env node
'use strict';

/**
 * Device-code connect for the packaged Yuanjing Agent Skill.
 * Never prints the API key. Stores it in a permission-protected local
 * credential file at ~/.yuanjing/api-key for the CLI.
 */
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

function argValue(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const baseUrl = String(argValue('--base-url', process.env.YUANJING_API_BASE_URL || 'https://yuanjing-ai.com')).replace(/\/$/, '');
const clientType = String(argValue('--client', 'generic')).toLowerCase();
const skipBrowser = process.argv.includes('--skip-browser');
const OFFICIAL_VERIFICATION_ORIGINS = Object.freeze(new Set([
  'https://yuanjing-ai.com',
  'https://www.yuanjing-ai.com',
]));

function requestJson(method, urlPath, body, headers, apiBaseUrl) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath.startsWith('http') ? urlPath : (apiBaseUrl + urlPath));
    const lib = url.protocol === 'https:' ? https : http;
    const payload = body == null ? null : Buffer.from(JSON.stringify(body));
    const req = lib.request({
      method,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      headers: Object.assign({
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'Content-Length': payload ? payload.length : 0,
      }, headers || {}),
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = {};
        try { json = text ? JSON.parse(text) : {}; } catch (_err) { json = { raw: text }; }
        resolve({ status: res.statusCode || 0, body: json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function pkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function credentialPath(home) {
  return path.join(home || os.homedir(), '.yuanjing', 'api-key');
}

function readExistingCredential(options) {
  const opts = options || {};
  const fsImpl = opts.fsImpl || fs;
  const target = credentialPath(opts.homedir || os.homedir());
  if (!fsImpl.existsSync(target)) return null;
  const secret = String(fsImpl.readFileSync(target, 'utf8') || '').trim();
  if (!secret) throw new Error('existing_local_credential_empty');
  return { path: target, secret };
}

function runSecurityCommand(command, args, spawnSyncImpl) {
  const result = spawnSyncImpl(command, args, {
    windowsHide: true,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error || result.status !== 0) {
    throw new Error('local_credential_permission_failed');
  }
  return String(result.stdout || '');
}

function windowsIdentity(spawnSyncImpl) {
  const identity = runSecurityCommand('whoami', [], spawnSyncImpl).trim();
  if (!identity) throw new Error('local_credential_identity_unavailable');
  return identity;
}

function secureWindowsPath(target, identity, rights, spawnSyncImpl) {
  runSecurityCommand('icacls', [target, '/reset'], spawnSyncImpl);
  runSecurityCommand('icacls', [target, '/inheritance:r'], spawnSyncImpl);
  runSecurityCommand('icacls', [target, '/grant:r', `${identity}:${rights}`], spawnSyncImpl);
  runSecurityCommand('icacls', [target, '/verify'], spawnSyncImpl);
  const acl = runSecurityCommand('icacls', [target], spawnSyncImpl).toLowerCase();
  if (!acl.includes(identity.toLowerCase()) || acl.includes('(i)')) {
    throw new Error('local_credential_permission_verification_failed');
  }
}

function assertPosixMode(target, expectedMode, fsImpl) {
  if ((fsImpl.statSync(target).mode & 0o777) !== expectedMode) {
    throw new Error('local_credential_permission_verification_failed');
  }
}

function saveApiKey(secret, options) {
  const opts = options || {};
  const fsImpl = opts.fsImpl || fs;
  const platform = opts.platform || process.platform;
  const home = opts.homedir || os.homedir();
  const spawnSyncImpl = opts.spawnSyncImpl || spawnSync;
  const value = String(secret || '').trim();
  if (!value) throw new Error('local_credential_empty');

  const dir = path.join(home, '.yuanjing');
  const target = path.join(dir, 'api-key');
  fsImpl.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const exists = typeof fsImpl.existsSync === 'function'
    ? fsImpl.existsSync(target)
    : fs.existsSync(target);
  if (exists) {
    throw new Error('local_credential_exists');
  }

  let identity = null;
  if (platform === 'win32') {
    identity = windowsIdentity(spawnSyncImpl);
    secureWindowsPath(dir, identity, '(OI)(CI)(F)', spawnSyncImpl);
  } else {
    fsImpl.chmodSync(dir, 0o700);
    assertPosixMode(dir, 0o700, fsImpl);
  }

  try {
    fsImpl.writeFileSync(target, value + '\n', {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
  } catch (err) {
    if (err && err.code === 'EEXIST') throw new Error('local_credential_exists');
    throw err;
  }
  try {
    if (platform === 'win32') {
      secureWindowsPath(target, identity, '(F)', spawnSyncImpl);
    } else {
      fsImpl.chmodSync(target, 0o600);
      assertPosixMode(target, 0o600, fsImpl);
    }
  } catch (err) {
    try { fsImpl.unlinkSync(target); } catch (_cleanupErr) { /* fail closed */ }
    throw err;
  }
  return target;
}

function removeApiKeyIfMatches(target, secret, options) {
  const opts = options || {};
  const fsImpl = opts.fsImpl || fs;
  if (!target) return false;
  try {
    const current = String(fsImpl.readFileSync(target, 'utf8') || '').trim();
    if (current !== String(secret || '').trim()) return false;
    fsImpl.unlinkSync(target);
    return true;
  } catch (_err) {
    return false;
  }
}

function resolveVerificationUrl(value, apiBaseUrl, userCode) {
  let base;
  let resolved;
  try {
    base = new URL(String(apiBaseUrl || ''));
    resolved = new URL(String(value || '/developer/connect'), base);
  } catch (_err) {
    throw new Error('unsafe_verification_uri');
  }
  if (base.protocol !== 'https:' || resolved.protocol !== 'https:') {
    throw new Error('unsafe_verification_uri');
  }
  const baseIsOfficial = base.hostname === 'yuanjing-ai.com'
    || base.hostname.endsWith('.yuanjing-ai.com');
  const originAllowed = resolved.origin === base.origin
    || (baseIsOfficial && OFFICIAL_VERIFICATION_ORIGINS.has(resolved.origin));
  if (!originAllowed || resolved.username || resolved.password) {
    throw new Error('unsafe_verification_uri');
  }
  if (!resolved.searchParams.get('user_code')) {
    resolved.searchParams.set('user_code', String(userCode || ''));
  }
  return resolved.toString();
}

function openBrowser(url, options) {
  if (skipBrowser) return false;
  const opts = options || {};
  const platform = opts.platform || process.platform;
  const spawnImpl = opts.spawnImpl || spawn;
  try {
    if (platform === 'win32') spawnImpl('explorer.exe', [url], { detached: true, stdio: 'ignore', windowsHide: true });
    else if (platform === 'darwin') spawnImpl('open', [url], { detached: true, stdio: 'ignore' });
    else spawnImpl('xdg-open', [url], { detached: true, stdio: 'ignore' });
    return true;
  } catch (_err) {
    return false;
  }
}

async function connect(options) {
  const opts = options || {};
  const apiBaseUrl = String(opts.baseUrl || baseUrl).replace(/\/$/, '');
  const request = opts.requestJsonImpl
    || ((method, urlPath, body, headers) => requestJson(method, urlPath, body, headers, apiBaseUrl));
  const saveCredential = opts.saveApiKeyImpl || saveApiKey;
  const browser = opts.openBrowserImpl || openBrowser;
  const sleep = opts.sleepImpl || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const log = opts.logImpl || console.log;
  const error = opts.errorImpl || console.error;
  const selectedClientType = String(opts.clientType || clientType).toLowerCase();
  const existingCredentialReader = opts.readExistingCredentialImpl || readExistingCredential;

  const existing = existingCredentialReader(opts.credentialOptions);
  if (existing) {
    const authHeader = { Authorization: 'Bearer ' + existing.secret };
    const models = await request('GET', '/api/v1/models', null, authHeader);
    const caps = await request('GET', '/api/v1/capabilities', null, authHeader);
    if (models.status !== 200 || caps.status !== 200) {
      error('[connect] existing credential self-test failed', models.status, caps.status);
      throw new Error('existing_local_credential_self_test_failed');
    }
    log('源景 AI 已连接，现有本机凭据只读自检通过；未创建新连接、未生图、未扣费。');
    return {
      ok: true,
      already_connected: true,
      credential_path: existing.path,
      self_test: { models: models.status, capabilities: caps.status },
    };
  }

  const { verifier, challenge } = pkcePair();
  const start = await request('POST', '/api/v1/agent-connections/device/start', {
    code_challenge: challenge,
    code_challenge_method: 'S256',
    client_id: 'yuanjing-skill-connect',
    client_name: 'Yuanjing Skill Connect',
    client_type: selectedClientType,
  });
  if (start.status >= 400) {
    error('[connect] device start failed', start.status, start.body && (start.body.code || start.body.error));
    throw new Error('device_start_failed');
  }

  const deviceCode = start.body.device_code;
  const userCode = start.body.user_code;
  if (!deviceCode || !userCode) throw new Error('device_start_response_invalid');
  const relative = start.body.verification_uri_complete || start.body.verification_uri || '/developer/connect';
  const verifyUrl = resolveVerificationUrl(relative, apiBaseUrl, userCode);
  const browserOpened = browser(verifyUrl);
  if (browserOpened === false) {
    log('未能自动打开浏览器，请重新运行连接或在源景 AI 开发者中心发起连接。');
  } else {
    log('源景 AI 连接确认页已打开，请在浏览器中点击“确认连接”。');
  }

  let token = null;
  for (let i = 0; i < 90; i += 1) {
    await sleep(2000);
    const polled = await request('POST', '/api/v1/agent-connections/device/token', {
      device_code: deviceCode,
      code_verifier: verifier,
    });
    if (polled.status === 200 && polled.body && polled.body.access_token) {
      token = polled.body;
      break;
    }
    if (polled.body && polled.body.code === 'authorization_pending') continue;
    if (polled.body && polled.body.code) {
      error('[connect] token exchange failed', polled.body.code);
      throw new Error('token_exchange_failed');
    }
  }
  if (!token) {
    error('[connect] timed out waiting for browser approval');
    throw new Error('device_approval_timeout');
  }

  const connectionId = token.connection && token.connection.id;
  const authHeader = { Authorization: 'Bearer ' + token.access_token };
  const abortPending = async () => {
    if (!connectionId) return;
    try {
      await request(
        'POST',
        '/api/v1/agent-connections/' + encodeURIComponent(connectionId) + '/abort',
        {},
        authHeader
      );
    } catch (_err) { /* pending credentials expire server-side even if cleanup cannot reach it */ }
  };

  let savedPath = null;
  try {
    savedPath = saveCredential(token.access_token);
    log('连接凭据已安全保存到本机。');

    const models = await request('GET', '/api/v1/models', null, authHeader);
    const caps = await request('GET', '/api/v1/capabilities', null, authHeader);
    if (models.status !== 200 || caps.status !== 200) {
      error('[connect] self-test failed', models.status, caps.status);
      throw new Error('connection_self_test_failed');
    }
    if (!connectionId) throw new Error('connection_activation_response_invalid');
    const activated = await request(
      'POST',
      '/api/v1/agent-connections/' + encodeURIComponent(connectionId) + '/activate',
      {},
      authHeader
    );
    if (activated.status !== 200 || !activated.body || activated.body.ok !== true) {
      error('[connect] activation failed', activated.status, activated.body && activated.body.code);
      throw new Error('connection_activation_failed');
    }

    log('源景 AI 已连接，只读自检通过。当前未生图、未扣费。');
    const result = {
      ok: true,
      connection_id: connectionId,
      credential_path: savedPath,
      self_test: { models: models.status, capabilities: caps.status },
    };
    log(JSON.stringify(result, null, 2));
    return result;
  } catch (err) {
    if (savedPath) removeApiKeyIfMatches(savedPath, token.access_token);
    await abortPending();
    throw err;
  }
}

if (require.main === module) {
  connect().catch((err) => {
    console.error('[connect] fatal', err && err.message ? err.message : err);
    process.exitCode = 1;
  });
}

module.exports = {
  OFFICIAL_VERIFICATION_ORIGINS,
  connect,
  credentialPath,
  openBrowser,
  readExistingCredential,
  removeApiKeyIfMatches,
  resolveVerificationUrl,
  saveApiKey,
  secureWindowsPath,
};
