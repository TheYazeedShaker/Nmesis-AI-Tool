// Key visual's owner pass (2026-12-12): the panel's one reference and its quality, the generation progress,
// the versions strip, the comparison and the page's wiring (items 1, 2, 4, 7, 8, 9, 11, 12, 13).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tsxLoader } from './support/load-tsx.mjs';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const h = React.createElement;
const noop = () => {};
let account = { features: { 'studio.pinterest': true }, upsell: { 'studio.pinterest': 'Growth' } };
const studioAccount = {
  useAccount: () => account,
  hasFeature: (a, k) => !!a && a.features[k] === true,
  planEnded: () => false,
  PLAN_ENDED_CHIP: 'Your plan has ended',
  AskNmesis: () => h('a', { href: '/help' }, 'Ask Nmesis'),
};
const stubs = {
  '@/components/studio-account': studioAccount,
  '@/components/references/references-panel': { ReferenceCredit: ({ credit }) => h('span', null, credit.name) },
};
const load = tsxLoader(stubs);
const { KeyVisualReference, LINK_PLACEHOLDER } = load('components/editor/kv-reference.tsx');
const { OutputQuality, TIER_SIZE, TIER_EDGE, tierOfSize } = load('components/editor/kv-quality.tsx');
const { GenerationProgress, elapsedWords } = load('components/editor/kv-progress.tsx');
const { VersionStrip } = load('components/editor/version-strip.tsx');
const { VisualComparison, compareOptions } = load('components/visual-comparison.tsx');
const draw = (C, props) => renderToStaticMarkup(h(C, props));
const slot = (props) => draw(KeyVisualReference, { item: null, onFile: noop, onRemove: noop, onOpen: noop, link: '', onLink: noop, onAddLink: noop, ...props });

test('the reference slot: empty by default, a drop zone, a link with the generic placeholder; nothing chosen for the person', () => {
  assert.equal(LINK_PLACEHOLDER, 'Paste a picture or page link');
  const empty = slot({});
  assert.match(empty, /data-editor-section="inputs"/);
  assert.match(empty, />Reference<\/h2>/);
  assert.match(empty, /Drop a picture, browse, or paste one/);
  assert.match(empty, /placeholder="Paste a picture or page link"/);
  assert.doesNotMatch(empty, /<img /, 'no default reference');
  assert.doesNotMatch(empty, /Smart pick|Picked for you|Main reference/);
});

test('with a picture: it opens full screen, Replace and Remove are buttons; a link error is tied to its field', () => {
  const item = { key: 'upload:a', src: '/api/assets/a', thumb: '/api/assets/a?thumb=1', name: 'Demo SUV at dusk', provider: 'upload', assetId: 'a' };
  const html = slot({ item, linkError: 'The link could not be imported.' });
  assert.match(html, /<button type="button" class="kv-ref-open" aria-label="View the reference full screen: Demo SUV at dusk"/);
  assert.match(html, /<img src="\/api\/assets\/a\?thumb=1" alt=""/);
  assert.match(html, />Replace<\/button>/);
  assert.match(html, />Remove<\/button>/);
  assert.equal((html.match(/<img /g) || []).length, 1, 'one slot, one picture');
  const errorId = /<p class="ds-error" id="([^"]+)" role="alert">The link could not be imported\./.exec(html)?.[1];
  assert.ok(errorId);
  assert.match(html, new RegExp(`aria-describedby="${errorId}" aria-invalid="true"`));
});

