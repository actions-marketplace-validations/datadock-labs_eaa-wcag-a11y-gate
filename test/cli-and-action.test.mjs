import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'cli.mjs');
const ACTION_PATH = path.join(REPO_ROOT, 'bin', 'action-entry.mjs');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeRel(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

function runNode(scriptPath, args = [], env = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

function parseGitHubOutput(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const eq = line.indexOf('=');
    if (eq > 0) out[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return out;
}

describe('CLI & GitHub Action E2E (M55)', () => {
  it('CLI: --help, --version, and rules --json expose all 15 A11Y rules', () => {
    const help = runNode(CLI_PATH, ['--help']);
    assert.equal(help.status, 0);
    assert.ok(help.stdout.includes('EAA (EN 301 549) & WCAG 2.2 Static Accessibility Gate'));

    const ver = runNode(CLI_PATH, ['--version']);
    assert.equal(ver.status, 0);
    assert.equal(ver.stdout.trim(), '1.0.0');

    const rules = runNode(CLI_PATH, ['rules', '--json']);
    assert.equal(rules.status, 0);
    const list = JSON.parse(rules.stdout);
    assert.equal(list.length, 15);
    assert.equal(list[0].id, 'A11Y-001');
    assert.equal(list[14].id, 'A11Y-015');
  });

  it('CLI: scan passes on clean site (0), fails on error (1), supports --strict, --fail-on none, and --disable-rules', () => {
    const tmp = makeTempDir('a11y-cli-');
    try {
      writeRel(
        tmp,
        'index.html',
        '<!doctype html><html lang="en"><head><title>App</title></head><body><main><h1>App</h1></main></body></html>',
      );
      assert.equal(runNode(CLI_PATH, ['scan', tmp]).status, 0);

      writeRel(tmp, 'warn.html', '<button tabindex="2">Go</button>');
      assert.equal(runNode(CLI_PATH, ['scan', tmp]).status, 0);
      assert.equal(runNode(CLI_PATH, ['scan', tmp, '--strict']).status, 1);

      writeRel(tmp, 'err.html', '<img src="hero.png">');
      assert.equal(runNode(CLI_PATH, ['scan', tmp]).status, 1);
      assert.equal(runNode(CLI_PATH, ['scan', tmp, '--fail-on', 'none']).status, 0);
      assert.equal(runNode(CLI_PATH, ['scan', tmp, '--disable-rules', 'A11Y-003']).status, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('CLI: writes SARIF, CSV, JSON, and VPAT (.md and .json) artifacts', () => {
    const tmp = makeTempDir('a11y-artifacts-');
    try {
      writeRel(tmp, 'page.html', '<img src="x.png">');
      const sarif = path.join(tmp, 'out.sarif');
      const csv = path.join(tmp, 'out.csv');
      const jsonFile = path.join(tmp, 'out.json');
      const vpatMd = path.join(tmp, 'vpat.md');

      const res = runNode(CLI_PATH, [
        'scan', tmp,
        '--sarif', sarif,
        '--csv', csv,
        '--json-file', jsonFile,
        '--vpat', vpatMd,
        '--json',
      ]);
      assert.equal(res.status, 1);
      assert.equal(JSON.parse(res.stdout).status, 'fail');
      assert.equal(JSON.parse(fs.readFileSync(sarif, 'utf8')).version, '2.1.0');
      assert.ok(fs.readFileSync(csv, 'utf8').includes('A11Y-003'));
      assert.equal(JSON.parse(fs.readFileSync(jsonFile, 'utf8')).integrity.algorithm, 'SHA-256');
      assert.ok(fs.readFileSync(vpatMd, 'utf8').includes('EN 301 549'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('CLI: returns exit code 2 on unknown command, unknown flag, or missing config', () => {
    assert.equal(runNode(CLI_PATH, ['bogus']).status, 2);
    assert.equal(runNode(CLI_PATH, ['--not-a-flag']).status, 2);
    assert.equal(runNode(CLI_PATH, ['scan', '.', '--config', 'nonexistent.json']).status, 2);
  });

  it('Action: writes GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, annotations, SARIF, CSV, JSON, and VPAT file', () => {
    const tmp = makeTempDir('a11y-action-');
    try {
      writeRel(tmp, 'src/login.html', '<form><input type="password"><button></button></form>');
      const outputPath = path.join(tmp, 'gh-output.txt');
      const summaryPath = path.join(tmp, 'gh-summary.md');

      const res = runNode(ACTION_PATH, [], {
        GITHUB_WORKSPACE: tmp,
        INPUT_PATH: 'src',
        INPUT_FAIL_ON: 'error',
        INPUT_SARIF_FILE: 'reports/a11y.sarif',
        INPUT_CSV_FILE: 'reports/a11y.csv',
        INPUT_JSON_FILE: 'reports/a11y.json',
        INPUT_VPAT_FILE: 'reports/vpat.json',
        INPUT_WRITE_SUMMARY: 'true',
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
      });

      assert.equal(res.status, 1);
      assert.ok(res.stdout.includes('::error file=login.html'));
      const outputs = parseGitHubOutput(fs.readFileSync(outputPath, 'utf8'));
      assert.equal(outputs.status, 'fail');
      assert.equal(outputs.errors, '2');
      assert.equal(outputs['sarif-file'], 'reports/a11y.sarif');
      assert.equal(outputs['vpat-file'], 'reports/vpat.json');
      assert.ok(fs.readFileSync(summaryPath, 'utf8').includes('SHA-256 Digest'));
      assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'reports/vpat.json'), 'utf8')).criteriaMatrix.length, 15);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Action: passes cleanly (exit 0) when repository has zero violations', () => {
    const tmp = makeTempDir('a11y-action-pass-');
    try {
      writeRel(
        tmp,
        'index.html',
        '<!doctype html><html lang="en"><head><title>Clean</title></head><body><main><h1>Clean</h1></main></body></html>',
      );
      const outputPath = path.join(tmp, 'gh-output.txt');
      const res = runNode(ACTION_PATH, [], {
        GITHUB_WORKSPACE: tmp,
        INPUT_PATH: '.',
        GITHUB_OUTPUT: outputPath,
      });
      assert.equal(res.status, 0);
      const outputs = parseGitHubOutput(fs.readFileSync(outputPath, 'utf8'));
      assert.equal(outputs.status, 'pass');
      assert.equal(outputs.total, '0');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
