# EAA (EN 301 549) & WCAG 2.2 Static Accessibility Gate

Zero-browser, `<1s` static accessibility gate for **European Accessibility Act (EAA / EN 301 549)** and **WCAG 2.2** across **HTML, JSX/TSX, Vue, Svelte, Razor/Blazor, Angular templates, and CSS/SCSS**.

- **Zero runtime/dev dependencies** (`dependencies: {}`, `devDependencies: {}`)
- **Zero headless browsers** — no Chromium, Playwright, or Puppeteer download required
- **Zero API keys, zero network egress, zero telemetry** (`externalEgress: false`, `piiCollected: false`)
- **15 deterministic rules (`A11Y-001`..`A11Y-015`)** mapped to WCAG 2.1/2.2 and EN 301 549 clauses
- **VPAT / ACR EAA EN 301 549 Evidence export** (`vpat-file` in Markdown or SHA-256 JSON)
- **Deterministic CI outputs**: SARIF 2.1.0, GitHub Step Summary Markdown + SHA-256 digest, SHA-256 JSON envelope, and RFC 4180 CSV (with CWE-1236 formula neutralization)

> **Scope Disclosure:** Automated static checks cover ~30–50% of WCAG 2.1/2.2 AA & EN 301 549 criteria; manual assistive-technology testing (screen reader, keyboard flow, rendered color contrast, and cognitive clarity) remains required for legal conformance.

## GitHub Action Usage (`node24`)

```yaml
name: Accessibility Gate

on:
  pull_request:

jobs:
  a11y-gate:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      security-events: write
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false

      - uses: datadock-labs/eaa-wcag-a11y-gate@v1
        with:
          path: src
          fail-on: error
          sarif-file: a11y.sarif
          csv-file: a11y.csv
          json-file: a11y.json
          vpat-file: vpat-en301549.md
          write-summary: "true"

      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: a11y.sarif
```

### Inputs

| Input | Default | Description |
| --- | --- | --- |
| `path` | `.` | Directory to scan relative to workspace root (or absolute path). |
| `fail-on` | `error` | Failure threshold: `error`, `warning`, or `none`. |
| `strict` | `false` | Fail on warnings as well as errors (`true`/`false`). |
| `config` | `""` | Optional path to `.datadock-policy.json`. |
| `disable-rules` | `""` | Comma-separated rule IDs to disable (e.g. `A11Y-007,A11Y-009`). |
| `sarif-file` | `""` | Output path for SARIF 2.1.0 report. |
| `csv-file` | `""` | Output path for RFC 4180 CSV report. |
| `json-file` | `""` | Output path for deterministic SHA-256 JSON report envelope. |
| `vpat-file` | `""` | Output path for VPAT / ACR EAA EN 301 549 evidence (`.md` or `.json`). |
| `write-summary` | `true` | Write Markdown summary table + SHA-256 digest to `GITHUB_STEP_SUMMARY`. |

### Outputs

| Output | Description |
| --- | --- |
| `status` | `pass` or `fail`. |
| `errors` | Total error-level findings. |
| `warnings` | Total warning-level findings. |
| `total` | Total findings across all severities. |
| `sarif-file` | Written SARIF 2.1.0 report path, if requested. |
| `vpat-file` | Written VPAT / ACR evidence file path, if requested. |

## Standalone CLI Usage

```bash
# Scan templates, components, and stylesheets
node bin/cli.mjs scan ./src

# Generate SARIF 2.1.0, CSV, JSON, and VPAT/ACR Markdown evidence
node bin/cli.mjs scan ./src --sarif a11y.sarif --csv a11y.csv --json-file a11y.json --vpat vpat.md

# Strict mode (fail on warnings too) with rule override
node bin/cli.mjs scan ./src --strict --disable-rules A11Y-009

# List all 15 deterministic rules as JSON
node bin/cli.mjs rules --json
```

Exit codes: `0` pass · `1` policy violation exceeded threshold · `2` usage/config/runtime error.

## Rules (`A11Y-001`..`A11Y-015`)

| Rule ID | WCAG | EN 301 549 | Severity | Description |
| --- | --- | --- | --- | --- |
| `A11Y-001` | 3.1.1 | 9.3.1.1 | `error` | Missing or invalid BCP 47 `lang` attribute on `<html>`. |
| `A11Y-002` | 2.4.2 | 9.2.4.2 | `error` | Missing or empty `<title>` in HTML document. |
| `A11Y-003` | 1.1.1 | 9.1.1.1 | `error` | `<img>` missing `alt` or informative `<svg>` missing accessible name (`<title>` / `aria-label`). |
| `A11Y-004` | 1.3.1 / 3.3.2 | 9.1.3.1 | `error` | `<input>`, `<select>`, or `<textarea>` missing `<label>`, `aria-label`, or `aria-labelledby`. |
| `A11Y-005` | 4.1.2 / 2.4.4 | 9.4.1.2 | `error` | Empty `<button>` or `<a>` icon-only control without accessible name. |
| `A11Y-006` | 2.1.1 | 9.2.1.1 | `error` | Clickable `<div>`/`<span>` without `role`, `tabIndex`, and keyboard handler (`onKeyDown`/`onKeyUp`). |
| `A11Y-007` | 2.4.3 | 9.2.4.3 | `warning` | Positive `tabindex > 0` disrupting natural keyboard focus order. |
| `A11Y-008` | 1.3.1 / 2.4.6 | 9.1.3.1 | `warning` | Skipped heading level (e.g. `<h1>` -> `<h3>`) or multiple `<h1>` elements. |
| `A11Y-009` | 2.4.1 | 9.2.4.1 | `warning` | Missing `<main>` landmark (`role="main"`) or skip-to-content link in full HTML documents. |
| `A11Y-010` | 1.4.4 | 9.1.4.4 | `error` | Viewport zoom lock (`user-scalable=no` or `maximum-scale < 2`). |
| `A11Y-011` | 2.4.7 / 2.4.11 | 9.2.4.7 | `error` | `outline: none` / `outline: 0` without a visible `:focus-visible` replacement. |
| `A11Y-012` | 1.2.2 / 1.4.2 | 9.1.2.2 | `error` | `<video>` missing `<track kind="captions">` or `<video>`/`<audio>` `autoplay` without `muted`. |
| `A11Y-013` | 1.3.1 | 9.1.3.1 | `warning` | Data `<table>` missing `<th>` header cells or `<th>` missing `scope` attribute. |
| `A11Y-014` | 4.1.2 | 9.4.1.2 | `error` | Invalid WAI-ARIA `role` or `aria-*` attribute, or `aria-hidden="true"` on a focusable element. |
| `A11Y-015` | 4.1.2 | 9.4.1.2 | `error` | `<iframe>` missing non-empty `title` attribute. |

## Privacy & Security

This action runs 100% locally inside your GitHub Actions runner with zero outbound network requests, zero API keys, and zero telemetry. Read the full privacy policy at [https://datadock-labs.github.io/privacy/github-eaa-wcag-a11y-gate.html](https://datadock-labs.github.io/privacy/github-eaa-wcag-a11y-gate.html).

## License

MIT — Copyright (c) 2026 DataDock Labs.