test('the link is a plan feature: without it, the field is off and says which plan has it', () => {
  account = { features: {}, upsell: { 'studio.pinterest': 'Growth' } };
  try {
    const html = slot({});
    assert.match(html, /<input[^>]*disabled=""[^>]*placeholder="Paste a picture or page link/);
    assert.match(html, /Available on Growth/);
  } finally { account = { features: { 'studio.pinterest': true }, upsell: { 'studio.pinterest': 'Growth' } }; }
});

test('quality: 1K, 2K, 4K and 8K with their credits; one not on the plan shows a lock and why; 8K is made at 4K', () => {
  assert.deepEqual(TIER_SIZE, { '1k': '1536x864', '2k': '2048x1152', '4k': '3840x2160', '8k': '3840x2160' });
  assert.equal(TIER_EDGE['8k'], 7680);
  assert.equal(tierOfSize('3840x2160'), '4k');
  assert.equal(tierOfSize('1536x864'), '1k');
  assert.equal(tierOfSize(undefined), '2k');
  const html = draw(OutputQuality, { value: '2k', onChange: noop, costs: { '1k': 2, '2k': 4, '4k': 8, '8k': 20 }, locked: { '8k': 'Available on Enterprise' } });
  assert.match(html, /data-editor-section="format"/);
  for (const t of ['1K', '2K', '4K', '8K']) assert.match(html, new RegExp(`<span class="kv-tier-name">(<svg[^>]*>.*?</svg>)?${t}</span>`), t);
  assert.match(html, /2 credits/);
  assert.match(html, /8 credits/);
  assert.doesNotMatch(html, /20 credits/, 'a locked option shows why, not a price');
  assert.match(html, /Available on Enterprise/);
  assert.equal((html.match(/disabled=""/g) || []).length, 1);
  assert.match(html, /checked=""[^>]*value="2k"|value="2k"[^>]*checked=""/);
});

test('progress: the real steps in words, the time so far, role=status; no percentage', () => {
  assert.equal(elapsedWords(0), '0:00');
  assert.equal(elapsedWords(65_400), '1:05');
  const html = draw(GenerationProgress, { phase: 'generate', startedAt: Date.now() });
  assert.match(html, /<b role="status">Generating<\/b>/);
  assert.match(html, /<li data-state="done">.*Taking your view<span class="ds-sr-only"> \(done\)<\/span><\/li><li data-state="current" aria-current="step">.*Generating<\/li><li data-state="next">.*Finishing<\/li>/);
  assert.match(html, /0:00/);
  assert.doesNotMatch(html, /%|progressbar/);
  const eightK = draw(GenerationProgress, { phase: 'upscale', startedAt: Date.now(), eightK: true, overlay: true });
  assert.match(eightK, /data-overlay="true"/);
  assert.match(eightK, /Enlarging to 8K/);
  assert.match(eightK, /Your 4K image is saved/);
  assert.doesNotMatch(draw(GenerationProgress, { phase: 'generate', startedAt: Date.now(), fromView: false }), /Taking your view/, 'a refinement takes no view');
  // Movement stops when the system asks for less.
  assert.match(read('app/key-visual/editor-visuals.css'), /@media \(prefers-reduced-motion: reduce\) \{ \.kv-progress-shimmer \{ animation: none;/);
});

test('versions: hidden for one, a row of named buttons for two or more, the one shown marked', () => {
  const v = (id, extra = {}) => ({ id, n: 1, src: `/api/assets/${id}`, quality: 'standard', used: 4, provider: 'openai', at: '10:00', label: `Demo SUV · ${id}`, status: 'ready', ...extra });
  assert.equal(draw(VersionStrip, { versions: [v('a')], current: 'a', onPick: noop }), '');
  const html = draw(VersionStrip, { versions: [v('a'), v('b', { src: undefined, status: 'working' }), v('c', { src: undefined, status: 'failed' })], current: 'a', onPick: noop });
  assert.match(html, /<h2 class="kv-versions-title" id="[^"]+">Versions <span class="ds-muted">3<\/span><\/h2>/);
  assert.match(html, /<button type="button" class="kv-version" data-version="a" data-status="ready" aria-current="true"/);
  assert.equal((html.match(/aria-current=/g) || []).length, 1);
  assert.match(html, /data-status="working"[^>]*title="Demo SUV · b · [^"]*In progress"/);
  assert.match(html, /<span class="ds-sr-only">Demo SUV · a/);
});

test('compare: on the design system, side by side first, with what the result was made from', () => {
  const visual = { id: 'v', title: 'Demo SUV', src: '/api/assets/v', status: 'ready', moodId: 'm', sourceId: 's', createdAt: '' };
  assert.deepEqual(compareOptions(visual).map((o) => o.id), ['inspiration', 'car']);
  const html = draw(VisualComparison, { visual, start: 'car' });
  assert.match(html, /<button type="button" aria-pressed="true">Side by side<\/button>/);
  assert.match(html, /<figcaption>Your car view<\/figcaption>/);
  assert.match(html, /<select class="ds-select"/);
  assert.doesNotMatch(read('app/globals.css'), /\.kv-compare|\.kv-slider/, 'the old dark-only styles are gone');
  assert.doesNotMatch(read('components/visual-comparison.tsx'), /className="secondary"|#[0-9a-f]{3,6}\b/);
});

test('compare: one fixed window, and the slider is the handle on the pictures, both lined up', () => {
  const src = read('components/visual-comparison.tsx'), css = read('app/key-visual/editor-visuals.css');
  assert.doesNotMatch(src, /type="range"|kv-compare-range/, 'no second slider under the pictures');
  assert.match(src, /role="slider"[^>]*tabIndex=\{0\}[^>]*aria-valuenow=\{position\}[^>]*onKeyDown=\{key\}/, 'the handle is the slider, keyboard included');
  assert.match(src, /onPointerDown=\{grab\} onPointerMove=\{drag\}/, 'dragging on the pictures moves it');
  assert.match(css, /\.ds-dialog\.kv-compare-dialog \{ width: [^;]+; height: [^;]+; \}/, 'the window has a fixed size');
  assert.match(css, /\.kv-compare-wipe > img \{[^}]*object-fit: cover;/, 'both pictures fill the same frame from the same corner');
  assert.match(read('app/key-visual/page.tsx'), /title="Compare" wide className="kv-compare-dialog"/);
});

test('the page: no engine or reference mode shown, Generate takes the view, paste anywhere, results full screen', () => {
  const kv = read('app/key-visual/page.tsx');
  // Items 8 and 9: fixed, never shown.
  assert.match(kv, /const PROVIDER='openai' as const,MODEL=OPENAI_IMAGE_MODEL,REFERENCE_MODE='match-inspiration' as const;/);
  assert.doesNotMatch(kv, /InspirationMatch|VisualsEngine|GoogleConnection|Nano Banana|Higgsfield ·|Made with|showProvider/);
  // Item 4: no "Use this view"; a refused frame is a plain message.
  assert.doesNotMatch(kv, /UseThisView|captureView|Use this view/);
  assert.match(kv, /\}catch\(e\)\{setError\(\(e as Error\)\.message\);setProgress\(null\)\}\n  finally\{preparingRef\.current=false;setPreparing\(false\)\}/);
  // Paste anywhere (Ctrl/Cmd+V): a picture or a link, never into a field's own paste or over a dialog.
  assert.match(kv, /document\.addEventListener\('paste',onPaste\)/);
  assert.match(kv, /if\(Array\.from\(document\.querySelectorAll\('dialog\[open\]'\)\)\.some\(d=>!d\.classList\.contains\('ds-panel-sheet'\)\)\)return;/);
  // A new picture replaces the one before.
  assert.equal((kv.match(/addReference\([^;]*\{replace:true\}\)/g) || []).length, 4);
  // Item 11: the reference and the result open in the design system's viewer (Escape, focus trap and return).
  assert.match(kv, /<Viewer items=\{viewing\?\.items\|\|\[\]\}/);
  assert.match(kv, /className="kv-result-open" onClick=\{\(\)=>openFull\(\[resultItem\(shown\)\],true\)\}/);
  // Item 1: the result's actions sit right under it, as real buttons.
  assert.match(kv, /<div className="kv-result-actions" role="group" aria-label="This version">/);
  assert.match(read('app/key-visual/editor-visuals.css'), /\.kv-result-actions \.ds-btn\.quiet \{ background: var\(--ds-btn-bg\); border-color: var\(--ds-btn-edge\); color: var\(--ds-btn-text\); \}/);
  // Item 2: the versions strip, shown only from two versions.
  assert.match(kv, /<VersionStrip versions=\{versions\}/);
  // 8K: the existing upscale, checked every few seconds and for a bounded time, stopped when the page closes.
  assert.match(kv, /const ENLARGE_CHECK_MS=6000,ENLARGE_LIMIT_MS=15\*60_000;/);
  assert.match(kv, /useEffect\(\(\)=>\(\)=>enlarging\.current\?\.abort\(\),\[\]\);/);
  assert.match(kv, /'\/api\/topaz\/jobs',\{method:'POST'/);
});
