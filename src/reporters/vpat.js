import { HONEST_DISCLAIMER, TOOL_NAME, TOOL_VERSION, buildCriteriaMatrix } from '../core/engine.js';
import { escapeMarkdownCell, sha256Hex } from '../core/utils.js';

export function formatVpat(report, { format = 'markdown' } = {}) {
  const mode = String(format || 'markdown').trim().toLowerCase();
  const findings = report.findings || [];
  const counts = report.counts || {};
  const matrix = report.criteriaMatrix || buildCriteriaMatrix(findings);
  const disclaimer = report.automationDisclaimer || HONEST_DISCLAIMER;

  if (mode === 'json') {
    const payload = {
      documentType: 'VPAT-ACR-EAA-EN301549-Static-Evidence',
      standard: 'EN 301 549 V3.2.1 / WCAG 2.2 AA',
      tool: report.tool?.name || TOOL_NAME,
      version: report.tool?.version || TOOL_VERSION,
      status: report.status || 'pass',
      externalEgress: false,
      piiCollected: false,
      automationDisclaimer: disclaimer,
      summarySha256: report.summarySha256 || '',
      counts,
      criteriaMatrix: matrix,
      findings,
    };
    const sha256 = sha256Hex(JSON.stringify(payload));
    return `${JSON.stringify({ ...payload, integrity: { algorithm: 'SHA-256', sha256 } }, null, 2)}\n`;
  }

  const lines = [
    '# Accessibility Conformance Report (VPAT / ACR — EAA EN 301 549 Static Evidence)',
    '',
    `> **Scope Disclosure:** ${disclaimer}`,
    '',
    '## Audit Summary',
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| Tool | \`${escapeMarkdownCell(report.tool?.name || TOOL_NAME)}\` v${escapeMarkdownCell(report.tool?.version || TOOL_VERSION)} |`,
    `| Standard | EN 301 549 V3.2.1 / WCAG 2.2 AA |`,
    `| Automated Gate Status | **${String(report.status || 'pass').toUpperCase()}** |`,
    `| Files Scanned | ${counts.filesScanned ?? 0} |`,
    `| Errors / Warnings / Notes | ${counts.errors ?? 0} / ${counts.warnings ?? 0} / ${counts.notes ?? 0} (Total: ${counts.total ?? findings.length}) |`,
    `| External Egress / PII | \`false\` / \`false\` |`,
    `| SHA-256 Digest | \`${escapeMarkdownCell(report.summarySha256 || '')}\` |`,
    '',
    '## EN 301 549 / WCAG 2.2 Automated Conformance Matrix',
    '',
    '| Rule | Criterion | WCAG | Level | EN 301 549 | Automated Result | Conformance Status |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const row of matrix) {
    lines.push(
      `| \`${row.ruleId}\` | ${escapeMarkdownCell(row.title)} | ${escapeMarkdownCell(row.wcag)} | ${escapeMarkdownCell(row.level)} | ${escapeMarkdownCell(row.en301549)} | ${escapeMarkdownCell(row.automatedResult)} | ${escapeMarkdownCell(row.conformanceStatus)} (manual check required) |`,
    );
  }

  lines.push('', '## Detailed Automated Findings', '');
  if (findings.length === 0) {
    lines.push(
      'No automated static accessibility issues detected. Manual assistive-technology verification remains required before making any legal conformance claim.',
    );
  } else {
    lines.push('| Severity | Rule | WCAG / EN 301 549 | Location | Message | Recommendation |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const f of findings) {
      lines.push(
        `| ${escapeMarkdownCell(f.severity)} | \`${escapeMarkdownCell(f.ruleId)}\` | ${escapeMarkdownCell(f.wcag)} / ${escapeMarkdownCell(f.en301549)} | \`${escapeMarkdownCell(f.file)}:${f.line || 1}\` | ${escapeMarkdownCell(f.message)} | ${escapeMarkdownCell(f.recommendation)} |`,
      );
    }
  }

  return `${lines.join('\n')}\n`;
}
