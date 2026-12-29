# Changelog

All notable changes to `@datadock-labs/eaa-wcag-a11y-gate` will be documented in this file.

## [1.0.0] - 2026-12-29

### Added
- Zero-dependency, zero-browser static accessibility auditing engine (`src/core/`) covering HTML, JSX/TSX, Vue, Svelte, Razor/Blazor, Angular templates, and CSS/SCSS.
- 15 deterministic EAA (EN 301 549) & WCAG 2.2 rules (`A11Y-001`..`A11Y-015`).
- VPAT / ACR EAA EN 301 549 evidence reporter (`formatVpat`) supporting Markdown and SHA-256 JSON output (`vpat-file` input / `--vpat` flag).
- Deterministic SARIF 2.1.0, RFC 4180 CSV (CWE-1236 protected), SHA-256 JSON envelope, and GitHub Step Summary Markdown reporters.
- GitHub Marketplace Action `node24` entry point (`bin/action-entry.mjs`, `action.yml`) and standalone CLI (`bin/cli.mjs`).
- Comprehensive `node:test` test suite covering all 15 rules, multi-framework syntax, VPAT/SARIF/CSV/JSON reporters, CLI/Action E2E, and hygiene.
