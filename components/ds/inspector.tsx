'use client';
import * as React from 'react';
import { Check, ChevronDown, Link2, Unlink2 } from 'lucide-react';
import { dsClass } from './button';
import { AffixInput, Input, Slider, Switch } from './field';

// The right panel (docs/right-panel-rules.md) is built from these pieces only,
// so every page's panel keeps the 28 rules by construction. Sizes and spaces
// are the --ds-editor-* tokens (app/tokens.css), set by containers only
// (app/design-system.css, "Right panel"):
// - InspectorShell: one docked, fixed-width panel; a header, a body that is the
//   only scroll, and a footer only where there is a primary action (rules 1–3);
// - PanelHeader: what the panel is about, with its icon actions (rule 16);
// - InspectorSection: a section; it folds with a caret (a button in a heading,
//   aria-expanded and aria-controls), remembered on the device (rule 11);
// - InspectorRow: the label above its control, 12 px, muted (rule 6);
// - NumberPair: two numbers on one row with one-letter labels inside the
//   fields, and a lock-ratio button beside W and H (rule 7);
// - SliderField: the one slider with its number beside it (rule 8);
// - ChoiceRow: a segmented radio group, one Tab stop, arrows choose (rule 12);
// - SwatchRow: 28 px swatches as a radio group, then Custom (rule 9);
// - PanelIconButton: 28 px to see, 32 px to hit, a name and a tooltip (rule 10);
// - InspectorFooter and PanelAction: the sticky footer and its primary button,
//   never a dead disabled one (rules 18 and 19).

export type InspectorSectionId =
  | 'page' | 'layers' | 'align' | 'group' | 'text' | 'paragraph' | 'photo' | 'colours' | 'stroke' | 'effects' | 'corners' | 'position' | 'opacity' | 'credit'
  // Tool pages (docs/right-panel-rules.md, "Tool pages").
  | 'inputs' | 'prompt' | 'format' | 'style' | 'tool' | 'advanced';

/** The order sections may appear in (rule 14): the element's own first, then Effect, Position and size, Opacity. */
export const SECTION_ORDER: readonly InspectorSectionId[] = ['page', 'layers', 'align', 'group', 'text', 'paragraph', 'photo', 'colours', 'stroke', 'effects', 'corners', 'position', 'opacity', 'credit', 'inputs', 'prompt', 'format', 'style', 'tool', 'advanced'];

const domId = (raw: string) => 'i' + raw.replace(/[^a-zA-Z0-9]/g, '');

// ── The shell ──────────────────────────────────────────────────────────────

/** The right panel: 340 px, docked, never over the canvas. The header and footer sit outside the body's
 *  scroll, so neither can cover a focused control (rule 23); the body is the panel's one scroll (rule 25). */
export function InspectorShell({ label, header, footer, children, className }: {
  label: string; header: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  // Never scroll under a pressed pointer: a click focuses on the press, and a scroll then would move the row
  // from under it, so the release lands elsewhere and the click is lost (a layer row near the body's edge).
  const pressing = React.useRef(false);
  const press = () => {
    pressing.current = true;
    const up = () => { pressing.current = false; window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); };
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
  };
  return (
    <aside className={dsClass('ds-inspector', className)} aria-label={label} data-panel>
      <div className="ds-inspector-head" data-panel-header>{header}</div>
      <div className="ds-inspector-body" data-panel-body onPointerDown={press} onFocus={(e) => { if (!pressing.current) revealFocus(e); }}>{children}</div>
      {footer && <div className="ds-inspector-foot" data-panel-footer>{footer}</div>}
    </aside>
  );
}

/** A control that gets focus from the keyboard (or a script) scrolls fully into the body, inside its scroll
 *  padding, clear of the header and the footer (rules 23 and 27). A browser scrolls only a text field's caret
 *  into view, so a field half below the body's edge (the sheet's prompt) would otherwise stay under the footer.
 *  Nothing moves when it is in view, and nothing while a pointer is pressed (InspectorShell). */
