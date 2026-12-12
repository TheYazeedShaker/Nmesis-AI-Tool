// Mask edit in the editor (owner, 2026-12-12, item 10): the image editor offers the same Gemini mask edit as
// Key visual and Line-up, priced on its button, for companies whose plan has it. It changes the picture itself,
// so it is offered before any layers are added, and the editor then opens the new picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const page=readFileSync('components/canvas/editor-page.tsx','utf8');

test('the editor offers Mask edit with its price, only where the plan has it', () => {
  assert.match(page,/maskEdit=hasFeature\(account,'studio\.area_edit'\)/);
  assert.ok(page.includes('{mayEdit&&maskEdit&&<Button size="sm" kind="quiet" icon={<Scissors aria-hidden="true"/>}'));
  assert.ok(page.includes('<span className="canvas-bar-word">Mask edit{maskCost!==null&&<span className="ds-btn-meta">· {creditWords(maskCost)}</span>}</span></Button>}'));
  assert.match(page,/googleImageCost\(MASK_EDIT_MODEL,'2048x1152'\)/);
});

test('it waits until there are no layers, and says why when there are', () => {
  assert.match(page,/const hasLayers=doc\.pages\.length>1\|\|Object\.keys\(doc\.layers\)\.length>0;/);
  assert.match(page,/disabled=\{!!busy\|\|readOnly\|\|hasLayers\} title=\{hasLayers\?'Mask edit changes the picture itself/);
});

test('the new picture opens in the editor; the dialog stays while the edit runs', () => {
  assert.match(page,/<AreaEditor key=\{visual\.id\} visual=\{visual\} titled=\{false\} onBusy=\{setMaskBusy\} onSaved=\{v=>\{setMaskOpen\(false\);const there=editorHref\('visual',v\.id\);if\(there\)router\.replace\(there\)/);
  assert.match(page,/onClose=\{\(\)=>\{if\(!maskBusy\)setMaskOpen\(false\)\}\}/);
});

test('on a narrower editor the bar keeps one row: Mask edit and Duplicate design show their icons, named and with a tooltip', () => {
  const css=readFileSync('app/canvas.css','utf8');
  assert.match(css,/@container canvas-editor \(min-width: 901px\) and \(max-width: 1120px\) \{\n  \.canvas-bar-word \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\);/);
  assert.ok(page.includes("`Mask edit · ${creditWords(maskCost)}`"));
  assert.ok(page.includes('title="Duplicate design" onClick={()=>void duplicateDesign()}><span className="canvas-bar-word">Duplicate design</span></Button>}'));
});
