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

// ── The tool pages (feat/right-panel-tools) ────────────────────────────────
// Each tool's settings in the panel's shared order (docs/right-panel-rules.md, tool pages): the inputs, the prompt,
// the few choices (format), the style, the tool's own, then Advanced, folded. Read in the order the page writes them.
test('the five tools: inputs, prompt, format, the tool’s own, then Advanced folded, each from the shared pieces', () => {
  const SECTION = ['inputs', 'prompt', 'format', 'style', 'tool', 'advanced'];
  const inOrder = (file, pieces) => {
    const src = read(file);
    let at = -1, last = -1;
    for (const [piece, section] of pieces) {
      const next = src.indexOf(piece, at + 1);
      assert.ok(next > at, `${file}: ${piece} comes next`);
      assert.ok(SECTION.indexOf(section) >= last, `${file}: ${piece} (${section}) out of order`);
      at = next; last = SECTION.indexOf(section);
    }
  };
  inOrder('app/key-visual/page.tsx', [['<CarSettings title="Car and view"', 'inputs'], ['<ReferenceList title="References"', 'inputs'], ['<PromptSettings label="Your idea (optional)"', 'prompt'], ['{quality}\n', 'format'], ['<SettingsSection title="How many" section="format">', 'format'], ['<SettingsSection title="Art direction" section="tool">', 'tool'], ['<SettingsSection title="Advanced" section="advanced" fold="closed">', 'advanced']]);
  inOrder('app/lineup/page.tsx', [['<LineupCars ', 'inputs'], ['<ReferenceList title="Inspiration"', 'inputs'], ['<PromptSettings label="Anything else? (optional)"', 'prompt'], ['<LineupQuality ', 'format'], ['<LineupLayout ', 'tool'], ['<Advanced><SettingsSection title="Image generator">', 'advanced']]);
  inOrder('app/films/page.tsx', [['<SettingsSection title="Starting frame" section="inputs">', 'inputs'], ['<SettingsSection title="Prompt" section="prompt">', 'prompt'], ['<FilmQualitySettings ', 'format'], ['<SettingsSection title="Film" section="tool">', 'tool'], ['<SettingsSection title="Estimate" section="tool">', 'tool'], ['<Advanced>', 'advanced']]);
  inOrder('app/swap/page.tsx', [['<SwapAdSection ', 'inputs'], ['<CarSettings ', 'inputs'], ['<SwapCarViews ', 'inputs'], ['<PromptSettings label="Anything to keep?"', 'prompt'], ['<SwapQuality ', 'format'], ['<SwapCostSection ', 'tool'], ['<Advanced>', 'advanced']]);
  inOrder('components/editor/storyboard-settings.tsx', [['<CarSettings ', 'inputs'], ['<SettingsSection title="Your car" section="inputs">', 'inputs'], ['<PromptSettings label="Your idea"', 'prompt'], ['<SettingsSection title="Quality" section="format">', 'format'], ['<SettingsSection title="Atmosphere" section="style">', 'style'], ['<SettingsSection title="Story" section="tool">', 'tool'], ['<Advanced>', 'advanced']]);
  // The shared pieces say where they sit.
  const parts = ['parts', 'lineup-parts', 'swap-parts', 'films-parts', 'reference-list', 'visuals-engine'].map((f) => read(`components/editor/${f}.tsx`)).join('\n');
  for (const [title, section] of [['Cars', 'inputs'], ['Layout', 'tool'], ['Reference ad', 'inputs'], ['Car views', 'inputs'], ['Cost', 'tool']]) assert.match(parts, new RegExp(`<SettingsSection title="${title}" section="${section}">`), title);
  assert.ok((parts.match(/<SettingsSection title="Quality" section="format">/g) || []).length >= 5, 'every Quality is the Format section');
  assert.doesNotMatch(parts, /<SettingsSection title="Quality" (id|section="(?!format))/);
  assert.match(parts, /return <SettingsSection title=\{title\} section="inputs">/, 'the references are inputs');
  // Sections are never nested: without a section a SettingsSection is a group with its own heading.
  assert.match(read('components/editor/parts.tsx'), /if\(section\)return <InspectorSection section=\{section\} title=\{title\} fold=\{fold\}>\{children\}<\/InspectorSection>;\n return <div className="editor-group" role="group" aria-labelledby=\{id\}><h3 className="editor-group-title" id=\{id\}>\{title\}<\/h3>\{children\}<\/div>;/);
  assert.match(read('components/editor/editor-screen.tsx'), /<InspectorSection section="advanced" title="Advanced" fold="closed" level=\{level\}>/);
  // Story's sample ideas are the prompt's "Try an example" (rule 17).
  assert.match(read('components/editor/storyboard-settings.tsx'), /role="group" aria-label="Try an example"/);
  // "Use this view" sits with the car in Swap too, while the configurator is on the canvas.
  // The shared piece (components/editor/parts.tsx UseThisView): the same button, and what stopped it right under it.
  assert.match(read('app/swap/page.tsx'), /\{stage==='car'&&<UseThisView busy=\{busy==='capture'\} disabled=\{\(!!busy&&busy!=='capture'\)\|\|refs\.length>=8\} error=\{captureError\} onClick=\{\(\)=>void capture\(\)\}\/>\}/);
});

test('Generate on a tool page is never a dead disabled button: it says why, in words (rule 19)', async () => {
  const { tsxLoader } = await import('./support/load-tsx.mjs');
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { GenerateButton } = tsxLoader({})('components/ds/editor.tsx');
  const html = renderToStaticMarkup(React.createElement(GenerateButton, { cost: 12, onGenerate: () => {}, why: 'Choose a view first' }));
  assert.doesNotMatch(html, /\sdisabled=""/);
  assert.match(html, /aria-disabled="true"/);
  assert.match(html, /Choose a view first/);
  assert.match(html, /Generate<span class="ds-btn-meta">· 12 credits<\/span>/);
  // No tool page hands EditorScreen a bare "disabled": each gives its reason.
  for (const f of ['app/key-visual/page.tsx', 'app/lineup/page.tsx', 'app/films/page.tsx', 'app/swap/page.tsx', 'app/storyboard/page.tsx']) {
    const src = read(f), from = src.indexOf('<EditorScreen '), screen = src.slice(from, src.indexOf('/>', src.indexOf('onGenerate', from)));
    assert.doesNotMatch(screen, /\sdisabled=\{/, f);
    assert.match(screen, /\swhy=\{/, f);
  }
  assert.match(read('app/lineup/page.tsx'), /issue\?say\(issue\):!hasInspiration\(tray,pin\)\?NEED_INSPIRATION:null/);
  assert.match(read('app/swap/page.tsx'), /!source\?'Choose a reference ad first\.':!refs\.length\?'Add at least one view of your car\.':null/);
});

test('switching the generator keeps the choices it can keep (rule 21)', () => {
  const lineup = read('app/lineup/page.tsx');
  // The prompt, the references and the cars are never touched by the switch; the size stays when the new one makes it.
  const from = lineup.indexOf(' function chooseProvider('), choose = lineup.slice(from, lineup.indexOf('\n', from));
  assert.match(choose, /if\(!sizes\.includes\(size\)\)\{setSize\('2048x1152'\);setSizeNote\('This generator doesn’t make that size, so it is set to 2K\.'\)\}else setSizeNote\(''\)/);
  assert.doesNotMatch(choose, /setBrief|setPin|setCars|removeReference/);
  assert.match(lineup, /onProvider=\{chooseProvider\}/);
  assert.match(lineup, /size==='3840x2160'\)\{setSize\('2048x1152'\);setSizeNote\('This generator doesn’t make that size, so it is set to 2K\.'\)\}else setSizeNote\(''\)/);
  // Key visual: the same for its generator and model, the note under the generator in the panel and in the refine dialog.
  const kv = read('app/key-visual/page.tsx');
  assert.match(kv, /function fitSize\(p:ImageProvider,m:string\)\{try\{imageSettings\(p,size,m\);setSizeNote\(''\)\}catch\{setSize\('2048x1152'\);setSizeNote\('This generator doesn’t make that size, so it is set to 2K\.'\)\}\}/);
  assert.match(kv, /setProvider\(next\);setImageModel\(nextModel\);fitSize\(next,nextModel\)\}/);
  assert.equal((kv.match(/onSize=\{chooseSize\}[^/]*\/>\{sizeNote&&<p className="ds-help" role="status">\{sizeNote\}<\/p>\}/g) || []).length, 2);
});

test('below 1024 px the panel is a bottom sheet: Settings opens it, Generate pinned to its foot, Esc closes it (rule 26)', () => {
  const layout = read('components/ds/editor.tsx'), css = read('app/design-system.css');
  assert.match(layout, /export const SHEET_BELOW = 1024;/);
  assert.match(layout, /<Dialog open=\{sheet && narrow\} onClose=\{\(\) => setSheet\(false\)\} title=\{settingsTitle\} variant="sheet" bare className="ds-panel-sheet">/);
  assert.match(layout, /footer=\{<InspectorFooter>\{generate\}<\/InspectorFooter>\}/);
  assert.match(css, /@media \(max-width: 1023\.98px\)/);
  // The journeys open the sheet on every tool page and measure it (check:ui).
  assert.match(read('scripts/ui/screens.mjs'), /export const TOOL_PANEL_SIZES = \[\[1440, 900\], \[1024, 768\], \[390, 844\]\];/);
  assert.ok(EDITOR_JOURNEYS.some((j) => j.id === 'tool-panel-states' && j.role === 'owner'));
  assert.ok(EDITOR_JOURNEYS.some((j) => j.id === 'tool-panel-proposals' && j.role === 'staff' && j.from === 'design-system'));
  const ui = read('scripts/check-ui.mjs');
  assert.match(ui, /getByRole\('button', \{ name: 'Settings', exact: true \}\)/);
  assert.match(ui, /a dead disabled button by Generate/);
  assert.match(ui, /Esc did not close the sheet/);
});

// ── The full sweep on fa28fd2 (PR 80): the three counts it raised, each fixed in the shared pieces ─────────
test('nothing in a tool panel is wider than the panel: chips wrap, notices wrap their words (rule 25)', () => {
  const editor = read('app/editor.css'), css = read('app/design-system.css');
  // Line-up's four layouts were held on one row (nowrap) and stood 198 px past the 340 px panel.
  assert.doesNotMatch(editor.replace(/\/\*[\s\S]*?\*\//g, ''), /\.editor-chips\[data-row\] \.editor-chip-list \{[^}]*nowrap/);
  assert.match(editor, /\n\.editor-swatch-list, \.editor-chip-list \{ display: flex; flex-wrap: wrap;/);
  assert.match(editor, /\n\.editor-chips\[data-row\] \.editor-chip \{ flex: 1 1 auto; \}/);
  // A notice in a panel keeps to its width, a long word too.
  assert.match(css, /\n\.ds-inspector \.ds-banner, \.ds-inspector \.ds-banner > span \{ min-width: 0; overflow-wrap: anywhere; \}/);
});

test('a control that gets focus scrolls fully into the panel’s body, clear of the header and footer (rules 23, 27)', async () => {
  const { tsxLoader } = await import('./support/load-tsx.mjs');
  const { revealFocus } = tsxLoader({})('components/ds/inspector.tsx');
  const calls = [], body = {}, field = { scrollIntoView: (o) => calls.push(o) };
  revealFocus({ target: field, currentTarget: body });
  assert.deepEqual(calls, [{ block: 'nearest', inline: 'nearest', behavior: 'instant' }]);
  revealFocus({ target: body, currentTarget: body });
  assert.equal(calls.length, 1, 'the body itself is never scrolled to');
  // Never under a pressed pointer: a scroll between the press and the release lost a layer row's click (the
  // full sweep on a359c71, WebKit, editor-rule-states; reproduced in Chromium on a row 6 px from the body's edge).
  const shell = read('components/ds/inspector.tsx');
  assert.match(shell, /<div className="ds-inspector-body" data-panel-body onPointerDown=\{press\} onFocus=\{\(e\) => \{ if \(!pressing\.current\) revealFocus\(e\); \}\}>\{children\}<\/div>/);
  assert.match(shell, /const press = \(\) => \{\n\s*pressing\.current = true;\n\s*const up = \(\) => \{ pressing\.current = false; window\.removeEventListener\('pointerup', up, true\); window\.removeEventListener\('pointercancel', up, true\); \};/);
  assert.match(read('app/design-system.css'), /\.ds-inspector-body \{[^}]*scroll-padding-block: var\(--ds-editor-pad\);/);
});

test('the sheet stays above the phone’s keyboard and its focused field stays in view (rule 26)', () => {
  const dialog = read('components/ds/dialog.tsx'), css = read('app/design-system.css');
  assert.match(dialog, /if \(!open \|\| variant !== 'sheet' \|\| !el \|\| !vv\) return;/);
  assert.match(dialog, /const covered = Math\.max\(0, Math\.round\(window\.innerHeight - vv\.height - vv\.offsetTop\)\);\n\s*el\.style\.setProperty\('--ds-keyboard', `\$\{covered\}px`\);/);
  assert.match(dialog, /if \(f instanceof HTMLElement && el\.contains\(f\)\) requestAnimationFrame\(\(\) => f\.scrollIntoView\(\{ block: 'nearest', inline: 'nearest' \}\)\);/);
  assert.match(dialog, /vv\.addEventListener\('resize', fit\);\n\s*vv\.addEventListener\('scroll', fit\);/);
  assert.match(dialog, /el\.style\.removeProperty\('--ds-keyboard'\);/);
  assert.match(css, /\n\.ds-sheet \{\n  margin: auto 0 var\(--ds-keyboard, 0px\); width: 100vw; max-width: 100vw; max-height: calc\(85dvh - var\(--ds-keyboard, 0px\)\);/);
  assert.match(css, /\.ds-dialog\.ds-panel-sheet\[open\] \{ height: min\(60dvh, calc\(100dvh - var\(--ds-keyboard, 0px\) - var\(--ds-space-48\)\)\); max-height: calc\(85dvh - var\(--ds-keyboard, 0px\)\);/);
});

test('the plan upsell’s gap is the spacing token (rule 4)', () => {
  assert.match(read('app/globals.css'), /\.upsell\{display:inline-flex;align-items:center;gap:var\(--ds-space-8\);flex-wrap:wrap\}/);
});

test('Use this view once on Key visual and Swap: in the panel’s car inputs, not under the car view', async () => {
  for (const f of ['app/key-visual/page.tsx', 'app/swap/page.tsx']) {
    const src = read(f);
    assert.equal((src.match(/<UseThisView /g) || []).length, 1, f);
    assert.doesNotMatch(src, />Use this view<\/Button>/, f + ': only the shared piece draws it');
    assert.match(src, /<ConfiguratorStage frame=\{0\} frames=\{0\} onFrame=\{\(\)=>undefined\}>/, f);
  }
  // The stage draws its own only where it is given onCapture (Line-up's car dialog, Story's car).
  const { tsxLoader } = await import('./support/load-tsx.mjs');
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { ConfiguratorStage, UseThisView } = tsxLoader({})('components/editor/parts.tsx');
  const stage = (props) => renderToStaticMarkup(React.createElement(ConfiguratorStage, { frame: 0, frames: 0, onFrame: () => {}, ...props }, React.createElement('iframe', { title: 'Configurator' })));
  assert.doesNotMatch(stage({}), /Use this view|editor-configurator-bar/);
  assert.match(stage({ onCapture: () => {} }), /<div class="editor-configurator-bar">.*Use this view<\/button><\/div>/);
  // What stopped it (the company's views used up…) is said right under it, tied to it; the button stays and can be pressed again.
  const LIMIT = 'Your company has used today’s 200 views from the configurator. More tomorrow, or ask Nmesis to raise it.';
  const underBar = stage({ onCapture: () => {}, captureError: LIMIT });
  assert.match(underBar, /<div class="editor-configurator-bar">.*Use this view<\/button><\/div><p class="ds-error" role="alert" id="([^"]+)" data-use-view-error="">.*Your company has used today’s 200 views/);
  assert.match(underBar, new RegExp('aria-describedby="' + /role="alert" id="([^"]+)"/.exec(underBar)[1] + '"'));
  assert.doesNotMatch(stage({ captureError: LIMIT }), /Use this view|data-use-view-error/, 'no sentence where there is no button');
  const inPanel = (props) => renderToStaticMarkup(React.createElement(UseThisView, { onClick: () => {}, ...props }));
  assert.doesNotMatch(inPanel({}), /role="alert"|aria-describedby/);
  const refused = inPanel({ error: LIMIT });
  assert.match(refused, /^<div class="editor-row"><button[^>]*aria-describedby="([^"]+)"[^>]*>.*Use this view<\/button><\/div><p class="ds-error" role="alert" id="\1" data-use-view-error="">.*Your company has used today’s 200 views/);
  assert.doesNotMatch(/<button[^>]*>/.exec(refused)[0], /disabled/, 'a refusal never disables or removes the button');
  for (const f of ['components/editor/lineup-capture.tsx', 'components/editor/storyboard-car.tsx']) assert.match(read(f), /onCapture=\{\(\)=>void capture\(\)\}/, f);
});

// The PR's own check:ui on 35e2db8: every shard passed, but the merge refused the report, "A rule state is in two
// shard reports: design-system|panel-sheet|staff|390x844|light". The five proposals were one state name; each is
// now named after its tool (and so is its screenshot).
test('each gallery proposal is its own rule state, so the shards merge', async () => {
  const { mergeReports } = await import('../scripts/ui/merge.mjs');
  const ui = read('scripts/check-ui.mjs');
  assert.match(ui, /const state = `\$\{name \? `\$\{name\}-` : ''\}\$\{sheet \? 'panel-sheet' : 'panel'\}`/);
  assert.match(ui, /toolPanel\(p, problems, run, \{ screen: 'design-system', to: `\/design-system\/proposals\/editor-\$\{tool\}`, w, h, role: 'staff', name: `editor-\$\{tool\}` \}\)/);
  assert.match(ui, /path\.join\(OUT, 'shots', `\$\{screen\}-\$\{state\}\$\{tool \? '' : '-home'\}--\$\{w\}--light\.png`\)/);
  const rs = (tool) => ({ screen: 'design-system', state: `editor-${tool}-panel-sheet`, role: 'staff', w: 390, h: 844, theme: 'light', editorRules: {} });
  const shard = (states, n) => ({ at: `2026-12-03T00:00:0${n}Z`, viewports: [], roles: [], results: [], scope: { screens: [], shard: `${n}/2` }, ruleStates: states });
  const merged = mergeReports([shard([rs('visuals'), rs('lineup')], 1), shard([rs('films'), rs('swap'), rs('storyboard')], 2)]);
  assert.equal(merged.ruleStates.length, 5);
  // The old single name in two shards is refused, as it was in CI.
  const old = { ...rs('x'), state: 'panel-sheet' };
  assert.throws(() => mergeReports([shard([old], 1), shard([{ ...old }], 2)]), /A rule state is in two shard reports: design-system\|panel-sheet\|staff\|390x844\|light/);
});
