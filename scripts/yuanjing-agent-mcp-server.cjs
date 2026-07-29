#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const SERVER_INFO = Object.freeze({ name: 'yuanjing-ai-agent-api', version: '0.1.0' });
const SUPPORTED_PROTOCOL_VERSIONS = Object.freeze([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);

const text = (description, options = {}) => ({ type: 'string', description, ...options });
const integer = (description, options = {}) => ({ type: 'integer', description, ...options });
const object = (properties, required = []) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  ...(required.length ? { required } : {}),
});

const TOOL_SPECS = Object.freeze([
  spec('yuanjing_capabilities_list', 'listCapabilities', 'List Yuanjing capabilities and their planning, standalone and workflow execution status.', object({
    category: text('Optional capability category.'),
    execution_status: text('Deprecated compatibility filter.', { enum: ['available', 'contract_only'] }),
    workflow_execution_status: text('Workflow readiness filter.', { enum: ['enabled', 'disabled', 'contract_only'] }),
    standalone_generation_status: text('Standalone generation status filter.', { enum: ['available', 'disabled', 'not_applicable'] }),
  }), ({ args }) => ({ query: args })),
  spec('yuanjing_capability_get', 'getCapability', 'Read one capability, including its versioned form fields and execution status.', object({ capability_id: text('Capability ID.') }, ['capability_id']), ({ args }) => ({ path: { id: args.capability_id } })),
  spec('yuanjing_capability_map_list', 'listAgentCapabilityMap', 'List the Agent-readable website feature map (Chinese names, aliases, forms, executor bindings). Prefer this before inventing backends.', object({
    category: text('Optional category filter.'),
    website_feature_id: text('Optional website feature id.'),
    q: text('Search Chinese name, alias, or capability id.'),
  }), ({ args }) => ({ query: args })),
  spec('yuanjing_capability_form_get', 'getAgentCapabilityForm', 'Read the conversational form for one mapped capability.', object({ capability_id: text('Capability ID from capability-map.') }, ['capability_id']), ({ args }) => ({ path: { capabilityId: args.capability_id } })),
  spec('yuanjing_playbook_get', 'getAgentPlaybook', 'Read the Agent auth and call-sequence playbook (no secrets).', object({}), () => ({})),
  spec('yuanjing_advisor_intake', 'intakeDeveloperJob', 'No-charge product intake / 识图补表. Never quotes or submits. Ask only returned missing/uncertain fields.', object({ request: { type: 'object', description: 'Exact JobIntakeRequest from Yuanjing OpenAPI.' } }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_site_feature_quote', 'quoteAgentSiteFeature', 'Zero-charge quote for a mapped website site_generate feature (poster/fashion/…). Flag-gated; does not affect ordinary website users.', object({
    feature_id: text('Website feature id such as poster, fashion, selfmedia-article, matting-refine.'),
    request: { type: 'object', description: 'Feature form body including client_request_id and required public fields.' },
  }, ['feature_id', 'request']), ({ args }) => ({ path: { featureId: args.feature_id }, body: args.request })),
  spec('yuanjing_site_feature_submit', 'submitAgentSiteFeature', 'Submit a site feature only after explicit approval of the quote. Echo confirmation_echo from quote. Calling this tool is not itself user confirmation.', object({
    feature_id: text('Website feature id.'),
    request: { type: 'object', description: 'Submit body with confirmed=true, expected_credits, and confirmation_echo from the quote.' },
  }, ['feature_id', 'request']), ({ args }) => ({ path: { featureId: args.feature_id }, body: args.request })),
  spec('yuanjing_video_options', 'getAgentVideoOptions', 'List direct-video models and options. Read-only and zero-charge.', object({}), () => ({})),
  spec('yuanjing_video_quote', 'quoteAgentVideo', 'Create a zero-charge direct-video quote. Never submits or retries.', object({
    request: { type: 'object', description: 'Direct video form using owner-bound asset_ids.' },
  }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_video_submit', 'submitAgentVideo', 'Submit direct video after initial budget approval or a same-task refreshed quote within the approved 30% tolerance. Requires confirmed, exact expected_credits, quote_fingerprint and client_request_id. Terminal refunded failures may be recovered once; uncertain tasks must only be queried.', object({
    request: { type: 'object', description: 'Exact confirmed direct-video request returned by the quote flow.' },
  }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_video_task_get', 'getAgentVideoTask', 'Query an existing direct-video task. Never resubmits.', object({
    job_id: text('Video job/session id.'),
  }, ['job_id']), ({ args }) => ({ path: { jobId: args.job_id } })),
  spec('yuanjing_one_click_video_options', 'getAgentOneClickVideoOptions', 'List one-click-video models and options. Read-only and zero-charge.', object({}), () => ({})),
  spec('yuanjing_one_click_storyboard_quote', 'quoteAgentOneClickStoryboard', 'Create a zero-charge storyboard phase quote. Never submits.', object({
    request: { type: 'object', description: 'One-click storyboard form using owner-bound subject_asset_ids/reference_asset_ids.' },
  }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_one_click_storyboard_submit', 'submitAgentOneClickStoryboard', 'Submit the storyboard phase after initial budget approval or a same-task refreshed quote within the approved 30% tolerance. One deterministic candidate group; a terminal refunded failure may be recovered once.', object({
    request: { type: 'object', description: 'Exact confirmed storyboard request returned by the quote flow.' },
  }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_one_click_render_quote', 'quoteAgentOneClickRender', 'Create a zero-charge final render quote for an approved storyboard.', object({
    request: { type: 'object', description: 'Render form for the existing one-click-video session.' },
  }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_one_click_render_submit', 'submitAgentOneClickRender', 'Submit final rendering after initial budget approval or a same-task refreshed quote within the approved 30% tolerance. A terminal refunded failure may be recovered once.', object({
    request: { type: 'object', description: 'Exact confirmed render request returned by the quote flow.' },
  }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_one_click_video_task_get', 'getAgentOneClickVideoTask', 'Query an existing one-click-video task. Never resubmits.', object({
    job_id: text('One-click-video job/session id.'),
  }, ['job_id']), ({ args }) => ({ path: { jobId: args.job_id } })),
  spec('yuanjing_designers_list', 'listDesigners', 'List summaries of My Designers authorized for the API-key owner.', object({}), () => ({})),
  spec('yuanjing_designer_default', 'getDefaultDesigner', 'Read the owner-authorized default designer summary.', object({}), () => ({})),
  spec('yuanjing_designer_get', 'getDesigner', 'Read one owner-authorized designer summary.', object({ designer_id: text('Designer ID.') }, ['designer_id']), ({ args }) => ({ path: { designerId: args.designer_id } })),
  spec('yuanjing_assets_list', 'listAssets', 'List active image assets owned by the API-key owner.', object({ limit: integer('Maximum results.', { minimum: 1, maximum: 100 }) }), ({ args }) => ({ query: args })),
  spec('yuanjing_asset_get', 'getAsset', 'Read one owner-bound asset record.', object({ asset_id: text('Asset ID.') }, ['asset_id']), ({ args }) => ({ path: { assetId: args.asset_id } })),
  spec('yuanjing_asset_register', 'registerAsset', 'Register an already completed, owner-bound site upload. This does not upload local bytes.', object({ request: { type: 'object', description: 'Exact AssetRegistrationRequest from Yuanjing OpenAPI.' } }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_plan_create', 'planJob', 'Create a non-billable versioned plan and return any missing form fields.', object({ request: { type: 'object', description: 'Exact JobPlanRequest from Yuanjing OpenAPI.' } }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_plan_get', 'getPlan', 'Read the latest version and form state of a plan.', object({ plan_id: text('Plan ID.') }, ['plan_id']), ({ args }) => ({ path: { planId: args.plan_id } })),
  spec('yuanjing_plan_update', 'updatePlanInputs', 'Apply form answers with optimistic version checking. This does not generate or charge.', object({
    plan_id: text('Plan ID.'),
    request: { type: 'object', description: 'Exact PlanInputPatch from Yuanjing OpenAPI.' },
  }, ['plan_id', 'request']), ({ args }) => ({ path: { planId: args.plan_id }, body: args.request })),
  spec('yuanjing_job_create', 'createJob', 'Create a workflow Job from a ready plan. This does not execute generation.', object({ plan_id: text('Ready plan ID.'), client_request_id: text('Stable idempotency ID.') }, ['plan_id', 'client_request_id']), ({ args }) => ({ body: args })),
  spec('yuanjing_jobs_list', 'listJobs', 'List owner-bound workflow Jobs.', object({ limit: integer('Maximum results.', { minimum: 1, maximum: 100 }) }), ({ args }) => ({ query: args })),
  spec('yuanjing_jobs_status_batch', 'getJobStatusesBatch', 'Query up to 100 existing owner-bound workflow Jobs in one read-only request. Missing and non-owned IDs are indistinguishable. Never submits, retries or charges.', object({
    request: { type: 'object', description: 'Exact workflow Job status batch request from Yuanjing OpenAPI.' },
  }, ['request']), ({ args }) => ({ body: args.request })),
  spec('yuanjing_job_get', 'getJob', 'Read one workflow Job and its current status.', object({ job_id: text('Workflow Job ID.') }, ['job_id']), ({ args }) => ({ path: { jobId: args.job_id } })),
  spec('yuanjing_job_outputs', 'listJobOutputs', 'get_results (slots): read every expected/delivered output slot for a workflow Job. Use only response download fields when download is enabled; if download is closed, stop and tell the user. Never invent storage/provider URLs.', object({ job_id: text('Workflow Job ID.') }, ['job_id']), ({ args }) => ({ path: { jobId: args.job_id } })),
  spec('yuanjing_quote_create', 'createJobQuote', 'Create an authoritative, non-reserving quote for a workflow Job.', object({ job_id: text('Workflow Job ID.'), client_request_id: text('Stable idempotency ID.') }, ['job_id', 'client_request_id']), ({ args }) => ({ path: { jobId: args.job_id }, body: { client_request_id: args.client_request_id } })),
  spec('yuanjing_quote_get', 'getQuote', 'Read an authoritative workflow quote.', object({ quote_id: text('Quote ID.') }, ['quote_id']), ({ args }) => ({ path: { quoteId: args.quote_id } })),
  spec('yuanjing_job_submit', 'submitJob', 'Submit an enabled workflow after explicit approval of the exact quote. This can reserve credits and start work. Calling this tool is not itself user confirmation — obtain explicit user approval of the shown quote first.', object({
    job_id: text('Workflow Job ID.'),
    request: { type: 'object', description: 'Exact WorkflowSubmitRequest, including confirmed=true and quote/job/price bindings.' },
  }, ['job_id', 'request']), ({ args }) => ({ path: { jobId: args.job_id }, body: args.request })),
  spec('yuanjing_job_result', 'getJobResult', 'get_results (projection): read the public, owner-bound result projection for a workflow Job (all artifacts). Prefer API response fields for compliant download entry points; never invent storage/provider URLs.', object({ job_id: text('Workflow Job ID.') }, ['job_id']), ({ args }) => ({ path: { jobId: args.job_id } })),
  spec('yuanjing_job_manifest', 'getJobManifest', 'Read the artifact manifest and evidence for a workflow Job.', object({ job_id: text('Workflow Job ID.') }, ['job_id']), ({ args }) => ({ path: { jobId: args.job_id } })),
  spec('yuanjing_artifact_get', 'getJobArtifact', 'Read metadata for one owner-bound workflow artifact.', object({ job_id: text('Workflow Job ID.'), artifact_id: text('Artifact ID.') }, ['job_id', 'artifact_id']), ({ args }) => ({ path: { jobId: args.job_id, artifactId: args.artifact_id } })),
  // Opaque download grants stay on the local CLI + full OpenAPI only (see references/mcp.md).
  spec('yuanjing_custom_skills_list', 'listCustomSkills', 'List owner-bound custom skills available to the API-key owner.', object({}), () => ({})),
  spec('yuanjing_custom_skill_get', 'getCustomSkill', 'Read one owner-bound custom skill summary without private prompts.', object({ custom_skill_id: text('Custom skill ID.') }, ['custom_skill_id']), ({ args }) => ({ path: { skillId: args.custom_skill_id } })),
  spec('yuanjing_models_list', 'listModels', 'List standalone image models and current read-only pricing.', object({}), () => ({})),
  spec('yuanjing_get_balance', 'getBalance', 'get_balance / get_account_summary: read owner credit balance. Surfaces capability_disabled / insufficient scope as-is; never bypasses closed flags.', object({}), () => ({})),
  spec('yuanjing_get_usage', 'getUsage', 'get_usage: read owner usage entries. Requires usage:read. Surfaces capability_disabled / 403 accurately.', object({}), () => ({})),
  spec('yuanjing_image_generate', 'createImageGeneration', 'Submit a standalone image generation only after explicit approval. This can charge credits. Calling this tool is not itself user confirmation.', object({ request: { type: 'object', description: 'Exact GenerationRequest, including confirmed=true and expected_credits.' } }, ['request']), ({ args }) => ({ body: args.request })),
  // Shop Panel paid tools are intentionally omitted: Agent default path is Skill-local references/prompt-presets.md.
  spec('yuanjing_tasks_list', 'listTasks', 'list_tasks: list owner-bound standalone generation tasks. Query only; never resubmits.', object({}), () => ({})),
  spec('yuanjing_task_get', 'getTask', 'get_task / get_results (standalone): query the same task without resubmitting. Returns every result image/slot when present.', object({ task_id: text('Task ID.') }, ['task_id']), ({ args }) => ({ path: { taskId: args.task_id } })),
  spec('yuanjing_task_retry', 'retryTask', 'Start one settlement-backed failed-output retry when the original budget approval covers its net spend within the 30% tolerance; otherwise obtain one new approval.', object({ task_id: text('Original task ID.'), request: { type: 'object', description: 'Exact RetryGenerationRequest, including confirmation and current expected credits.' } }, ['task_id', 'request']), ({ args }) => ({ path: { taskId: args.task_id }, body: args.request })),
]);

