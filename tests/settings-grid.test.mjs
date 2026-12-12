// The settings panel's grid (app/design-system.css): one label column
// (--ds-settings-label-w) and one field column. A field, every group of choices
// (radios, chips, swatches: .ds-choices) and a settings row (.ds-settings-row)
// put their label or legend in the label column and their controls in the field
// column; How many's title is its row's label. Only in the side panel: on the
// phone sheet every label stays above its control.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tsxLoader } from './support/load-tsx.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const h = React.createElement;
const html = (el) => renderToStaticMarkup(el);
const noop = () => {};
const load = tsxLoader({ '@/lib/configurator-presets': { useConfiguratorPresets: () => [] } });
const { CarSettings, ChoiceChips, QualitySettings, SettingsRow } = load('components/editor/parts.tsx');
const { Radio, RadioGroup } = load('components/ds/field.tsx');
const rule = (css, selector) => {
  const at = css.indexOf(selector + ' {');
  assert.ok(at >= 0, `a rule for ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};

test('the panel: a label above its control, groups of choices spaced by the panel’s gaps, never margins (rules 4 and 6)', () => {
  const css = read('app/design-system.css');
  // Inside the right panel (docs/right-panel-rules.md): the label 4 px above its control; a group's legend is its
  // first row (floated, so it is an ordinary flex item), spaced by the same gap.
  assert.match(css, /\.ds-inspector \.ds-field > \.ds-label \{ margin-bottom: 0; \}/);
  assert.match(css, /\.ds-inspector \.ds-choices \{ gap: var\(--ds-editor-label-gap\); \}/);
  assert.match(css, /\.ds-inspector fieldset > legend:not\(\.ds-sr-only\) \{ float: left; width: 100%; margin: 0; padding: 0; \}/);
  assert.match(css, /\.ds-inspector \.ds-choice-text \{ gap: var\(--ds-editor-label-gap\); \}/);
  // A settings row is a label above its controls, like a field.
  assert.match(css, /\n\.ds-settings-row \{ display: flex; flex-direction: column; gap: var\(--ds-space-4\); min-width: 0; \}/);
  // The old side panel's label column is gone: no rule reads it or the old settings body.
  for (const file of ['app/design-system.css', 'app/editor.css']) {
    const src = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(src, /--ds-settings-label-w|\.ds-settings-body/, file);
  }
});

test('chips, swatches and the quality cards: the choices wrap; the credits drop under the name', () => {
  const css = read('app/editor.css');
  assert.match(rule(css, '.editor-swatch-list, .editor-chip-list'), /display: flex; flex-wrap: wrap; align-items: center; gap: var\(--ds-space-8\); min-width: 0;/);
  assert.match(rule(css, '.editor-quality-label'), /flex-wrap: wrap;/, 'the credits drop under the name in a narrow panel');
  // Key visual's quality: the same quality cards, in the Format section (components/editor/kv-quality.tsx).
  assert.match(read('components/editor/kv-quality.tsx'), /<SettingsSection title="Quality" section="format">\n\s*<RadioGroup legend="Quality" legendHidden className="editor-quality">/);
  // The section already says Quality, so the group's own legend is for screen readers only.
  assert.match(html(h(RadioGroup, { legend: 'Quality', legendHidden: true }, h(Radio, { name: 'q', label: '1K', onChange: noop }))), /^<fieldset class="ds-choices"><legend class="ds-sr-only">Quality<\/legend>/);
});

test('every group of choices is a .ds-choices fieldset with its legend first, so the grid can place it', () => {
  const quality = html(h(QualitySettings, { value: 'standard', onChange: noop, costs: { standard: 4, high: 8 } }));
  assert.match(quality, /<fieldset class="ds-choices editor-quality"><legend class="ds-label">Quality<\/legend><label class="ds-radio">/);
  assert.match(html(h(RadioGroup, { legend: 'Format' }, h(Radio, { name: 'f', label: 'Wide', onChange: noop }))), /^<fieldset class="ds-choices"><legend class="ds-label">Format<\/legend><label class="ds-radio">/);
  const chips = html(h(ChoiceChips, { legend: 'View', name: 'v', choices: [{ id: 'a', name: 'Front' }, { id: 'b', name: 'Side' }], value: 'a', onChange: noop }));
  assert.match(chips, /^<fieldset class="ds-choices editor-chips"><legend class="ds-label">View<\/legend><div class="editor-chip-list"><label class="editor-chip"><input class="editor-choice-input" type="radio" name="v" checked=""\/><span>Front<\/span><\/label><label class="editor-chip">/);
  const car = html(h(CarSettings, { cars: ['Demo SUV'], car: 'Demo SUV', onCar: noop, options: { colours: [{ id: 'blue', name: 'Demo Blue', swatch: 'var(--ds-accent)' }], trims: [], views: [], frames: 0 }, state: { colour: 'blue' }, onColour: noop, onTrim: noop, onView: noop, controlsInEditor: true }));
  assert.match(car, /<fieldset class="ds-choices editor-swatches"><legend class="ds-label">Colour<\/legend><div class="editor-swatch-list"><label class="editor-swatch" title="Demo Blue">[\s\S]*?<span class="ds-help editor-swatch-name">Demo Blue<\/span><\/div><\/fieldset>/);
  // A settings row names its one control.
  assert.equal(html(h(SettingsRow, { label: 'Smart pick', htmlFor: 'sp' }, h('span', null, 'controls'))), '<div class="ds-settings-row"><label class="ds-label" for="sp">Smart pick</label><span>controls</span></div>');
  // No settings component draws a group of choices outside .ds-choices (the per-car placement sliders are fields, not choices).
  const dir = new URL('../components/editor/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.tsx'))) {
    for (const m of read('components/editor/' + f).matchAll(/<fieldset className="([^"]*)"[^>]*>\s*<legend/g)) {
      if (m[1] === 'editor-lineup-place') continue;
      assert.match(m[1], /(^| )ds-choices( |$)/, `${f}: fieldset.${m[1]}`);
    }
  }
});
