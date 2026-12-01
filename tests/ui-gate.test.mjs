// The harness's gate (scripts/ui/gate.mjs): a switchable way out for one
// browser context, so a tab closed while offline stays offline until its
// context is gone (editor-close-after-edit; docs/design-audit/harness.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { startGate } from '../scripts/ui/gate.mjs';

/** One request to `url` through the proxy at `gate`, as a browser sends it (absolute URL), on a connection of its
 *  own (a connection the gate dropped is never reused); its status, or the error. */
function through(gate, url, method = 'GET') {
  const g = new URL(gate);
  return new Promise((resolve) => {
    const req = http.request({ hostname: g.hostname, port: g.port, path: url, method, agent: false, headers: { host: new URL(url).host }, timeout: 5000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ error: e.code || e.message }));
    req.end(method === 'GET' ? undefined : '{}');
  });
}

test('the gate carries a context’s requests while open, and refuses every one once shut', async (t) => {
  const seen = [];
  const studio = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); res.end('ok'); });
  await new Promise((r) => studio.listen(0, '127.0.0.1', r));
  t.after(() => studio.close());
  const gate = await startGate();
  t.after(() => gate.close());
  const origin = `http://127.0.0.1:${studio.address().port}`;

  assert.equal(gate.carried, 0);
  assert.deepEqual(await through(gate.server, `${origin}/editor?x=1`), { status: 200, body: 'ok' });
  assert.equal(gate.carried, 1, 'what went through is counted: none would mean the context bypasses the gate');
  assert.deepEqual(seen, ['GET /editor?x=1']);

  gate.shut();
  const refused = await through(gate.server, `${origin}/api/edits/demo/draft`, 'PUT');
  assert.ok(refused.error, `a shut gate answers nothing (got ${JSON.stringify(refused)})`);
  assert.deepEqual(seen, ['GET /editor?x=1'], 'nothing reached the Studio while the gate was shut');
  assert.deepEqual(gate.refused.map((r) => `${r.method} ${r.path}`), ['PUT /api/edits/demo/draft']);
  assert.ok(Number.isFinite(gate.refused[0].t));
  assert.equal(gate.open, false);
});

test('the gate says the Studio is unreachable (502) rather than hanging when the Studio is gone', async (t) => {
  const gate = await startGate();
  t.after(() => gate.close());
  const gone = http.createServer();
  await new Promise((r) => gone.listen(0, '127.0.0.1', r));
  const port = gone.address().port;
  await new Promise((r) => gone.close(r));
  assert.equal((await through(gate.server, `http://127.0.0.1:${port}/`)).status, 502);
});

test('editor-close-after-edit keeps the reopened tab offline until its context is closed, then checks the restore', () => {
  const src = fs.readFileSync('scripts/check-ui.mjs', 'utf8');
  const start = src.indexOf("'editor-close-after-edit': async");
  const end = src.indexOf('\n  },\n', start);
  assert.ok(start > 0 && end > start, 'the journey is found');
  const j = src.slice(start, end);
  const at = (s) => { const i = j.indexOf(s); assert.ok(i >= 0, `the journey has: ${s}`); return i; };
  // The reopened tab's context goes out through the gate, and offline is the browser's mode and the shut gate.
  at('proxy: { server: gate.server }');
  assert.ok(at('await away.setOffline(true);') < at('gate.shut();'), 'the gate shuts with the offline mode');
  assert.ok(at('if (!gate.carried)') < at('gate.shut();'), 'the journey checks the tab really goes through the gate');
  // Playwright's offline mode alone ends as a tab closes: it is not what keeps this tab offline.
  assert.doesNotMatch(j, /context\.setOffline\(/, 'the journey no longer relies on the shared context’s offline mode');
  // The Studio is read only once the context, every tab of it, is closed.
  assert.ok(at('await closeTab(again);') < at('kept = await away.storageState();'));
  assert.ok(at('kept = await away.storageState();') < at('await away.close()'));
  assert.ok(at('await away.close()') < at('const studioThen = await studioDraftOf(context, origin);'));
  // Nothing loosened: the offline change must not reach the Studio, the next opening must restore it and send it.
  at('offline, the change still reached the Studio');
  at('the Studio sent while offline');
  at("last.getByText('Restored your unsaved changes')");
  at('the offline change was not restored');
  at('studioHas(context, origin, held + 2, 15_000)');
  assert.doesNotMatch(j, /waitForTimeout\(|retry|retries/i, 'no fixed waits and no retries');
});
