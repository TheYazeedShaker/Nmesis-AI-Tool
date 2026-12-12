# The right panel rules

The source of truth for the Studio's right panel, on every page that has one:
the canvas editor (`/editor`) and the five AI tool pages (Key visual, Line-up,
Film, Swap, Story). Every panel PR is reviewed against the 28 rules below and
lists each one as pass or fail with its evidence. Where an older document
disagrees about the panel (`docs/editor-rules.md`, `docs/design-system.md`),
this one wins.

The rules come from a research report on how editors and AI generators build
their side panels (2026-12-01). The report's own sources are vendors' help
pages and published design systems; they are left out here (the repository is
public). Each rule is tagged:

- **[S]** sourced: from published design-system guidance, WCAG 2.2 or the
  WAI-ARIA Authoring Practices.
- **[I]** inference: a decision drawn from the research, not a published rule.

## The idea

**One docked, fixed-width panel (340 px) whose contents always match what the
person is doing.** On a tool page it is a generation form: inputs and prompt at
the top, a few visible choices with "Auto" defaults, an Advanced section
folded at the bottom, and a sticky footer whose Generate button prints the
live credit cost. In the canvas editor it is an inspector: a header naming the
selection with its actions, then sections for that element type only, with the
page's settings shown when nothing is selected.

## Structure

Three fixed zones with one scrolling body between them:

1. **Header** (48 px, sticky): what the panel is about. The tool's name on a
   tool page; in the editor, the selection's type and name with its icon
   actions.
2. **Body**: the only scrolling area. Sections separated by 24 px of space.
3. **Footer** (sticky): only where there is a primary action. Always on tool
   pages, never in the plain inspector.

### Tool pages

Body order: Inputs (the car, the configurator view with "Use this view",
reference frames) → Prompt (with sample prompts) → Format (aspect ratio and
count) → Style presets → the tool's own section → Advanced (folded).

| Tool | The tool's own section |
|---|---|
| Key visual | None. Its panel holds only the one reference (picture slot, image link, browse; Ctrl/Cmd+V anywhere on the screen) and Quality (1K / 2K / 4K, each with its credits; 8K went with the upscale, 2026-12-12; a tier not on the plan shows a lock and why). The engine (OpenAI), reference matching and the brief are fixed and never shown; Generate takes the configurator's view itself (owner, 2026-12-12). |
| Line-up | Car list (add, reorder, colour per car), arrangement preset |
| Film | Duration (segmented, for example 5 s / 10 s), camera-move presets, start frame and an optional "Add end frame" slot |
| Swap | Source image, target picker (car, colour or background), a "keeps the car's pixels" note |
| Story | Number of scenes, a list of scenes that opens one scene at a time |

### The canvas editor

The body depends on the selection:

| Selection | Sections, top to bottom |
|---|---|
| Nothing (the page) | Page (size, background colour or picture), Layers shortcut |
| Text | Text (font, weight, size, colour), Paragraph (alignment, line height, letter spacing, case), Effect (one at a time), Position and size (folded), Opacity |
| Photo | Photo (replace, crop, flip), Adjust (filters and sliders), AI edits (each with its credit cost), Corners and border, Position and size (folded), Opacity |
| Icon or shape | Colours (one swatch per colour), Stroke, Position and size (folded), Opacity |
| Several items | Align and distribute, Group, shared properties only (a value that differs reads "Mixed") |

## The numbers

| Property | Value | Basis |
|---|---|---|
| Panel width | 340 px, fixed (not resizable) | [S] design systems put side panels at 256–360 px; fixed for non-designers [I] |
| Padding | 16 px at the sides | [S] |
| Spacing | 4 px label to control, 8 px within a section, 24 px between sections | [S] |
| Row and control height | 32 px; the footer's primary button 40 px | [S] 32; [I] 40 |
| Labels | Above the control, 12 px, regular weight, muted, 1–3 words, sentence case, no colon | [S]; size [I] |
| Number pairs | Two equal columns, 8 px gap, a one-letter label inside the field (X, Y, W, H) | [I] |
| Slider | Slider and a synced number (about 56 px) on one row | [S]; width [I] |
| Swatches | 28 px to see, at least 24 × 24 to hit | WCAG 2.5.8 [S]; 28 [I] |
| Icon buttons | 28 px to see, 32 × 32 to hit, a tooltip and an accessible name | WCAG [S]; size [I] |

In the code these are the `--ds-editor-*` tokens in `app/tokens.css` (the
panel's width, padding, gaps, row, header and footer heights, swatch, icon
button and number widths). On a touch screen the row and hit heights grow to
the design system's touch size (44 px).

