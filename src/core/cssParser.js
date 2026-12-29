import { buildLineIndex, offsetToLineCol } from './utils.js';

function stripCssCommentsPreserveNewlines(source) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < source.length) {
    const ch = source[i];
    if (inSingle) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      for (let k = i; k < stop; k += 1) {
        out += source[k] === '\n' ? '\n' : ' ';
      }
      i = stop;
      continue;
    }

    if (ch === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i + 2);
      const stop = end === -1 ? source.length : end;
      for (let k = i; k < stop; k += 1) {
        out += ' ';
      }
      i = stop;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function resolveSelector(parentSelector, rawSelector) {
  const child = rawSelector.trim().replace(/\s+/g, ' ');
  if (!parentSelector) return child;
  if (child.startsWith('@')) return child;
  if (child.includes('&')) {
    return child.replace(/&/g, parentSelector);
  }
  return `${parentSelector} ${child}`;
}

function parseDeclarations(rawBody, bodyOffset, lineStarts, baseLineOffset) {
  const declarations = [];
  let cursor = 0;

  while (cursor < rawBody.length) {
    const semi = rawBody.indexOf(';', cursor);
    const chunkEnd = semi === -1 ? rawBody.length : semi;
    const chunk = rawBody.slice(cursor, chunkEnd);
    const colon = chunk.indexOf(':');
    if (colon > 0) {
      const propRaw = chunk.slice(0, colon);
      const prop = propRaw.trim().toLowerCase();
      const value = chunk.slice(colon + 1).trim();
      if (prop && value && /^[a-z-]+$/i.test(prop)) {
        const leadingWs = propRaw.length - propRaw.trimStart().length;
        const pos = offsetToLineCol(lineStarts, bodyOffset + cursor + leadingWs);
        declarations.push({
          property: prop,
          value,
          line: pos.line + baseLineOffset,
          column: pos.column,
        });
      }
    }
    if (semi === -1) break;
    cursor = semi + 1;
  }

  return declarations;
}

export function parseCssRules(source, { startLine = 1 } = {}) {
  const cleaned = stripCssCommentsPreserveNewlines(source);
  const lineStarts = buildLineIndex(cleaned);
  const baseLineOffset = Math.max(0, startLine - 1);
  const rules = [];

  function walkBlock(startIdx, endIdx, parentSelector) {
    let i = startIdx;
    let preludeStart = startIdx;

    while (i < endIdx) {
      const ch = cleaned[i];
      if (ch === '{') {
        const header = cleaned.slice(preludeStart, i).trim();
        let depth = 1;
        let j = i + 1;
        let quote = '';
        while (j < endIdx && depth > 0) {
          const c = cleaned[j];
          if (quote) {
            if (c === '\\') {
              j += 2;
              continue;
            }
            if (c === quote) quote = '';
            j += 1;
            continue;
          }
          if (c === '"' || c === "'") {
            quote = c;
            j += 1;
            continue;
          }
          if (c === '{') depth += 1;
          else if (c === '}') depth -= 1;
          j += 1;
        }
        const blockEnd = depth === 0 ? j - 1 : endIdx;

        if (/^@(media|supports|layer|container|scope)\b/i.test(header)) {
          walkBlock(i + 1, blockEnd, parentSelector);
        } else if (/^@(keyframes|font-face|charset|import|namespace)\b/i.test(header)) {
          // Non-selector at-rules
        } else if (header) {
          const lastSemi = header.lastIndexOf(';');
          const cleanHeader = lastSemi >= 0 ? header.slice(lastSemi + 1).trim() : header;
          const selOffset = lastSemi >= 0 ? preludeStart + lastSemi + 1 : preludeStart;
          const selPos = offsetToLineCol(lineStarts, selOffset);

          const fullSelectors = cleanHeader
            .split(',')
            .map((s) => resolveSelector(parentSelector, s))
            .filter(Boolean);

          const decls = [];
          let k = i + 1;
          let segStart = i + 1;
          while (k < blockEnd) {
            if (cleaned[k] === '{') {
              const beforeNested = cleaned.slice(segStart, k);
              const semiIdx = beforeNested.lastIndexOf(';');
              if (semiIdx >= 0) {
                const declSlice = beforeNested.slice(0, semiIdx + 1);
                decls.push(...parseDeclarations(declSlice, segStart, lineStarts, baseLineOffset));
                segStart += semiIdx + 1;
              }
              let nd = 1;
              let q = '';
              let nj = k + 1;
              while (nj < blockEnd && nd > 0) {
                const nc = cleaned[nj];
                if (q) {
                  if (nc === '\\') {
                    nj += 2;
                    continue;
                  }
                  if (nc === q) q = '';
                  nj += 1;
                  continue;
                }
                if (nc === '"' || nc === "'") {
                  q = nc;
                  nj += 1;
                  continue;
                }
                if (nc === '{') nd += 1;
                else if (nc === '}') nd -= 1;
                nj += 1;
              }
              const nestedHeader = cleaned.slice(segStart, k).trim();
              const nestedEnd = nd === 0 ? nj - 1 : blockEnd;
              const parentForChild = fullSelectors[0] || parentSelector;
              if (/^@(media|supports|layer|container|scope)\b/i.test(nestedHeader)) {
                walkBlock(k + 1, nestedEnd, parentForChild);
              } else if (nestedHeader) {
                const nestedSelectors = nestedHeader
                  .split(',')
                  .map((s) => resolveSelector(parentForChild, s))
                  .filter(Boolean);
                const nestedDecls = parseDeclarations(
                  cleaned.slice(k + 1, nestedEnd),
                  k + 1,
                  lineStarts,
                  baseLineOffset,
                );
                if (nestedDecls.length > 0) {
                  const nPos = offsetToLineCol(lineStarts, segStart);
                  rules.push({
                    selector: nestedSelectors.join(', '),
                    selectors: nestedSelectors,
                    declarations: nestedDecls,
                    line: nPos.line + baseLineOffset,
                    column: nPos.column,
                  });
                }
              }
              k = nj;
              segStart = nj;
              continue;
            }
            k += 1;
          }
          if (segStart < blockEnd) {
            decls.push(
              ...parseDeclarations(cleaned.slice(segStart, blockEnd), segStart, lineStarts, baseLineOffset),
            );
          }

          if (decls.length > 0) {
            rules.push({
              selector: fullSelectors.join(', '),
              selectors: fullSelectors,
              declarations: decls,
              line: selPos.line + baseLineOffset,
              column: selPos.column,
            });
          }
        }

        i = j;
        preludeStart = j;
        continue;
      }
      i += 1;
    }
  }

  walkBlock(0, cleaned.length, '');
  return rules;
}

export function parseCssPxValue(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\s*!important\s*$/i, '').trim().toLowerCase();
  const match = cleaned.match(/^(\d+(?:\.\d+)?)px$/);
  if (match) return Number.parseFloat(match[1]);
  const remMatch = cleaned.match(/^(\d+(?:\.\d+)?)rem$/);
  if (remMatch) return Number.parseFloat(remMatch[1]) * 16;
  return null;
}
