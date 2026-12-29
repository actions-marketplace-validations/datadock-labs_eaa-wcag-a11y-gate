import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RULES, scanContent } from '../src/index.js';

function ruleIds(res) {
  return res.findings.map((f) => f.ruleId);
}

describe('EAA / WCAG 2.2 Static Rules (A11Y-001..A11Y-015)', () => {
  it('exposes exactly 15 deterministic A11Y rules', () => {
    assert.equal(RULES.length, 15);
    assert.equal(RULES[0].id, 'A11Y-001');
    assert.equal(RULES[14].id, 'A11Y-015');
  });

  it('A11Y-001: flags missing and invalid lang on <html>, passes valid BCP 47', () => {
    const missing = scanContent('page.html', '<!doctype html><html><head><title>Hi</title></head><body><main><h1>Hi</h1></main></body></html>');
    assert.ok(ruleIds(missing).includes('A11Y-001'));

    const invalid = scanContent('page.html', '<!doctype html><html lang="1234"><head><title>Hi</title></head><body><main><h1>Hi</h1></main></body></html>');
    assert.ok(ruleIds(invalid).includes('A11Y-001'));

    const clean = scanContent('page.html', '<!doctype html><html lang="en-US"><head><title>Hi</title></head><body><main><h1>Hi</h1></main></body></html>');
    assert.ok(!ruleIds(clean).includes('A11Y-001'));
  });

  it('A11Y-002: flags missing or empty <title>, passes descriptive title', () => {
    const missing = scanContent('page.html', '<!doctype html><html lang="en"><head></head><body><main>Ok</main></body></html>');
    assert.ok(ruleIds(missing).includes('A11Y-002'));

    const empty = scanContent('page.html', '<!doctype html><html lang="en"><head><title>   </title></head><body><main>Ok</main></body></html>');
    assert.ok(ruleIds(empty).includes('A11Y-002'));

    const clean = scanContent('page.html', '<!doctype html><html lang="en"><head><title>Dashboard</title></head><body><main>Ok</main></body></html>');
    assert.ok(!ruleIds(clean).includes('A11Y-002'));
  });

  it('A11Y-003: flags <img> without alt and standalone <svg> without accessible name', () => {
    const badImg = scanContent('card.html', '<img src="logo.png">');
    assert.ok(ruleIds(badImg).includes('A11Y-003'));

    const badSvg = scanContent('icon.html', '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
    assert.ok(ruleIds(badSvg).includes('A11Y-003'));

    const clean = scanContent('ok.html', '<img src="a.png" alt="Logo"><img src="d.png" alt=""><svg aria-hidden="true"><path/></svg><svg><title>Chart</title><path/></svg>');
    assert.ok(!ruleIds(clean).includes('A11Y-003'));
  });

  it('A11Y-004: flags unlabeled <input>, <select>, <textarea>, ignores hidden/submit', () => {
    const bad = scanContent('form.html', '<input type="email" placeholder="Email"><select><option>A</option></select><textarea></textarea>');
    assert.equal(bad.findings.filter((f) => f.ruleId === 'A11Y-004').length, 3);

    const clean = scanContent(
      'form.html',
      '<label for="e">Email</label><input id="e" type="email"><label>Bio<textarea></textarea></label><select aria-label="Role"><option>Admin</option></select><input type="hidden" name="csrf"><input type="submit" value="Go">',
    );
    assert.ok(!ruleIds(clean).includes('A11Y-004'));
  });

  it('A11Y-005: flags empty icon-only <button> and <a>, passes labeled controls', () => {
    const bad = scanContent('nav.html', '<button><svg aria-hidden="true"><path/></svg></button><a href="/x"><span class="icon"></span></a>');
    assert.equal(bad.findings.filter((f) => f.ruleId === 'A11Y-005').length, 2);

    const clean = scanContent('nav.html', '<button aria-label="Close"><svg aria-hidden="true"/></button><a href="/home">Home</a><button><img src="i.png" alt="Edit"></button>');
    assert.ok(!ruleIds(clean).includes('A11Y-005'));
  });

  it('A11Y-006: flags clickable <div>/<span> missing role, tabIndex, or keyboard handler', () => {
    const noAll = scanContent('comp.jsx', 'export const C = () => <div onClick={fn}>Click</div>;');
    assert.ok(ruleIds(noAll).includes('A11Y-006'));

    const missingKey = scanContent('comp.jsx', 'export const C = () => <span onClick={fn} role="button" tabIndex={0}>Click</span>;');
    assert.ok(ruleIds(missingKey).includes('A11Y-006'));

    const clean = scanContent('comp.jsx', 'export const C = () => <div onClick={fn} onKeyDown={kf} role="button" tabIndex={0}>Click</div>;');
    assert.ok(!ruleIds(clean).includes('A11Y-006'));
  });

  it('A11Y-007: flags positive tabindex > 0, allows 0 and -1', () => {
    const bad = scanContent('f.html', '<button tabindex="3">Next</button>');
    assert.ok(ruleIds(bad).includes('A11Y-007'));

    const clean = scanContent('f.html', '<div tabindex="0">Focus</div><div tabindex="-1">Programmatic</div>');
    assert.ok(!ruleIds(clean).includes('A11Y-007'));
  });

  it('A11Y-008: flags skipped heading levels and multiple <h1> elements', () => {
    const skipped = scanContent('doc.html', '<h1>Title</h1><h3>Sub</h3>');
    assert.ok(ruleIds(skipped).includes('A11Y-008'));

    const multiH1 = scanContent('doc.html', '<h1>One</h1><h1>Two</h1>');
    assert.ok(ruleIds(multiH1).includes('A11Y-008'));

    const clean = scanContent('doc.html', '<h1>One</h1><h2>Two</h2><h3>Three</h3><h2>Four</h2>');
    assert.ok(!ruleIds(clean).includes('A11Y-008'));
  });

  it('A11Y-009: flags missing <main> landmark and missing skip link when <nav>/<header> exists', () => {
    const noMain = scanContent('p.html', '<!doctype html><html lang="en"><head><title>T</title></head><body><div>Body</div></body></html>');
    assert.ok(ruleIds(noMain).includes('A11Y-009'));

    const noSkip = scanContent('p.html', '<!doctype html><html lang="en"><head><title>T</title></head><body><header><nav><a href="/a">A</a></nav></header><main id="main"><h1>T</h1></main></body></html>');
    assert.ok(ruleIds(noSkip).includes('A11Y-009'));

    const clean = scanContent('p.html', '<!doctype html><html lang="en"><head><title>T</title></head><body><a href="#main">Skip to content</a><header><nav><a href="/a">A</a></nav></header><main id="main"><h1>T</h1></main></body></html>');
    assert.ok(!ruleIds(clean).includes('A11Y-009'));
  });

  it('A11Y-010: flags user-scalable=no and maximum-scale=1 viewport locks', () => {
    const bad1 = scanContent('p.html', '<meta name="viewport" content="width=device-width, user-scalable=no">');
    assert.ok(ruleIds(bad1).includes('A11Y-010'));

    const bad2 = scanContent('p.html', '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">');
    assert.ok(ruleIds(bad2).includes('A11Y-010'));

    const clean = scanContent('p.html', '<meta name="viewport" content="width=device-width, initial-scale=1">');
    assert.ok(!ruleIds(clean).includes('A11Y-010'));
  });

  it('A11Y-011: flags outline: none without :focus-visible replacement and inline outline: none', () => {
    const badCss = scanContent('a.css', 'button:focus { outline: none; }');
    assert.ok(ruleIds(badCss).includes('A11Y-011'));

    const badInline = scanContent('a.html', '<button style="outline: none">Save</button>');
    assert.ok(ruleIds(badInline).includes('A11Y-011'));

    const cleanCss = scanContent('a.css', 'button:focus { outline: none; } button:focus-visible { outline: 2px solid #005fcc; }');
    assert.ok(!ruleIds(cleanCss).includes('A11Y-011'));
  });

  it('A11Y-012: flags <video> missing captions track and unmuted autoplay on <video>/<audio>', () => {
    const noTrack = scanContent('m.html', '<video src="demo.mp4" controls></video>');
    assert.ok(ruleIds(noTrack).includes('A11Y-012'));

    const unmutedAuto = scanContent('m.html', '<audio src="a.mp3" autoplay></audio>');
    assert.ok(ruleIds(unmutedAuto).includes('A11Y-012'));

    const clean = scanContent('m.html', '<video src="demo.mp4" autoplay muted><track kind="captions" src="en.vtt"></video>');
    assert.ok(!ruleIds(clean).includes('A11Y-012'));
  });

  it('A11Y-013: flags data <table> without <th> and <th> without scope', () => {
    const noTh = scanContent('t.html', '<table><tr><td>A</td><td>B</td></tr></table>');
    assert.ok(ruleIds(noTh).includes('A11Y-013'));

    const noScope = scanContent('t.html', '<table><tr><th>Name</th></tr><tr><td>A</td></tr></table>');
    assert.ok(ruleIds(noScope).includes('A11Y-013'));

    const clean = scanContent('t.html', '<table><tr><th scope="col">Name</th></tr><tr><td>A</td></tr></table><table role="presentation"><tr><td>Layout</td></tr></table>');
    assert.ok(!ruleIds(clean).includes('A11Y-013'));
  });

  it('A11Y-014: flags invalid ARIA roles, invalid aria-* attributes, and aria-hidden="true" on focusables', () => {
    const badRole = scanContent('a.html', '<div role="clickable">Item</div>');
    assert.ok(ruleIds(badRole).includes('A11Y-014'));

    const badAttr = scanContent('a.html', '<button aria-labelled="Close">X</button>');
    assert.ok(ruleIds(badAttr).includes('A11Y-014'));

    const hiddenBtn = scanContent('a.html', '<button aria-hidden="true">Hidden</button>');
    assert.ok(ruleIds(hiddenBtn).includes('A11Y-014'));

    const clean = scanContent('a.html', '<div role="dialog" aria-modal="true" aria-labelledby="t"><h2 id="t">Modal</h2></div>');
    assert.ok(!ruleIds(clean).includes('A11Y-014'));
  });

  it('A11Y-015: flags <iframe> without title or empty title, passes descriptive title', () => {
    const missing = scanContent('f.html', '<iframe src="https://example.com"></iframe>');
    assert.ok(ruleIds(missing).includes('A11Y-015'));

    const empty = scanContent('f.html', '<iframe src="https://example.com" title="  "></iframe>');
    assert.ok(ruleIds(empty).includes('A11Y-015'));

    const clean = scanContent('f.html', '<iframe src="https://example.com" title="Payment Checkout"></iframe>');
    assert.ok(!ruleIds(clean).includes('A11Y-015'));
  });
});