## The rules

Build every rule into the shared design-system components and tokens
(`components/ds/inspector.tsx`, `app/design-system.css` "Right panel",
`app/tokens.css`), so a fix reaches every page at once. Never patch one page.

1. [S] One docked right panel on every Studio page that has settings. It never floats over the canvas or the results.
2. [S/I] Width is 340 px, fixed and not resizable by the person. The canvas or the results take the remaining width.
3. [I] Three zones: header (48 px, sticky), body (the only scrolling area), footer (sticky, only when there is a primary action). Hairline dividers sit only under the header and above the footer.
4. [S] Spacing tokens only: 4 px label to control, 8 px between controls in a section, 16 px side padding, 24 px between sections. The parent container sets spacing, never margins on single controls. No dividers between sections.
5. [S/I] Control height is 32 px for inputs, selects, segmented controls and rows. The footer's primary button is 40 px. Every control in the body uses one of these two heights.
6. [S] Labels sit above controls: 1–3 words, sentence case, no colon, regular weight, muted colour, 12 px. A placeholder never replaces a label.
7. [I] Number pairs (X/Y, W/H) use a two-column grid with equal columns and an 8 px gap, a one-letter label inside the field, and a lock-ratio icon button beside W/H. Rotation sits on the next row. X/Y and W/H stay together in one "Position and size" section.
8. [S/I] Every slider has a synced number input (about 56 px wide) on the same row. The value is always visible and typeable. One slider component everywhere.
9. [S/I] Swatches are 28 px circles with targets of at least 24 × 24. They form a radio group with colour names as accessible labels. The last swatch is "+" or Custom. An icon or graphic shows one swatch per colour.
10. [S/I] Icon buttons have a 28 px visual and a 32 × 32 hit area, each with a tooltip and an accessible name. Anything not universally understood gets a visible text label. On/off settings use a toggle or a checkbox, never a dropdown. Never hide the current value behind an icon.
11. [S] Sections fold with a caret, and the whole header is clickable. Several can be open at once. Never nested. Each header is a button inside a heading with `aria-expanded` and `aria-controls`. The first, most-used section is always open. Open or closed is remembered per person on the device (local storage, read and written inside try/catch).
12. [S/I] Segmented controls (aspect ratio, alignment, duration) are radio groups: one Tab stop, the arrow keys move and select. A segmented control for up to 4 options; a select or a preset grid above that.
13. [S] The panel updates at once when the selection changes and shows only the sections that apply to it. Rare actions go in the header's "More" menu.
14. [I] Section order in the editor: the element's own section first (Text, Photo, Colours), then Effect or Adjust, then Position and size (folded by default), then Opacity. Several items show Align and distribute and Group first; a value that differs reads "Mixed".
15. [S/I] With nothing selected, the panel shows the page (size, background, a Layers shortcut), never a blank panel.
16. [I] The editor's header shows the type icon, an editable layer name on one line (a text's line breaks and runs of spaces read as one space), and Duplicate and Delete icon buttons, plus More (Lock and Hide first, so the name has room; the type icon shows a locked or hidden selection). A tool page's header shows the tool's name and the person's credit balance.
17. [S/I] Tool page body order: Inputs, Prompt (with "Try an example" chips), Format (aspect ratio segmented, count), Style presets (a grid of 6 or fewer thumbnails, plus "More styles"), the tool's own section, then Advanced (folded: seed, "Things to avoid", frame rate). Defaults read "Auto" wherever the Studio can decide.
18. [S] The Generate button sits in the sticky footer, full width, and prints the live credit cost: "Generate · 12 credits". The cost updates as settings change. The balance shows in a small line under it. Ctrl/Cmd+Enter runs it from anywhere in the panel.
19. [S] Never a dead disabled Generate button. If credits or inputs are missing, it stays focusable in an inactive style and says why in words ("Add a car image to start", "Needs 12 credits, you have 4 · Top up").
20. [S/I] An option a plan doesn't include shows a small lock and the plan's name on the option itself, at the moment of choice, with a way to upgrade. Never revealed after Generate. Locked options stay visible.
21. [S/I] Switching tool, mode or model never clears the prompt, references, car inputs or aspect ratio. A value the new choice doesn't support is kept, with a one-line note on that control.
22. [I] While generating, the panel stays editable. The button shows progress ("Generating 2 of 4…") and a second press queues another run. Results appear in the central area with "Reuse settings" and "Generate more", never inside the panel.
23. [S] The body's `scroll-padding-bottom` equals the footer's height, so a focused control is never hidden behind the sticky footer (WCAG 2.4.11).
24. [S] Every target is at least 24 × 24 CSS px. Every input has a real label. Errors show inline after blur, linked with `aria-invalid` and `aria-describedby`. A loader shows after 1 s of waiting (WCAG 2.5.8).
25. [S/I] One vertical scroll only. No nested scroll areas and no sideways scroll inside the panel. Lists (Story scenes, Line-up cars) grow the body rather than scrolling inside it. Where the panel has tabs (the editor's Design and Layers), each tab keeps its own place in that one scroll: it opens where it was last, at the top the first time, never at the other tab's place.
26. [S/I] Below 1024 px wide the panel becomes a bottom sheet: full width, 16 px top corner radius, about 60 % of the window's height, with a drag handle. Esc closes it. The Generate footer stays pinned to the sheet's bottom. At 390 px every control stays full width and number pairs keep two columns.
27. [I] Keyboard: Tab runs header, body, footer. In number fields the arrow keys step by 1 and Shift+arrow by 10, Enter commits and Esc reverts. Every control has a visible focus ring with at least 3:1 contrast against the panel.
28. [I] `check:ui` checks every measurable rule at 1440 and 390 px (and the editor's sizes), one count per rule (width, tokens, heights, nothing touching, no nested scroll, focus never covered, keyboard, Generate's cost visible), held at zero so later PRs cannot drift.

## What `check:ui` measures

`editorRules` in `scripts/ui/checks.mjs` runs on every page check and in each
of the editor's selection states (`editor-rule-states`). Each count is held at
zero (`scripts/ui/ratchet.mjs`), so one break fails the pull request.

| Count | Rules | What breaks it |
|---|---|---|
| `editorPanelWidth` | 2 | the panel beside the canvas is not 340 px |
| `editorPanelOverCanvas` | 1 | anything from a panel drawn over the canvas |
| `editorSectionOrder` | 13, 14, 17 | a section out of the element-first order, or Position and size / Opacity before the element's own section; on a tool page, a section out of Inputs, Prompt, Format, Style, the tool's own, Advanced |
| `editorSpacing` | 4 | a margin on anything inside the panel, a gap or padding that is not 4, 8, 16 or 24 |
| `panelTouching` | 4 | two controls (or rows) in the panel that touch or overlap |
| `panelControlHeight` | 5, 9, 10 | a control in the body that is not 32 px (an icon button's hit area not 32 px, a swatch not 28 px), or a footer action not 40 px |
| `panelTargets` | 24 | anything to click in the panel smaller than 24 × 24 |
| `editorUnlabelled` | 6, 10, 24 | a control with no words: its own, a label, its group's label, or an icon button's name and tooltip |
| `panelStructure` | 3, 11, 12 | a header or body missing, a section header that is not a button in a heading with `aria-expanded` and `aria-controls`, a radio group without exactly one Tab stop |
| `panelFocusCovered` | 23, 27 | a control in the body that, once focused, is covered by the header or the footer or cut off by the body |
| `controlsCovered` | 3, 24 | something static drawn over a control, anywhere on the page; or an overlay a person opened (a menu, a dialog, a listbox or a popover, its opener marked open) outside its place: one opened from a panel's body beyond that body, any other over its own opener or a page bar it was not opened from. The controls an opened overlay covers inside its place do not count |
| `editorNestedScroll` | 25 | a scroll area inside the panel, or the panel scrolling sideways |
| `editorToastOverPanels` | 1 | a toast over a panel, a primary action or the page strip |
| `editorSaveStatus` | editor rule 9 | the canvas bar without its save status |

The keyboard itself (a segmented control's arrow keys, a section header's
Enter and Space) is checked by pressing the keys in the journey
`panel-keyboard`, which also reads the header's and the Layers row's name of a
two-line text (one line of words) and switches Design and Layers at
1024 × 768 with each scrolled (each opens at its own place).

The tool pages are measured by two journeys, each page and size in its own
tab, with every section unfolded:

- `tool-panel-states` (owner): the real Key visual and Line-up pages, docked
  at 1440 × 900 and 1024 × 768, and at 390 × 844 as the bottom sheet (opened
  with Settings, then closed with Esc). A disabled Generate in the footer or
  the phone bar is a problem (rule 19), and so is a sheet that Esc leaves open
  (rule 26).
- `tool-panel-proposals` (staff): the gallery's panel for all five tools
  (`/design-system/proposals/editor-<tool>`) at the same three sizes. Film,
  Swap and Story are closed tools (their pages send people Home), so until
  they open, the proposal is the only measure of their panel.