export function revealFocus(e: React.FocusEvent<HTMLElement>) {
  if (e.target !== e.currentTarget) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

/** The header's 48 px row: the type's icon, the name (editable where `onRename` is given) or the title,
 *  then what goes with it in words (a tool page: the credit balance) and the icon actions. `kind` is said to
 *  a screen reader before the name. */
export function PanelHeader({ icon, kind, state, title, onRename, nameLabel, disabled, meta, children }: {
  icon: React.ReactNode; kind: string; /** What holds it now, in words beside its type ("locked"). */ state?: string; title: string; onRename?: (name: string) => boolean;
  /** The name field's accessible name. */ nameLabel?: string; disabled?: boolean;
  /** Short words beside the title (a tool page's credit balance, rule 16). */ meta?: React.ReactNode; children?: React.ReactNode;
}) {
  const type = state ? `${kind}, ${state}` : kind;
  return (
    <div className="ds-inspector-header" data-panel-title>
      <span className="ds-inspector-type" title={type}>{icon}<span className="ds-sr-only">{type}</span></span>
      {onRename
        ? <NameField key={title} value={title} label={nameLabel || `${kind} name`} disabled={disabled} onRename={onRename} />
        : <p className="ds-inspector-heading ds-truncate" title={title}>{title}</p>}
      {meta && <span className="ds-inspector-meta">{meta}</span>}
      {children && <div className="ds-inspector-tools" role="group" aria-label={`${kind} actions`}>{children}</div>}
    </div>
  );
}

/** The selection's name: reads as a title, types as a field. Enter or leaving keeps it, Esc puts it back. */
function NameField({ value, label, disabled, onRename }: { value: string; label: string; disabled?: boolean; onRename: (name: string) => boolean }) {
  const [text, setText] = React.useState<string | null>(null);
  const keep = (el: HTMLInputElement) => {
    const next = el.value.trim();
    setText(null);
    if (next && next !== value) onRename(next);
  };
  return (
    <input className="ds-inspector-name" aria-label={label} value={text ?? value} maxLength={80} disabled={disabled} spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => { if (text !== null) keep(e.currentTarget); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); keep(e.currentTarget); e.currentTarget.blur(); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setText(null); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
      }} />
  );
}

/** An icon alone, in the panel: 28 px to see, 32 px to hit, its name read out and shown as a tooltip on hover
 *  and focus (with its shortcut, if any). `pressed` makes it a toggle that shows its state (rule 10). */
export const PanelIconButton = React.forwardRef<HTMLButtonElement, Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  label: string; keys?: string; pressed?: boolean; children: React.ReactNode; tip?: 'start' | 'end';
}>(function PanelIconButton({ label, keys, pressed, children, tip = 'end', className, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={dsClass('ds-inspector-icon', className)} aria-label={label} aria-pressed={pressed} data-tip-at={tip} {...rest}>
      {children}
      <span className="ds-tip" aria-hidden="true">{label}{keys ? <kbd>{keys}</kbd> : null}</span>
    </button>
  );
});

/** The sticky footer: only on a panel with a primary action (rule 3). */
export function InspectorFooter({ children }: { children: React.ReactNode }) {
  return <div className="ds-inspector-foot-body">{children}</div>;
}

/** The footer's primary button, 40 px and full width (rules 5 and 18). Never a dead disabled button
 *  (rule 19): when it can't run, `blocked` says why in words, and the button stays focusable and says it. */
export function PanelAction({ children, icon, onRun, blocked, busy, note }: {
  children: React.ReactNode; icon?: React.ReactNode; onRun: () => void;
  /** Why it can't run now ("Choose a view first"). */ blocked?: React.ReactNode;
  busy?: boolean; /** A small line under it (the balance). */ note?: React.ReactNode;
}) {
  const id = domId(React.useId());
  return (
    <>
      <button type="button" className="ds-btn primary block ds-inspector-action" data-blocked={blocked ? 'true' : undefined}
        aria-disabled={blocked || busy ? true : undefined} aria-busy={busy || undefined} aria-describedby={blocked ? id + '-why' : note ? id + '-note' : undefined}
        onClick={() => { if (!blocked && !busy) onRun(); }}>
        {busy ? <span className="ds-spinner" aria-hidden="true" /> : icon}{children}
      </button>
      {blocked ? <p className="ds-inspector-why" id={id + '-why'} role="status">{blocked}</p>
        : note ? <p className="ds-inspector-note" id={id + '-note'}>{note}</p> : null}
    </>
  );
}

// ── Sections and their memory ───────────────────────────────────────────────

