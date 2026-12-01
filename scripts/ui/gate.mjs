// A way out of one browser context that the harness can shut: a plain HTTP
// forward proxy (with CONNECT tunnels) the context is made with
// (`proxy: { server: gate.server }`). Shut, it drops every open connection and
// refuses the next ones, so nothing of that context reaches the Studio.
//
// Why: Playwright's offline mode (context.setOffline) ends for a tab as the tab
// closes, while the tab still runs for a moment: it then hears "online" and
// sends what it holds (editor-close-after-edit; docs/design-audit/harness.md,
// "A closing tab outlives the offline mode"). A tab whose context goes out
// through a shut gate stays offline until the context itself is closed, and no
// tab of a closed context can send anything.
import http from 'node:http';
import net from 'node:net';

/** How long the gate waits on the Studio for one request before it gives up (the page sees a broken connection). */
const UPSTREAM_MS = 30_000;

export async function startGate() {
  let open = true, carried = 0;
  const sockets = new Set(), refused = [];
  const hold = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };
  const pathOf = (url) => { try { return new URL(url).pathname; } catch { return String(url).slice(0, 80); } };
  const server = http.createServer((req, res) => {
    // Shut: the request is read only to say what was refused, and the connection is dropped without an answer.
    if (!open) { refused.push({ t: Date.now(), method: req.method, path: pathOf(req.url) }); req.socket.destroy(); return; }
    let u;
    try { u = new URL(req.url); } catch { res.writeHead(400).end('the gate forwards absolute URLs only'); return; }
    carried++;
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    const up = http.request({ hostname: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: req.method, headers, timeout: UPSTREAM_MS }, (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      r.pipe(res);
    });
    up.on('timeout', () => up.destroy(new Error('the Studio did not answer the gate in time')));
    // The page sees what a broken connection looks like: an answer cut short, or a 502 before one began.
    up.on('error', () => { if (res.headersSent) res.destroy(); else res.writeHead(502).end(); });
    req.pipe(up);
  });
  server.on('connection', hold);
  server.on('connect', (req, sock, head) => {
    if (!open) { refused.push({ t: Date.now(), method: 'CONNECT', path: String(req.url) }); sock.destroy(); return; }
    carried++;
    const [host, port] = String(req.url).split(':');
    const up = net.connect({ host, port: Number(port) || 443, timeout: UPSTREAM_MS }, () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) up.write(head);
      up.pipe(sock); sock.pipe(up);
    });
    hold(up);
    up.on('timeout', () => up.destroy());
    up.on('error', () => sock.destroy());
    sock.on('error', () => up.destroy());
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const drop = () => { open = false; for (const s of sockets) s.destroy(); };
  return {
    server: `http://127.0.0.1:${server.address().port}`,
    /** Requests and tunnels the gate has carried: none means the context does not go out through it. */
    get carried() { return carried; },
    get open() { return open; },
    /** What came to the gate while it was shut, with the time: { t, method, path }. */
    get refused() { return [...refused]; },
    /** From now on nothing goes through: open connections are dropped and new ones refused. */
    shut: drop,
    /** Shut for good, and the port freed. */
    close() { drop(); return new Promise((resolve) => server.close(() => resolve())); },
  };
}