function spec(name, operationId, description, inputSchema, buildRequest) {
  return { name, operationId, description, inputSchema, buildRequest };
}

function loadOpenApi(openApiPath) {
  const document = JSON.parse(fs.readFileSync(openApiPath, 'utf8'));
  const operations = new Map();
  for (const [routePath, pathItem] of Object.entries(document.paths || {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const operation = pathItem[method];
      if (operation?.operationId) operations.set(operation.operationId, { method: method.toUpperCase(), routePath });
    }
  }
  for (const tool of TOOL_SPECS) {
    if (!operations.has(tool.operationId)) throw new Error(`OpenAPI operation missing for MCP tool: ${tool.operationId}`);
  }
  return operations;
}

function buildToolDefinitions(openApiPath) {
  const document = JSON.parse(fs.readFileSync(openApiPath, 'utf8'));
  const operations = new Map();
  for (const pathItem of Object.values(document.paths || {})) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const operation = pathItem[method];
      if (operation?.operationId) operations.set(operation.operationId, operation);
    }
  }
  return TOOL_SPECS.map(({ name, operationId, description, inputSchema }) => {
    const operation = operations.get(operationId);
    if (!operation) throw new Error(`OpenAPI operation missing for MCP tool: ${operationId}`);
    const requestSchema = operation.requestBody?.content?.['application/json']?.schema;
    const schema = structuredClone(inputSchema);
    if (schema.properties?.request && requestSchema) schema.properties.request = dereferenceSchema(requestSchema, document);
    return { name, description, inputSchema: schema };
  });
}

