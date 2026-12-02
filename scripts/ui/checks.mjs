// The checks the UI harness runs inside each page (passed to page.evaluate, so
// each function is self-contained). docs/design-audit/harness.md describes them
// and lists the mistakes they are known to make.

// Installed before any page script runs: layout shifts (CLS, session windows as
// web-vitals counts them), long tasks, slow events (for INP) and DOM quiet.
export function initScript() {
  const w = window;
  w.__ui = { shifts: [], longTasks: [], events: [], lastMutation: performance.now(), lcp: 0 };
  try {
    // Each shift with the elements that moved (for finding what causes CLS).
    const name = (n) => !n || n.nodeType !== 1 ? '#text' : n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/s+/).slice(0, 2).join('.') : '');
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) w.__ui.shifts.push({ t: e.startTime, v: e.value, moved: (e.sources || []).slice(0, 4).map((x) => `${name(x.node)} ${Math.round(x.previousRect.y)}→${Math.round(x.currentRect.y)}`) }); }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__ui.longTasks.push(e.duration); }).observe({ type: 'longtask', buffered: true });
    new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__ui.lcp = Math.max(w.__ui.lcp, e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.interactionId) w.__ui.events.push({ name: e.name, d: e.duration, id: e.interactionId }); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
  } catch { /* an observer type this browser lacks: that metric stays empty */ }
  const watch = () => new MutationObserver(() => { w.__ui.lastMutation = performance.now(); }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  if (document.documentElement) watch(); else document.addEventListener('DOMContentLoaded', watch);
}

export function quietFor() { return performance.now() - window.__ui.lastMutation; }

export function vitals() {
  const s = window.__ui.shifts;
  // CLS: the largest session window (gap < 1s, window < 5s).
  let best = 0, cur = 0, start = 0, last = -Infinity;
  for (const x of s) { if (x.t - last > 1000 || x.t - start > 5000) { cur = 0; start = x.t; } cur += x.v; last = x.t; best = Math.max(best, cur); }
  const byInteraction = new Map();
  for (const e of window.__ui.events) byInteraction.set(e.id, Math.max(byInteraction.get(e.id) || 0, e.d));
  const inp = [...byInteraction.values()].sort((a, b) => b - a)[0] || 0;
  const biggest = [...s].sort((x, y) => y.v - x.v).slice(0, 3).map((x) => ({ v: Math.round(x.v * 1000) / 1000, moved: x.moved }));
  return { shifts: biggest, cls: Math.round(best * 1000) / 1000, lcp: Math.round(window.__ui.lcp), inp: Math.round(inp), longTaskMs: Math.round(window.__ui.longTasks.reduce((a, b) => a + b, 0)), longTasks: window.__ui.longTasks.length };
}