/** Where a panel remembers which sections are open: one key per person on this device. */
const MemoryCtx = React.createContext('');
export function PanelMemory({ storageKey, children }: { storageKey: string; children: React.ReactNode }) {
  return <MemoryCtx.Provider value={storageKey}>{children}</MemoryCtx.Provider>;
}
const listeners = new Set<() => void>();
let warned = false;
const quiet = (e: unknown) => { if (!warned) { warned = true; console.warn('[panel] this browser keeps no open sections', { reason: e instanceof Error ? e.name : 'unknown' }); } };
function stored(key: string): string {
  try { return window.localStorage.getItem(key) || ''; } catch (e) { quiet(e); return ''; }
}
function remember(key: string, section: string, open: boolean) {
  let all: Record<string, boolean> = {};
  try { const v = JSON.parse(stored(key) || '{}'); if (v && typeof v === 'object') all = v; } catch (e) { quiet(e); }
  all[section] = open;
  try { window.localStorage.setItem(key, JSON.stringify(all)); } catch (e) { quiet(e); }
  for (const l of listeners) l();
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Open or folded: what this person left it as on this device, else the section's default. */
function useFold(section: string, initial: boolean): [boolean, () => void] {
  const key = React.useContext(MemoryCtx);
  const raw = React.useSyncExternalStore(subscribe, () => (key ? stored(key) : ''), () => '');
  const [local, setLocal] = React.useState<boolean | null>(null);
  let kept: boolean | undefined;
  if (raw) { try { const v = JSON.parse(raw)?.[section]; if (typeof v === 'boolean') kept = v; } catch (e) { quiet(e); } }
  const open = key ? (kept ?? initial) : (local ?? initial);
  return [open, () => { if (key) remember(key, section, !open); else setLocal(!open); }];
}

/** A section of the panel. Without `fold` it is always open (the first, most-used section); with it, its whole
 *  header is a button that folds it (`'closed'`: folded until the person opens it). Never nested (rule 11). */
export function InspectorSection({ section, title, children, fold, level = 2 }: {
  section: InspectorSectionId; title: string; children: React.ReactNode; fold?: 'open' | 'closed';
  /** The heading's level: 2 under the page's h1; 3 inside a dialog or a section of its own. */ level?: 2 | 3;
}) {
  const base = domId(React.useId()), Heading = level === 3 ? 'h3' : 'h2';
  const [open, toggle] = useFold(section, fold !== 'closed');
  if (!fold) {
    return (
      <section className="ds-inspector-section" data-editor-section={section} aria-labelledby={base + 't'}>
        <Heading className="ds-inspector-title" id={base + 't'}>{title}</Heading>
        {children}
      </section>
    );
  }
  return (
    <section className="ds-inspector-section" data-editor-section={section} data-open={open} aria-labelledby={base + 't'}>
      <Heading className="ds-inspector-title">
        <button type="button" className="ds-inspector-toggle" id={base + 't'} aria-expanded={open} aria-controls={base + 'r'} onClick={toggle}>
          <span>{title}</span><ChevronDown aria-hidden="true" />
        </button>
      </Heading>
      <div className="ds-inspector-fold" id={base + 'r'} hidden={!open}>{children}</div>
    </section>
  );
}

// ── Rows and controls ──────────────────────────────────────────────────────

/** One labelled row: its words above, the control below at full width. The row gives the control its id. */
export function InspectorRow({ label, hint, children }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactElement<Record<string, unknown>> }) {
  const id = domId(React.useId()), hintId = hint ? id + '-hint' : undefined;
  return (
    <div className="ds-inspector-row" data-editor-row>
      <label className="ds-inspector-label" data-editor-label htmlFor={id}>{label}</label>
      {React.cloneElement(children, { id, 'aria-describedby': hintId })}
      {hint && <p className="ds-help" id={hintId}>{hint}</p>}
    </div>
  );
}

const fits = (text: string, min: number, max: number) => { const n = Number(text); return text.trim() !== '' && Number.isFinite(n) && n >= min && n <= max ? n : null; };
const shown = (n: number, decimals: number) => String(Math.round(n * 10 ** decimals) / 10 ** decimals);

/** A typed number with its unit. What is being typed stays as typed ("-", "1."); a number in range is applied at
 *  once. The arrow keys step by `step` (Shift: ten steps); Esc puts back the value it had (rule 27).
 *  `inline`: a one-letter label inside the field (X, Y, W, H), for a pair (rule 7). */