function dereferenceSchema(value, document, stack = new Set()) {
  if (Array.isArray(value)) return value.map((item) => dereferenceSchema(item, document, stack));
  if (!value || typeof value !== 'object') return value;
  if (typeof value.$ref === 'string' && value.$ref.startsWith('#/')) {
    if (stack.has(value.$ref)) throw new Error(`Circular OpenAPI schema is not supported: ${value.$ref}`);
    const target = value.$ref.slice(2).split('/').reduce((current, segment) => current?.[segment.replace(/~1/g, '/').replace(/~0/g, '~')], document);
    if (!target) throw new Error(`OpenAPI schema reference not found: ${value.$ref}`);
    return dereferenceSchema(target, document, new Set([...stack, value.$ref]));
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, dereferenceSchema(item, document, stack)]));
}

function resolveConfig(env = process.env) {
  if (!env.YUANJING_API_BASE_URL) throw safeError('api_base_url_missing', 'Configure YUANJING_API_BASE_URL before starting the MCP server.');
  if (!env.YUANJING_API_KEY) throw safeError('api_key_missing', 'Configure YUANJING_API_KEY before starting the MCP server.');
  let baseUrl;
  try { baseUrl = new URL(env.YUANJING_API_BASE_URL); } catch { throw safeError('api_base_url_invalid', 'YUANJING_API_BASE_URL must be a valid URL.'); }
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(baseUrl.hostname);
  if (baseUrl.protocol !== 'https:' && !(baseUrl.protocol === 'http:' && loopback)) {
    throw safeError('api_base_url_insecure', 'Use HTTPS, or HTTP only for an explicit loopback development server.');
  }
  if (baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw safeError('api_base_url_invalid', 'The API base URL cannot contain credentials, query parameters or a fragment.');
  }
  const parsedTimeout = Number.parseInt(env.YUANJING_MCP_TIMEOUT_MS || '30000', 10);
  const timeoutMs = Number.isInteger(parsedTimeout) && parsedTimeout >= 1000 && parsedTimeout <= 120000 ? parsedTimeout : 30000;
  return { baseUrl, apiKey: env.YUANJING_API_KEY, timeoutMs };
}

