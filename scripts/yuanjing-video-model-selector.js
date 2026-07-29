'use strict';

const POLICY_VERSION = 'video-model-router-v2';

function text(value) { return String(value || '').trim().toLowerCase(); }
function stringList(value) { return Array.isArray(value) ? value.map(String) : []; }

function normalizeModel(row) {
  return {
    id: String(row && row.id || ''),
    label: String(row && row.label || row && row.id || ''),
    available: row && row.available !== false,
    duration: Number(row && (row.durationSeconds || row.clipDurationSeconds) || 0),
    maxImages: Number(row && row.maxImages || 0),
    qualities: stringList(row && row.qualities),
    aspectRatios: stringList(row && row.aspectRatios),
    referenceModes: stringList(row && (row.referenceModes || row.referenceMode && [row.referenceMode])),
    creativeHub: row && row.creativeHub,
    testOnly: row && row.creativeHubTestOnly === true,
    credits: Number(row && (row.credits || row.recommendedCredits) || 0),
  };
}

function signals(input) {
  const instruction = text(input.instruction);
  return {
    narrative: /(?:故事|叙事|情节|剧情|story|narrative)/i.test(instruction),
    complexMotion: /(?:复杂运镜|快速切换|追踪|环绕|推拉|升格|电影镜头|dolly|tracking|orbit|cinematic)/i.test(instruction),
    editing: /(?:修改|编辑|替换|保持其他不变|继续调整|edit|replace|keep everything else)/i.test(instruction),
    startEnd: /(?:首尾帧|首帧.*尾帧|第一帧.*最后一帧|start.?end|first.?last)/i.test(instruction)
      || input.referenceMode === 'start-end',
    requestedFamily: /(?:omni[\s-]*flash)/i.test(instruction)
      ? 'omni'
      : /(?:sora[\s-]*2?)/i.test(instruction)
        ? 'sora'
        : /(?:veo(?:\s*3(?:\.1)?)?)/i.test(instruction)
          ? 'veo'
          : '',
    assetCount: Math.max(0, Number(input.assetCount || 0)),
    duration: Math.max(0, Number(input.duration || 0)),
    quality: String(input.quality || '').trim(),
    aspectRatio: String(input.aspectRatio || '').trim(),
    preference: String(input.preference || 'balanced').trim().toLowerCase(),
  };
}

function supports(model, wanted, mode) {
  if (!model.available || !model.id || model.testOnly) return false;
  if (mode === 'one-click' && model.creativeHub === false) return false;
  if (wanted.assetCount > 0 && model.maxImages > 0 && wanted.assetCount > model.maxImages) return false;
  if (wanted.quality && model.qualities.length && !model.qualities.includes(wanted.quality)) return false;
  if (wanted.aspectRatio && model.aspectRatios.length && !model.aspectRatios.includes(wanted.aspectRatio)) return false;
  if (wanted.startEnd && !model.referenceModes.includes('start-end')) return false;
  if (mode === 'direct' && wanted.duration > 0 && model.duration > 0 && wanted.duration !== model.duration) return false;
  return true;
}

function matchesRequestedFamily(modelId, requestedFamily) {
  if (!requestedFamily) return true;
  if (requestedFamily === 'veo') return /veo_/.test(modelId);
  if (requestedFamily === 'omni') return /omni_flash/.test(modelId);
  return /sora-2/.test(modelId);
}

function score(model, wanted) {
  let value = 0;
  const reasons = [];
  const id = model.id;
  if (wanted.requestedFamily) {
    value += 1000;
    reasons.push('user_requested_model_family');
  }
  if (wanted.preference === 'economy') {
    value += model.credits > 0 ? Math.max(0, 3000 - model.credits) / 20 : 0;
    if (/veo_3_1-lite/.test(id)) value += 120;
    reasons.push('economy_preference');
  } else if (wanted.preference === 'quality') {
    if (/veo_3_1-fast/.test(id)) value += 120;
    if (model.qualities.includes('1080p')) value += 50;
    reasons.push('quality_preference');
  } else if (wanted.preference === 'fast') {
    if (/veo_3_1-fast/.test(id)) value += 120;
    if (/omni_flash/.test(id)) value += 80;
    reasons.push('fast_preference');
  } else {
    if (/veo_3_1-lite/.test(id)) value += 120;
    if (/veo_3_1-fast/.test(id)) value += 90;
    if (/omni_flash/.test(id)) value += 35;
    if (/sora-2/.test(id)) value += 20;
    reasons.push('veo_first_default');
  }
  if (wanted.startEnd && model.referenceModes.includes('start-end')) {
    value += 300;
    reasons.push('start_end_control');
  }
  if (wanted.editing && /omni_flash/.test(id)) {
    value += 180;
    reasons.push('conversational_editing');
  }
  if (wanted.duration === 12 && /sora-2/.test(id)) {
    value += 170;
    reasons.push('requested_twelve_seconds');
  }
  if ((wanted.complexMotion || wanted.quality === '1080p') && /veo_3_1-fast/.test(id)) {
    value += 150;
    reasons.push(wanted.quality === '1080p' ? 'requested_1080p' : 'complex_camera_motion');
  }
  if (!wanted.complexMotion && wanted.duration === 8 && /veo_3_1-lite/.test(id)) {
    value += 50;
    reasons.push('simple_eight_second_event');
  }
  return { value, reasons: Array.from(new Set(reasons)) };
}

function recommendVideoModel(input) {
  const value = input || {};
  const mode = value.mode === 'one-click' ? 'one-click' : 'direct';
  const wanted = signals(value);
  const rows = (Array.isArray(value.options && value.options.models) ? value.options.models : [])
    .map((item) => normalizeModel(item));
  const supported = rows.filter((row) => supports(row, wanted, mode));
  const familyMatched = supported.filter((row) => matchesRequestedFamily(row.id, wanted.requestedFamily));
  const candidates = familyMatched
    .map((row) => ({ row, scored: score(row, wanted) }))
    .sort((a, b) => b.scored.value - a.scored.value || a.row.credits - b.row.credits || a.row.id.localeCompare(b.row.id));
  if (!candidates.length) {
    const error = new Error(wanted.requestedFamily
      ? 'The explicitly requested video model family does not satisfy the current live specification; re-plan without silently substituting another family'
      : 'No currently available video model satisfies the requested duration, quality, ratio, reference count and reference mode');
    error.code = wanted.requestedFamily ? 'requested_video_model_unavailable' : 'video_model_match_unavailable';
    error.statusCode = 503;
    throw error;
  }
  const selected = candidates[0];
  return {
    ok: true,
    policy_version: POLICY_VERSION,
    mode,
    model: selected.row.id,
    label: selected.row.label,
    duration_seconds: mode === 'direct' ? selected.row.duration || null : wanted.duration || null,
    clip_duration_seconds: mode === 'one-click' ? selected.row.duration || null : null,
    max_images: selected.row.maxImages || null,
    qualities: selected.row.qualities,
    aspect_ratios: selected.row.aspectRatios,
    listed_credits: selected.row.credits || null,
    reason_codes: selected.scored.reasons,
    quote_required: true,
    execution_started: false,
    credits_charged: 0,
  };
}

module.exports = { POLICY_VERSION, normalizeModel, recommendVideoModel };