export function NumberField({ label, value, unit, min, max, step = 1, decimals = 0, onChange, disabled, title, inline }: {
  label: string; value: number; unit?: string; min: number; max: number; step?: number; decimals?: number; onChange: (n: number) => void; disabled?: boolean; title?: string; inline?: boolean;
}) {
  const [text, setText] = React.useState<string | null>(null);
  const id = domId(React.useId());
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const props = {
    id, type: 'number', inputMode: 'decimal' as const, min, max, step, disabled, title,
    value: text ?? shown(value, decimals),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setText(e.target.value); const n = fits(e.target.value, min, max); if (n !== null) onChange(n); },
    onBlur: () => setText(null),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const by = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
        const n = clamp(Math.round((value + by) * 10 ** decimals) / 10 ** decimals);
        setText(null); onChange(n);
      } else if (e.key === 'Enter') { setText(null); }
      else if (e.key === 'Escape' && text !== null) { e.preventDefault(); e.stopPropagation(); setText(null); }
    },
  };
  if (inline) {
    return (
      <div className="ds-affix ds-affix-lead" data-editor-row>
        <label className="ds-affix-label" data-editor-label htmlFor={id}>{label}</label>
        <input className="ds-affix-input" {...props} />
        {unit && <span aria-hidden="true">{unit}</span>}
      </div>
    );
  }
  return (
    <div className="ds-inspector-row" data-editor-row>
      <label className="ds-inspector-label" data-editor-label htmlFor={id}>{label}</label>
      {unit ? <AffixInput affix={unit} {...props} /> : <Input {...props} />}
    </div>
  );
}

type Num = Omit<React.ComponentProps<typeof NumberField>, 'disabled' | 'inline'>;
/** Two numbers that belong together on one row: W and H, X and Y, each labelled inside its field; beside W and
 *  H, `link` keeps the proportions (rule 7). The third column stays for every pair, so the fields line up. */
export function NumberPair({ first, second, disabled, link }: { first: Num; second: Num; disabled?: boolean; link?: { on: boolean; onToggle: () => void } }) {
  return (
    <div className="ds-inspector-pair">
      <NumberField {...first} disabled={disabled} inline />
      <NumberField {...second} disabled={disabled} inline />
      {link && (
        <PanelIconButton label="Keep proportions" pressed={link.on} disabled={disabled} onClick={link.onToggle}>
          {link.on ? <Link2 aria-hidden="true" /> : <Unlink2 aria-hidden="true" />}
        </PanelIconButton>
      )}
    </div>
  );
}

/** The one slider in a labelled row, its number typed beside it (about 56 px, rule 8). A drag is one change. */
export function SliderField({ label, value, min, max, step = 1, unit, onChange, disabled }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <InspectorRow label={label}>
      <Slider value={value} min={min} max={max} step={step} onValueChange={onChange} disabled={disabled} editable={{ label: unit ? `${label}, ${unit}` : label, unit }} />
    </InspectorRow>
  );
}

/** On or off, said in words (rule 10): the design system's switch. */
export function ToggleRow({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return <Switch className="ds-inspector-switch" label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />;
}

/** Roving focus in a group of choices: one Tab stop; the arrow keys move and choose (rule 12). */
function useRoving<T>(values: readonly T[], value: T, onChange: (v: T) => void) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.max(0, values.indexOf(value));
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? values.length - 1 : step ? (at + step + values.length) % values.length : -1;
    if (to < 0) return;
    e.preventDefault(); onChange(values[to]); refs.current[to]?.focus();
  };
  return { at, refs, onKeyDown };
}

export type Choice<T extends string> = { value: T; label: string; icon?: React.ReactNode; title?: string; disabled?: boolean };
/** Up to four choices side by side, each in words: alignment, a kind, a duration (rule 12; more than four is a
 *  select or a preset grid). One Tab stop, arrows choose (a choice that isn't available is skipped). */
