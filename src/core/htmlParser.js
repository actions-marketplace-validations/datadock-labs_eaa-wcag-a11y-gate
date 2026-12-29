import { buildLineIndex, offsetToLineCol } from './utils.js';

const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const RAW_TEXT_ELEMENTS = new Set(['script', 'style']);

function readBalancedBraces(text, startIdx) {
  let depth = 0;
  let quote = '';
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length - 1;
}

function readTagEnd(text, startIdx) {
  let quote = '';
  let braceDepth = 0;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      braceDepth += 1;
      continue;
    }
    if (ch === '}' && braceDepth > 0) {
      braceDepth -= 1;
      continue;
    }
    if (ch === '>' && braceDepth === 0) {
      return i;
    }
  }
  return -1;
}

function stripRazorCodeBlocks(source) {
  // Replace @code { ... } and @functions { ... } bodies with spaces/newlines preserving line offsets
  return source.replace(/@(?:code|functions)\s*\{/g, (match, offset, full) => {
    const braceStart = offset + match.length - 1;
    const braceEnd = readBalancedBraces(full, braceStart);
    const slice = full.slice(offset, braceEnd + 1);
    let masked = '';
    for (let k = 0; k < slice.length; k += 1) {
      masked += slice[k] === '\n' ? '\n' : ' ';
    }
    return masked;
  });
}

function maskRazorCode(source) {
  const re = /@(?:code|functions)\s*\{/g;
  let out = source;
  let m;
  const spans = [];
  while ((m = re.exec(source)) !== null) {
    const braceStart = m.index + m[0].length - 1;
    const braceEnd = readBalancedBraces(source, braceStart);
    spans.push([m.index, braceEnd + 1]);
    re.lastIndex = braceEnd + 1;
  }
  if (spans.length === 0) return out;
  const chars = out.split('');
  for (const [start, end] of spans) {
    for (let k = start; k < end; k += 1) {
      if (chars[k] !== '\n') chars[k] = ' ';
    }
  }
  return chars.join('');
}

function parseAttributes(attrText, baseOffset, isJsx) {
  const attrs = [];
  let i = 0;
  const len = attrText.length;

  while (i < len) {
    while (i < len && /\s/.test(attrText[i])) i += 1;
    if (i >= len) break;

    if (attrText[i] === '{') {
      const end = readBalancedBraces(attrText, i);
      const raw = attrText.slice(i + 1, end).trim();
      attrs.push({
        name: raw.startsWith('...') ? '...' : '{expr}',
        lowerName: raw.startsWith('...') ? '...' : '{expr}',
        value: raw,
        rawValue: attrText.slice(i, end + 1),
        hasValue: true,
        isDynamic: true,
        isSpread: raw.startsWith('...'),
        offset: baseOffset + i,
      });
      i = end + 1;
      continue;
    }

    if (attrText[i] === '/' && i + 1 >= len) break;

    const nameStart = i;
    while (i < len && !/[\s=/>]/.test(attrText[i])) i += 1;
    const name = attrText.slice(nameStart, i);
    if (!name) {
      i += 1;
      continue;
    }

    while (i < len && /\s/.test(attrText[i])) i += 1;
    let value = '';
    let rawValue = '';
    let hasValue = false;
    let isDynamic = false;

    if (attrText[i] === '=') {
      hasValue = true;
      i += 1;
      while (i < len && /\s/.test(attrText[i])) i += 1;
      if (attrText[i] === '"' || attrText[i] === "'") {
        const q = attrText[i];
        const vStart = i + 1;
        i += 1;
        while (i < len && attrText[i] !== q) {
          if (attrText[i] === '\\' && isJsx) i += 1;
          i += 1;
        }
        value = attrText.slice(vStart, i);
        rawValue = attrText.slice(vStart - 1, Math.min(len, i + 1));
        if (value.startsWith('@') || /^\{\{[\s\S]+\}\}$/.test(value.trim())) {
          isDynamic = true;
        }
        i += 1;
      } else if (attrText[i] === '{') {
        const end = readBalancedBraces(attrText, i);
        value = attrText.slice(i + 1, end).trim();
        rawValue = attrText.slice(i, end + 1);
        isDynamic = true;
        i = end + 1;
      } else {
        const vStart = i;
        while (i < len && !/[\s>]/.test(attrText[i])) i += 1;
        value = attrText.slice(vStart, i);
        rawValue = value;
        if (value.startsWith('@')) isDynamic = true;
      }
    }

    const lowerName = name.toLowerCase();
    const frameworkDynamic =
      lowerName.startsWith(':') ||
      lowerName.startsWith('v-bind:') ||
      lowerName.startsWith('@bind') ||
      (lowerName.startsWith('[') && lowerName.endsWith(']'));

    attrs.push({
      name,
      lowerName,
      value,
      rawValue,
      hasValue,
      isDynamic: isDynamic || frameworkDynamic,
      isSpread: false,
      offset: baseOffset + nameStart,
    });
  }

  return attrs;
}

export function getAttr(node, targetName) {
  const target = targetName.toLowerCase();
  return node.attrs.find((a) => a.lowerName === target) || null;
}

export function hasAttrOrBinding(node, targetName) {
  const target = targetName.toLowerCase();
  return node.attrs.some((a) => {
    const n = a.lowerName;
    return (
      n === target ||
      n === `:${target}` ||
      n === `v-bind:${target}` ||
      n === `[${target}]` ||
      n === `[attr.${target}]` ||
      n === `bind:${target}` ||
      n === `@bind-${target}` ||
      n === `asp-${target}`
    );
  });
}

export function hasEventHandler(node, eventName) {
  const ev = eventName.toLowerCase();
  return node.attrs.some((a) => {
    const n = a.lowerName;
    const matchWithMods = (base) =>
      n === base || n.startsWith(`${base}.`) || n.startsWith(`${base}|`) || n.startsWith(`${base}:`);
    return (
      matchWithMods(`on${ev}`) ||
      matchWithMods(`@on${ev}`) ||
      matchWithMods(`on:${ev}`) ||
      matchWithMods(`@${ev}`) ||
      matchWithMods(`v-on:${ev}`) ||
      n === `(${ev})` ||
      n.startsWith(`(${ev}.`)
    );
  });
}

export function hasSpreadAttr(node) {
  return node.attrs.some((a) => a.isSpread || a.lowerName === '@attributes');
}

export function parseInlineStyleDeclarations(styleAttr) {
  if (!styleAttr || !styleAttr.hasValue) return {};
  const decls = {};
  const raw = String(styleAttr.value || '').trim();
  if (!raw) return decls;

  if (styleAttr.isDynamic && raw.startsWith('{') && raw.endsWith('}')) {
    const inner = raw.slice(1, -1);
    const propRe = /(['"]?([a-zA-Z_$][\w$-]*)['"]?)\s*:\s*(['"`]([^'"`]*)['"`]|(-?\d+(?:\.\d+)?))/g;
    let match;
    while ((match = propRe.exec(inner)) !== null) {
      const rawKey = match[2];
      const kebabKey = rawKey.replace(/([A-Z])/g, '-$1').toLowerCase();
      const val = match[4] !== undefined ? match[4] : `${match[5]}px`;
      decls[kebabKey] = val.trim();
    }
    return decls;
  }

  for (const part of raw.split(';')) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (key && val) decls[key] = val;
  }
  return decls;
}

function stripTagsAndComments(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/@\*[\s\S]*?\*@/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseMarkupDocument(rawSource, { kind = 'html' } = {}) {
  const isJsx = kind === 'jsx' || kind === 'tsx';
  const isVue = kind === 'vue';
  const isRazor = kind === 'razor';
  const source = isRazor ? maskRazorCode(rawSource) : rawSource;
  const lineStarts = buildLineIndex(source);
  const elements = [];
  const styleBlocks = [];
  const hasDoctype = /<!doctype\s+html/i.test(source);

  const ranges = [];
  if (isVue) {
    const tplRe = /<template\b[^>]*>([\s\S]*?)<\/template>/gi;
    let m;
    while ((m = tplRe.exec(source)) !== null) {
      const openEnd = source.indexOf('>', m.index) + 1;
      const closeStart = m.index + m[0].lastIndexOf('</template');
      ranges.push({ start: openEnd, end: closeStart });
    }
    const styRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    while ((m = styRe.exec(source)) !== null) {
      const openEnd = source.indexOf('>', m.index) + 1;
      const closeStart = m.index + m[0].lastIndexOf('</style');
      const pos = offsetToLineCol(lineStarts, openEnd);
      styleBlocks.push({
        content: source.slice(openEnd, closeStart),
        startOffset: openEnd,
        startLine: pos.line,
      });
    }
    if (ranges.length === 0) {
      ranges.push({ start: 0, end: source.length });
    }
  } else {
    ranges.push({ start: 0, end: source.length });
  }

  for (const range of ranges) {
    const stack = [];
    let i = range.start;

    while (i < range.end) {
      if (source.startsWith('<!--', i)) {
        const end = source.indexOf('-->', i + 4);
        i = end === -1 ? range.end : end + 3;
        continue;
      }

      if (isRazor && source.startsWith('@*', i)) {
        const end = source.indexOf('*@', i + 2);
        i = end === -1 ? range.end : end + 2;
        continue;
      }

      if (isJsx && source.startsWith('{/*', i)) {
        const end = source.indexOf('*/}', i + 3);
        i = end === -1 ? range.end : end + 3;
        continue;
      }

      if (source[i] !== '<') {
        i += 1;
        continue;
      }

      if (source.startsWith('<!', i) || source.startsWith('<?', i)) {
        const end = source.indexOf('>', i + 2);
        i = end === -1 ? range.end : end + 1;
        continue;
      }

      if (source[i + 1] === '/') {
        const nameMatch = source.slice(i + 2, i + 48).match(/^([a-zA-Z][a-zA-Z0-9-]*)\s*>/);
        if (nameMatch) {
          const closeName = nameMatch[1].toLowerCase();
          for (let s = stack.length - 1; s >= 0; s -= 1) {
            if (stack[s].tag === closeName) {
              const opened = stack.splice(s, 1)[0];
              opened.closeOffset = i;
              opened.rawInnerHtml = source.slice(opened.openEndOffset, i);
              opened.innerText = stripTagsAndComments(opened.rawInnerHtml);
              break;
            }
          }
          i += 2 + nameMatch[0].length;
          continue;
        }
        i += 1;
        continue;
      }

      const nextCh = source[i + 1] || '';
      if (!/[a-zA-Z]/.test(nextCh)) {
        i += 1;
        continue;
      }

      const tagMatch = source.slice(i + 1, i + 64).match(/^([a-zA-Z][a-zA-Z0-9.-]*)/);
      if (!tagMatch) {
        i += 1;
        continue;
      }
      const rawTagName = tagMatch[1];
      const tag = rawTagName.toLowerCase();
      const afterNameIdx = i + 1 + rawTagName.length;
      const afterNameCh = source[afterNameIdx] || '';

      if (!/[\s/>]/.test(afterNameCh)) {
        i += 1;
        continue;
      }

      if ((isJsx || isRazor) && /^[A-Z]/.test(rawTagName)) {
        const end = readTagEnd(source, afterNameIdx);
        i = end === -1 ? i + 1 : end + 1;
        continue;
      }

      const tagEnd = readTagEnd(source, afterNameIdx);
      if (tagEnd === -1) {
        i += 1;
        continue;
      }

      const rawOpenTag = source.slice(i, tagEnd + 1);
      const innerAttrSliceEnd = rawOpenTag.endsWith('/>') ? tagEnd - 1 : tagEnd;
      const attrText = source.slice(afterNameIdx, innerAttrSliceEnd);
      const selfClosing = rawOpenTag.endsWith('/>') || VOID_ELEMENTS.has(tag);
      const pos = offsetToLineCol(lineStarts, i);

      if (!selfClosing && RAW_TEXT_ELEMENTS.has(tag)) {
        const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
        const rest = source.slice(tagEnd + 1, range.end);
        const closeMatch = closeRe.exec(rest);
        const contentEnd = closeMatch ? tagEnd + 1 + closeMatch.index : range.end;
        const bodyContent = source.slice(tagEnd + 1, contentEnd);
        if (tag === 'style') {
          const stylePos = offsetToLineCol(lineStarts, tagEnd + 1);
          styleBlocks.push({
            content: bodyContent,
            startOffset: tagEnd + 1,
            startLine: stylePos.line,
          });
        }
        i = closeMatch ? contentEnd + closeMatch[0].length : range.end;
        continue;
      }

      const node = {
        tag,
        rawTag: rawTagName,
        attrs: parseAttributes(attrText, afterNameIdx, isJsx),
        offset: i,
        openEndOffset: tagEnd + 1,
        closeOffset: selfClosing ? tagEnd + 1 : -1,
        line: pos.line,
        column: pos.column,
        selfClosing,
        rawOpenTag,
        rawInnerHtml: '',
        innerText: '',
        parent: stack.length > 0 ? stack[stack.length - 1] : null,
        hasLabelAncestor: stack.some((s) => s.tag === 'label'),
        hasInteractiveAncestor: stack.some((s) => s.tag === 'button' || s.tag === 'a'),
        hasAriaHiddenAncestor: stack.some((s) => {
          const ah = getAttr(s, 'aria-hidden');
          return ah && String(ah.value).trim().toLowerCase() === 'true';
        }),
        childrenTags: [],
      };

      if (stack.length > 0) {
        stack[stack.length - 1].childrenTags.push(node);
      }

      elements.push(node);
      if (!selfClosing) {
        stack.push(node);
      }
      i = tagEnd + 1;
    }

    for (const unclosed of stack) {
      unclosed.rawInnerHtml = source.slice(unclosed.openEndOffset, range.end);
      unclosed.innerText = stripTagsAndComments(unclosed.rawInnerHtml);
    }
  }

  return {
    elements,
    styleBlocks,
    hasDoctype,
    isFullDocument:
      hasDoctype ||
      elements.some((el) => el.tag === 'html' || el.tag === 'head' || el.tag === 'body'),
  };
}

export { stripRazorCodeBlocks };
