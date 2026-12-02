// The right panel (docs/right-panel-rules.md): its rules are written down once, its numbers are tokens, its pieces
// are the design system's, and check:ui measures what can be measured, held at zero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { EDITOR_RULES, RATCHETED } from '../scripts/ui/ratchet.mjs';
import { EDITOR_JOURNEYS } from '../scripts/ui/screens.mjs';

const read = (f) => fs.readFileSync(f, 'utf8');

test('the rules: 28 of them, the source of truth named in CLAUDE.md, no third-party names', () => {
  const doc = read('docs/right-panel-rules.md');
  const rules = [...doc.matchAll(/^(\d+)\. \[(S|I|S\/I)\] /gm)].map((m) => Number(m[1]));
  assert.deepEqual(rules, Array.from({ length: 28 }, (_, i) => i + 1));
  assert.match(read('CLAUDE.md'), /`docs\/right-panel-rules\.md`: the right panel's structure and its 28 rules, the source of truth/);
  assert.match(read('docs/editor-rules.md'), /right-panel-rules\.md/);
  // The repository is public: the report's sources (vendors and their design systems) are not named. The names are
  // kept here only as the first 16 hex digits of their SHA-256, so this test doesn't name them either.
  const NAMED = new Set(['5b79d0d574eedd09','3db1f560db626918','77e5604feeaf6e01','0d43c250a28f3d1d','4502846f2b0708ba','3f4a09b92ccf3382','ee9021c84f33366b','3a7bd3e2360a3d29','18ccba186d8757c2','66dc8bf3821c48bc','d61752abfdf7c0a1','ae679821f0649c15','50b2676afbe30c83','53009c20073f1d96','afac327e73694e68','9e365138bc2227d9','d931372ba7f836a0','8a105898989c6e17','28d79d50ff515a79','1fd6202c9bb335c6','04e400bfa26174f4','eae8e3404182477f','bbdefa2950f49882','916a98f0fa2a39af','c0b0109d9439de57','2424ec01f9420f6c']);
  const hash = (w) => crypto.createHash('sha256').update(w).digest('hex').slice(0, 16);
  for (const w of new Set(doc.toLowerCase().match(/[a-z]+/g))) assert.ok(!NAMED.has(hash(w)), 'a third-party name in docs/right-panel-rules.md: ' + hash(w));
  assert.doesNotMatch(doc, /\bnn\/g\b/i);
  // Every count it says check:ui measures is one of the ratcheted counts.
  for (const [, k] of doc.matchAll(/^\| `(\w+)` \|/gm)) assert.ok(EDITOR_RULES.includes(k), k);
});

test('the numbers are tokens: 340 wide, 16 / 4 / 8 / 24, rows 32, the footer button 40, the header 48', () => {
  const t = read('app/tokens.css');
  const want = {
    '--ds-editor-panel': '340px', '--ds-editor-label-gap': 'var(--ds-space-4)', '--ds-editor-row-gap': 'var(--ds-space-8)', '--ds-editor-pad': 'var(--ds-space-16)',
    '--ds-editor-section-gap': 'var(--ds-space-24)', '--ds-editor-row-h': '32px', '--ds-editor-action-h': '40px', '--ds-editor-header-h': '48px',
    '--ds-editor-swatch': '28px', '--ds-editor-icon-btn': '28px', '--ds-editor-hit': '32px', '--ds-editor-number-w': '56px',
  };
  for (const [k, v] of Object.entries(want)) assert.ok(t.includes(`  ${k}: ${v};`), `${k}: ${v}`);
  // On a touch screen the rows and targets grow to the touch size, never below WCAG's 24 px.
  assert.match(t, /@media \(pointer: coarse\), \(max-width: 768px\) \{[\s\S]*?--ds-editor-row-h: 44px;[\s\S]*?--ds-editor-hit: 44px;/);
});

test('the pieces: one shell, folding sections as buttons in headings, remembered safely, Generate never dead', () => {
  const src = read('components/ds/inspector.tsx');
  for (const name of ['InspectorShell', 'PanelHeader', 'PanelIconButton', 'InspectorFooter', 'PanelAction', 'PanelMemory', 'InspectorSection', 'InspectorRow', 'NumberField', 'NumberPair', 'SliderField', 'ToggleRow', 'ChoiceRow', 'SwatchRow', 'InspectorTabs']) {
    assert.match(src, new RegExp(`export (function|const) ${name}\\b`), name);
  }
  // Header, body, footer; the body the only scroll.
  assert.match(src, /data-panel-header[\s\S]*data-panel-body[\s\S]*data-panel-footer/);
  // A section header is a button in a heading, with aria-expanded and aria-controls; its part hidden when folded.
  assert.match(src, /<Heading className="ds-inspector-title">\s*<button type="button" className="ds-inspector-toggle" id=\{base \+ 't'\} aria-expanded=\{open\} aria-controls=\{base \+ 'r'\}/);
  assert.match(src, /<div className="ds-inspector-fold" id=\{base \+ 'r'\} hidden=\{!open\}>/);
  // Local storage only inside try/catch, and never an empty catch.
  for (const m of src.matchAll(/window\.localStorage\.\w+\([^)]*\)/g)) {
    const before = src.slice(Math.max(0, m.index - 40), m.index);
    assert.match(before, /try \{[^}]*$/, 'localStorage outside try: ' + m[0]);
  }
  assert.doesNotMatch(src, /catch \{\s*\}|catch \(\w+\) \{\s*\}/);
  // The footer's button: aria-disabled and its reason in words, never the disabled attribute.
  const action = src.slice(src.indexOf('export function PanelAction'), src.indexOf('// ── Sections'));
  assert.doesNotMatch(action, /\sdisabled=\{/);
  assert.match(action, /aria-disabled=\{blocked \|\| busy \? true : undefined\}/);
  assert.match(action, /role="status">\{blocked\}/);
  // An icon button carries its name and a tooltip with it.
  assert.match(src, /aria-label=\{label\}[\s\S]{0,120}<span className="ds-tip" aria-hidden="true">\{label\}/);
  // The CSS: a folded part is hidden whatever its display; the body scrolls, the panel itself doesn't.
  const css = read('app/design-system.css');
  assert.match(css, /\.ds-inspector-fold\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.ds-inspector-body \{[^}]*overflow-y: auto;/);
  assert.match(css, /\.ds-inspector \{[^}]*overflow: hidden;/);
  assert.match(css, /\.ds-inspector \{\s*--ds-control-h: var\(--ds-editor-row-h\);/);
});

test('the editor: element first, Position and size folded, the page when nothing is selected, the header acts', () => {
  const src = read('components/canvas/design-panel.tsx');
  // Every Position and size is folded at first; Opacity and the element's own sections come in the shared order.
  for (const m of src.matchAll(/<InspectorSection section="position"[^>]*>/g)) assert.match(m[0], /fold="closed"/);
  const text = src.slice(src.indexOf("if(layer.kind==='text')return"), src.indexOf("if(layer.kind==='image')return"));
  const at = (s) => text.indexOf(s);
  assert.ok(at('<TextSection') < at('<ParagraphSection') && at('<ParagraphSection') < at('<EffectsSection') && at('<EffectsSection') < at('{position}{opacity}'));
  assert.match(src, /<InspectorSection section="page" title="Page">/);
  assert.match(src, /<InspectorSection section="layers" title="Layers" fold="open">[\s\S]*actions\.showLayers/);
  // Duplicate and Delete as buttons; Lock and Hide in More, so the name has the room (owner, 2026-12-01).
  for (const label of ['Duplicate', 'Delete']) assert.match(src, new RegExp(`<PanelIconButton label="${label}"`), label);
  for (const label of ['Lock', 'Hide']) assert.doesNotMatch(src, new RegExp(`<PanelIconButton label="${label}"`), label);
  assert.match(src, /<Menu label="More"[\s\S]{0,200}\{locked\?'Unlock':'Lock'\}<\/MenuItem>[\s\S]{0,200}\{hidden\?'Show':'Hide'\}<\/MenuItem>/);
  // The order the panel builds in is the order check:ui holds it to.
  const order = (file, re) => JSON.parse(read(file).match(re)[1].replace(/'/g, '"'));
  const built = order('components/ds/inspector.tsx', /export const SECTION_ORDER: readonly InspectorSectionId\[\] = (\[[^\]]+\])/);
  const held = order('scripts/ui/checks.mjs', /const ORDER = (\[[^\]]+\]);/);
  assert.deepEqual(built, held);
  // The editor puts it in the shared shell, with the Design and Layers tabs and the header above the body.
  const page = read('components/canvas/editor-page.tsx');
  assert.match(page, /<PanelMemory storageKey=\{panelMemory\}>\s*<InspectorShell className="canvas-inspector" label="Design and layers" header=\{<>/);
});

test('a popover from the panel lies over its body: never the header with its tabs, the footer or the page bars', () => {
  const src = read('components/canvas/popover.tsx');
  assert.match(src, /panel\?\.querySelector\(':scope > \[data-panel-body\]'\)\?\.getBoundingClientRect\(\)/);
  assert.match(src, /const lo=Math\.max\(GAP,body\?body\.top\+GAP\/2:0\),hi=Math\.min\(window\.innerHeight-GAP,body\?body\.bottom-GAP\/2:window\.innerHeight\);/);
  // Never taller than the room: no floor that pushes it past the body.
  assert.doesNotMatch(src, /Math\.max\(200,/);
});

test('check:ui: the new counts are ratcheted at zero, the rule states open every fold, and the keys are pressed', () => {
  const NEW = ['panelTouching', 'panelControlHeight', 'panelTargets', 'panelStructure', 'panelFocusCovered', 'controlsCovered'];
  const base = JSON.parse(read('scripts/ui-baseline.json'));
  for (const k of NEW) { assert.ok(EDITOR_RULES.includes(k) && RATCHETED.includes(k), k); assert.equal(base.counts[k], 0, k); }
  const checks = read('scripts/ui/checks.mjs');
  for (const k of NEW) assert.match(checks, new RegExp(`out\\.${k}\\.push\\(`), k);
  // The footer and header never cover a focused control, and nothing is cut off by the body.
  // Measured where they are after the focus (which can scroll the page too), and the page's scroll put back.
  assert.match(checks, /el\.focus\(\{ focusVisible: false \}\);[\s\S]{0,400}zones = \[head, foot\]\.filter\(Boolean\)\.map\(\(z\) => z\.getBoundingClientRect\(\)\);[\s\S]{0,600}under the header or footer/);
  assert.match(checks, /if \(window\.scrollX !== pageX \|\| window\.scrollY !== pageY\) window\.scrollTo\(pageX, pageY\);/);
  // Nothing static is drawn over a control. An overlay a person opened covers what is under it on purpose, but stays
  // in its place: one from a panel's body inside that body (the colour list over the Layers tab fails here); any
  // other never over its own opener or a page bar (the account menu). Its opener is found by aria-controls first,
  // since the account button says it is open without aria-haspopup (the full sweep's 13 reports).
  const covered = checks.slice(checks.indexOf('const OVERLAY = '), checks.indexOf('out.controlsCovered.push({ el: describe(el), by: describe(hit) });'));
  assert.match(covered, /const OVERLAY = '\[role="menu"\], \[role="dialog"\], \[role="listbox"\], \[data-editor-popover\]/);
  assert.match(covered, /const named = expanded\.find\(\(t\) => !o\.contains\(t\) && \(t\.getAttribute\('aria-controls'\) \|\| ''\)/);
  assert.match(covered, /outside: 'its panel body'/);
  assert.match(covered, /over: 'its own opener'/);
  assert.match(covered, /!bar\.contains\(from\) && overlaps\(r, bar\.getBoundingClientRect\(\)\)/);
  assert.match(covered, /if \(opened\.some\(\(o\) => o\.contains\(hit\) && !o\.contains\(el\)\)\) continue;/);
  assert.doesNotMatch(covered, /\[aria-haspopup\]\[aria-expanded="true"\]/);
  assert.match(read('docs/right-panel-rules.md'), /^\| `controlsCovered` \|/m);
  const ui = read('scripts/check-ui.mjs');
  // Only the sections' own headers: a popover's button says aria-expanded too, and its popover was never closed.
  assert.match(ui, /button\.ds-inspector-toggle\[aria-expanded="false"\]'\)\]; for \(const b of shut\) b\.click\(\);[\s\S]{0,600}editorRules: await page\.evaluate\(editorRules\)/);
  assert.ok(EDITOR_JOURNEYS.some((j) => j.id === 'panel-keyboard'));
  const journey = ui.slice(ui.indexOf("'panel-keyboard': async"), ui.indexOf("'editor-toasts': async"));
  for (const key of ["press('ArrowRight')", "press('ArrowLeft')", "press('Enter')", "press('Space')", "press('Shift+ArrowUp')"]) assert.ok(journey.includes(key), key);
});

test("a layer's name is one line of words: line breaks and runs of spaces read as one space", async () => {
  const { layerTitle } = await import('../lib/editor/doc.ts');
  const text = (name, words) => ({ kind: 'text', name, text: words });
  // A text still named after its style shows its words, on one line.
  assert.equal(layerTitle(text('Subheading', 'Line one\nLine two')), 'Line one Line two');
  assert.equal(layerTitle(text('Heading', '  Two   spaces\r\n\tand a tab  ')), 'Two spaces and a tab');
  // With no words yet it shows the style's name; a renamed text shows its name, also on one line.
  assert.equal(layerTitle(text('Body text', ' \n ')), 'Body text');
  assert.equal(layerTitle(text('Hero  line', 'Line one\nLine two')), 'Hero line');
  assert.equal(layerTitle({ kind: 'shape', name: 'Demo\nshape' }), 'Demo shape');
  // One helper for the header and the Layers list, kept with the document's types.
  const design = read('components/canvas/design-panel.tsx'), layers = read('components/canvas/layers-panel.tsx');
  assert.match(design, /import \{[^}]*\blayerTitle\b[^}]*\} from '@\/lib\/editor\/doc';/);
  assert.match(design, /title=\{one\?layerTitle\(one\):/);
  assert.doesNotMatch(design, /function layerTitle/);
  assert.match(layers, /import \{[^}]*\blayerTitle\b[^}]*\} from '@\/lib\/editor\/doc';/);
  assert.match(layers, /const shownWords=layerTitle;/);
  const ui = read('scripts/check-ui.mjs');
  const journey = ui.slice(ui.indexOf("'panel-keyboard': async"), ui.indexOf("'editor-toasts': async"));
  assert.match(journey, /getByLabel\('Text name'\)\.inputValue\(\)/);
  assert.match(journey, /locator\('\.canvas-layer-words'\)/);
});

test('Design and Layers each keep their own place in the panel body, never the other tab\'s', () => {
  const ds = read('components/ds/inspector.tsx');
  const panel = ds.slice(ds.indexOf('export function InspectorTabPanel'));
  // The place is kept per tab on every scroll of the body, and put back (the top the first time) as the tab changes.
  assert.match(panel, /closest\('\[data-panel-body\]'\)/);
  assert.match(panel, /addEventListener\('scroll', keep, \{ passive: true \}\)/);
  assert.match(panel, /kept\.current\.set\(shown\.current, body\.scrollTop\)/);
  assert.match(panel, /React\.useLayoutEffect\(\(\) => \{[\s\S]{0,300}body\.scrollTop = kept\.current\.get\(tab\) \?\? 0;[\s\S]{0,40}\}, \[tab\]\);/);
  // check:ui's panel-keyboard journey switches the tabs at 1024 x 768 with each scrolled, both ways.
  const ui = read('scripts/check-ui.mjs');
  const journey = ui.slice(ui.indexOf("'panel-keyboard': async"), ui.indexOf("'editor-toasts': async"));
  assert.match(journey, /setViewportSize\(\{ width: 1024, height: 768 \}\)/);
  for (const said of ['Design opened at', 'Layers opened at', "the tabs' places were the same"]) assert.ok(journey.includes(said), said);
});
