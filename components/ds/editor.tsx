'use client';
import * as React from 'react';
import { Info, PanelRightClose, PanelRightOpen, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { Button, IconButton } from './button';
import { Dialog } from './dialog';
import { useRememberedOpen } from './layout';
import { InspectorFooter, InspectorShell, PanelAction, PanelHeader, PanelIconButton, PanelMemory } from './inspector';
import { costTag, type Cost } from '@/lib/ds/words';

// The editor layout, the same for every tool: the canvas in the centre and the right panel
// (docs/right-panel-rules.md), built from the panel's shared pieces (components/ds/inspector.tsx): 340 px,
// docked, a header with the tool's name and the credit balance, a body that is the only scroll, and a
// sticky footer with the one primary Generate, its credit cost on it before it is pressed, never a dead
// disabled button (it says why it can't run). Ctrl or Cmd+Enter runs it from anywhere in the panel.
// Below 1024 px the panel is a bottom sheet (rule 26): a bar holds Settings and Generate, and Settings opens
// the same panel from the bottom, its Generate pinned to the sheet's foot; Esc closes it. The job card lies
// over the canvas while it runs.

export type RailTool = { id: string; label: string; icon: React.ReactNode };

/** Why Generate cannot run (no AI set up, the plan ended, no credits): one
 *  notice at the top of the settings, and the words under Generate. */
export type GenerateBlocker = { title: string; body: string; action?: React.ReactNode };

/** The width below which the panel is a bottom sheet (rule 26); the CSS says the same (app/design-system.css). */
export const SHEET_BELOW = 1024;

/** Generate, in the panel's footer: "Generate · 12 credits", 40 px, full width. It is never disabled: while
 *  it can't run it stays focusable and says why under it (`blocked`'s title, else `why`), and a press does
 *  nothing (rule 19). `note`: the small line under it (the balance). */
export function GenerateButton({ cost, busy, disabled, onGenerate, note, verb = 'Generate', blocked, why }: {
  cost: Cost; busy?: boolean; /** Not ready, with no words of its own (prefer `why`). */ disabled?: boolean; onGenerate: () => void;
  note?: React.ReactNode; verb?: string; blocked?: GenerateBlocker | null; /** Why it can't run yet, in words ("Choose a view first"). */ why?: React.ReactNode;
}) {
  const reason = blocked ? blocked.title : why || (disabled ? 'Not ready to generate yet.' : null);
  return (
    <PanelAction icon={<Sparkles aria-hidden="true" />} onRun={onGenerate} busy={busy} blocked={reason || undefined} note={note}>
      {verb}
      {cost !== null && <span className="ds-btn-meta">· {costTag(cost)}</span>}
    </PanelAction>
  );
}

/** The one notice over the settings when Generate cannot run: why, and what to do. */
export function GenerateNotice({ blocked }: { blocked: GenerateBlocker }) {
  return (
    <div className="ds-banner warn ds-generate-blocked" role="status">
      <Info aria-hidden="true" />
      <span className="ds-stack"><b>{blocked.title}</b><span>{blocked.body}</span>{blocked.action && <span>{blocked.action}</span>}</span>
    </div>
  );
}

/** True below SHEET_BELOW px wide (the panel is a bottom sheet there). False on the server and the first paint.
 *  `onWide`: called when the window grows past it (the sheet then has nothing to hold). */
function useSheetWidth(onWide: () => void): boolean {
  const [narrow, setNarrow] = React.useState(false);
  const wide = React.useRef(onWide);
  React.useEffect(() => { wide.current = onWide; });
  React.useEffect(() => {
    const q = window.matchMedia(`(max-width: ${SHEET_BELOW - 0.02}px)`);
    const on = () => { setNarrow(q.matches); if (!q.matches) wide.current(); };
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return narrow;
}

export function EditorLayout({ name, tools, tool, onTool, canvasBar, canvas, jobs, settingsTitle = 'Settings', panelIcon, panelTitle, panelMeta, settings, notice, generate, onRun, loading }: {
  /** Remembers whether settings were closed, and which sections are open, per tool. */
  name: string;
  tools: RailTool[];
  tool: string;
  onTool: (id: string) => void;
  canvasBar?: React.ReactNode;
  canvas: React.ReactNode;
  jobs?: React.ReactNode;
  /** The panel's accessible name. */
  settingsTitle?: string;
  /** The header: the tool's icon and name, and the credit balance (rule 16). */
  panelIcon?: React.ReactNode;
  panelTitle?: string;
  panelMeta?: React.ReactNode;
  settings: React.ReactNode;
  /** First in the settings (and the phone sheet): why Generate cannot run. */
  notice?: React.ReactNode;
  /** The footer's primary action (GenerateButton). */
  generate: React.ReactNode;
  /** Ctrl or Cmd+Enter in the panel (rule 18): runs Generate when it can run. */
  onRun?: () => void;
  /** The tool's first data is still loading: the frame shows, its content waits (no layout shift when it arrives). */
  loading?: boolean;
}) {
  const [open, setOpen] = useRememberedOpen(`editor-settings:${name}`, true);
  const [sheet, setSheet] = React.useState(false);
  // Wider than a phone again: the panel is docked, the sheet closes.
  const narrow = useSheetWidth(() => setSheet(false));
  const toggle = () => setOpen(!open);
  const hidden = (node: React.ReactNode) => (React.isValidElement(node) ? React.cloneElement(node as React.ReactElement<{ 'aria-hidden'?: boolean }>, { 'aria-hidden': true }) : node);
  const keys = (e: React.KeyboardEvent) => { if (onRun && e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.defaultPrevented) { e.preventDefault(); onRun(); } };
  const header = (close?: () => void) => (
    <>
      {close && <div className="ds-sheet-grip" aria-hidden="true" />}
      <PanelHeader icon={panelIcon ?? <SlidersHorizontal aria-hidden="true" />} kind="Tool" title={panelTitle || settingsTitle} meta={panelMeta}>
        {close && <PanelIconButton label={`Close ${settingsTitle.toLowerCase()}`} onClick={close}><X aria-hidden="true" /></PanelIconButton>}
      </PanelHeader>
    </>
  );
  const panel = (inSheet: boolean) => (
    <PanelMemory storageKey={`ds-panel:${name}`}>
      {/* One copy of the settings at a time: while the sheet is open it holds them (duplicate radio groups and ids otherwise). */}
      <div className="ds-contents" onKeyDown={keys}>
        <InspectorShell className={inSheet ? undefined : 'ds-editor-settings'} label={settingsTitle} header={header(inSheet ? () => setSheet(false) : undefined)}
          footer={<InspectorFooter>{generate}</InspectorFooter>}>
          {inSheet || !sheet ? <>{notice}{settings}</> : null}
        </InspectorShell>
      </div>
    </PanelMemory>
  );
  return (
    <div className="ds-editor" data-settings={open ? 'open' : 'closed'} data-rail={tools.length ? undefined : 'none'} data-loading={loading || undefined} aria-busy={loading || undefined}>
      {tools.length > 0 && <nav className="ds-editor-rail" aria-label="Tools">
        {tools.map((t) => (
          <button key={t.id} type="button" className="ds-rail-tool" aria-pressed={t.id === tool} onClick={() => onTool(t.id)}>
            {hidden(t.icon)}<span>{t.label}</span>
          </button>
        ))}
      </nav>}
      <section className="ds-editor-canvas" aria-label="Canvas">
        <div className="ds-canvas-bar">
          {canvasBar}
          <span className="ds-spacer" />
          <IconButton label={open ? 'Hide settings' : 'Show settings'} aria-expanded={open} onClick={toggle} className="ds-hide-phone">
            {open ? <PanelRightClose aria-hidden="true" /> : <PanelRightOpen aria-hidden="true" />}
          </IconButton>
        </div>
        <div className="ds-canvas-stage">{canvas}</div>
        {jobs && <div className="ds-canvas-jobs" aria-live="polite">{jobs}</div>}
      </section>
      {panel(false)}
      <div className="ds-phone-generate">
        <Button icon={<SlidersHorizontal aria-hidden="true" />} onClick={() => setSheet(true)} aria-haspopup="dialog">{settingsTitle}</Button>
        <div className="ds-phone-generate-action">{generate}</div>
      </div>
      <Dialog open={sheet && narrow} onClose={() => setSheet(false)} title={settingsTitle} variant="sheet" bare className="ds-panel-sheet">
        {panel(true)}
      </Dialog>
    </div>
  );
}
