// Work on a company's own AI key counts against its monthly credits like any other (owner, 2026-12-12):
// every cost shows in credits before it starts and "Used N credits" after it, whichever key pays the
// provider. No sentence says own-key work is free, and the words never name a provider (NO_PROVIDER_NAMES).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {costTag,credits,OWN_KEY} from '../lib/ds/words.ts';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const PROVIDERS = /OpenAI|Google|Gemini|Higgsfield|Topaz|Kling|Nano Banana/;

test('own-key words: say the credits still count, never a provider name', () => {
  assert.equal(OWN_KEY, 'Uses your company’s AI key and counts against your monthly credits');
  assert.doesNotMatch(OWN_KEY, PROVIDERS);
  assert.doesNotMatch(OWN_KEY, /no credits|\b0 credits?\b/);
});

test('every cost is a number of credits', () => {
  assert.equal(costTag(4), '4 credits');
  assert.equal(costTag(1), '1 credit');
  assert.equal(costTag(1250), '1,250 credits');
  assert.equal(credits(0), '0 credits');
});

test('the shared pieces show credits on every key: Generate, the cost label, the history and result badges, Home and the account', () => {
  // Generate (every tool): the cost as it is; at 100% Generate stops on any key.
  const screen = read('components/editor/editor-screen.tsx'), ds = read('components/ds/editor.tsx');
  assert.match(screen, /<GenerateButton cost=\{cost\} /);
  assert.match(screen, /if\(m&&m\.level===100&&cost!==0\)return \{title:'No credits left this month'/);
  assert.doesNotMatch(screen, /own key|payer/);
  assert.match(ds, /cost: Cost;/);
  assert.match(ds, /<span className="ds-btn-meta">· \{costTag\(cost\)\}<\/span>/);
  // The label before smaller actions and what a result used.
  const credit = read('components/credits.tsx'), parts = read('components/editor/parts.tsx');
  assert.match(credit, /<Coins size=\{12\} aria-hidden="true"\/>Used \{creditsLabel\(credits\)\}/);
  assert.match(parts, /\{used\?`Used \$\{creditWords\(credits\)\}`:creditWords\(credits\)\}/);
  // Nowhere does a page or the server treat a client's own key as free.
  const pages = ['components/credits.tsx', 'components/editor/parts.tsx', 'components/editor/visuals-engine.tsx', 'components/editor/lineup-parts.tsx', 'app/storyboard/page.tsx', 'app/key-visual/page.tsx', 'app/films/page.tsx', 'components/workspace/pages.tsx', 'components/workspace/home.tsx', 'components/shell/account-page.tsx', 'components/shell/side-nav.tsx', 'lib/ds/words.ts', 'lib/credits/usage.ts'];
  for (const f of pages) assert.doesNotMatch(read(f), /==='own key'|OWN_KEY_(?:TAG|PRICE|USED)|OWN_KEYS_|usedOwnKey|ownKeysLine/, f);
  for (const f of ['components/connection-settings.tsx', 'components/google-connection.tsx', 'components/company/own-keys.tsx', 'components/editor/films-parts.tsx', 'components/editor/swap-parts.tsx', 'lib/ds/words.ts']) assert.doesNotMatch(read(f), /\b0 credits\b|key[^'.]*no credits|no credits[^'.]*key/i, f);
});