export function layoutChecks({ phone }) {
  const describe = (el) => {
    const id = el.id ? '#' + el.id : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const name = (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return el.tagName.toLowerCase() + id + cls + (name ? ' "' + name + '"' : '');
  };
  // Visually hidden on purpose (screen-reader text, the 1 px skip-link pattern,
  // clip-path / clip hiding): neither a target, nor drawn over, nor clipped text.
  // The element or any ancestor below <body>; remembered per element for this
  // call (the page does not change while it runs), so each box is read once.
  const hiddenSeen = new Map();
  const hiddenOnPurpose = (n) => {
    if (!n || n === document.body) return false;
    if (hiddenSeen.has(n)) return hiddenSeen.get(n);
    let hidden = false;
    // Inside a closed <details> (other than its summary) nothing is drawn or
    // reachable; Phase 1 counted those as covered (F-069 was this, in part).
    if (n.parentElement && n.parentElement.tagName === 'DETAILS' && !n.parentElement.open && n.tagName !== 'SUMMARY') hidden = true;
    else {
      const cs = getComputedStyle(n), r = n.getBoundingClientRect();
      if ((r.width <= 2 || r.height <= 2) && cs.overflow !== 'visible') hidden = true;
      else if (/inset\(50%\)|rect\(0/.test(cs.clipPath + ' ' + cs.clip)) hidden = true;
    }
    if (!hidden) hidden = hiddenOnPurpose(n.parentElement);
    hiddenSeen.set(n, hidden);
    return hidden;
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01 && !hiddenOnPurpose(el); };
  const out = { overflowX: document.documentElement.scrollWidth - window.innerWidth, under24: [], under44: [], overlapped: [], clippedNoEllipsis: [], ellipsisNoTitle: [], spilling: [], interactive: 0 };
  // With a dialog open, only what is in it can be reached; the page behind is
  // meant to be covered.
  const dialogs = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog]')].filter(visible);
  const scope = dialogs.length ? dialogs[dialogs.length - 1] : document;
  const interactive = [...scope.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [tabindex]:not([tabindex="-1"])')].filter(visible);
  out.interactive = interactive.length;
  out.dialogOpen = dialogs.length > 0;
  for (const el of interactive) {
    const r = el.getBoundingClientRect();
    // 2.5.8 exception: a link inside a sentence.
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.parentElement && /[a-z]{3}/i.test((el.parentElement.textContent || '').replace(el.textContent || '', ''));
    // A label that wraps a native box makes the whole label the target.
    const target = el.closest('label') && /^(INPUT)$/.test(el.tagName) ? el.closest('label').getBoundingClientRect() : r;
    const small = Math.min(target.width, target.height);
    if (!inline && small < 24) out.under24.push({ el: describe(el), w: Math.round(target.width), h: Math.round(target.height) });
    else if (phone && !inline && small < 44) out.under44.push({ el: describe(el), w: Math.round(target.width), h: Math.round(target.height) });
    // Its own words spill out of its box, or wrap where the control does not
    // allow it (Phase 3 group 2: a fixed width squeezed "Your car / Result"
    // on phones). Text fields and the scrolling regions are not controls of words.
    if (!/^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(el.tagName) && (el.textContent || '').trim() && r.width > 0) {
      const cs = getComputedStyle(el);
      const spills = cs.overflowX === 'visible' && el.scrollWidth > el.clientWidth + 1;
      const wraps = cs.whiteSpace === 'nowrap' && el.scrollWidth > el.clientWidth + 1;
      if (spills || wraps) out.spilling.push({ el: describe(el), w: Math.round(r.width), needs: el.scrollWidth });
      // Cut off at the side of the screen with nothing that scrolls it into view
      // (a Generate button pushed off a phone; the page itself does not scroll).
      else if ((r.right > innerWidth + 1 || r.left < -1) && !sideScroller(el)) out.spilling.push({ el: describe(el), cutOff: true, right: Math.round(r.right) });
    }
    // Pointing at it: is it what the pointer reaches? (Only what is on screen now:
    // inside the window and inside every box that scrolls or clips it. A setting
    // scrolled below its panel, or a card past the end of a strip that scrolls
    // sideways, is reached by scrolling that box, as the page; Phase 3 group 2
    // counted those as covered by whatever lies beyond the box.)
    const c = shownArea(el);
    if (r.top >= c.top && r.left >= c.left && r.bottom <= c.bottom && r.right <= c.right) {
      const x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
      const lbl = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
      if (hit && hit !== el && !el.contains(hit) && !hit.contains(el) && !(lbl && (lbl === hit || lbl.contains(hit))) && !(el.closest('label') && el.closest('label').contains(hit))) {
        out.overlapped.push({ el: describe(el), by: describe(hit) });
      }
    }
  }
  // Text cut off: a box narrower than its text, overflow hidden.
  // The same tests as before, cheapest first (DOM only, then layout, then style).
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length || el.children.length > 2) continue;
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!ownText || el.scrollWidth <= el.clientWidth + 1) continue;
    const cs = getComputedStyle(el);
    if (!/hidden|clip/.test(cs.overflowX + cs.overflow) || !visible(el)) continue;
    const full = (el.textContent || '').trim();
    if (cs.textOverflow === 'ellipsis') { if (!el.getAttribute('title') && !el.closest('[title]') && !el.getAttribute('aria-label')) out.ellipsisNoTitle.push({ el: describe(el), text: full.slice(0, 80) }); }
    else out.clippedNoEllipsis.push({ el: describe(el), text: full.slice(0, 80) });
  }
  // A fixed-position control over the editor's settings panel (Phase 3 polish:
  // a round button floated over it). Toasts come and go and the skip link is
  // off screen until focused; an open dialog is meant to cover the page.
  out.fixedOverSettings = [];
  const panel = document.querySelector('.ds-editor-settings');
  if (panel && visible(panel)) {
    const p = panel.getBoundingClientRect();
    const CONTROL = 'a[href], button, input, select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])';
    for (const el of document.querySelectorAll('body *')) {
      if (getComputedStyle(el).position !== 'fixed' || !visible(el) || panel.contains(el) || el.contains(panel)) continue;
      if (el.closest('dialog[open], .ds-toasts, .ds-skip')) continue;
      if (!el.matches(CONTROL) && !el.querySelector(CONTROL)) continue;
      const r = el.getBoundingClientRect();
      if (r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top) out.fixedOverSettings.push(describe(el));
    }
  }
  // The editor fills the window under the top bar, with nothing left below it
  // or under its version history (owner, design/editor-cleanup: an empty band
  // under "Your versions appear here"). Measured with the page at the top.
  // A phone zooms a page out when something is wider than the screen: the
  // window then grows past the screen (innerWidth > screen.width), which the
  // scrollWidth check above cannot see. Name the widest boxes that cause it.
  out.zoomedOut = [];
  if (phone && window.innerWidth > screen.width + 1) {
    for (const el of document.querySelectorAll('body *')) {
      const b = el.getBoundingClientRect();
      if (b.width && b.right > screen.width + 1 && !sideScroller(el) && ![...el.children].some((c) => c.getBoundingClientRect().right > screen.width + 1)) out.zoomedOut.push({ el: describe(el), right: Math.round(b.right), screen: screen.width });
    }
    // Content inside a sideways scroller (the version history) is not the cause; see sideScroller above.
    out.zoomedOut = out.zoomedOut.slice(0, 8);
    out.zoomedBy = Math.round(window.innerWidth - screen.width);
  }
  out.editorBand = [];
  const editor = document.querySelector('.ds-editor');
  if (editor && visible(editor) && window.scrollY === 0) {
    const e = editor.getBoundingClientRect();
    const docBottom = document.documentElement.scrollHeight;
    if (e.bottom < window.innerHeight - 2 && docBottom <= window.innerHeight + 2) out.editorBand.push({ el: 'below .ds-editor', gap: Math.round(window.innerHeight - e.bottom) });
    const canvas = document.querySelector('.ds-canvas-stage'), history = document.querySelector('.editor-stage-history');
    if (canvas && history && visible(history) && canvas.scrollHeight <= canvas.clientHeight + 1) {
      const c = canvas.getBoundingClientRect(), h = history.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(canvas).paddingBottom) || 0;
      if (c.bottom - pad - h.bottom > 8) out.editorBand.push({ el: 'under .editor-stage-history', gap: Math.round(c.bottom - pad - h.bottom) });
    }
  }
  // The shell fills the window (fix/shell-height-and-critique): at the top of the page, the
  // shell (.studio-frame) and its work area (.studio-frame-page) reach the bottom of the
  // window, and the shell is never scrolled (that would show the background under the page).
  out.shellShort = [];
  const shell = document.querySelector('.studio-frame'), work = document.querySelector('.studio-frame-page');
  if (shell && window.scrollY === 0) {
    const s = shell.getBoundingClientRect(), w = work && visible(work) ? work.getBoundingClientRect() : null;
    if (s.top > 1 || s.bottom < window.innerHeight - 1) out.shellShort.push({ el: 'shell', top: Math.round(s.top), bottom: Math.round(s.bottom), window: window.innerHeight });
    if (w && w.bottom < window.innerHeight - 1) out.shellShort.push({ el: 'work area', bottom: Math.round(w.bottom), window: window.innerHeight });
    if (shell.scrollTop > 0) out.shellShort.push({ el: 'shell scrolled', by: Math.round(shell.scrollTop) });
    // A tool page (data-fill): the document is exactly the window, and the shell's bottom is the
    // window's at any page zoom (a zoomed window's height is fractional: compare with the visual
    // viewport's, within half a pixel). The band on a real laptop was the document taller than the
    // window (app/side-nav.css).
    if (shell.hasAttribute('data-fill')) {
      const doc = document.documentElement.scrollHeight, view = window.visualViewport?.height ?? window.innerHeight;
      if (doc !== window.innerHeight) out.shellShort.push({ el: 'document taller than the window', document: doc, window: window.innerHeight });
      if (Math.abs(s.bottom - view) > 0.5) out.shellShort.push({ el: 'shell bottom is not the window bottom', bottom: +s.bottom.toFixed(2), window: +view.toFixed(2) });
    }
    // A tool page (main.bleed): only the editor takes height in the work area (a dialog, a wrapper
    // or a hidden input there must take none), the editor reaches the work area's bottom, and its
    // canvas and settings panel reach the editor's bottom (or the row under them, the phone's
    // Generate bar). The Key visual band (feat/studio-editor) was the canvas column overflowing.
    const main = document.querySelector('main#main.bleed');
    if (main && visible(main)) {
      const m = main.getBoundingClientRect();
      const editor = main.querySelector(':scope > .ds-editor, :scope > .canvas-editor');
      for (const c of main.children) {
        if (c === editor) continue;
        const b = c.getBoundingClientRect(), pos = getComputedStyle(c).position;
        if (b.height > 0.5 && pos !== 'fixed' && pos !== 'absolute') out.shellShort.push({ el: 'takes height in the work area: ' + describe(c), height: Math.round(b.height) });
      }
      if (editor) {
        const e = editor.getBoundingClientRect();
        if (e.bottom < m.bottom - 1) out.shellShort.push({ el: 'editor', bottom: Math.round(e.bottom), workArea: Math.round(m.bottom) });
        const rows = [...editor.children].filter((c) => visible(c));
        for (const part of editor.querySelectorAll(':scope > .ds-editor-canvas, :scope > .ds-editor-settings, :scope > .canvas-body')) {
          if (!visible(part)) continue;
          const b = part.getBoundingClientRect();
          // Whatever sits under it in the editor (the phone's Generate row) closes the gap.
          const below = rows.filter((r) => r !== part && r.getBoundingClientRect().top >= b.bottom - 1 && r.getBoundingClientRect().left < b.right && r.getBoundingClientRect().right > b.left);
          const reach = below.length ? Math.min(...below.map((r) => r.getBoundingClientRect().top)) : e.bottom;
          if (b.bottom < reach - 1) out.shellShort.push({ el: describe(part), bottom: Math.round(b.bottom), shouldReach: Math.round(reach) });
        }
      }
    }
  }
  // Layers (feat/studio-foundations): an open menu or drawer is drawn over everything,
  // never under a panel. Five points inside each open one (its middle and near
  // each corner) must hit the menu itself; whatever covers a point is named.
  out.menusUnder = [];
  const open = [...document.querySelectorAll('.studio-account-pop, [role="menu"], dialog[open]')].filter((m) => visible(m));
  for (const m of open) {
    const r = m.getBoundingClientRect();
    const inset = 12, pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + inset, r.top + inset], [r.right - inset, r.top + inset], [r.left + inset, r.bottom - inset], [r.right - inset, r.bottom - inset]];
    for (const [x, y] of pts) {
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && !m.contains(hit)) { out.menusUnder.push({ el: describe(m), coveredBy: describe(hit) }); break; }
    }
  }
  for (const k of ['under24', 'under44', 'overlapped', 'clippedNoEllipsis', 'ellipsisNoTitle', 'spilling', 'fixedOverSettings', 'menusUnder']) out[k] = dedupe(out[k]);
  return out;
  function sideScroller(el) {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
    return false;
  }
  function shownArea(el) {
    const a = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
    for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (!/auto|scroll|hidden|clip/.test(cs.overflowX + ' ' + cs.overflowY)) continue;
      const q = n.getBoundingClientRect();
      a.top = Math.max(a.top, q.top); a.left = Math.max(a.left, q.left); a.bottom = Math.min(a.bottom, q.bottom); a.right = Math.min(a.right, q.right);
    }
    return a;
  }
  function dedupe(list) { const seen = new Map(); for (const x of list) { const key = JSON.stringify(x); seen.set(key, x); } return [...seen.values()].slice(0, 40); }
}

