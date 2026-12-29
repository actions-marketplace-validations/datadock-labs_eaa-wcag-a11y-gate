import { resolveConfig, shouldFailGate } from './config.js';
import {
  ALL_RULES,
  HONEST_DISCLAIMER,
  RULES,
  scanCssContent,
  scanMarkupContent,
} from './rules/index.js';
import { classifyFile } from './scanner.js';
import {
  canonicalStringify,
  normalizeLineEndings,
  sha256Hex,
  sortFindings,
  toPosixPath,
} from './utils.js';

export const TOOL_NAME = 'eaa-wcag-a11y-gate';
export const TOOL_DISPLAY_NAME = 'EAA (EN 301 549) & WCAG 2.2 Static Accessibility Gate';
export const TOOL_VERSION = '1.0.0';
export const TOOL_URI = 'https://github.com/datadock-labs/eaa-wcag-a11y-gate';
export const PRIVACY_URI = 'https://datadock-labs.github.io/privacy/github-eaa-wcag-a11y-gate.html';

export { ALL_RULES, HONEST_DISCLAIMER, RULES };

export function buildCriteriaMatrix(findings = []) {
  const countsByRule = new Map();
  for (const f of findings) {
    countsByRule.set(f.ruleId, (countsByRule.get(f.ruleId) || 0) + 1);
  }
  return RULES.map((rule) => {
    const count = countsByRule.get(rule.id) || 0;
    return {
      ruleId: rule.id,
      title: rule.title,
      wcag: rule.wcag,
      level: rule.level,
      standard: rule.standard,
      en301549: rule.en301549,
      findingsCount: count,
      automatedResult: count === 0 ? 'Pass (0 findings)' : `Fail (${count} finding${count === 1 ? '' : 's'})`,
      conformanceStatus: count === 0 ? 'Supports (automated check)' : 'Does Not Support',
    };
  });
}

function runRulesOnFile(kind, relPath, content, config) {
  if (kind === 'css') {
    return scanCssContent(relPath, content);
  }
  if (['html', 'jsx', 'tsx', 'vue', 'svelte', 'razor', 'angular'].includes(kind)) {
    return scanMarkupContent(relPath, content, {
      kind,
      requireMainLandmark: config.requireMainLandmark,
      requireSkipLink: config.requireSkipLink,
      requireTableScope: config.requireTableScope,
    });
  }
  return [];
}

function applyPolicy(findings, config) {
  const disabled = new Set((config.disableRules || []).map((r) => String(r).toUpperCase()));
  const sevOverrides = config.ruleSeverities || {};
  const out = [];
  for (const f of findings) {
    if (disabled.has(f.ruleId)) continue;
    const override = sevOverrides[f.ruleId];
    if (override === 'off') continue;
    out.push({ ...f, severity: override || f.severity });
  }
  return sortFindings(out);
}

export function runPolicyGate(scanResult, config = {}) {
  const start = Date.now();
  const resolvedConfig = {
    failOn: config.failOn || 'error',
    strict: Boolean(config.strict),
    requireMainLandmark: config.requireMainLandmark !== false,
    requireSkipLink: config.requireSkipLink !== false,
    requireTableScope: config.requireTableScope !== false,
    disableRules: config.disableRules || [],
    ruleSeverities: config.ruleSeverities || {},
  };

  const disabled = new Set(resolvedConfig.disableRules.map((r) => String(r).toUpperCase()));
  const rulesEvaluated = RULES
    .filter((r) => !disabled.has(r.id) && resolvedConfig.ruleSeverities[r.id] !== 'off')
    .map((r) => r.id);

  const rawFindings = [];
  let filesScanned = 0;

  for (const file of scanResult.files || []) {
    if (file.isBinary || file.skippedLarge || !file.kind || file.kind === 'ignore') continue;
    filesScanned += 1;
    rawFindings.push(...runRulesOnFile(file.kind, file.path, file.content, resolvedConfig));
  }

  const findings = applyPolicy(rawFindings, resolvedConfig);

  let errors = 0;
  let warnings = 0;
  let notes = 0;
  for (const f of findings) {
    if (f.severity === 'error') errors += 1;
    else if (f.severity === 'warning') warnings += 1;
    else notes += 1;
  }

  const failed = shouldFailGate({
    errors,
    warnings,
    failOn: resolvedConfig.failOn,
    strict: resolvedConfig.strict,
  });

  const counts = {
    filesScanned,
    errors,
    warnings,
    notes,
    total: findings.length,
  };

  const criteriaMatrix = buildCriteriaMatrix(findings);

  const summarySha256 = sha256Hex(
    canonicalStringify({
      tool: TOOL_NAME,
      version: TOOL_VERSION,
      status: failed ? 'fail' : 'pass',
      counts,
      findings: findings.map((f) => ({
        ruleId: f.ruleId,
        severity: f.severity,
        file: f.file,
        line: f.line,
        message: f.message,
      })),
    }),
  );

  return {
    tool: {
      name: TOOL_NAME,
      displayName: TOOL_DISPLAY_NAME,
      version: TOOL_VERSION,
      informationUri: TOOL_URI,
      privacyUri: PRIVACY_URI,
    },
    status: failed ? 'fail' : 'pass',
    failed,
    failOn: resolvedConfig.failOn,
    strict: resolvedConfig.strict,
    externalEgress: false,
    piiCollected: false,
    automationDisclaimer: HONEST_DISCLAIMER,
    rulesEvaluated,
    counts,
    criteriaMatrix,
    summarySha256,
    durationMs: Date.now() - start,
    findings,
  };
}

export function scanContent(
  relPath,
  content,
  { kind = 'auto', rootDir = process.cwd(), configPath = '', overrides = {} } = {},
) {
  const config = resolveConfig({ rootDir, configPath, overrides });
  const posixRel = toPosixPath(relPath || 'index.html');
  const normalized = normalizeLineEndings(content);
  const resolvedKind = kind && kind !== 'auto' ? String(kind).toLowerCase() : classifyFile(posixRel);
  const effectiveKind = resolvedKind === 'ignore' ? 'html' : resolvedKind;

  return runPolicyGate(
    {
      mode: 'scan',
      rootDir,
      files: [{ path: posixRel, content: normalized, kind: effectiveKind, isBinary: false, skippedLarge: false }],
    },
    config,
  );
}

export function listRules({ family = '' } = {}) {
  const filter = String(family || '').trim().toLowerCase();
  const rules = filter ? RULES.filter((r) => r.family === filter) : RULES;
  return {
    tool: TOOL_NAME,
    version: TOOL_VERSION,
    externalEgress: false,
    total: rules.length,
    rules: rules.map((r) => ({ ...r })),
  };
}