function createApiClient({ env = process.env, fetchImpl = globalThis.fetch, openApiPath = path.join(__dirname, '..', 'openapi.json') } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('A Fetch-compatible implementation is required.');
  const config = resolveConfig(env);
  const operations = loadOpenApi(openApiPath);
  return async function callOperation(operationId, request = {}) {
    const operation = operations.get(operationId);
    if (!operation) throw safeError('operation_not_allowed', 'This operation is not exposed by the Yuanjing MCP adapter.');
    const route = interpolatePath(operation.routePath, request.path || {});
    const url = new URL(route.replace(/^\//, ''), ensureTrailingSlash(config.baseUrl));
    for (const [key, value] of Object.entries(request.query || {})) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetchImpl(url, {
        method: operation.method,
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${config.apiKey}`,
          ...(request.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        signal: controller.signal,
      });
      const payload = await readJsonResponse(response);
      if (!response.ok) throw apiError(response.status, payload, response.headers, config.apiKey);
      return redactSecret(payload, config.apiKey);
    } catch (error) {
      if (error?.name === 'AbortError') throw safeError('api_timeout', 'The Yuanjing API request timed out. Query the same task or Job before any resubmission.');
      if (error?.safe) throw error;
      throw safeError('api_unreachable', 'The configured Yuanjing API could not be reached.');
    } finally {
      clearTimeout(timeout);
    }
  };
}

function interpolatePath(template, values) {
  return template.replace(/\{([^}]+)\}/g, (_, name) => {
    if (values[name] === undefined || values[name] === null || values[name] === '') throw safeError('invalid_tool_arguments', `Missing required path field: ${name}`);
    return encodeURIComponent(String(values[name]));
  });
}

function ensureTrailingSlash(url) {
  const copy = new URL(url.toString());
  copy.pathname = `${copy.pathname.replace(/\/$/, '')}/`;
  return copy;
}

async function readJsonResponse(response) {
  const type = response.headers?.get?.('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) throw safeError('invalid_api_response', 'The Yuanjing API returned a non-JSON response.');
  try { return await response.json(); } catch { throw safeError('invalid_api_response', 'The Yuanjing API returned invalid JSON.'); }
}

function apiError(status, payload, headers, apiKey) {
  const source = payload && typeof payload === 'object' ? (payload.error || payload) : {};
  const code = typeof source.code === 'string' ? source.code : `http_${status}`;
  const message = typeof source.message === 'string' ? sanitizeErrorMessage(source.message, apiKey) : 'The Yuanjing API rejected the request.';
  const retryHeader = headers?.get?.('retry-after');
  const retryBody = Number(payload && payload.retry_after_seconds);
  const error = safeError(code, message);
  error.status = status;
  error.automatic_paid_retry = false;
  if (Number.isFinite(retryBody) && retryBody > 0) error.retry_after_seconds = Math.trunc(retryBody);
  else if (retryHeader && /^\d+$/.test(retryHeader)) error.retry_after_seconds = Number(retryHeader);
  if (Array.isArray(source.unsupported_fields)) error.unsupported_fields = source.unsupported_fields.filter((item) => typeof item === 'string');
  return error;
}

function sanitizeErrorMessage(message, apiKey) {
  let safe = String(message).slice(0, 500);
  if (apiKey) safe = safe.split(apiKey).join('[redacted]');
  safe = safe.replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [redacted]');
  safe = safe.replace(/https?:\/\/[^\s]+/gi, '[redacted-url]');
  return safe;
}

function redactSecret(value, secret) {
  if (!secret) return value;
  if (typeof value === 'string') return value.split(secret).join('[redacted]');
  if (Array.isArray(value)) return value.map((item) => redactSecret(item, secret));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactSecret(item, secret)]));
}

function safeError(code, message) {
  const error = new Error(message);
  error.code = code;
  error.safe = true;
  return error;
}

function errorPayload(error) {
  return {
    error: {
      code: error?.code || 'mcp_internal_error',
      message: error?.safe ? error.message : 'The Yuanjing MCP adapter failed safely.',
      ...(Number.isInteger(error?.status) ? { status: error.status } : {}),
      ...(Number.isInteger(error?.retry_after_seconds) ? { retry_after_seconds: error.retry_after_seconds } : {}),
      ...(Array.isArray(error?.unsupported_fields) ? { unsupported_fields: error.unsupported_fields } : {}),
    },
  };
}

function createMcpHandler(options = {}) {
  let apiClient;
  let toolDefinitions;
  const getClient = () => (apiClient ||= createApiClient(options));
  const getToolDefinitions = () => (toolDefinitions ||= buildToolDefinitions(options.openApiPath || path.join(__dirname, '..', 'openapi.json')));
  return async function handle(message) {
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return jsonRpcError(message?.id ?? null, -32600, 'Invalid Request');
    if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') return null;
    if (message.method === 'initialize') {
      const requested = message.params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
      return result(message.id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO });
    }
    if (message.method === 'ping') return result(message.id, {});
    if (message.method === 'tools/list') {
      return result(message.id, { tools: getToolDefinitions() });
    }
    if (message.method === 'tools/call') {
      const tool = TOOL_SPECS.find((candidate) => candidate.name === message.params?.name);
      if (!tool) return jsonRpcError(message.id, -32602, 'Unknown tool');
      const args = message.params?.arguments ?? {};
      try {
        validateTopLevelArguments(tool, args);
        const payload = await getClient()(tool.operationId, tool.buildRequest({ args }));
        const structuredContent = { data: payload };
        return result(message.id, { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent, isError: false });
      } catch (error) {
        const structuredContent = errorPayload(error);
        return result(message.id, { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent, isError: true });
      }
    }
    return jsonRpcError(message.id, -32601, 'Method not found');
  };
}

function validateTopLevelArguments(tool, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw safeError('invalid_tool_arguments', 'Tool arguments must be an object.');
  const schema = tool.inputSchema;
  const allowed = new Set(Object.keys(schema.properties || {}));
  const unknown = Object.keys(args).filter((key) => !allowed.has(key));
  if (unknown.length) throw safeError('invalid_tool_arguments', `Unsupported tool argument: ${unknown[0]}`);
  for (const key of schema.required || []) if (args[key] === undefined || args[key] === null || args[key] === '') throw safeError('invalid_tool_arguments', `Missing required tool argument: ${key}`);
}

function result(id, value) { return { jsonrpc: '2.0', id, result: value }; }
function jsonRpcError(id, code, message) { return { jsonrpc: '2.0', id, error: { code, message } }; }

function runStdio(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const handler = createMcpHandler(options);
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let chain = Promise.resolve();
  lines.on('line', (line) => {
    if (!line.trim()) return;
    chain = chain.then(async () => {
      let message;
      try { message = JSON.parse(line); } catch {
        output.write(`${JSON.stringify(jsonRpcError(null, -32700, 'Parse error'))}\n`);
        return;
      }
      let response;
      try { response = await handler(message); } catch { response = jsonRpcError(message.id ?? null, -32603, 'Internal error'); }
      if (response) output.write(`${JSON.stringify(response)}\n`);
    });
  });
  return lines;
}

if (require.main === module) runStdio();

module.exports = {
  SERVER_INFO,
  SUPPORTED_PROTOCOL_VERSIONS,
  TOOL_SPECS,
  buildToolDefinitions,
  createApiClient,
  createMcpHandler,
  resolveConfig,
  runStdio,
};