// After a real Tab press: the focused element, whether it shows a focus
// indicator, and whether a fixed or sticky bar covers it (2.4.11).
// What a real browser adds that the harness does not (the band, fix/studio-editor-fixes): on a tool
// page, a node after the shell in <body> (a browser extension's, a hosting toolbar's) and an
// absolutely positioned box in the work area whose containing block is outside the shell must
// not make the document taller than the window, and scrolling the document must not move the
// shell. Both are added, measured and removed; the page's scroll is put back.
export function shellOutsideProbe() {
  const shell = document.querySelector('.studio-frame[data-fill]');
  if (!shell) return [];
  const found = [], outside = document.createElement('div'), escaper = document.createElement('div');
  outside.style.height = '88px'; outside.textContent = ' ';
  escaper.style.cssText = 'position:absolute;width:8px;height:48px';
  const y = window.scrollY;
  document.body.append(outside);
  (document.querySelector('main#main') || shell).append(escaper);
  try {
    const doc = document.documentElement.scrollHeight;
    if (doc !== window.innerHeight) found.push({ el: 'a node outside the shell makes the document taller', document: doc, window: window.innerHeight });
    document.scrollingElement.scrollTop = 1e6;
    const b = shell.getBoundingClientRect(), view = window.visualViewport?.height ?? window.innerHeight;
    if (window.scrollY > 0 || Math.abs(b.bottom - view) > 0.5) found.push({ el: 'the document scrolls under the shell', by: Math.round(window.scrollY), gap: Math.round(view - b.bottom) });
  } finally {
    outside.remove(); escaper.remove();
    document.scrollingElement.scrollTop = y;
  }
  return found;
}

