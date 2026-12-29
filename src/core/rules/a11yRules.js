import { parseCssPxValue, parseCssRules } from '../cssParser.js';
import {
  getAttr,
  hasAttrOrBinding,
  hasEventHandler,
  hasSpreadAttr,
  parseInlineStyleDeclarations,
  parseMarkupDocument,
} from '../htmlParser.js';
import { createFinding } from '../utils.js';
import { RULE_MAP } from './catalog.js';

const BCP47_LANG_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;
const IGNORED_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
const NON_INTERACTIVE_CLICK_TAGS = new Set(['div', 'span', 'li', 'p', 'section', 'article', 'td', 'img']);
const FOCUS_NONE_RE = /^(?:none|0(?:px|em|rem)?)(?:\s*!important)?$/i;
const FOCUSABLE_TAGS = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary']);
const VALID_TH_SCOPES = new Set(['col', 'row', 'colgroup', 'rowgroup']);

const VALID_ARIA_ROLES = new Set([
  'alert', 'alertdialog', 'application', 'article', 'banner', 'blockquote', 'button',
  'caption', 'cell', 'checkbox', 'code', 'columnheader', 'combobox', 'complementary',
  'contentinfo', 'definition', 'deletion', 'dialog', 'directory', 'document', 'emphasis',
  'feed', 'figure', 'form', 'generic', 'grid', 'gridcell', 'group', 'heading', 'img',
  'insertion', 'link', 'list', 'listbox', 'listitem', 'log', 'main', 'mark', 'marquee',
  'math', 'menu', 'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'meter',
  'navigation', 'none', 'note', 'option', 'paragraph', 'presentation', 'progressbar',
  'radio', 'radiogroup', 'region', 'row', 'rowgroup', 'rowheader', 'scrollbar', 'search',
  'searchbox', 'separator', 'slider', 'spinbutton', 'status', 'strong', 'subscript',
  'superscript', 'switch', 'tab', 'table', 'tablist', 'tabpanel', 'term', 'textbox',
  'time', 'timer', 'toolbar', 'tooltip', 'tree', 'treegrid', 'treeitem',
]);

const VALID_ARIA_ATTRS = new Set([
  'aria-activedescendant', 'aria-atomic', 'aria-autocomplete', 'aria-braillelabel',
  'aria-brailleroledescription', 'aria-busy', 'aria-checked', 'aria-colcount',
  'aria-colindex', 'aria-colindextext', 'aria-colspan', 'aria-controls', 'aria-current',
  'aria-describedby', 'aria-description', 'aria-details', 'aria-disabled', 'aria-dropeffect',
  'aria-errormessage', 'aria-expanded', 'aria-flowto', 'aria-grabbed', 'aria-haspopup',
  'aria-hidden', 'aria-invalid', 'aria-keyshortcuts', 'aria-label', 'aria-labelledby',
  'aria-level', 'aria-live', 'aria-modal', 'aria-multiline', 'aria-multiselectable',
  'aria-orientation', 'aria-owns', 'aria-placeholder', 'aria-posinset', 'aria-pressed',
  'aria-readonly', 'aria-relevant', 'aria-required', 'aria-roledescription', 'aria-rowcount',
  'aria-rowindex', 'aria-rowindextext', 'aria-rowspan', 'aria-selected', 'aria-setsize',
  'aria-sort', 'aria-valuemax', 'aria-valuemin', 'aria-valuenow', 'aria-valuetext',
]);

