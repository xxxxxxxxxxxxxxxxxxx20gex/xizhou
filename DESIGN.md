# 栖舟 · xizhou Design Standard

> Status: Studio Notebook contract v3. Applies to all workbench surfaces and both appearance modes.
> Last updated: 2026-12-31.

## Product Character

xizhou (栖舟) is a personal Windows AI development workstation. The interface must feel quiet, precise, and operational: optimized for long sessions, scanning, comparison, and repeated action. It is not a marketing surface, a dashboard of decorative cards, or a showcase for visual effects.

**Studio Notebook** pairs pearl surfaces and soft violet actions in light mode with neutral black and gray layers in dark mode. Keep the xizhou mark and optional pet distinctive without competing with the conversation.

### Design decisions

Resolve conflicts in this order: correctness and safety, accessibility and operability, clarity and efficiency, consistency, brand, then decoration. Apply Apple HIG principles where they help a Windows user complete the task; retain Windows keyboard, pointer and window conventions.

- Lead with the answer, file or action the user needs. Group related items by alignment, spacing and type before adding borders. Avoid repeated headings, nested cards and decorative icon tiles.
- Let the available choices express selection rules. Omit routine caveats and explanations of internal mechanics. Reserve inline messages for actionable states, consequences and recovery.
- Keep frequent actions visible. Reveal secondary details on demand, but show permission, cost, data loss and irreversible consequences at the decision point, never only on hover.
- Use the same label, icon and interaction for the same action. Give immediate feedback, distinguish pending from confirmed, and offer a recovery path on failure. Do not move the target or steal focus during updates.
- When space is tight, collapse secondary content before shrinking text or hit targets. Keep essential actions reachable by keyboard and do not rely on color alone to explain state.

### Extending Studio Notebook

- Start from the nearest shipped pattern. Identify the user's next decision in each region, then align labels, content and actions to existing axes. Preserve the working surface and reading position. An empty state may center its message; a populated list should support scanning, not repeat the welcome treatment.
- Let space express grouping: keep gaps within a group smaller than gaps between groups. Align text by baseline, center icon-and-label groups by their visible bounds, and inspect mixed Chinese, Latin, filenames and changing numbers. Fix shared geometry before adding offsets. Do not force prose, code and tables into a single measure.
- Separate structure, depth and state. Adjacent panes use tone or a single edge; floating controls may add one soft shadow. In dark mode, lift the active plane locally, not every nested row. Distinguish selection from hover and keyboard focus even when they coincide. Reserve texture and directional lighting for artwork rather than reading surfaces.

### Built-in plugin surfaces

The host places pinned pages after Plugins and owns the welcome stack and conversation dock. Widgets must fit the supplied space, leave no gap when empty, and never cover the composer. If a widget fails, remove only that widget. Failed pages offer retry and return. Failed secondary windows offer retry and close. Never replace the conversation with a plugin error.

Long-running editors use the full center pane below its header, not a modal over the workbench. Keep navigation available. Switching away from an open editor preserves its draft and pending work; returning shows the same editor. Hidden editors must not take focus or intercept input. Explicit exit is distinct from navigation.

### Desktop pet

Use original GIFs without recoloring or redrawing. Give sprites and GIFs the same player footprint. Preview actions before switching artwork and preserve each mode’s preferences. In inline mode, reserve 162×123px on the welcome screen when the player has artwork to display. A floating pet uses a transparent, draggable, always-on-top window fitted to the player. Keep controls and tooltips hidden on hover. Put playback and window commands in a native context menu accessible by right-click or keyboard. Closing the pet leaves the app running.

With turns present, dock the inline pet in the lower-left gutter beside the main composer. Fit the available space without shifting the column, covering navigation, or following the timeline scroll. Keep the compact hit target even with both side panels open.

Support click, Enter and Space. A hold or drag must never trigger a second click. Keep the hit target still during reactions. Resume the current activity after a brief cue and discard stale events. Keep event-only clips out of idle rotation. Manual activation takes priority over an ongoing reaction. Passive gestures must leave critical task cues visible. Pause rotation and unmount hidden media. Reduced motion leaves the selected media playable. Keep Off available on the pet page.

