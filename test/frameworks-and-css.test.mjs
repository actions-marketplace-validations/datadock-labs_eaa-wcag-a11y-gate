import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFile, scanContent } from '../src/index.js';

describe('Multi-framework Template & CSS Support', () => {
  it('classifies HTML, JSX, TSX, Vue, Svelte, Razor/Blazor, Angular, and CSS/SCSS files', () => {
    assert.equal(classifyFile('index.html'), 'html');
    assert.equal(classifyFile('App.jsx'), 'jsx');
    assert.equal(classifyFile('App.tsx'), 'tsx');
    assert.equal(classifyFile('Card.vue'), 'vue');
    assert.equal(classifyFile('Modal.svelte'), 'svelte');
    assert.equal(classifyFile('Pages/Home.razor'), 'razor');
    assert.equal(classifyFile('Views/Index.cshtml'), 'razor');
    assert.equal(classifyFile('app/header.component.html'), 'angular');
    assert.equal(classifyFile('styles/theme.scss'), 'css');
    assert.equal(classifyFile('README.md'), 'ignore');
  });

  it('scans Vue SFC <template> and embedded <style> blocks with accurate line numbers', () => {
    const vue = `<template>
  <img src="hero.png" />
  <div @click="open">Open</div>
</template>
<script setup>
const open = () => {};
</script>
<style scoped>
button:focus {
  outline: none;
}
</style>`;
    const res = scanContent('Hero.vue', vue);
    const ids = res.findings.map((f) => f.ruleId);
    assert.ok(ids.includes('A11Y-003'));
    assert.ok(ids.includes('A11Y-006'));
    assert.ok(ids.includes('A11Y-011'));
    const cssFinding = res.findings.find((f) => f.ruleId === 'A11Y-011');
    assert.ok(cssFinding.line >= 9);
  });

  it('recognizes Vue dynamic bindings (:alt, :aria-label) without false positives', () => {
    const vue = `<template>
  <img :src="imgUrl" :alt="imgAlt" />
  <button :aria-label="closeLabel"><svg aria-hidden="true"/></button>
</template>`;
    const res = scanContent('Clean.vue', vue);
    assert.equal(res.counts.total, 0);
  });

  it('scans Svelte templates including on:click and on:keydown directives', () => {
    const bad = '<div on:click={select}>Select</div>';
    assert.ok(scanContent('Item.svelte', bad).findings.some((f) => f.ruleId === 'A11Y-006'));

    const good = '<div role="button" tabindex="0" on:click={select} on:keydown={onKey}>Select</div>';
    assert.equal(scanContent('Item.svelte', good).counts.total, 0);
  });

  it('scans Angular component templates with (click), (keydown), [attr.aria-label]', () => {
    const bad = '<span (click)="open()">Details</span><button></button>';
    const res = scanContent('card.component.html', bad);
    assert.ok(res.findings.some((f) => f.ruleId === 'A11Y-006'));
    assert.ok(res.findings.some((f) => f.ruleId === 'A11Y-005'));

    const good = '<span role="button" tabindex="0" (click)="open()" (keydown.enter)="open()">Details</span><button [attr.aria-label]="label"></button>';
    assert.equal(scanContent('card.component.html', good).counts.total, 0);
  });

  it('scans Razor/Blazor .razor templates and ignores C# @code blocks', () => {
    const razor = `@page "/dashboard"
<img src="banner.png" />
<div @onclick="HandleClick">Run</div>
@code {
  private List<string> items = new List<string>();
  private void HandleClick() {}
}`;
    const res = scanContent('Dashboard.razor', razor);
    assert.ok(res.findings.some((f) => f.ruleId === 'A11Y-003'));
    assert.ok(res.findings.some((f) => f.ruleId === 'A11Y-006'));
    assert.equal(res.counts.total, 2);
  });

  it('respects TSX PascalCase components, JSX spread props, and htmlFor labels', () => {
    const tsx = `export function Form(props: Record<string, unknown>) {
  return (
    <CustomCard>
      <label htmlFor="u">Username</label>
      <input id="u" type="text" />
      <img {...props} />
      <button aria-label="Submit"><Icon /></button>
    </CustomCard>
  );
}`;
    const res = scanContent('Form.tsx', tsx);
    assert.equal(res.counts.total, 0);
  });

  it('handles SCSS nested &:focus rules with and without &:focus-visible replacement', () => {
    const badScss = `.nav-link {
  color: #111;
  &:focus {
    outline: 0;
  }
}`;
    assert.ok(scanContent('nav.scss', badScss).findings.some((f) => f.ruleId === 'A11Y-011'));

    const goodScss = `.nav-link {
  &:focus {
    outline: none;
  }
  &:focus-visible {
    box-shadow: 0 0 0 3px #005fcc;
  }
}`;
    assert.equal(scanContent('nav.scss', goodScss).counts.total, 0);
  });

  it('supports rule disabling and severity overrides via config overrides', () => {
    const html = '<button tabindex="5">Go</button><img src="x.png">';
    const res = scanContent('x.html', html, {
      overrides: {
        disableRules: ['A11Y-003'],
        ruleSeverities: { 'A11Y-007': 'error' },
      },
    });
    assert.equal(res.counts.total, 1);
    assert.equal(res.findings[0].ruleId, 'A11Y-007');
    assert.equal(res.findings[0].severity, 'error');
    assert.equal(res.status, 'fail');
  });

  it('supports disabling skip-link and table-scope checks via policy flags', () => {
    const html = '<!doctype html><html lang="en"><head><title>T</title></head><body><nav><a href="/">Home</a></nav><main><table><tr><th>A</th></tr></table></main></body></html>';
    const res = scanContent('t.html', html, {
      overrides: { requireSkipLink: false, requireTableScope: false },
    });
    assert.equal(res.counts.total, 0);
  });
});