export function ChoiceRow<T extends string>({ label, value, choices, onChange, disabled }: { label: string; value: T; choices: Choice<T>[]; onChange: (v: T) => void; disabled?: boolean }) {
  const id = domId(React.useId());
  const open = choices.filter((c) => !c.disabled);
  const { refs, onKeyDown } = useRoving(open.map((c) => c.value), value, onChange);
  const at = Math.max(0, choices.findIndex((c) => c.value === value));
  return (
    <div className="ds-inspector-row" data-editor-row>
      <span className="ds-inspector-label" data-editor-label id={id}>{label}</span>
      <div className="ds-segmented ds-inspector-segmented" role="radiogroup" aria-labelledby={id} onKeyDown={onKeyDown}>
        {choices.map((c, i) => (
          <button key={c.value} ref={(n) => { const o = open.indexOf(c); if (o >= 0) refs.current[o] = n; }} type="button" role="radio" aria-checked={c.value === value} tabIndex={i === at ? 0 : -1} disabled={disabled || c.disabled} title={c.title} onClick={() => onChange(c.value)}>
            {c.icon}{c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export type Swatch = { hex: string; name: string };
/** Colours as a labelled group of 28 px choices (the brand's first), then "Custom" for any other colour (rule 9). */
export function SwatchRow({ label, value, swatches, onPick, onCustom, disabled }: { label: string; value: string; swatches: Swatch[]; onPick: (hex: string) => void; onCustom?: (hex: string) => void; disabled?: boolean }) {
  const id = domId(React.useId()), now = value.toUpperCase();
  const list = swatches.map((s) => ({ ...s, hex: s.hex === 'transparent' ? s.hex : s.hex.toUpperCase() }));
  const { at, refs, onKeyDown } = useRoving(list.map((s) => s.hex), list.some((s) => s.hex === now) ? now : (list[0]?.hex ?? ''), onPick);
  return (
    <div className="ds-inspector-row" data-editor-row>
      <span className="ds-inspector-label" data-editor-label id={id}>{label}</span>
      <div className="ds-swatch-line">
        {list.length > 0 && <div className="ds-swatches" role="radiogroup" aria-labelledby={id} onKeyDown={onKeyDown}>
          {list.map((s, i) => {
            const on = s.hex === now;
            return (
              <button key={s.hex} ref={(n) => { refs.current[i] = n; }} type="button" role="radio" aria-checked={on} tabIndex={i === at ? 0 : -1} disabled={disabled}
                className={dsClass('ds-swatch', s.hex === 'transparent' && 'ds-swatch-none')} aria-label={s.name !== s.hex ? `${s.name}, ${s.hex === 'transparent' ? 'no colour' : s.hex}` : s.hex} title={s.name}
                style={{ ['--swatch' as string]: s.hex } as React.CSSProperties} onClick={() => onPick(s.hex)}>
                {on && <Check aria-hidden="true" />}
              </button>
            );
          })}
        </div>}
        {onCustom && (
          <label className="ds-swatch-custom">
            <input type="color" className="ds-swatch-input" disabled={disabled} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onCustom(e.target.value)} />
            <span>Custom</span>
          </label>
        )}
      </div>
    </div>
  );
}

/** Buttons in words, side by side, wrapping onto the next row when the panel is full. */
export function ActionRow({ label, children }: { label?: string; children: React.ReactNode }) {
  return <div className="ds-inspector-actions" role={label ? 'group' : undefined} aria-label={label}>{children}</div>;
}

export type InspectorTab = { id: string; label: string };
/** The panel's two modes (Design, Layers) as tabs in its header: one Tab stop, the arrow keys move between them. */
export function InspectorTabs({ tabs, value, onChange, idBase, label }: { tabs: InspectorTab[]; value: string; onChange: (id: string) => void; idBase: string; label: string }) {
  const { at, refs, onKeyDown } = useRoving(tabs.map((t) => t.id), value, onChange);
  return (
    <div className="ds-inspector-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t, i) => (
        <button key={t.id} ref={(n) => { refs.current[i] = n; }} type="button" role="tab" className="ds-inspector-tab" id={`${idBase}-tab-${t.id}`} aria-controls={`${idBase}-panel-${t.id}`}
          aria-selected={t.id === value} tabIndex={i === at ? 0 : -1} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
/** The open tab's content. The panel's body is one scroll shared by every tab, so each tab keeps its own place in it:
 *  a tab opens where it was last left, at the top the first time, never at the other tab's place. The place is kept
 *  on every scroll of the body (a person's, or a row brought into view), and put back as the content changes, before
 *  it is drawn. */
export function InspectorTabPanel({ idBase, tab, children }: { idBase: string; tab: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const kept = React.useRef(new Map<string, number>());
  const shown = React.useRef(tab);
  React.useEffect(() => {
    const body = ref.current?.closest('[data-panel-body]');
    if (!(body instanceof HTMLElement)) return;
    const keep = () => { kept.current.set(shown.current, body.scrollTop); };
    body.addEventListener('scroll', keep, { passive: true });
    return () => body.removeEventListener('scroll', keep);
  }, []);
  React.useLayoutEffect(() => {
    if (shown.current === tab) return;
    shown.current = tab;
    const body = ref.current?.closest('[data-panel-body]');
    if (body instanceof HTMLElement) body.scrollTop = kept.current.get(tab) ?? 0;
  }, [tab]);
  return <div ref={ref} className="ds-inspector-panel" role="tabpanel" id={`${idBase}-panel-${tab}`} aria-labelledby={`${idBase}-tab-${tab}`}>{children}</div>;
}
