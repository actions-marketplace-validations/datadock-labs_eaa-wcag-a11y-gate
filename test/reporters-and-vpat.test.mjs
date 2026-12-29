import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  SARIF_VERSION,
  formatCsv,
  formatJson,
  formatMarkdown,
  formatSarif,
  formatVpat,
  scanContent,
} from '../src/index.js';

describe('Reporters & VPAT / ACR Evidence (SARIF, CSV, JSON, Markdown, VPAT)', () => {
  const sampleReport = scanContent(
    'app/checkout.html',
    '<!doctype html><html><head></head><body><img src="x.png"><iframe src="https://pay.example"></iframe></body></html>',
  );

  it('formats valid SARIF 2.1.0 with WCAG/EN 301 549 metadata and zero egress flag', () => {
    const sarif = JSON.parse(formatSarif(sampleReport));
    assert.equal(sarif.version, SARIF_VERSION);
    assert.equal(sarif.runs.length, 1);
    assert.equal(sarif.runs[0].properties.externalEgress, false);
    assert.equal(sarif.runs[0].properties.piiCollected, false);
    assert.ok(sarif.runs[0].tool.driver.rules.length === 15);
    assert.ok(sarif.runs[0].results.length >= 4);
    assert.ok(sarif.runs[0].results.every((r) => r.locations[0].physicalLocation.artifactLocation.uri === 'app/checkout.html'));
  });

  it('formats deterministic SHA-256 JSON integrity envelope', () => {
    const jsonText = formatJson(sampleReport);
    const parsed = JSON.parse(jsonText);
    assert.equal(parsed.integrity.algorithm, 'SHA-256');
    assert.match(parsed.integrity.sha256, /^[0-9a-f]{64}$/);
    const withoutIntegrity = { ...parsed };
    delete withoutIntegrity.integrity;
    const expected = crypto.createHash('sha256').update(JSON.stringify(withoutIntegrity)).digest('hex');
    assert.equal(parsed.integrity.sha256, expected);
  });

  it('formats RFC 4180 CRLF CSV and neutralizes formula injection (CWE-1236)', () => {
    const csv = formatCsv(sampleReport);
    assert.ok(csv.includes('\r\n'));
    assert.ok(csv.startsWith('severity,ruleId,wcag,en301549,family,file,line,message,recommendation\r\n'));

    const formulaReport = {
      ...sampleReport,
      findings: [{ ...sampleReport.findings[0], message: '=CMD|evil' }],
    };
    const safeCsv = formatCsv(formulaReport);
    assert.ok(safeCsv.includes("'=CMD|evil"));
  });

  it('formats GitHub Step Summary Markdown with SHA-256 digest and findings table', () => {
    const md = formatMarkdown(sampleReport);
    assert.ok(md.includes('EAA (EN 301 549) & WCAG 2.2 Static Accessibility Gate'));
    assert.ok(md.includes('**FAIL**'));
    assert.ok(md.includes('SHA-256 Digest'));
    assert.ok(md.includes('A11Y-001'));
  });

  it('formats VPAT / ACR EN 301 549 evidence in Markdown with scope disclaimer and 15-rule matrix', () => {
    const vpatMd = formatVpat(sampleReport, { format: 'markdown' });
    assert.ok(vpatMd.includes('VPAT / ACR'));
    assert.ok(vpatMd.includes('EN 301 549'));
    assert.ok(vpatMd.includes('Scope Disclosure'));
    assert.ok(vpatMd.includes('Does Not Support'));
    assert.ok(vpatMd.includes('Supports (automated check)'));
    assert.ok(vpatMd.includes('A11Y-015'));
  });

  it('formats VPAT / ACR EN 301 549 evidence in JSON with SHA-256 integrity block', () => {
    const vpatJson = JSON.parse(formatVpat(sampleReport, { format: 'json' }));
    assert.equal(vpatJson.documentType, 'VPAT-ACR-EAA-EN301549-Static-Evidence');
    assert.equal(vpatJson.criteriaMatrix.length, 15);
    assert.equal(vpatJson.externalEgress, false);
    assert.equal(vpatJson.integrity.algorithm, 'SHA-256');
    assert.match(vpatJson.integrity.sha256, /^[0-9a-f]{64}$/);
  });

  it('produces passing Markdown and VPAT when zero findings exist', () => {
    const clean = scanContent(
      'clean.html',
      '<!doctype html><html lang="en"><head><title>Home</title></head><body><main><h1>Welcome</h1></main></body></html>',
    );
    assert.equal(clean.status, 'pass');
    assert.ok(formatMarkdown(clean).includes('**PASS**'));
    assert.ok(formatVpat(clean).includes('No automated static accessibility issues detected'));
  });
});