The [plugin guide](src/features/desktopPet/README.md#播放与互动) defines gesture timing, playback modes, event priority and scheduling. Use local assets and semantic workspace events only. Never monitor system input or load remote scripts.

## Workbench hierarchy

Opening Plugins or Desktop pet preserves the current session and draft. Keep the [window controls](#window-chrome) separate from the drag region. An empty workspace has one display heading (22–32px), optional inline pet and compact icon-and-label radio cards for writing, planning and goals. Center each icon-and-label pair horizontally and vertically within its card. Changing cards never submits or replaces the draft. In existing threads omit the mode cards.

## Source Of Truth

- This contract defines intended roles, interactions and exceptions. [tokens.css](src/styles/tokens.css) defines runtime values. Keep both aligned when changing a shared scale; feature CSS consumes semantic tokens instead of redefining them.
- Use shared controls and their variants before introducing a local treatment. Screenshots and mockups illustrate decisions; they do not override this contract. See [UI review scope](AGENTS.md#ui-验收分级) for verification requirements.

## Typography

### Families

| Role | Family |
| --- | --- |
| UI and conversation | `"Segoe UI Variable Text", "Segoe UI", Inter, "Microsoft YaHei UI", sans-serif` |
| Code and data | `"Cascadia Code", "SFMono-Regular", Consolas, monospace` |

Use weights `400`, `500`, and `600` only. Letter spacing is always `0`.

On Windows WebView2, text rasterization follows the platform default (ClearType/subpixel where available); the application must not force a thinner `antialiased` mode.

### Scale

| Token | Size / line height | Use |
| --- | --- | --- |
| `--text-meta` | `11px / 16px` | timestamps, token counts, secondary metadata only |
| `--text-label` | `12px / 16px` | compact labels, menu descriptions, toolbar text |
| `--text-ui` | `13px / 20px` | buttons, lists, form controls, panels |
| `--text-title` | `14px / 20px` | panel titles, current session title, emphasized list title |
| `--text-conversation` | `15px / 26px` | user and assistant messages |
| `--text-conversation-small` | `13px / 20px` | command output, reasoning summaries, file changes |

Rules:

- Never render meaningful text below `11px`.
- Do not create component-local font sizes when one of the six roles fits.
- Primary labels in menus, lists, dialogs, and preview headers use `--text-ui`; `--text-label` is for descriptions and toolbar text, never the only readable title of a row.
- Command output, file source views, and text attachment previews use the mono family at `--text-conversation-small` with a 20px line height.
- Transitional size aliases may remain while referenced, but each must resolve to the scale role it names (for example, conversation-small resolves to `--text-conversation-small`).
- Use tabular numbers for durations, timestamps, token counts, line numbers, and progress values.
- Truncate dense single-line labels; wrap conversation content naturally.
- Keep Chinese and Latin text on the same visual baseline; do not compensate with arbitrary vertical offsets.

## Color

### Light appearance (default)

Primary action fills use `--surface-action: #DDD5F2` and `--text-on-action: #34333A`. `--accent-action` is lavender foreground, not a filled-button background. Small accent markers use `--text-on-accent` (light: #FFFFFF; dark: #232323). The light palette follows the approved mockup’s paper samples: pearl canvas with white content surfaces. `--border-composer-focus` keeps the focused writing surface quiet while keyboard controls retain their visible focus rings. Editing surfaces use `--surface-input`, with a transparent resting border and a visible focus ring. The black drawing field uses `--surface-sketch: #000000` independently of the theme.

### Neutral surfaces

| Token | Value | Role |
| --- | --- | --- |
| `--surface-canvas` | `#F8F8FA` | application canvas |
| `--surface-sidebar` | `#F5F5F7` | navigation and inspector base |
| `--surface-panel` | `#FFFFFF` | menus, bounded tools |
| `--surface-reading` | `#FFFFFF` | conversation history and side chat (dark: `#181818`) |
| `--surface-message` | `#F2F2F5` | user messages (dark: `#262626`) |
| `--surface-code` | `#F5F5F7` | fenced code (dark: `#232323`) |
| `--surface-composer` | `#FFFFFF` | main and side chat inputs (dark: `#323232`) |
| `--surface-raised` | `#EBEBF0` | hover rows, elevated controls |
| `--surface-selected` | `#E9E6F4` | selected rows and pressed controls |
| `--border-subtle` | `#E6E6EB` | structural separators |
| `--border-default` | `#DADAE2` | controls and popovers |
| `--border-strong` | `#B5A2D2` | focused or emphasized boundaries |

### Text and semantics

| Token | Value | Role |
| --- | --- | --- |
| `--text-primary` | `#34333A` | primary content |
| `--text-conversation-primary` | `#28282E` | long-form assistant output with slightly higher reading contrast |
| `--text-secondary` | `#565060` | labels and supporting content |
| `--text-muted` | `#6B6478` | metadata and inactive content |
| `--text-disabled` | `#A39AAE` | disabled content |
| `--accent-action` | `#735997` | primary action and active mode |
| `--accent-info` | `#526FA6` | links, information, file references |
| `--accent-warning` | `#896317` | warnings and approval attention |
| `--accent-danger` | `#AC4359` | destructive actions and errors |
| `--accent-success` | `#32745B` | completed state |

Context usage uses `--text-secondary` below 80% and `--accent-warning` from 80%. Show a dash for an unknown window.

Rules:

- Accent colors communicate action or state; they are not decoration.
- In light mode the soft violet fill appears once per local action group. Lavender active text and selected surfaces do not become filled primary buttons.
- Text contrast must meet WCAG AA against its actual surface.
- Reserve pure white and black for defined roles such as the light panel and sketch canvas. Avoid decorative gradients, glows and large tinted backgrounds.
- Keep destructive entry points neutral at rest; use danger on hover or keyboard focus, and persist it on the final destructive confirmation. See [settings actions](#settings-actions).

### Appearance modes

- The application offers dark, light, and Windows-system appearance preferences.
- New installations default to light Studio Notebook. Existing explicit dark/light/system preferences remain unchanged. Dark uses neutral black/gray surfaces, gray selection and pale gray primary actions; system follows Windows live. Dark canvas/sidebar/panel are #181818 / #1C1C1C / #232323; primary/muted text are #F5F5F5 / #A6A6A6. Do not carry the light palette’s purple tint into dark surfaces, text or theme previews. Unless explicitly limited to light appearance, selection and action descriptions refer to their semantic tokens and resolve through the active palette. Palette details live in tokens.css.
- Light mode uses the same semantic surface, border, text, and accent roles; feature CSS must never branch on a theme name.
- System mode resolves through `prefers-color-scheme` and must remain live when Windows changes its appearance.
- Theme preview colors are tokens owned by `src/styles/tokens.css`; feature styles do not introduce literal colors.
- Show the same miniature layout in all appearance choices. The system example splits complete light and dark previews along one continuous seam through background, navigation, text and input. The example illustrates both modes regardless of the current OS preference.

## Spacing And Geometry

Use a 4px base rhythm:

| Token | Value |
| --- | --- |
| `--space-1` | `4px` |
| `--space-2` | `8px` |
| `--space-3` | `12px` |
| `--space-4` | `16px` |
| `--space-5` | `20px` |
| `--space-6` | `24px` |

Stable dimensions:

- icon-only button: `28px` square;
- compact control: `28px` high;
- regular control and list row: `32px` high;
- history row: `32px` high with a single-line title; project headings: `40px`;
- composer toolbar: `32px` high;
- sidebar target width: `248px`, inspector home opens at `288px`, files at `400px` and side chat at `480px`. Retain each view’s chosen width for this window. Keep at least `440px` for the conversation in split layout. The [file reader](#project-file-reader) can extend over it. Keep the divider on the visible edge.
- region header: `48px` high (`--header-height`) for the conversation, inspector home, project files, and side chat so their bottom borders align; secondary bars inside a region (such as the file preview path bar) use `32px`;
- main content column: the [title-bar width menu](#window-chrome) saves the choice on selection. It sets `--column-content-width` for new and existing conversations (including turns, notices, queue, goal and composer), Plugins and Desktop Pet. Standard is `760px` by default, Wide is `1120px`, and Fill uses the available pane. Center the content, not its scrollport: keep the vertical scrollbar at the pane's right edge. Always shrink to fit, reserving room for navigation and the docked pet. Side chat, file preview and dialogs size independently;

Radii:

- row and inline highlight: `4px`;
- button, input, compact control: `8px`;
- menu: `--radius-panel` (12px); dialog: `--radius-dialog` and composer: `--radius-composer` (both 18px);
- do not use pills unless the value is a short status or removable selection.

## Icons

- Standard actions use `lucide-react` at `--icon-size` (16px), with `1.75px` stroke and `currentColor`. Only documented inline exceptions use `--icon-size-inline`.
- Do not mix Unicode symbols, emoji, text approximations, and custom SVGs for standard actions.
- Icon-only buttons require an accessible name and a tooltip after approximately `300ms` hover.
- Use one icon for one concept across the app: add, close, send, archive, delete, copy, fork, plan, goal, settings, collapse, and expand must not have local variants.
- Chevron orientation communicates expansion state; do not use chevrons as decorative separators.
- Size the glyph, visible backing, pointer target and focus ring separately. Dense removal controls on draft attachments use a 12px X centered in a 24px inline target. Keep a small opaque backing on images, a quiet ghost treatment on plain surfaces and the full name available for clipped labels. Keep targets clear of the resize grip and reserve text space beside the action. Do not scale down the whole button.

### Product mark

- User-facing Windows product metadata, installers, uninstall entries and newly created shortcuts use “栖舟”. Legacy installation registry keys and the application identifier are compatibility identities, not display names.

- The xizhou mark in `assets/branding/xizhou-app-icon.svg` pairs a cyan-blue boat with its blue-violet reflection, rotated 180° apart. Keep the rounded tips, open ends and rising channel recognizable in a single-color silhouette. Preserve transparency without a tile, outline, glow or embedded raster.
- Keep the brand colors identical in both appearance modes, independent of UI semantic tokens. Check the silhouette against both title-bar surfaces at 18px and at 16px and 32px for Windows.
- The title bar and browser tab share the SVG master. Generate platform icons with `pnpm tauri icon assets/branding/xizhou-app-icon.svg` in a temporary output directory (`-o <directory>`) and refresh the top-level files in `src-tauri/icons`. Do not hand-edit individual PNG, ICO, or ICNS derivatives or maintain a second raster master.
- Before showing a Windows window, set its taskbar large icon from the executable's Tauri-generated ICO resource; the small window icon alone does not cover the running taskbar button. Keep both native icon roles aligned with the approved master.

## Controls

### Buttons

- `primary`: `--surface-action` with `--text-on-action`, soft violet in light and pale gray in dark; one per action group. The sidebar new-conversation action uses a quiet raised surface and primary text, with the selected surface on hover or keyboard focus; do not use the bright primary fill across the navigation row.
- `secondary`: borderless text action with a neutral hover surface, except for [settings actions](#settings-actions).
- `ghost`: transparent until hover; default for toolbar and row actions.
- `danger`: distinguish the entry point from the action that commits an irreversible change. Never rely on color alone to communicate the consequence.
- All variants share the same typography, icon geometry, focus ring, and disabled behavior.
- Text buttons use sentence-case action labels. Icon buttons use familiar symbols without redundant visible text.
- Binary switches use a compact 32px by 20px rounded track and a 16px circular thumb; `--surface-accent` denotes enabled (light lavender in light, neutral gray in dark), neutral selected surface denotes disabled. Keep this fill separate from readable accent text (`--accent-action`). An unavailable feature must not show an enabled-looking switch; provide its prerequisite action or explain its availability instead.
- In Skill lists and detail dialogs, place the enable switch at the far right of its action group; other buttons precede it. Preserve this horizontal order at narrow widths and in keyboard navigation.

### Settings Actions

- Keep previews and delete icons neutral until hover or keyboard focus. Only the final destructive text action (e.g. 永久清理 or 确认删除) uses a persistent danger label and outline. Place the consequence next to that decision.
- In settings and advanced settings, align the name and read-only state at the left and actions at the right. Keep descriptions and consequences below the name. Put group actions in the group heading and item actions in the affected row. Use one subtle outline per group, with internal dividers rather than nested cards.
- Use outlined 28px secondary actions in rows. Reserve the filled action for the preferred commit; align Cancel and Save on the right at 32px and keep independent checks on the left. Icon-only edit and delete remain compact ghost controls with accessible names. Distinguish a selected option with a check or inset outline, not just a different text color.
- Keep frequent actions anchored at the trailing edge; insert conditional actions before them in both visual and keyboard order. Reserve room for pending labels and asynchronous statistics. Wrap long values or feedback below the row, never between its actions. Verify positions before and after loading, on failure and on retry.

### Focus And Motion

- Keyboard focus uses a 2px `--accent-info` ring with 2px offset.
- Hover feedback: `120ms` (`--motion-fast`); popover entry: `160ms` (`--motion-popover`); no interaction exceeds `200ms`.
- Animate only opacity and transform for transient overlays. Panel width changes (sidebar/inspector open, close, and resize) apply immediately; do not transition grid columns or other layout properties.
- Interface animations default to on, independently of Windows motion and color preferences. Settings → Appearance controls motion for the whole workbench, including portals. When off, suppress CSS animations and transitions centrally; keep the task stroke and active dot static. This does not freeze optional desktop pet media.
- Hover must not move, resize, or reflow controls.
- Direct manipulation follows the pointer without easing. Feedback belongs to the initiating control; interrupted transitions settle on the latest state. Avoid staggered entrances or spring movement in frequently used controls. A static state must remain understandable when motion is reduced.

## Lists And Navigation

- Keep lists unframed. Separate rows with spacing or subtle dividers.
- Show Pinned, Projects and Recent in that order, omitting empty sections. Keep an added project visible even when its folder is empty. In Recent, show ordinary conversations and unpinned rows from collapsed projects. Expanding the folder moves its conversations back into it. Each session has one visible entry. Omit these shortcuts in the archive.
- Use 36px folder headings and single-line 32px rows. Set project names in 14px medium and titles in 14px regular. Inset root and pinned titles by 12px. Inset project titles by 36px to align with the folder label. Add 12px per branch level. Keep selected backgrounds full-width with a 12px radius and no left rail. Show full paths when folder names collide.
- Place Add project in the Projects heading, or on the toolbar in the archive and when no group is visible. Open a directory picker to add or restore a project.
- Show More and New chat on hover, keyboard focus or while the project menu is open. Keep both actions independent of folding and dragging. Group project preferences, conversation actions and sidebar removal separately. Single-letter shortcuts work only inside the open menu. Removal hides the group and its conversations while preserving tasks, files and history. See [project membership and ordering](docs/status/workspace-thread-status.md#侧栏收录与排序) for path matching, scope and persistence.
- Idle titles use the full available row width and truncate with an ellipsis; do not reserve a blank action column while buttons are hidden. Full date (including year), title and project path remain in the row tooltip. Show one fixed 8px status dot in the main conversation header and at the trailing edge of each relevant history row. Keep it stationary when row actions appear. Its native tooltip and accessible name identify the state, pending count and unread flag. Use the blue outline for additional unread activity. Copy feedback stays inline.
- Place pinned folders first and show a pin indicator. Within each pin state, follow the saved order and append newly discovered folders in history order. Reorder folders only within the same pin state. Use the target heading midpoint for drops even when expanded. Preserve member order and disclosure, suppress clicks after dragging and restore saved order on unpinning.
- Use a quiet heading with a small rotating chevron for Pinned and Projects. Begin with both sections open. Initially expand the current project, a sole project, empty projects and archived folders. The leading 16px folder switches between closed and open shapes. Click, Enter and Space toggle disclosure. Keep keyboard focus visible. Collapse does not change the active conversation, interrupt tasks or reorder history. Expansion survives ordinary list updates while the group remains mounted, but is not persisted across restarts or archive/data-home switches. Use immediate disclosure without height animation.
- Use pointer drag or Alt+Up/Down for folders and sortable rows. Dragging must never open a thread or change its project or pin state. Reorder pinned rows together, ordinary rows across dates, and project conversations inside their expanded folder. Project shortcuts in Recent are read-only for sorting. Use the same drag threshold, 2px information-blue insertion line, edge scrolling and Escape or blur cancellation. Preserve row geometry, file drops and the previous order on save failure. Keep sorting out of the context menu. Disable sorting in the archive and during list loading, switching or conflicting actions. A running task alone does not lock the order.
- The history action group occupies `60px` (two 28px `CompactIconButton`s) immediately before the status dot or at the right edge for rows without a dot. On row hover, keyboard focus, or an open context menu, title and inline status reserve this space without changing row height; buttons appear by opacity and have no group background or mask. Active rows show Pin and Archive; archived rows show Restore. Secondary actions (copy reference, rename, delete) live in the shared context menu, opened by right-click, the ContextMenu key, or Shift+F10 on the row.
- During a conversation switch, block conflicting actions while keeping the pointer, keyboard focus on the history row, and control colors stable. Preserve the disabled appearance of unavailable actions. If opening takes longer than 200 ms, show the progress label in the existing `60px` action slot without shifting the hovered title.
- Row action hover uses the neutral `CompactIconButton` treatment; running status retains its semantic accent.
- History toolbar and row actions use 14px inline icons inside 28px hit targets, with standard strokes and focus rings. The toolbar has one view switch (History or Archive for the current view, accessible name for the destination) and a search action. Keep project-heading icons at 16px.
- Selected file-tree rows use `--surface-selected` plus a 2px action-accent indicator on the left. History rows use only their rounded selected surface.
- The project file tree keeps the file shown in the preview marked as the current item, including when it was opened from a conversation link; path separator and casing differences must not remove the highlight, and opening a nested file scrolls its row into view.
- Hover actions stay at the right edge and never change row height or cover text; the title start position stays fixed while its ellipsis boundary adjusts.
- Primary label is `--text-ui`; metadata is `--text-meta`; both align to the same 16px icon grid.
- Long labels fade or truncate before actions. Do not place actions on a second row.
- The history viewport keeps scrolling available without rendering a native scrollbar gutter; the action slot keeps its own inner padding.
- Session rows do not use a decorative fade or mask. Their hover/selected surface is continuous, and only the action buttons receive a local background when revealed.
- Empty lists provide one clear next action; loading uses structural placeholders without layout shifts.

### Project file reader

- Size the file panel from 240px up to the right edge of the visible sidebar. When the sidebar is hidden, allow the panel to fill the workspace below the title bar. Apply the same limits to dragging, arrow keys and the expand button.
- In expanded view, keep the sidebar usable and a single divider for pulling the file panel back. Preserve the last split width for restore. Focus the divider while dragging. Keep the main pane out of keyboard navigation while the editor has no visible writing space.
- Use the region header for a scrollable file tab strip and panel controls. In full view, keep a route back to the current conversation. Keep path and file actions on the secondary bar. Move less frequent actions into the menu before labels or controls wrap.
- Show the tree alone until a file opens. Below 600px of panel width, switch between tree and reader. At 600px and above, place the collapsible tree on the right. Dragging its divider left widens the tree. Support arrow keys and keep at least 364px for content.
- Render Markdown as prose by default. Source views keep their logical line numbers when wrapping. Constrain wide tables and fenced code to their own scroll area.

### Primary sidebar actions

- The product title belongs to the frameless window title bar and is not repeated inside the sidebar.
- Place the sidebar toggle immediately after the product name, outside the drag target. Keep it in place when the sidebar closes. The conversation header starts with the current page or thread.
- Sidebar primary actions use borderless icon-and-label rows aligned to the same left inset as the folder icons and settings.
- Keep settings and app updates separate. Show a download icon only when an update exists. Reuse its hit area for progress, errors and the ready state. Installation always requires confirmation.
- Place Plugins directly below New conversation. Start with Desktop pet pinned. Keep Plugin packages, MCP, Skills and Modules in separate tabs, each with its own search. Use Built-in and Personal views for each catalog with both sources. Show the effective scope of package overrides. Keep MCP management in the MCP tab. Offer packages and skills in `@`. Use `/mcp` for a read-only list of eligible services and their sources. Reserve connection queries for expansion or explicit refresh in the management tab.
- In Modules, open a page with its row and toggle a single trailing pin independently. Make the pressed state visible by shape and accessible by keyboard. Unpinning leaves the page available in Modules and preserves running work. Keep module-specific controls inside the page. Show file actions only for supported data formats and explain data removal at confirmation.
- Keep GIF import, previews, display mode and playback rules on the pet page. Show rename and delete only for the selected custom clip. Keep per-event bindings in an expandable section under automatic playback.

## Panels, Menus, And Dialogs

- Sidebar and inspector are full-height structural regions, not floating cards.
- Region headers show the title in `--text-title`/`--text-ui` without decorative English eyebrow labels; identifiers such as the Session ID belong in a tooltip or copy action, not in the header text. Panel toggles, back, maximize, and close in headers use the ghost `CompactIconButton`.
- Use one border between regions; avoid nested panel borders.
- Popovers use `--surface-panel`, `--border-default`, 12px radius, 4px inner padding, and a single restrained shadow.
- Menu rows have a `32px` minimum for a single label and a `40px` minimum when a description is present; two-line rows normally occupy `44px` to preserve 20px/16px line heights and 4px vertical padding, with icon, label, optional description, and shortcut in stable columns. Rows use the 4px row radius, `--text-ui` labels, `--text-label` descriptions, `--text-meta` mono shortcuts, and 16px icons in `--text-muted`. Hover, keyboard focus, and the current choice use `--surface-selected` with `--text-primary`; menus use lavender selected surfaces without yellow fills. Group separators are spacing or one subtle divider, not a border under every row.
- This geometry applies to the permission, send-mode, and model menus, the history menu, and the shared context menu. Selectors with different semantics (radio choice, checkbox, listbox) keep their own roles; they share geometry, not behavior.
- Elements with `role="menu"` move focus to the current choice or first enabled item on open, support Up/Down (wrapping), Home, End, and Escape, close on Tab or outside click, and return focus to the trigger after Escape or selection.
- Full-screen modal scrims use `--scrim` and `--scrim-blur`; feature CSS does not introduce its own backdrop color or blur.
- Dialogs use a clear title, short explanation only when necessary, and right-aligned actions.
- Settings use a 1040px by 760px preferred surface constrained to the viewport, with a fixed navigation column and one scrolling content region. The header offers only close, with no maximize, minimize, or restore mode. Channel editing replaces the list in the content region instead of appending a nested form below it.
- Clicking outside closes non-modal popovers; destructive confirmation remains modal.
- Context menus are contextual: suppress browser page menus on blank space, buttons, and unselected content; offer exactly Select all, Copy, and Paste in enabled text inputs, textareas, and contenteditable regions. Disable Copy without a selection or in password fields, and Paste in readonly fields; preserve keyboard shortcuts and native undo for text insertion. Selected body text offers a copy-only menu. Project-file and thread-history custom menus take precedence. This policy covers application DOM and portals, not embedded document viewers in separate frames.
- Local file links, resource thumbnails, and file-change entries offer Copy absolute path. Resolve relative paths against the current conversation project and exclude line references; external URLs and images without a local file path do not offer this action.

## Window Chrome

- Launch maximized within the Windows work area, keeping the taskbar and title-bar controls available. Restore centers the window at 85% of the current monitor's work-area width and height. Apply a 900x640 logical-pixel minimum after DPI conversion, capped by the available work area on small screens. Window placement is not persisted between launches.
- When a normal window changes monitor, DPI, or work area, refresh its minimum size and constrain only geometry that no longer fits. Preserve manual size and position where possible; do not reset to 85% or recenter on ordinary moves. Maximized/minimized windows defer these adjustments until restored.
- Windows uses a 40px product-owned frameless title bar instead of native decorations.
- The whole non-interactive title-bar area remains draggable; double-click toggles maximize and restore.
- Keep the right panel toggle fixed immediately before the preview width menu, outside the drag target. Place the menu immediately before Minimize. Pair the bounded-column icon with “预览宽度” to distinguish content width from window resizing. Keep its trigger and menu outside the drag target and the caption button group.
- Minimize, maximize/restore, and close stay in a fixed right-side control group. Maximize/restore uses the Rust window-layout command so monitor geometry stays in the system layer; minimize and close call Tauri window APIs directly.
- On Windows, Minimize keeps the taskbar entry. Main Close and system close requests hide to the tray without dismissing auxiliary windows; fall back to taskbar minimization if the tray is unavailable. Describe backgrounding and Shift-click to quit in the label and tooltip. Left-click or launching again restores the same window; the native tray menu offers Show and Quit.
- Window buttons are borderless and rectangular. Only the close button uses danger color, and only on hover.
- The custom title bar does not promise the Windows 11 native Snap Layout hover menu; resizing and explicit maximize/restore remain available.

## Conversation Timeline

- Separate turns with whitespace rather than a full-width rule. Main and side chat use the same reading surface, right-aligned user bubbles and left-aligned replies.

- Reply attachments share one section: image thumbnails followed by compact document rows (Markdown, PDF and spreadsheets). Process resources are collapsed by default and expand to compact file rows, including images, without a second heading or thumbnail gallery. Deduplicate by normalized path, not by inferred visual similarity; preserve inline links and file-open actions.

- Main and side conversations share the same link treatment in prompts, replies and progress text. Use `--accent-info`, strengthening its contrast on message bubbles. Underline on hover and show a keyboard focus ring. Preserve fenced code and command text. Local file references include a 16px Lucide file icon. Inline image references render as text links instead of browser image elements; local image previews remain in the reply resource gallery. Long labels wrap within the conversation column.

- Markdown tables span the available text column. Align the first column with the prose. Use a transparent semibold header, 14px table text, horizontal rules only and a subtle row hover. Reserve the header’s right edge for a fixed 24px keyboard-accessible copy target with a 13px Lucide icon. Wide tables scroll internally without moving the button. Copy all rows including the header as tab-separated text; show success or failure in place and announce the result.

- User messages are compact right-aligned bubbles sized to content, with a sensible maximum width.
- Message footers place local date and time to the minute, optional elapsed time and actions on one row 8px below the content. Align right for user bubbles and left for replies. Use `--text-label` with tabular UI digits; reveal seconds on hover.
- With a fine hover pointer, reveal timestamps and actions only for the hovered message or a footer with visible keyboard focus. Keep the path from the content to the actions inside the same hover area and reserve the footer height. Keep live statuses visible. On devices without hover, show the footer controls directly.
- Footer copy/edit/fork use 12px Lucide icons (1px rendered stroke) on 24px targets (`--control-height-inline`). Keep the shared hover and keyboard focus states. Copy feedback replaces the icon in place.
- User bubbles use the borderless `--surface-message`, 8px vertical and 16px horizontal padding, and the 18px composer radius. User text preserves line breaks and wraps long unbroken strings.
- Assistant responses are unframed. Align summaries, answers, tables and resources to the same left edge. Separate paragraphs by 16px, list items by 2px.
- Use localized elapsed time in collapsed summaries; do not repeat it in the footer. Keep compact `s` or `m s` in other controls. Keep transient reconnect notices in the active process status, not the composer error slot.
- For a tool request that waits for answers, keep a compact dialog on one question at a time. Give the question priority over its category, and keep the page counter between previous and next controls. Keep navigation and submission in place when choices vary in length. Only the question body scrolls. Preserve input while paging or collapsing and distinguish postponing from cancelling. Numeric shortcuts and page arrows must leave text editing and IME composition alone.
- Async model questions render below the related answer as one compact unframed prompt with no accent rail. Use a 16px question icon, 12px secondary heading, 13px/20px question and option text, borderless option rows with a circle/check selection indicator, and one 28px right-aligned send action. Selected options use `--surface-selected` (lavender in light, neutral gray in dark); the send action alone uses `--surface-action`. Long questions and options wrap; free-text fields have an accessible question label. Selecting an option does not submit immediately; every question also allows free-text input. All answers are sent together; controls freeze while pending, remain read-only after success, and unlock with the draft preserved after failure. Confirmed native replies restore answered state by question identity.
- Reasoning, commands, MCP calls, and file work collapse into one process group after completion.
- Process summaries are low-contrast, unframed rows. Their verbs come only from structured Core events: tool calls are described as calls rather than loads, and command text may be shown inline when exactly one command is represented.
- Command output and diffs use the mono family and conversation-small size.
- Timestamps and duration sit at least 6px away from message content.
- File changes appear once at the end of the turn, grouped by file with semantic status color.
- Streaming indicators must not resize the message column or steal focus.
- Fenced Markdown code fills the reply column with one continuous container, no outer stroke and dedicated 12px `--radius-code-block`. The body and header share `--surface-code`; the header has a 16px code icon, 12px language label, and 28px wrap/copy controls. Header and body share 16px horizontal padding without a divider; the header is 32px high with 28px controls. Code uses regular-weight 13px/20px monospace; long lines scroll internally by default, with a per-block wrap toggle that never changes copied text. Inline code remains inline.

## Composer

- On a new conversation, group the welcome heading, compact task modes, project selector and composer on one center axis. Only the selected mode has a persistent fill. Keep the project picker aligned to the writing surface. Show the context meter only after a thread exists. Bound upward menus to the space above the toolbar.
- The composer uses `--radius-composer` and `--surface-composer`. Its edges align with the main conversation text column. The main timeline measures column width outside the scrollbar gutter.
- Notices and queue panels stack above the composer with an `8px` gap. Inset the goal strip by 12px and tuck its lower edge behind the composer, keeping both top corners of the writing surface visible.
- Align `@`, slash commands and their inline panels to both composer edges, 6px above the input, with the composer corner radius. Limit height to the available room. Keep focus in the editor for `@` and `/`. Place the description next to the name and truncate the description first. Use 40px single-line rows for commands, skills and MCP, with 16px icons, a 14px label, secondary text and a trailing state or disclosure arrow. Share one active command between pointer and keyboard. Focus the search field on skill selection and mark selected rows with a check. Anchor the narrower `+` menu to its trigger, separate attachments from commands with one divider and align shortcuts on the right.
- With an empty `@` query, put the attachment action first and label only populated groups. Hide the labels and the attachment action when searching. Show the keyboard shortcut at the trailing edge. Keep 36px rows, 7px inset and 15px labels in the full-width list, 34px rows, 6px inset and 14px labels in the compact menu. Use 17px icons. Let each menu scroll without moving the conversation.
- For grouped plugins, clicking the row, Enter or Tab selects the group. Reserve a separate 36px trailing button and Right Arrow for member selection. Left Arrow returns to the group.
- In the main draft, place plugin and skill references on the text baseline. Use blue labels with a solid package glyph for a whole plugin or group and an outlined glyph for a skill. Allow typing on either side and remove the reference in one action.
- The text area has no inner card border; toolbar and input share one surface.
- In the main conversation, the timeline spans the full area below the header and the composer overlays its bottom center. Resizing the composer must not move the message-navigation rail or shorten the scrollbar track. Reserve the measured composer height after the last turn; keep the latest reply above it when already at the bottom, and preserve the scroll position while browsing history. This does not change the side-chat layout.
- Main-conversation content and composer share edge clearance of at least one compact control plus `--space-3` (40px), preserving access to both navigation rails. The composer wrapper has transparent, pointer-transparent gutters; its actual contents remain interactive. Verify with sidebar/inspector widths deducted, including a 320px input, rather than treating the full window as the conversation width.
- Composer height is adjusted from a compact handle at the upper right, with space reserved so it never covers text. Dragging upward expands the input upward while the bottom toolbar stays anchored; dragging downward shrinks it. Preserve the 64–320px input range, support Up/Down keys, and let Escape cancel an active drag. Disable the native bottom-right textarea resizer.
- Keep the goal state and actions visible. Truncate long objectives within the available width and hide elapsed time first on narrow strips. The summary and pencil open a non-modal inspector. Pause and resume act directly on the goal. Clearing requires an inline confirmation. Preserve the conversation and its draft while editing. Keep undo and save beside the update time and reveal budget controls on demand.
- Nearby runtime, error, success, and queue notices use `--text-label` for actionable text; reserve `--text-meta` for counts, elapsed time, and secondary state. Notices keep their main message readable and truncate only when space is constrained.
- Repeated icon-only actions around the composer use the 28px compact button with a 16px Lucide icon by default. Draft removal uses the [inline exception](#icons). Both keep a focus ring and descriptive hover title. Status text itself does not trigger destructive or dismiss actions.
- Permission triggers are borderless 28px ghost controls with regular 12px labels. Full access retains an amber shield only.
- Group add, permission, mode, context usage and special status on the left. Keep the model and task controls on the right. Conversation menus list each compatible model ID once from the active channel. Keep channel names and the channel radio group in channel management. Never decorate model IDs with routing identifiers. Keep discovery and search in channel management and protocol-specific controls in advanced settings.
- In the main composer, replace Send in place with Stop during a task. An information-blue stroke travels around its stationary square during execution and stays still under reduced motion. Keep waiting and submission states textual.
- With a draft during a task, show the queue clock 8px left of Stop. Clicking the clock queues the draft. Hover over the clock or focus it and press Up/Down to choose Queue or Steer above the writing surface. Escape restores focus without sending.
- Goal and Plan share one mutually exclusive mode slot.
- Send and stop use stable 32px squares with the shared 12px panel radius and centered 16px icons. Send uses an upward arrow and the soft violet action fill when available; disabled send uses a quiet raised surface. Stop uses a filled square on a neutral surface, with danger color on hover or keyboard focus; no persistent red outline or tinted block.
- Queued messages appear in one borderless sibling list immediately above the input, sharing the composer's left and right edges. Use continuous 40px rows, 13px single-line previews, optional 32px image thumbnails, and stable right-aligned actions. The labeled Steer action precedes 28px delete and more buttons; edit lives in the shared menu. Running queues omit repeated waiting labels and headings; idle queues retain the resume action. Long queues scroll within a four-row viewport, and menus render outside that scroll region.

## Sketch Workspace

- Image sketching uses a quiet, immersive canvas with the editor title and file name in a compact header; the canvas remains the dominant surface.
- The drawing toolbar is a small floating capsule centered near the top of the canvas. It uses shared 28px icon buttons, one visible action label for adding an image, and a restrained local selected state for the active tool.
- Brush size is controlled by a vertical slider on the left edge of the canvas. Color choices sit in a compact bottom palette with circular swatches and one custom-color control. These controls stay over the canvas so they do not create a second panel or reduce the working area with a full-width toolbar.
- Close remains in the upper-left header action slot; cancel and the single primary save action remain right-aligned in the footer. The save action is the only filled action in that local group.
- The canvas uses the dedicated `--surface-sketch` as a uniform black working field; popover background, focus ring, and shadow continue to use semantic tokens. Feature CSS must not introduce a new global color, radius, or control scale for drawing tools.
- Tooltips and accessible names are required for icon-only tools, swatches, the size slider, and custom color input. Focus must remain visible without horizontal overflow at all supported sizes. Reduced motion keeps the controls static.

## Responsive Behavior

- Side chats use a single row of compact tabs. Use the first question as the title and distinguish empty tabs by number. Share the main input’s mention, command and attachment menus within the side composer width. Keep its plan mode, references and attachments in the selected tab. Close suggestions when switching tabs. Keep the selected tab in view as the strip scrolls. Keep the add button beside the strip even when the chat is empty or running. Closing affects only that tab.
- Offer context refresh separately. Confirm before replacing a populated chat. Keep maximize and hide at the far right. The two-corner control expands or restores the panel. The divided rectangle hides it and keeps all its tabs.
- The inspector starts closed. At `>= 1180px`, opening it adds an inline column alongside the conversation and any visible sidebar.
- From `900px` to `1179px`, the inspector opens as an overlay.
- Below `900px`, sidebar and inspector are independent overlays; the conversation and composer remain primary.
- Resizers remain keyboard reachable and do not overlap row text.
- Keep both panel toggles reachable in the window title bar. Highlight the divider on hover, focus or drag.
- Full-screen modal backdrops sit above resizers and window chrome, so background panel controls cannot show through or receive pointer input.
- No text or control may shrink below the defined minimum sizes to preserve a three-column layout.

## Acceptance Checklist

Apply the [review level](AGENTS.md#ui-验收分级) to the affected components and flows.

- No meaningful text below `11px`.
- No component-local hardcoded color when a semantic token exists.
- Transitional aliases may cover only non-color migration roles; theme-sensitive colors consume canonical semantic Tokens directly.
- No standard action represented by Unicode or emoji.
- No nested cards or double borders.
- Button, icon, and row geometry is stable across hover, loading, and selection.
- Inspect visual bounds and hit-test near the edges beside any overlapping previews, drag regions or resize handles. Check the longest label at the narrowest usable pane width; verify that focus is not clipped and that the adjacent action still works.
- Light/dark contrast is not inferred from screenshots; verify computed colors.
- Verify keyboard access, visible focus and focus return, accessible names, Escape and outside-click behavior where applicable. Check reduced motion, long text, truncation and Chinese/Latin alignment.
- Check relevant empty, loading, disabled, success and error states. Confirm that status changes preserve the user's input, scroll position and access to controls unless the action requires a change.

## Shared Surfaces

- The Skills management tab uses unframed two-line rows; remove icon tiles and keep 16px icons, 28px hit targets and right-aligned switches. Search is a quiet inset field. Skill details render readable Markdown on an unframed content area.
- Settings use a quiet navigation rail grouped by task, one page title, and a centered reading column. Omit subtitles and option descriptions that repeat visible labels. Put restart, permission, and data-scope consequences beside the action they affect. The editor, appearance previews, connection fields, runtime list and diagnostics console each have a layout suited to their content. Group related controls on one surface, never outline every row. Keep the global Save action on draft pages only. Advanced model settings separate connection and response controls; both settings dialogs contain keyboard focus and restore it on dismissal.
- Add, permission, model and context menus share a 12px surface radius, subtle boundary and popover shadow; entries have no individual border.
- Forms use `--surface-input` and `--border-input`; selected controls use lavender and keyboard focus remains visible. Avoid nested cards in approvals, questions and diagnostics.
- The page title token is 18px; ordinary section titles remain 14px. No illustrative decoration in approvals, settings or error states.
- Light surfaces use soft shadows only for the composer and floating surfaces. Drawing tools inherit the palette while the canvas stays black in both themes.