function checkAccessibleTextInside(node) {
  if (node.innerText && node.innerText.trim().length > 0) return true;

  for (const attr of node.attrs) {
    if (
      attr.lowerName === 'v-text' ||
      attr.lowerName === 'v-html' ||
      attr.lowerName === '[innertext]' ||
      attr.lowerName === '[innerhtml]' ||
      attr.lowerName === 'dangerouslysetinnerhtml'
    ) {
      return true;
    }
  }

  for (const child of node.childrenTags || []) {
    if (child.tag === 'img') {
      const alt = getAttr(child, 'alt');
      if (alt && (alt.isDynamic || String(alt.value).trim().length > 0)) return true;
      if (hasAttrOrBinding(child, 'alt') && !alt) return true;
    }
    if (child.tag === 'svg') {
      const svgAria = getAttr(child, 'aria-label');
      if (svgAria && (svgAria.isDynamic || String(svgAria.value).trim().length > 0)) return true;
      if (hasAttrOrBinding(child, 'aria-labelledby')) return true;
      if ((child.childrenTags || []).some((sc) => sc.tag === 'title' && sc.innerText.trim().length > 0)) {
        return true;
      }
    }
    if (hasAttrOrBinding(child, 'aria-label')) {
      const ca = getAttr(child, 'aria-label');
      if (ca && (ca.isDynamic || String(ca.value).trim().length > 0)) return true;
    }
    if (checkAccessibleTextInside(child)) return true;
  }

  return false;
}

function isBoolPresent(el, attrName) {
  const attr = getAttr(el, attrName);
  if (attr) {
    if (!attr.hasValue) return true;
    const v = String(attr.value || '').trim().toLowerCase();
    return v !== 'false' && v !== '0';
  }
  return hasAttrOrBinding(el, attrName);
}

