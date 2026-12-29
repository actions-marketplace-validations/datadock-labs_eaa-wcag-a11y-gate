import { escapeCsvCell } from '../core/utils.js';

const HEADERS = [
  'severity',
  'ruleId',
  'wcag',
  'en301549',
  'family',
  'file',
  'line',
  'message',
  'recommendation',
];

export function formatCsv(report) {
  const rows = [HEADERS.map(escapeCsvCell).join(',')];
  for (const f of report.findings || []) {
    rows.push(
      [
        f.severity || '',
        f.ruleId || '',
        f.wcag || '',
        f.en301549 || '',
        f.family || '',
        f.file || '',
        f.line ?? 1,
        f.message || '',
        f.recommendation || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `${rows.join('\r\n')}\r\n`;
}