export function focusState() {
  const describe = (el) => {
    const id = el.id ? '#' + el.id : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const name = (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return el.tagName.toLowerCase() + id + cls + (name ? ' "' + name + '"' : '');
  };
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  // An indicator is anything that changes when focus arrives: outline, shadow,
  // border, background or text colour (2.4.7). Read focused, then unfocused.
  const look = (n) => { const s = getComputedStyle(n); return [s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 ? s.outlineColor + s.outlineWidth : 'none', s.boxShadow, s.borderTopColor, s.borderBottomColor, s.backgroundColor, s.color].join('|'); };
  const holder = el.parentElement;
  const focused = look(el) + '#' + (holder ? look(holder) : '');
  const cs = getComputedStyle(el);
  const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
  const shadow = cs.boxShadow && cs.boxShadow !== 'none';
  let changed = outline || shadow;
  if (!changed && typeof el.blur === 'function') {
    el.blur();
    const unfocused = look(el) + '#' + (holder ? look(holder) : '');
    el.focus({ preventScroll: true });
    changed = unfocused !== focused;
  }
  const r = el.getBoundingClientRect();
  const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2]]
    .filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
  let covered = 0, coveredBy = null;
  for (const [x, y] of pts) {
    const hit = document.elementFromPoint(x, y);
    if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
    let n = hit, pinned = false;
    while (n && n !== document.body) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') { pinned = true; break; } n = n.parentElement; }
    if (pinned) { covered++; coveredBy = describe(n); }
  }
  return { el: describe(el), indicator: changed, offscreen: pts.length === 0, covered, points: pts.length, coveredBy, size: [Math.round(r.width), Math.round(r.height)] };
}