function collectCssFindings(filePath, cssRules) {
  const findings = [];

  const hasFocusVisibleReplacement = cssRules.some((rule) => {
    const isFocusVisible = rule.selectors.some((sel) => /:focus-visible\b/i.test(sel));
    if (!isFocusVisible) return false;
    return rule.declarations.some((d) => {
      if (d.property === 'outline' && !FOCUS_NONE_RE.test(d.value)) return true;
      if (d.property === 'outline-width') {
        const px = parseCssPxValue(d.value);
        if (px !== null && px > 0) return true;
      }
      if (d.property === 'box-shadow' && !/^none\b/i.test(d.value)) return true;
      if (d.property === 'border' && !/^none\b/i.test(d.value)) return true;
      return false;
    });
  });

  for (const rule of cssRules) {
    const declMap = new Map();
    for (const d of rule.declarations) {
      declMap.set(d.property, d);
    }

    const isFocusRule = rule.selectors.some((sel) => /:focus(?:-visible|-within)?\b/i.test(sel));
    const isFocusVisibleRule = rule.selectors.some((sel) => /:focus-visible\b/i.test(sel));
    const isInteractiveSel = rule.selectors.some((sel) =>
      /(?:^|[\s,>+~(])(?:\*|a|button|input|select|textarea|\[tabindex\])(?=$|[\s.:#[,>+~)])/i.test(sel),
    );
    const outlineDecl = declMap.get('outline');
    const outlineStyleDecl = declMap.get('outline-style');
    const suppressesOutline =
      (outlineDecl && FOCUS_NONE_RE.test(outlineDecl.value)) ||
      (outlineStyleDecl && /^none(?:\s*!important)?$/i.test(outlineStyleDecl.value));

    if (suppressesOutline && (isFocusRule || isInteractiveSel)) {
      const localHasReplacement = rule.declarations.some((d) => {
        if (d.property === 'box-shadow' && !/^none\b/i.test(d.value)) return true;
        if (d.property === 'border' && !/^none\b/i.test(d.value)) return true;
        return false;
      });
      if (!localHasReplacement && (isFocusVisibleRule || !hasFocusVisibleReplacement)) {
        const targetDecl = outlineDecl || outlineStyleDecl;
        findings.push(
          createFinding(RULE_MAP.get('A11Y-011'), {
            file: filePath,
            line: targetDecl.line,
            column: targetDecl.column,
            message: `Focus outline suppressed on '${rule.selector}' (${targetDecl.property}: ${targetDecl.value}) without a visible :focus-visible replacement.`,
            evidence: `${rule.selector} { ${targetDecl.property}: ${targetDecl.value}; }`,
          }),
        );
      }
    }
  }

  return findings;
}

export function scanCssContent(filePath, content) {
  const rules = parseCssRules(content, { startLine: 1 });
  return collectCssFindings(filePath, rules);
}

export function scanMarkupContent(filePath, content, opts = {}) {
  const kind = opts.kind || 'html';
  const requireMainLandmark = opts.requireMainLandmark !== false;
  const requireSkipLink = opts.requireSkipLink !== false;
  const requireTableScope = opts.requireTableScope !== false;

  const doc = parseMarkupDocument(content, { kind });
  const findings = [];

  const labelForIds = new Set();
  for (const el of doc.elements) {
    if (el.tag === 'label') {
      const forAttr = getAttr(el, 'for') || getAttr(el, 'htmlfor');
      if (forAttr && !forAttr.isDynamic && String(forAttr.value).trim()) {
        labelForIds.add(String(forAttr.value).trim());
      }
    }
  }

  const isFragmentOnlyFramework = kind === 'jsx' || kind === 'tsx' || kind === 'vue' || kind === 'svelte';
  const checkFullDoc = doc.isFullDocument && (!isFragmentOnlyFramework || doc.elements.some((e) => e.tag === 'html'));

  if (checkFullDoc) {
    const htmlEl = doc.elements.find((el) => el.tag === 'html');
    if (htmlEl) {
      const langAttr = getAttr(htmlEl, 'lang');
      const hasBoundLang = hasAttrOrBinding(htmlEl, 'lang');
      if (!hasBoundLang) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-001'), {
            file: filePath,
            line: htmlEl.line,
            column: htmlEl.column,
            message: 'Root <html> element is missing a lang attribute (WCAG 3.1.1 / EN 301 549 9.3.1.1).',
            evidence: htmlEl.rawOpenTag,
          }),
        );
      } else if (langAttr && !langAttr.isDynamic) {
        const langVal = String(langAttr.value || '').trim();
        if (!langVal || !BCP47_LANG_RE.test(langVal)) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-001'), {
              file: filePath,
              line: htmlEl.line,
              column: htmlEl.column,
              message: `Root <html> element has empty or invalid BCP 47 lang="${langVal}".`,
              evidence: htmlEl.rawOpenTag,
            }),
          );
        }
      }
    }

    const titleEl = doc.elements.find((el) => el.tag === 'title' && (!el.parent || el.parent.tag !== 'svg'));
    if (!titleEl || !titleEl.innerText.trim()) {
      const headOrHtml = doc.elements.find((el) => el.tag === 'head') || htmlEl || doc.elements[0];
      findings.push(
        createFinding(RULE_MAP.get('A11Y-002'), {
          file: filePath,
          line: titleEl ? titleEl.line : headOrHtml ? headOrHtml.line : 1,
          column: titleEl ? titleEl.column : headOrHtml ? headOrHtml.column : 1,
          message: !titleEl
            ? 'HTML document is missing a <title> element inside <head> (WCAG 2.4.2).'
            : 'HTML document <title> element is empty (WCAG 2.4.2).',
          evidence: titleEl ? '<title></title>' : '<head>',
        }),
      );
    }

    if (requireMainLandmark) {
      const mainEl = doc.elements.find((el) => {
        if (el.tag === 'main') return true;
        const role = getAttr(el, 'role');
        return role && String(role.value).trim().toLowerCase() === 'main';
      });
      if (!mainEl) {
        const bodyEl = doc.elements.find((el) => el.tag === 'body') || htmlEl || doc.elements[0];
        findings.push(
          createFinding(RULE_MAP.get('A11Y-009'), {
            file: filePath,
            line: bodyEl ? bodyEl.line : 1,
            column: bodyEl ? bodyEl.column : 1,
            message: 'Document is missing a <main> landmark (or role="main") wrapping primary content (WCAG 2.4.1).',
            evidence: bodyEl ? bodyEl.rawOpenTag : '<body>',
            metadata: { check: 'main-landmark' },
          }),
        );
      } else if (requireSkipLink) {
        const hasNavOrHeader = doc.elements.some((el) => el.tag === 'nav' || el.tag === 'header');
        if (hasNavOrHeader) {
          const hasSkipLink = doc.elements.some((el) => {
            if (el.tag !== 'a') return false;
            const href = getAttr(el, 'href');
            if (!href || !String(href.value || '').trim().startsWith('#')) return false;
            const target = String(href.value).trim().slice(1).toLowerCase();
            const text = (el.innerText || '').toLowerCase();
            return (
              text.includes('skip') ||
              target === 'main' ||
              target === 'content' ||
              target.includes('main') ||
              target.includes('content')
            );
          });
          if (!hasSkipLink) {
            const bodyEl = doc.elements.find((el) => el.tag === 'body') || mainEl;
            findings.push(
              createFinding(RULE_MAP.get('A11Y-009'), {
                file: filePath,
                line: bodyEl.line,
                column: bodyEl.column,
                message: 'Document with <header>/<nav> is missing a skip-to-content anchor link (e.g. <a href="#main">Skip to content</a>) (WCAG 2.4.1).',
                evidence: bodyEl.rawOpenTag,
                metadata: { check: 'skip-link' },
              }),
            );
          }
        }
      }
    }
  }

  let h1Count = 0;
  let lastHeadingLevel = 0;

  for (const el of doc.elements) {
    const ariaHiddenAttr = getAttr(el, 'aria-hidden');
    const isSelfAriaHidden =
      ariaHiddenAttr && String(ariaHiddenAttr.value).trim().toLowerCase() === 'true';

    // A11Y-003: <img> missing alt OR standalone informative <svg> missing accessible name
    if (el.tag === 'img' && !el.hasAriaHiddenAncestor && !isSelfAriaHidden) {
      if (!hasSpreadAttr(el) && !hasAttrOrBinding(el, 'alt')) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-003'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: '<img> element is missing an alt attribute (WCAG 1.1.1 / EN 301 549 9.1.1.1).',
            evidence: el.rawOpenTag,
          }),
        );
      }
    } else if (
      el.tag === 'svg' &&
      !el.hasAriaHiddenAncestor &&
      !isSelfAriaHidden &&
      !el.hasInteractiveAncestor &&
      !hasSpreadAttr(el)
    ) {
      const roleAttr = getAttr(el, 'role');
      const roleVal = roleAttr && !roleAttr.isDynamic ? String(roleAttr.value).trim().toLowerCase() : '';
      const isDecorative = roleVal === 'presentation' || roleVal === 'none';
      if (!isDecorative) {
        const ariaLabel = getAttr(el, 'aria-label');
        const hasAriaLabel =
          hasAttrOrBinding(el, 'aria-label') &&
          (!ariaLabel || ariaLabel.isDynamic || String(ariaLabel.value).trim().length > 0);
        const hasLabelledBy = hasAttrOrBinding(el, 'aria-labelledby');
        const hasTitleChild = (el.childrenTags || []).some(
          (ch) => ch.tag === 'title' && ch.innerText.trim().length > 0,
        );
        if (!hasAriaLabel && !hasLabelledBy && !hasTitleChild) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-003'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: '<svg> graphic lacks an accessible name (<title>, aria-label, or aria-labelledby) and is not marked decorative (aria-hidden="true") (WCAG 1.1.1).',
              evidence: el.rawOpenTag,
            }),
          );
        }
      }
    }

    // A11Y-004: Form control missing accessible label
    if ((el.tag === 'input' || el.tag === 'select' || el.tag === 'textarea') && !el.hasAriaHiddenAncestor && !isSelfAriaHidden) {
      const typeAttr = el.tag === 'input' ? getAttr(el, 'type') : null;
      const inputType = typeAttr && !typeAttr.isDynamic ? String(typeAttr.value).trim().toLowerCase() : 'text';
      if (!IGNORED_INPUT_TYPES.has(inputType) && !hasSpreadAttr(el)) {
        const idAttr = getAttr(el, 'id');
        const idVal = idAttr && !idAttr.isDynamic ? String(idAttr.value).trim() : '';
        const hasLabelRef = idVal && labelForIds.has(idVal);
        const ariaLabelAttr = getAttr(el, 'aria-label');
        const hasAriaLabel =
          hasAttrOrBinding(el, 'aria-label') &&
          (!ariaLabelAttr || ariaLabelAttr.isDynamic || String(ariaLabelAttr.value).trim().length > 0);
        const hasAriaLabelledBy = hasAttrOrBinding(el, 'aria-labelledby');
        const titleAttr = getAttr(el, 'title');
        const hasTitle =
          hasAttrOrBinding(el, 'title') &&
          (!titleAttr || titleAttr.isDynamic || String(titleAttr.value).trim().length > 0);

        if (!el.hasLabelAncestor && !hasLabelRef && !hasAriaLabel && !hasAriaLabelledBy && !hasTitle) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-004'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: `Form control <${el.tag}> is missing an associated <label>, aria-label, or aria-labelledby (WCAG 1.3.1 / 3.3.2).`,
              evidence: el.rawOpenTag,
            }),
          );
        }
      }
    }

    // A11Y-005: Empty <button> or <a> icon-only control without accessible name
    if ((el.tag === 'button' || el.tag === 'a') && !el.hasAriaHiddenAncestor && !isSelfAriaHidden) {
      if (!hasSpreadAttr(el)) {
        const ariaLabel = getAttr(el, 'aria-label');
        const hasAriaLabel =
          hasAttrOrBinding(el, 'aria-label') &&
          (!ariaLabel || ariaLabel.isDynamic || String(ariaLabel.value).trim().length > 0);
        const hasAriaLabelledBy = hasAttrOrBinding(el, 'aria-labelledby');
        const titleAttr = getAttr(el, 'title');
        const hasTitle =
          hasAttrOrBinding(el, 'title') &&
          (!titleAttr || titleAttr.isDynamic || String(titleAttr.value).trim().length > 0);
        const hasName = hasAriaLabel || hasAriaLabelledBy || hasTitle || checkAccessibleTextInside(el);

        if (!hasName) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-005'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: `Empty or icon-only <${el.tag}> control lacks visible text, aria-label, or aria-labelledby (WCAG 4.1.2).`,
              evidence: el.rawOpenTag,
            }),
          );
        }
      }
    }

    // A11Y-006: Clickable non-interactive element without role, tabIndex, and keyboard handler
    if (NON_INTERACTIVE_CLICK_TAGS.has(el.tag) && hasEventHandler(el, 'click')) {
      const hasRole = hasAttrOrBinding(el, 'role');
      const hasTabIndex = hasAttrOrBinding(el, 'tabindex');
      const hasKeyboard =
        hasEventHandler(el, 'keydown') ||
        hasEventHandler(el, 'keyup') ||
        hasEventHandler(el, 'keypress');

      const missing = [];
      if (!hasRole) missing.push('role');
      if (!hasTabIndex) missing.push('tabIndex');
      if (!hasKeyboard) missing.push('keyboard handler (onKeyDown/onKeyUp)');

      if (missing.length > 0) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-006'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: `Clickable non-interactive <${el.tag}> is missing ${missing.join(', ')} (WCAG 2.1.1).`,
            evidence: el.rawOpenTag,
          }),
        );
      }
    }

    // A11Y-007: Positive tabindex > 0
    for (const attr of el.attrs) {
      const cleanName = attr.lowerName.replace(/^(:|v-bind:)/, '').replace(/^\[|\]$/g, '');
      if (cleanName === 'tabindex' && attr.hasValue) {
        const rawVal = String(attr.value || '').trim();
        if (/^\+?[1-9]\d*$/.test(rawVal)) {
          const numVal = Number.parseInt(rawVal, 10);
          findings.push(
            createFinding(RULE_MAP.get('A11Y-007'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: `Positive tabindex="${numVal}" on <${el.tag}> disrupts natural keyboard focus order (WCAG 2.4.3).`,
              evidence: el.rawOpenTag,
              metadata: { tabindex: numVal },
            }),
          );
        }
      }
    }

    // A11Y-008: Skipped heading levels or multiple <h1>
    if (/^h[1-6]$/.test(el.tag)) {
      const level = Number.parseInt(el.tag[1], 10);
      if (level === 1) {
        h1Count += 1;
        if (h1Count > 1) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-008'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: `Multiple <h1> headings found in the same document (occurrence #${h1Count}) (WCAG 1.3.1).`,
              evidence: el.rawOpenTag,
              metadata: { issue: 'multiple-h1', count: h1Count },
            }),
          );
        }
      }
      if (lastHeadingLevel > 0 && level > lastHeadingLevel + 1) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-008'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: `Heading level skipped from <h${lastHeadingLevel}> directly to <h${level}> (WCAG 1.3.1).`,
            evidence: el.rawOpenTag,
            metadata: { issue: 'skipped-level', from: lastHeadingLevel, to: level },
          }),
        );
      }
      lastHeadingLevel = level;
    }

    // A11Y-010: Viewport zoom lock
    if (el.tag === 'meta') {
      const nameAttr = getAttr(el, 'name');
      const contentAttr = getAttr(el, 'content');
      if (
        nameAttr &&
        String(nameAttr.value).trim().toLowerCase() === 'viewport' &&
        contentAttr &&
        !contentAttr.isDynamic
      ) {
        const vp = String(contentAttr.value || '');
        const blocksScale = /user-scalable\s*=\s*(?:no|0)\b/i.test(vp);
        const maxScaleMatch = vp.match(/maximum-scale\s*=\s*([0-9]*\.?[0-9]+)/i);
        const maxScaleVal = maxScaleMatch ? Number.parseFloat(maxScaleMatch[1]) : null;
        if (blocksScale || (maxScaleVal !== null && maxScaleVal < 2)) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-010'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: `Viewport meta tag locks pinch-to-zoom (${vp.trim()}) (WCAG 1.4.4).`,
              evidence: el.rawOpenTag,
            }),
          );
        }
      }
    }

    // A11Y-011: Inline outline: none/0
    const styleAttr = getAttr(el, 'style');
    if (styleAttr && styleAttr.hasValue) {
      const decls = parseInlineStyleDeclarations(styleAttr);
      const outVal = decls.outline || decls['outline-style'];
      if (outVal && FOCUS_NONE_RE.test(outVal)) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-011'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: `Inline style on <${el.tag}> suppresses focus outline (outline: ${outVal}) without :focus-visible fallback (WCAG 2.4.7 / 2.4.11).`,
            evidence: el.rawOpenTag,
          }),
        );
      }
    }

    // A11Y-012: <video>/<audio> missing captions <track> or unmuted autoplay
    if (el.tag === 'video' || el.tag === 'audio') {
      const hasAutoplay = isBoolPresent(el, 'autoplay');
      const hasMuted = isBoolPresent(el, 'muted');
      if (hasAutoplay && !hasMuted) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-012'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: `<${el.tag}> uses autoplay without muted, violating audio control requirements (WCAG 1.4.2).`,
            evidence: el.rawOpenTag,
            metadata: { check: 'autoplay-unmuted' },
          }),
        );
      }

      if (el.tag === 'video' && !hasMuted) {
        const hasCaptionsTrack = (el.childrenTags || []).some((child) => {
          if (child.tag !== 'track') return false;
          const kindAttr = getAttr(child, 'kind');
          const kindVal = kindAttr ? String(kindAttr.value || '').trim().toLowerCase() : 'subtitles';
          return kindVal === 'captions' || kindVal === 'subtitles';
        });
        if (!hasCaptionsTrack) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-012'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: '<video> element is missing a <track kind="captions"> element for synchronized captions (WCAG 1.2.2).',
              evidence: el.rawOpenTag,
              metadata: { check: 'missing-captions' },
            }),
          );
        }
      }
    }

    // A11Y-013: <table> missing <th> or <th> missing scope
    if (el.tag === 'table') {
      const role = getAttr(el, 'role');
      const roleVal = role && !role.isDynamic ? String(role.value).trim().toLowerCase() : '';
      if (roleVal !== 'presentation' && roleVal !== 'none') {
        const inner = el.rawInnerHtml || '';
        const hasTh = /<th[\s>]/i.test(inner);
        if (!hasTh) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-013'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: 'Data <table> is missing <th> header cells (WCAG 1.3.1). Use role="presentation" only for layout tables.',
              evidence: el.rawOpenTag,
              metadata: { check: 'missing-th' },
            }),
          );
        }
      }
    } else if (el.tag === 'th' && requireTableScope) {
      const scopeAttr = getAttr(el, 'scope');
      const hasBoundScope = hasAttrOrBinding(el, 'scope');
      const hasIdOrHeaders = hasAttrOrBinding(el, 'id') || hasAttrOrBinding(el, 'headers');
      if (!hasBoundScope && !hasIdOrHeaders) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-013'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: '<th> header cell is missing a scope attribute (e.g. scope="col" or scope="row") (WCAG 1.3.1).',
            evidence: el.rawOpenTag,
            metadata: { check: 'missing-scope' },
          }),
        );
      } else if (scopeAttr && !scopeAttr.isDynamic) {
        const scopeVal = String(scopeAttr.value || '').trim().toLowerCase();
        if (!VALID_TH_SCOPES.has(scopeVal)) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-013'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: `<th> has invalid scope="${scopeAttr.value}". Expected col, row, colgroup, or rowgroup (WCAG 1.3.1).`,
              evidence: el.rawOpenTag,
              metadata: { check: 'invalid-scope' },
            }),
          );
        }
      }
    }

    // A11Y-014: Invalid ARIA role, invalid aria-* attribute, or aria-hidden="true" on focusable element
    const roleAttr = getAttr(el, 'role');
    if (roleAttr && !roleAttr.isDynamic && roleAttr.hasValue) {
      const roles = String(roleAttr.value || '').trim().split(/\s+/).filter(Boolean);
      for (const r of roles) {
        if (!VALID_ARIA_ROLES.has(r.toLowerCase())) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-014'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: `Invalid WAI-ARIA role="${r}" on <${el.tag}> (WCAG 4.1.2).`,
              evidence: el.rawOpenTag,
              metadata: { check: 'invalid-role', role: r },
            }),
          );
        }
      }
    }

    for (const attr of el.attrs) {
      const cleanName = attr.lowerName
        .replace(/^(:|v-bind:)/, '')
        .replace(/^\[(?:attr\.)?|\]$/g, '');
      if (cleanName.startsWith('aria-') && !VALID_ARIA_ATTRS.has(cleanName)) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-014'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: `Invalid or misspelled WAI-ARIA attribute '${cleanName}' on <${el.tag}> (WCAG 4.1.2).`,
            evidence: el.rawOpenTag,
            metadata: { check: 'invalid-aria-attr', attribute: cleanName },
          }),
        );
      }
    }

    if (isSelfAriaHidden) {
      const tabAttr = getAttr(el, 'tabindex');
      const tabVal = tabAttr && !tabAttr.isDynamic ? Number.parseInt(String(tabAttr.value), 10) : null;
      const isDisabled = isBoolPresent(el, 'disabled');
      const isNativelyFocusable =
        FOCUSABLE_TAGS.has(el.tag) &&
        !isDisabled &&
        (el.tag !== 'a' || hasAttrOrBinding(el, 'href')) &&
        (tabVal === null || tabVal >= 0);
      const isExplicitlyFocusable = tabVal !== null && tabVal >= 0;

      if (isNativelyFocusable || isExplicitlyFocusable) {
        findings.push(
          createFinding(RULE_MAP.get('A11Y-014'), {
            file: filePath,
            line: el.line,
            column: el.column,
            message: `Focusable element <${el.tag}> sets aria-hidden="true", hiding an interactive control from assistive technology (WCAG 4.1.2).`,
            evidence: el.rawOpenTag,
            metadata: { check: 'focusable-aria-hidden' },
          }),
        );
      }
    }

    // A11Y-015: <iframe> missing non-empty title
    if (el.tag === 'iframe' && !el.hasAriaHiddenAncestor && !isSelfAriaHidden) {
      if (!hasSpreadAttr(el)) {
        const titleAttr = getAttr(el, 'title');
        const hasBoundTitle = hasAttrOrBinding(el, 'title');
        const invalidStatic = titleAttr && !titleAttr.isDynamic && !String(titleAttr.value || '').trim();
        if (!hasBoundTitle || invalidStatic) {
          findings.push(
            createFinding(RULE_MAP.get('A11Y-015'), {
              file: filePath,
              line: el.line,
              column: el.column,
              message: '<iframe> element is missing a non-empty title attribute (WCAG 4.1.2).',
              evidence: el.rawOpenTag,
            }),
          );
        }
      }
    }
  }

  for (const styleBlock of doc.styleBlocks) {
    const cssRules = parseCssRules(styleBlock.content, { startLine: styleBlock.startLine });
    findings.push(...collectCssFindings(filePath, cssRules));
  }

  return findings;
}
