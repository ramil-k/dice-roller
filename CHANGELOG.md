# Changelog

## Unreleased

- Battle map: **bigger terrain brushes and a rectangle fill.** The brush
  now comes in 1, 2, 3, 5 and 8 cells. A new tool on the terrain shelf,
  **Fill rectangle** (`label-terrainrect`), fills every cell of a dragged
  frame on release; with wall or door it outlines the frame in walls. The
  right button erases the frame, Escape cancels it, one frame is one undo
  step (at most 64 cells per side). **Erase rectangle**
  (`label-terrainrecterase`) clears a dragged frame - fills, overlays and
  walls inside - with the primary button, so it works on touch screens too.

- Sync rooms: **resuming no longer rolls the room back.** The resume merge
  diffed the local encounter against the room's *current* state, so a
  device that had been away (a player's phone, a second laptop) pushed its
  old encounter back as fresh edits: every field changed since reverted and
  removed tokens came back, each time such a device opened the battle
  screen. The local encounter is now diffed against the **sync base** - the
  room as this browser last synced it, stored in `localStorage` as
  `<storage-key>-sync-base` (written after the encounter, cleared on
  leaving the room). No base for the room - the room is adopted, an empty
  room is still seeded from the local encounter.
  Bridge version 4: the server's `MIN_CLIENT_VERSION` goes to 4 with it, so
  tabs still running the old merge are closed and asked to reload.

- Sync rooms: **seamless reconnects**. One WebSocket per browser - the sync
  hub (room replica, socket, IndexedDB copy, presence keep-alive) runs in a
  `SharedWorker` reached through a same-origin shim (`<battle-toolbar
  sync-worker>`, default `/battle-mat-sync-worker.js`, new build artifact
  `dist/battle-mat-sync-worker.js`); tabs talk to it over MessagePorts, and
  fall back to an in-tab hub where `SharedWorker` is missing. A dropped
  network, a sleeping laptop, a server restart or a deploy heal on their
  own (reconnect at once on `online` / tab visible). Offline edits are kept
  in the replica, survive a reload and merge when the server is back; the
  panel shows `Reconnecting to <code>` plus `{n} edits pending`
  (`label-syncoffline`, `label-syncpending`), the dock button turns amber.
  **The room no longer replaces the local document on resume** - only an
  explicit Join does; resuming diffs the edits made since the last sync into
  the room (a peer's deletion stands; an emptied local encounter does not
  wipe a room). A player's adjective and fallback color now come from a
  per-browser seed in `battle-mat-profile` and stay the same across
  reconnects; tabs of one browser count as one player (`pid`). Bridge
  version 3 (the server's `MIN_CLIENT_VERSION` stays 2).

- Battle map: terrain painting. A new **terrain shelf** (hill button in the
  tools column, `label-terrain`) paints the ground by grid cells with a 1-3
  cell brush: stone floor, grass, trees, water, dirt, sand, road, rock,
  swamp, ice and snow, lava, pit, plus a difficult-terrain hatching overlay
  that stacks on any fill. Walls and doors are drawn along grid lines; a door
  on a wall replaces that segment. A terrain eraser (and the right mouse
  button while painting) clears cells and walls under the brush. Terrain is
  one JSON Canvas `text` node per material (`x-battleMat.kind: "terrain"`,
  `cells` or `edges`, grid-keyed so it follows grid changes), renders above
  attached images and below drawings and tokens, is never selected or
  dragged, and syncs through rooms like any node. Material colors are
  `--bm-mat-<id>` custom properties.

- Battle map: the drawing tools moved from the tools column to a **drawing
  shelf** (brush button, `label-draw`) above the token pool, next to the
  color swatches and a new line-width choice (thin / medium / thick = 2 / 3
  / 6 px, `label-strokewidth`). Both shelves are area toggles remembered in
  `battle-mat-ui` (`draw`, `terrain`, off by default); opening a shelf
  re-selects its last tool, closing the shelf of the active tool falls back
  to Select. New `label-*` keys: `draw`, `terrain`, `terrainbrush`, `terrainerase`, `brush`,
  `strokewidth`, `sizethin`, `sizemedium`, `sizethick` and one `mat<Name>`
  per material.

- The dice overlay (roll result and builder) is now a modal `<dialog>`
  opened with `showModal()` instead of a body-level `popover="manual"`. A
  `<roll-dice>` chip inside a page's own modal dialog (e.g. a potion builder)
  used to open an overlay that painted on top but was inert — Reroll, Done,
  ✕ and the backdrop ignored clicks, only Escape closed it. As a modal
  dialog it stacks above that window and becomes the active one. Escape is
  handled on the dialog (no longer a document-level capture listener).

- The page no longer scrolls under the battle screen while the map is shown,
  nor under the dice builder / roll result overlay (`src/scroll-lock.js`:
  `overflow: hidden` + `scrollbar-gutter: stable` on `<html>`, so the scroll
  position is kept and the page does not shift sideways). The tracker-only
  HUD leaves the page scrollable.

- Battle screen: the map and the initiative tracker point at each other.
  Clicking a token marks its tracker row (outline and a short flash) and,
  when the tracker is on screen, scrolls the list to centre it. Hovering a
  tracker row pulses its token on the map; clicking the row pulses it for a
  couple of seconds. The token whose turn it is glows yellow, and on every
  turn change the tracker scrolls the active row to the middle of the list
  (only the list scrolls, never the page). `buildTracker` gained an optional
  `onCombatantHover` callback and returns `pick(nodeId, { scroll })`.

- Battle map: a "show everything" button in the tools column (frame icon,
  `label-fit`) pans and zooms so every token, image and stroke is on screen,
  centred with a margin. Zoom tops out at 1 so a lone token is not blown up;
  an empty map keeps its view. The view stays per device, as before.

- Sync rooms: the bridge announces its version to the server (awareness
  `v`, `SYNC_CLIENT_VERSION`). A tab that stayed open across a deploy keeps
  running its old bundle, and an old bridge could undo everyone's deletions
  (see the fix below); the server now refuses sync from clients below its
  minimum version and closes them with code 4001. On that code the client
  stops reconnecting, the sync button turns red and the sync screen says
  the page is outdated (`label-syncoutdated`) - reload to rejoin.

- Fixed: the `<add-to-battle>` instance badge did not go down when a
  combatant was removed by a sync-room peer or another tab - it re-read
  `localStorage` on the change event, before the store's debounced write
  landed (or after a quota-failed one). The `battle-mat-change` event now
  carries the live document and the badge counts from that.

- Lazy by default: a sync room no longer connects on every page load. The
  sync chunk (yjs, ~200 KB) loads only when a feature needs the room - the
  battle screen opening, an `<add-to-battle>` click (which now awaits the
  room's first sync before writing, so the new combatant lands in the room
  instead of being overwritten by it), or an invite link. `<battle-toolbar>`
  gained `BattleToolbar.adjectives` - the same setter as
  `AddToBattle.adjectives`, available without loading add-to-battle - so a
  page can localize instance adjectives from the one script it loads
  eagerly. The initiative tracker fetches `roll-dice.js` itself when the
  page did not, so the roll chips appear on any page.

- The sync button now opens a full-surface **sync screen** over the battle
  screen instead of a small popover. It shows the current room (invite
  link, copy, disconnect) with the list of players in it (from awareness,
  live), the name/color profile, the join field and create button, and
  **every room on the server** with its live connection count, the names of
  the players in it and the time it was last used - refreshed on open, by
  the Refresh button and every 20 s while the screen is up. Clicking a room
  code joins it (after the usual confirm). The room list makes the codes
  visible to anyone who opens the site: that is a deliberate trade-off for
  a private table server. Escape (or the close button) leaves the screen.
  New localizable strings: `label-syncclose`, `label-syncroomsection`,
  `label-syncplayers`, `label-syncnobody`, `label-syncyou`,
  `label-syncprofilesection`, `label-syncjoinsection`, `label-syncrooms`,
  `label-syncrefresh`, `label-syncupdated`, `label-syncconnections`,
  `label-synccurrent`, `label-syncnorooms`, `label-syncroomsfailed`.

- Fixed: in a sync room, a combatant (or any node) removed by one peer came
  back a moment later. The bridge treated "node in my doc but not in the
  Y.Doc" as a local addition, so every *other* connected client - a second
  tab on the same device included - re-created the node it had just been
  told to drop, and the resurrection propagated back to the deleter. A node
  that is in the last synced snapshot but gone from the Y.Doc is now
  recognized as a remote deletion and left to the next materialize.

- Attached map images no longer travel inside the room document as data
  URIs. Once a session is connected, every inline image (the seed of a new
  room, an older room's content, a picture attached while in the room) is
  uploaded to the room's image store on the sync server
  (`POST /rooms/<code>/images`) and the node's `url` becomes a short,
  immutable link - the multi-megabyte value leaves the CRDT and Yjs
  garbage-collects it, so peers no longer download every picture on every
  connect and `localStorage` stops filling up with them. Outside a room
  nothing changes: images stay inline and the mat works offline. A failed
  upload keeps the image inline.

- `<add-to-battle>` resolves a site-relative `image` to an absolute URL
  before the combatant enters the encounter, so peers of a sync room on a
  different origin (a fork of the site) see the avatar.

- The battle screen survives page navigation within a tab: `<battle-toolbar>`
  reopens it on the next page in the same shape (tracker HUD or map, per the
  `battle-mat-ui` area toggles) without stealing focus. The open flag is the
  per-tab `sessionStorage` key `battle-mat-screen` - other tabs are not
  affected - and Escape clears it.

- Fixed: a `localStorage` write from another tab (or another page of the
  site) replaced the whole encounter including the writer's pan/zoom, so
  the viewport jumped; in a sync room the adopted (possibly older) copy then
  looked like a local edit and was pushed to the room, dropping edits such
  as an image lock. Cross-tab updates now keep the tab's own viewport, and a
  store driven by a sync room ignores storage events altogether.
- Verbose diagnostics: every path that replaces the document, moves the
  viewport or flips an image lock logs to the console (`[bm ...]` lines,
  incl. the exact field ops each sync push sends). On by default; set
  `localStorage['battle-mat-debug'] = 'off'` to silence.

- Battle map images can be selected, resized and locked. Clicking an
  attached image (select tool) draws a selection frame with eight resize
  handles and opens a card next to it — the image's size in px and grid
  cells, a lock toggle and a remove button. Corner handles keep the aspect
  ratio (hold Shift to free them), edge handles pull one side; images never
  snap to the grid. A locked image (`x-battleMat.locked: true`, carried by
  exports and merged per field in sync rooms like the size) cannot be
  moved, resized or erased — dragging it pans the map, a tap still selects
  it (dashed frame, no handles) so it can be unlocked. Delete/Backspace
  removes the selected unlocked image, Escape deselects. The card now
  survives whole-document updates (sync-room edits, other tabs) as long as
  its node still exists. Localizable via `label-image`, `label-lock`,
  `label-unlock`, `label-imageremove` on `<battle-toolbar>`.

- Sync rooms: the battle screen toolbar gained a sync button (Chikin's
  circumnavigation glyph) that opens a room panel — create a room from the
  current encounter or join one by code. While connected the encounter is a
  Yjs CRDT hosted by [dice-roller-sync](https://github.com/ramil-k/dice-roller-sync):
  everyone's edits merge live per field of a single node (pan/zoom stays
  local), the room replaces the local encounter on join (after a confirm)
  and an empty room is seeded from it on create. The session persists in
  `battle-mat-sync` and reconnects on page load, screen open or not; the
  engine is a separate lazy chunk (~45 KB gzip). The room name in the panel
  is an invite link (`#bm-room=<code>`, also copied by **Copy invite link**):
  opening it on any page with `<battle-toolbar>` joins the room, silently
  when there is no local encounter. Localizable via `label-sync*` on
  `<battle-toolbar>`.

- Presence in sync rooms: peers see each other's named, colored cursor on the
  map and a colored ring on the tracker input a peer is editing (name as the
  tooltip). The sync panel has a name field and a color palette
  (`battle-mat-profile`); the name falls back to the page's tg-login profile
  and is always prefixed with an instance adjective from the shared
  adjective list, so two players with the same name still differ (a nameless
  player is just the adjective). Presence rides on Yjs awareness and is never
  stored.

- The initiative tracker is a grid table now: rows are subgrids (columns
  line up across rows), the header is a wrapping flex row with a spacer, and
  below 600px each row wraps into two lines (marker + name, then HP / AC /
  initiative / remove).

- `<add-to-battle>` — new `link` attribute: the URL of the creature's page is
  stored on the token (`x-battleMat.link`) and initiative-tracker rows show it
  as a small external-link anchor next to the name (opens in a new tab; rows
  without a link render no anchor). The token card shows the same anchor in
  its header. Localizable via `label-link` on `<battle-toolbar>` /
  `<initiative-tracker>`.

- `<battle-toolbar>` — a new always-visible vertical dock pinned to the
  bottom-right corner with initiative, battle map and dice buttons (the
  recommended page-level entry point; localizable via `label-*`). The
  initiative button opens the tracker HUD without the map (`openBattleMat()`
  gained a `hide` option alongside `show`).
- The battle-mat overlay became the **battle screen**: a full-viewport CSS
  grid with the map, the token pool and the embedded initiative tracker
  stacked on the left (pool and tracker rows content-sized, the tracker
  capped at a third of the screen and zero when hidden) and a
  toolbar column on the right — the map tools group at its top and, aligned
  to the bottom like the page dock, dock-style controls: area toggles
  (persisted per device in the new `battle-mat-ui` localStorage key) and a
  d20 button that opens the dice roller on top; Escape closes the screen.
  The grid always fills the viewport; with the map toggled off the page
  shows through its cell and stays clickable (HUD mode).
  `openBattleMat()` gained `labels` and `show` options; the pool moved from
  a floating card to a full-width row.
- Token card: clicking a token on the map (select tool) or an
  initiative-tracker row opens a small card next to it with the combatant's
  name, HP, AC and initiative, plus a size row (1×1 … 4×4 cells) and a ring-color picker (six JSON Canvas
  presets + kind default; stored as the node's `color`, synced to the
  tracker and carried by exports). Node clicks tolerate up to 5px of pointer
  jitter — a shaky click no longer turns into a micro-drag. Tokens spanning
  an even number of cells snap by their center to grid intersections, so a
  2×2 token covers exactly four cells instead of straddling nine.
- Token name plates: hovering a token shows its name (replacing the native
  <title> tooltips); hold Shift to show every name on the map, or pin them
  with the new tag button in the tools bar (the touch path). Plates are
  uniform in size, left-aligned under the token, and render in their own
  layer above all tokens. The token-pool toggle moved from the toolbar's
  bottom controls into the tools bar, so the bottom mirrors the dock exactly
  (initiative, map, dice).
- The dice overlay now moves focus into itself on open, so a document-level
  Escape/Tab is handled by the topmost surface only (Escape over the battle
  screen closes just the dice).
- New export `openDiceBuilder(opener, onRoll, opts)` from the main entry.

## 0.1.0

Initial release.

- `<roll-dice>` — inline formula trigger (text or `formula` attribute, plus a
  compact icon-only mode) opening a full-screen overlay with mathematically
  constructed 3D SVG dice, keep/drop syntax, and critical hit / fumble
  animations on natural d20s.
- `<roll-any-dice>` — floating corner button opening the overlay in builder
  mode: assemble any pool from a dice tray, adjust a flat modifier, roll.
- `<roll-log>` — collapsible corner panel with the persistent roll history
  (`localStorage`, newest 50 rolls, synced across tabs).
- Bubbling `roll` event with the full result object on every completed roll.
- Programmatic API: `parseFormula`, `roll`, `rollDie`, `poolToParsed`,
  `readRollLog`, `clearRollLog`.