// F-050: provider and model names a client without its own keys can read —
// visible text, and aria-label / title / alt. `source` is the pattern's source
// (lib/provider-words.ts PROVIDER_PATTERN), passed in because this runs in the page.
export function providerNamesOnPage({ source }) {
  const re = new RegExp(source, 'i');
  const found = [];
  const text = document.body ? document.body.innerText : '';
  for (const line of text.split('\n')) { const m = re.exec(line); if (m) found.push({ where: 'text', name: m[0], text: line.trim().slice(0, 140) }); }
  for (const el of document.querySelectorAll('[aria-label], [title], img[alt]')) {
    for (const attr of ['aria-label', 'title', 'alt']) {
      const v = el.getAttribute(attr);
      const m = v && re.exec(v);
      if (m) found.push({ where: attr, name: m[0], text: v.slice(0, 140) });
    }
  }
  const seen = new Set();
  return found.filter((f) => { const k = f.where + f.text; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 40);
}

// The right panel rules that can be measured (docs/right-panel-rules.md, "What check:ui measures"), and the
// editor's own (docs/editor-rules.md). On every page: no toast over a panel, a primary action or the page strip
// (the toasts' rule in components/ds/toast.tsx). On the canvas editor: the save status in the canvas bar and
// nothing from a panel over the canvas. On every right panel ([data-panel]): its width, a header and a body,
// the element-first section order, spacing from the four tokens with nothing touching, one row height for
// every control, targets of 24 px, a label on every control, folding headers and radio groups as the keyboard
// needs them, one scroll, and every control in full view once focused. On every page: every control is what the
// pointer reaches, nothing drawn over it. Self-contained: it runs in the page.
// Each list holds what broke the rule.
export function editorRules() {
  const out = { editorPanelWidth: [], editorPanelOverCanvas: [], editorToastOverPanels: [], editorSectionOrder: [], editorSpacing: [], editorUnlabelled: [], editorNestedScroll: [], editorSaveStatus: [], panelTouching: [], panelControlHeight: [], panelTargets: [], panelStructure: [], panelFocusCovered: [], controlsCovered: [] };
  const describe = (el) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    const name = (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return el.tagName.toLowerCase() + cls + (name ? ' "' + name + '"' : '');
  };
  // What a closed <details> folds away (everything but its summary) is not shown, though the browser keeps its
  // boxes: its text reads as empty, so its controls would look unlabelled. The rule states open each "More".
  const folded = (el) => { const d = el.closest('details:not([open])'); return !!d && !d.querySelector(':scope > summary')?.contains(el); };
  const shown = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[hidden],[inert]') && !folded(el); };
  // Rule 1, for toasts (fix/editor-toasts), on every screen: a toast never covers a panel (the left navigation and
  // its panel, the phone's and the top bar, the editor's right panel, a tool's settings), a primary action (Generate, any primary
  // button, a download link, a button or link named Save… or Download…) or the page strip (the editor's page strip,
  // a tool's versions strip), nor the canvas bars, the editor's notices and keys line, or a tool's work in
  // progress. One entry per toast and box it covers.
  const toasts = [...document.querySelectorAll('.ds-toasts .ds-toast')].filter(shown);
  if (toasts.length) {
    const kept = [...document.querySelectorAll([
      '.studio-side', '.studio-phonebar', '.studio-panel', '.studio-topbar', '.canvas-inspector', '.ds-editor-settings', '.ds-editor-rail',
      '.canvas-bar', '.canvas-notice', '.canvas-pages', '.canvas-keys', '.ds-canvas-bar', '.editor-stage-history', '.ds-canvas-jobs',
      '.ds-generate', '.ds-phone-generate', '.ds-btn.primary', 'a[download]',
    ].join(', '))];
    for (const b of document.querySelectorAll('button, a[href]')) if (/^(save|download)\b/i.test((b.getAttribute('aria-label') || b.innerText || '').trim())) kept.push(b);
    const boxes = [...new Set(kept)].filter((el) => !el.closest('.ds-toasts') && shown(el));
    for (const t of toasts) {
      const a = t.getBoundingClientRect();
      for (const el of boxes) {
        const r = el.getBoundingClientRect();
        if (a.left < r.right - 0.5 && a.right > r.left + 0.5 && a.top < r.bottom - 0.5 && a.bottom > r.top + 0.5) out.editorToastOverPanels.push({ toast: describe(t), over: describe(el) });
      }
    }
  }
  const words = (el) => !!el && shown(el) && el.innerText.trim().length > 0;
  const tokenPx = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || NaN;
  const editor = document.querySelector('.canvas-editor:not(.canvas-editor-state)');
  const inEditor = !!editor && editor.getBoundingClientRect().width > 0;
  const box = inEditor ? editor.querySelector('.canvas-box') : null;
  // Rule 9 of the editor: the save status, always visible in the canvas bar.
  if (inEditor) {
    const status = editor.querySelector('.canvas-bar [data-save-status]');
    if (!status || !words(status)) out.editorSaveStatus.push({ el: status ? describe(status) : 'no [data-save-status] in .canvas-bar' });
  }
  // Every right panel on the page (docs/right-panel-rules.md): the editor's, a tool page's, the gallery's specimen.
  const panels = [...document.querySelectorAll('[data-panel]')].filter(shown);
  // A panel's own sizes are read inside it: on a touch screen its row and hit heights are the touch size.
  const inside = (panel, name) => parseFloat(getComputedStyle(panel).getPropertyValue(name)) || NaN;
  const near = (a, b) => Math.abs(a - b) <= 1;
  for (const panel of panels) {
    const p = panel.getBoundingClientRect();
    const head = panel.querySelector(':scope > [data-panel-header]'), body = panel.querySelector(':scope > [data-panel-body]'), foot = panel.querySelector(':scope > [data-panel-footer]');
    // Rule 2: 340 px whenever the panel sits beside the canvas or the results (the editor's beside its canvas;
    // any other at 1024 px and wider, where it is docked, not a sheet).
    const want = tokenPx('--ds-editor-panel');
    const editors = inEditor && editor.contains(panel);
    const beside = editors ? !!box && box.getBoundingClientRect().right <= p.left + 1 : window.innerWidth >= 1024 && !panel.closest('.ds-specimen-pane');
    if (beside && Math.abs(p.width - want) > 1) out.editorPanelWidth.push({ el: describe(panel), width: Math.round(p.width), want });
    // Rule 1: what is drawn at points across the canvas is the canvas (or its own text box), never a panel.
    if (editors && box && shown(box)) {
      const b = box.getBoundingClientRect(), seen = new Set();
      for (let i = 1; i < 5; i++) for (let j = 1; j < 5; j++) {
        const top = document.elementFromPoint(b.left + (b.width * i) / 5, b.top + (b.height * j) / 5);
        if (!top || box.contains(top) || top.closest('[role="dialog"],[role="menu"],[role="tooltip"],.ds-toast,dialog[open]')) continue;
        const d = describe(top);
        if (!seen.has(d)) { seen.add(d); out.editorPanelOverCanvas.push({ el: d }); }
      }
    }
    // Rule 3: a header and a body, the body the panel's one scroll.
    if (!head || !body) { out.panelStructure.push({ el: describe(panel), missing: !head ? 'header' : 'body' }); continue; }
    // Rules 13 and 14: sections in the element-first order; Position and size and Opacity never before the element's own.
    const ORDER = ['page', 'layers', 'align', 'group', 'text', 'paragraph', 'photo', 'colours', 'stroke', 'effects', 'corners', 'position', 'opacity', 'credit', 'inputs', 'prompt', 'format', 'style', 'tool', 'advanced'];
    const ids = [...body.querySelectorAll('[data-editor-section]')].filter(shown).map((s) => s.getAttribute('data-editor-section'));
    const order = ids.map((id) => ORDER.indexOf(id));
    for (let i = 0; i < order.length; i++) {
      if (order[i] < 0) out.editorSectionOrder.push({ el: ids[i] + ' is not a known section' });
      else if (i > 0 && order[i] < order[i - 1]) out.editorSectionOrder.push({ el: ids[i] + ' after ' + ids[i - 1] });
    }
    if (ids.length > 1 && ['position', 'opacity'].includes(ids[0])) out.editorSectionOrder.push({ el: ids[0] + ' comes first' });
    // Rule 4: the body's padding is --ds-editor-pad on every side, the header's and footer's at their sides; gaps
    // are one of the four tokens; nothing inside sets its own margin (the inside of a control is not layout).
    const allowed = new Set(['--ds-editor-label-gap', '--ds-editor-row-gap', '--ds-editor-pad', '--ds-editor-section-gap'].map(tokenPx));
    const pad = tokenPx('--ds-editor-pad');
    const padOf = (el, sides) => sides.some((k) => Math.abs(parseFloat(getComputedStyle(el)[k]) - pad) > 0.5);
    if (padOf(body, ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'])) out.editorSpacing.push({ el: describe(body), padding: getComputedStyle(body).padding });
    for (const z of [head, foot]) if (z && padOf(z, ['paddingRight', 'paddingLeft'])) out.editorSpacing.push({ el: describe(z), padding: getComputedStyle(z).padding });
    const CONTROL = 'button, input, select, textarea, [role="slider"], [role="switch"], [role="radio"], [role="tab"], summary, .ds-btn, svg, [role="radiogroup"], [role="tablist"], .ds-segmented, .ds-affix, .ds-slider, .ds-switch, .ds-check, .ds-tip';
    for (const el of panel.querySelectorAll('*')) {
      if (!shown(el) || el.parentElement?.closest(CONTROL)) continue;
      const cs = getComputedStyle(el);
      const margin = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft'].map((k) => parseFloat(cs[k]) || 0);
      if (margin.some((m) => Math.abs(m) > 0.5) && !el.matches('.ds-sr-only')) out.editorSpacing.push({ el: describe(el), margin: cs.margin });
      if (!/flex|grid/.test(cs.display) || el.matches(CONTROL)) continue;
      for (const g of [cs.rowGap, cs.columnGap]) { const v = parseFloat(g); if (v > 0.5 && !allowed.has(v)) out.editorSpacing.push({ el: describe(el), gap: g }); }
      // Rule 4, "nothing touching": two things laid out side by side or one under the other keep a gap of at least
      // the smallest token (4 px) between them; none overlaps another.
      // Only what a person sees as one thing is compared (a control, a label, words, a picture); a wrapper's own
      // box is not (what is inside it is compared in its turn).
      const leaf = (k) => k.matches(CONTROL + ', p, label, span, h2, h3, h4, img, kbd, .ds-badge') || !k.children.length;
      const kids = [...el.children].filter((k) => shown(k) && leaf(k) && !['absolute', 'fixed'].includes(getComputedStyle(k).position) && !k.matches('.ds-sr-only'));
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect();
        if (!a.width || !a.height || !b.width || !b.height) continue;
        const gx = Math.max(b.left - a.right, a.left - b.right), gy = Math.max(b.top - a.bottom, a.top - b.bottom);
        if (Math.max(gx, gy) < tokenPx('--ds-editor-label-gap') - 0.5) out.panelTouching.push({ el: describe(kids[i]), with: describe(kids[j]), gap: Math.round(Math.max(gx, gy)) });
      }
    }
    // Rules 5, 9 and 10: every control in the body one row high; an icon button's hit area the hit size; a swatch
    // 28 px; the footer's primary button the action's height. A text box, a slider's track and a preset tile
    // (a picture to pick) are not rows.
    const rowH = inside(panel, '--ds-editor-row-h'), hit = inside(panel, '--ds-editor-hit'), swatch = inside(panel, '--ds-editor-swatch'), action = inside(panel, '--ds-editor-action-h');
    const ROWS = '.ds-input, .ds-select, .ds-affix, .ds-btn:not(.ds-inspector-action), .ds-inspector-segmented, .ds-inspector-tabs, .ds-colour-button, .ds-font-button, .ds-inspector-toggle, .ds-inspector-switch, .ds-inspector-name';
    for (const el of panel.querySelectorAll(ROWS)) {
      if (!shown(el) || el.parentElement?.closest('.ds-affix, .ds-inspector-segmented, .ds-menu-list, [role="dialog"]')) continue;
      const h = el.getBoundingClientRect().height;
      if (!near(h, rowH)) out.panelControlHeight.push({ el: describe(el), height: Math.round(h), want: rowH });
    }
    for (const el of panel.querySelectorAll('.ds-inspector-icon, .ds-inspector-type')) {
      const r = el.getBoundingClientRect();
      if (shown(el) && el.matches('.ds-inspector-icon') && (!near(r.width, hit) || !near(r.height, hit))) out.panelControlHeight.push({ el: describe(el), size: `${Math.round(r.width)}x${Math.round(r.height)}`, want: hit });
    }
    for (const el of panel.querySelectorAll('.ds-swatch')) {
      const r = el.getBoundingClientRect();
      if (shown(el) && !el.closest('[role="dialog"]') && (!near(r.width, swatch) || !near(r.height, swatch))) out.panelControlHeight.push({ el: describe(el), size: `${Math.round(r.width)}x${Math.round(r.height)}`, want: swatch });
    }
    if (foot) for (const el of foot.querySelectorAll('.ds-inspector-action')) if (shown(el) && !near(el.getBoundingClientRect().height, action)) out.panelControlHeight.push({ el: describe(el), height: Math.round(el.getBoundingClientRect().height), want: action });
    const header = head.querySelector('[data-panel-title]');
    if (header && !near(header.getBoundingClientRect().height, inside(panel, '--ds-editor-header-h'))) out.panelStructure.push({ el: describe(header), height: Math.round(header.getBoundingClientRect().height), want: inside(panel, '--ds-editor-header-h') });
    // Rule 24: everything to click is at least 24 x 24 (WCAG 2.5.8).
    const min = tokenPx('--ds-tap-min') || 24;
    for (const el of panel.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="radio"], [role="tab"]')) {
      if (!shown(el) || el.closest('.ds-affix, [role="dialog"]') && !el.matches('.ds-affix-input')) continue;
      const target = el.matches('.ds-affix-input') ? el.closest('.ds-affix') : el.matches('input[type="checkbox"]') && el.closest('label') ? el.closest('label') : el;
      const r = target.getBoundingClientRect();
      if (r.width < min - 0.5 || r.height < min - 0.5) out.panelTargets.push({ el: describe(el), size: `${Math.round(r.width)}x${Math.round(r.height)}` });
    }
    // Rules 6, 10 and 24: every control has words a person can read: its own (a button, a tab), or a visible label.
    // A choice in a labelled group of choices (a colour swatch: role="radio" in a role="radiogroup") is
    // labelled by the group's visible words, as a radio input is by its legend; its own name is its value.
    // An icon button is labelled by its name and the tooltip that shows it (its own .ds-tip, or its title).
    const rowLabel = (el) => el.closest('[data-editor-row]')?.querySelector('[data-editor-label]');
    const labelledBy = (el) => (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)).some(words);
    const iconNamed = (el) => !!(el.getAttribute('aria-label') || '').trim() && (!!el.querySelector(':scope > .ds-tip')?.textContent.trim() || !!(el.getAttribute('title') || '').trim());
    const labelled = (el) => {
      if (el.matches('[role="radio"]:not(input)')) {
        const group = el.closest('[role="radiogroup"]');
        return words(el) || (!!group && (labelledBy(group) || words(rowLabel(group))));
      }
      if (el.matches('.ds-inspector-icon, .ds-btn.icon')) return words(el) || iconNamed(el);
      if (el.matches('button, summary, .ds-btn, [role="tab"]')) return words(el) || [...(el.labels || [])].some(words);
      if ([...(el.labels || [])].some(words)) return true;
      if (labelledBy(el)) return true;
      if (el.matches('.ds-inspector-name') && (el.getAttribute('aria-label') || '').trim()) return true;
      const legend = el.closest('fieldset')?.querySelector('legend');
      return words(legend) || words(rowLabel(el));
    };
    for (const el of panel.querySelectorAll('button, input:not([type="hidden"]), select, textarea, [role="slider"], [role="switch"], [role="radio"], [role="tab"], summary')) {
      if (shown(el) && !labelled(el)) out.editorUnlabelled.push({ el: describe(el) });
    }
    // Rules 11 and 12: a section header that folds is a button in a heading, with aria-expanded and aria-controls
    // naming the part it folds (shown when expanded, hidden when not); a radio group has exactly one Tab stop.
    // (A button that opens a popover or a menu, aria-haspopup, is not a section header.)
    for (const t of body.querySelectorAll('[data-editor-section] > :is(h2, h3, h4) [aria-expanded], [data-editor-section] .ds-inspector-toggle')) {
      if (!shown(t) || t.closest('.ds-menu, [role="dialog"]') || t.hasAttribute('aria-haspopup')) continue;
      const part = document.getElementById(t.getAttribute('aria-controls') || '');
      if (!t.matches('h2 > button, h3 > button, h4 > button')) out.panelStructure.push({ el: describe(t), why: 'not a button in a heading' });
      else if (!part) out.panelStructure.push({ el: describe(t), why: 'aria-controls names nothing' });
      else if ((t.getAttribute('aria-expanded') === 'true') === part.hidden) out.panelStructure.push({ el: describe(t), why: 'aria-expanded says the opposite of what shows' });
    }
    for (const g of panel.querySelectorAll('[role="radiogroup"], [role="tablist"]')) {
      if (!shown(g) || g.closest('[role="dialog"]')) continue;
      const stops = [...g.querySelectorAll('[role="radio"], [role="tab"]')].filter((r) => r.tabIndex === 0 && !r.disabled);
      if (stops.length !== 1 && g.querySelector('[role="radio"]:not(:disabled), [role="tab"]:not(:disabled)')) out.panelStructure.push({ el: describe(g), tabStops: stops.length });
      if (g.matches('.ds-inspector-segmented') && g.querySelectorAll('[role="radio"]').length > 4) out.panelStructure.push({ el: describe(g), why: 'more than four choices in a segmented control' });
    }
    // Rule 25: one vertical scroll (the body's), never sideways, nothing nested.
    if (body.scrollWidth > body.clientWidth + 1) out.editorNestedScroll.push({ el: describe(body) + ' scrolls sideways', by: body.scrollWidth - body.clientWidth });
    if (panel.scrollWidth > panel.clientWidth + 1) out.editorNestedScroll.push({ el: describe(panel) + ' scrolls sideways', by: panel.scrollWidth - panel.clientWidth });
    for (const el of panel.querySelectorAll('*')) {
      if (el === body) continue;
      const cs = getComputedStyle(el);
      const scrolls = (/auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) || (/auto|scroll/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1);
      if (scrolls && shown(el)) out.editorNestedScroll.push({ el: describe(el) });
    }
    // Rules 23 and 27: each control in the body, once focused (as the keyboard would), is in full view: not under
    // the header or the footer, and not cut off by the body's edges. The page's own focus and scroll are put back.
    const was = document.activeElement, top = body.scrollTop, pageX = window.scrollX, pageY = window.scrollY;
    const focusable = [...body.querySelectorAll('button, input:not([type="hidden"]), select, textarea, a[href], [tabindex="0"]')].filter((el) => shown(el) && !el.disabled && el.tabIndex >= 0).slice(0, 80);
    for (const el of focusable) {
      el.focus({ focusVisible: false });
      if (document.activeElement !== el) continue;
      // Measured after the focus, which scrolls the body and, when the panel is not all in view, the page too.
      const r = el.getBoundingClientRect(), v = body.getBoundingClientRect(), zones = [head, foot].filter(Boolean).map((z) => z.getBoundingClientRect());
      const covered = zones.some((z) => r.left < z.right && r.right > z.left && r.top < z.bottom - 0.5 && r.bottom > z.top + 0.5);
      const cut = r.top < v.top - 0.5 || r.bottom > v.bottom + 0.5;
      if (covered || cut) out.panelFocusCovered.push({ el: describe(el), why: covered ? 'under the header or footer' : 'cut off by the body' });
    }
    body.scrollTop = top;
    if (window.scrollX !== pageX || window.scrollY !== pageY) window.scrollTo(pageX, pageY);
    if (was && was !== document.body && typeof was.focus === 'function') was.focus({ preventScroll: true }); else if (document.activeElement && body.contains(document.activeElement)) document.activeElement.blur();
  }
  // Every control is what the pointer reaches at its middle (CI on feat/right-panel-system: the colour list, opened
  // upwards from a row low in the panel, lay over the Design and Layers tabs and the page's top bar). Three parts:
  // - Something static drawn over a control counts, once per control.
  // - An overlay a person opened (a menu, a non-modal dialog, a listbox or a popover, its opener saying
  //   aria-expanded="true") lies over what is under it on purpose: the controls it covers don't count.
  // - But each such overlay stays inside its place, or counts once: one opened from a panel's body inside that body
  //   (never the panel's header with its tabs, nor its footer); any other never over its own opener, nor over a page
  //   bar it was not opened from (the top bar, the phone's bar, the canvas bars).
  // Only what is in view is pointed at: inside the window and every box that clips it (a control scrolled below its
  // panel is reached by scrolling). A modal dialog covers the page on purpose, so then only what is in it counts.
  // Toasts have their own rule (above).
  const modal = (d) => { if (d.getAttribute('aria-modal') === 'true' || d.getAttribute('role') === 'alertdialog') return true; try { return d.matches(':modal'); } catch { return d.tagName === 'DIALOG'; } };
  const modals = [...document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"]')].filter((d) => shown(d) && modal(d));
  const scope = modals.length ? modals[modals.length - 1] : document;
  const OVERLAY = '[role="menu"], [role="dialog"], [role="listbox"], [data-editor-popover], [data-radix-popper-content-wrapper]';
  const BARS = '.ds-topbar, .studio-phonebar, .canvas-bar, .ds-canvas-bar';
  const expanded = [...document.querySelectorAll('[aria-expanded="true"]')].filter(shown);
  // Its opener: the control whose aria-controls names it (or something in it); else the nearest control that says it
  // opens a popup (the editor's font and colour popovers name none). No opener: nobody opened it, so it is static.
  const openerOf = (o) => {
    const ids = new Set([o, ...o.querySelectorAll('[id]')].map((e) => e.id).filter(Boolean));
    const named = expanded.find((t) => !o.contains(t) && (t.getAttribute('aria-controls') || '').split(/\s+/).some((id) => ids.has(id)));
    if (named) return named;
    const b = o.getBoundingClientRect();
    let best = null, far = Infinity;
    for (const t of expanded) {
      if (!t.hasAttribute('aria-haspopup') || o.contains(t)) continue;
      const q = t.getBoundingClientRect(), d = Math.hypot(Math.max(b.left - q.right, q.left - b.right, 0), Math.max(b.top - q.bottom, q.top - b.bottom, 0));
      if (d < far) { far = d; best = t; }
    }
    return best;
  };
  const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const opened = [];
  for (const o of document.querySelectorAll(OVERLAY)) {
    if (!shown(o) || modal(o) || o.parentElement?.closest(OVERLAY)) continue;
    const from = openerOf(o);
    if (!from) continue;
    opened.push(o);
    const r = o.getBoundingClientRect(), body = from.closest('[data-panel-body]');
    if (body) {
      const v = body.getBoundingClientRect();
      if (r.top < v.top - 1 || r.bottom > v.bottom + 1 || r.left < v.left - 1 || r.right > v.right + 1) out.controlsCovered.push({ el: describe(o), from: describe(from), outside: 'its panel body' });
      continue;
    }
    if (overlaps(r, from.getBoundingClientRect())) out.controlsCovered.push({ el: describe(o), from: describe(from), over: 'its own opener' });
    for (const bar of document.querySelectorAll(BARS)) if (shown(bar) && !bar.contains(from) && overlaps(r, bar.getBoundingClientRect())) out.controlsCovered.push({ el: describe(o), from: describe(from), over: describe(bar) });
  }
  const inView = (el) => {
    const a = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
    for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (!/auto|scroll|hidden|clip/.test(cs.overflowX + ' ' + cs.overflowY)) continue;
      const q = n.getBoundingClientRect();
      a.top = Math.max(a.top, q.top); a.left = Math.max(a.left, q.left); a.bottom = Math.min(a.bottom, q.bottom); a.right = Math.min(a.right, q.right);
    }
    const r = el.getBoundingClientRect();
    return r.top >= a.top && r.left >= a.left && r.bottom <= a.bottom && r.right <= a.right;
  };
  const CONTROLS = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [tabindex]:not([tabindex="-1"])';
  for (const el of [...scope.querySelectorAll(CONTROLS)].slice(0, 600)) {
    if (!shown(el) || Number(getComputedStyle(el).opacity) <= 0.01 || !inView(el)) continue;
    const r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || hit === el || el.contains(hit) || hit.contains(el) || hit.closest('.ds-toasts')) continue;
    const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    if ((label && label.contains(hit)) || el.closest('label')?.contains(hit)) continue;
    // Under an overlay a person opened: on purpose (its place is held above).
    if (opened.some((o) => o.contains(hit) && !o.contains(el))) continue;
    out.controlsCovered.push({ el: describe(el), by: describe(hit) });
  }
  for (const k of Object.keys(out)) out[k] = out[k].slice(0, 12);
  return out;
}
