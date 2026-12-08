// Inline SVG glyphs for the battle-mat toolbar. All are 24x24 stroke icons
// drawn to match the dice components' hand-rolled icon style; the project
// bans emoji, so every pictogram is real SVG.

const wrap = (body) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
        aria-hidden="true">${body}</svg>`;

export const ICONS = {
  select: wrap('<path d="M5 3l14 8-6.5 1.5L9 19z"/>'),
  pan: wrap(
    '<path d="M12 4v16M4 12h16"/><path d="M12 4l-2 2M12 4l2 2M12 20l-2-2M12 20l2-2M4 12l2-2M4 12l2 2M20 12l-2-2M20 12l-2 2"/>',
  ),
  pen: wrap('<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z"/><path d="M14 7l3 3"/>'),
  line: wrap('<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.4"/><circle cx="19" cy="5" r="1.4"/>'),
  rect: wrap('<rect x="4" y="6" width="16" height="12" rx="1"/>'),
  ellipse: wrap('<ellipse cx="12" cy="12" rx="8" ry="5.5"/>'),
  eraser: wrap('<path d="M8.5 18.5H19M3.5 15.5l8-8a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8l-5 5H9z"/>'),
  ruler: wrap('<rect x="2.5" y="13.5" width="19" height="7" rx="1" transform="rotate(-32 12 17)"/><path d="M8 14.8l1.2 2M11.5 12.6l1.2 2M15 10.4l1.2 2"/>'),
  image: wrap('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M3.5 17.5l5-5 4 4 3.5-3.5 4.5 4.5"/>'),
  grid: wrap('<rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/>'),
  download: wrap('<path d="M12 4v11M7.5 11l4.5 4.5L16.5 11M5 19.5h14"/>'),
  upload: wrap('<path d="M12 15V4M7.5 8L12 3.5 16.5 8M5 19.5h14"/>'),
  trash: wrap('<path d="M4.5 6.5h15M9.5 6V4.5h5V6M7 6.5l1 13h8l1-13M10.3 10v6M13.7 10v6"/>'),
  // frame corners around a dot - "show everything"
  fit: wrap('<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/><circle cx="12" cy="12" r="2"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  // curved arrows for undo / redo (the screen toolbar)
  undo: wrap('<path d="M8.5 7.5H15a4.5 4.5 0 0 1 0 9H9"/><path d="M11.5 4.5l-4 3 4 3"/>'),
  redo: wrap('<path d="M15.5 7.5H9a4.5 4.5 0 0 0 0 9h6"/><path d="M12.5 4.5l4 3-4 3"/>'),
  // padlock closed / open (the image card's lock toggle)
  lock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.2"/>'),
  unlock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7"/><circle cx="12" cy="15.5" r="1.2"/>'),

  // tool shelves: a brush for drawing, a hill with a tree for terrain, and
  // the terrain eraser (a brush with a cross) for the shelf itself
  draw: wrap('<path d="M4 20c0-3 1.5-4.5 4-4.5s3.5 1.5 3.5 3.5-1.5 2.5-3.5 2.5c-2 0-4 0-4-1.5z"/><path d="M9.5 15.5L19 6a1.8 1.8 0 0 1 2.5 2.5L12 18"/>'),
  terrain: wrap('<path d="M2.5 19.5c3-5 6-8 9-8s5 2 7 5 2 3 3 3"/><path d="M16 11.5V7"/><path d="M12.5 7.5a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0z"/>'),
  // rectangle fill: a dashed frame with a filled corner cell
  'terrain-rect': wrap('<rect x="3.5" y="3.5" width="17" height="17" rx="1" stroke-dasharray="3 2.2"/><rect x="3.5" y="3.5" width="8" height="8" rx="1" fill="currentColor"/>'),
  'terrain-erase': wrap('<path d="M3 19c0-3 1.5-4.5 4-4.5s3.5 1.5 3.5 3.5S9 20.5 7 20.5 3 20.5 3 19z"/><path d="M8.5 14.5L16 7"/><path d="M15.5 14.5l5 5M20.5 14.5l-5 5"/>'),

  // name-tag glyph for the token-name-plates toggle
  label: wrap('<path d="M4 11.5V5.5A1.5 1.5 0 0 1 5.5 4h6l8.5 8.5a1.5 1.5 0 0 1 0 2.1l-5.4 5.4a1.5 1.5 0 0 1-2.1 0z"/><circle cx="8.3" cy="8.3" r="1.3"/>'),
  // Screen-toolbar controls, matching the <battle-toolbar> dock glyphs:
  // Chikin's map (340-office/map), priority-seat for the token pool
  // (110-sign/priority-seat), speedometer for the initiative tracker
  // (028-transport/other/speedometer2) and circumnavigation for the sync
  // rooms (190-science/circumnavigation) — all checked in under public/365/ —
  // plus the roll-dice d20. Fill-based, hence no wrap().
  sync: `
  <svg class="icon" viewBox="23 70 112 68" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d="M133.81,93.09l-8,7.14-20.86.13L103.08,91l8,.12,1.16,2.65,2.31-.08-.09-5.51c-3.38-.51-6.67-.57-8.7.09a14,14,0,0,0-.17-12.49l8.69-.36-.06-3.69,4.11-.08,0,3.6,10.31-.42s1.23,11-2.93,17.06a23.18,23.18,0,0,0-7.28-2.9l0,4.57ZM75.32,123.65c-31.09,0-29.68-44.42-.49-44.42S103.72,123.65,75.32,123.65ZM90,103.18l-3.22-.94-2.63-5.77,1.2-2.73-3.8-3.16-5.14.59-5.93-3.4-6.24,2.57.87,9.69L72,102.37l-1,8.22,1.27,5.55,5.75-.45L84.83,106Zm-8,24.15c20.07-5.37,31.61-13.79,35.74-21.84l5.33,1.59c-4.84,9.77-17.66,19.63-39.49,25.48-60.94,16.33-77-21.17-36.95-42.86l.73,5.87C16.14,113.87,28.87,141.57,82,127.33Z"/>
  </svg>
`,
  map: `
  <svg class="icon" viewBox="24 59 104 92" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d="M117.94,135.21l-28,11.53L65.35,128.29l-36.64,8.08L34.9,69.5l30.79-5.76L93.74,82.18l30.38-10.37Zm-5.19-43.94-1.86,8.9-5.44.8L101.38,109,97.83,104l-2.9-.18-1.17-.8-.27,3.78-3.26,1.43L87,103.63l-1.72,1,3.15,5.61,3.88,1.16-4.11,4.56L87,123.27l-7.94,1.9-3.53-5-1-9L68.35,108l-2.94-6.18.65-3.91,6-3.21L78.53,99l7-.75-.08-3.92L81,92l-.6,3.43L76.94,95l-1-4.09-4,.69-2.53-6,2.26-2.52,2.44,2.31,3.11.16,4.36-5.1L64.09,69.13l-5.68,1.13.78,1.21.8,5.28-1.12.65-7.39-5.77-2.63.52L48,78.92l3.95,3,.83-5.47,5.62,5L57.7,85.3l-4.65,3.19-.13,6.25-3.49-2.17L44.51,92l.31,3.12L49,96.57l-3.9,2.75-4.92-2.9-2.09-5.7-3.4,39.33,8.93-2.22,4.17-14.94-2.36-2.65-1.12-5.3,4.25-6.06,11.15,6.23-.49,2.15,5.6,4.31-3.94,5.53L59.4,119l-3.06,0-6.71,7.37,16.07-4,24.61,18.15,23.18-9.59,3.87-42Zm-6.79,36-2.75-1.91-5.83,4.57-1.55-6.31,5.72-8.76.81,2.11,2.32-.34.83-3.65,4.48,4.66-.24,6.6Z"/>
  </svg>
`,
  pool: `
  <svg class="icon" viewBox="17 49 116 102" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d="M118.15,121.43l1.89-7.8,8.86,0,.18,7.79ZM105.26,147.2l-7-.22,6-28-5.49-.12-3.79,28-7.37.05.44-29-11.75-4.15,8-12.68C81.6,99.1,78,94.39,78,94.39c.57-6.07,4.77-17.13,4.77-17.13l4.92-1.87,10.42,4.5,3-3.63c3.57,5.42,5.68,8.85,3,13.56,6.84,2.89,8.44,10.45,5.62,16.59,4.23,1.6,6.61,5.08,5.17,9.93C112.65,124,105.26,147.2,105.26,147.2Zm-9-74.61-12.51-3a86.52,86.52,0,0,1,1-9.07c2.41-10.07,16.28-9.36,17,.16C96.65,61.49,95.92,63.45,96.28,72.59Zm-30.4,74.22H58.35L61,108.11a9.92,9.92,0,0,0-.14-2.82c-3.94-.59-5-2.67-4.7-5.13-4-1.08-8.84,1.52-8.44,8.19l3,.54c.74-6.66,6.4-5.5,5.92-.14l-.31,11.18-12.14-1.34.72,28.5-6.58,0S35,131.06,33,121.73l-11.69,0,.44-7.74,9.9,0c.06-4.23,3-6,7.92-7.55l-5.24-3.36c-4.2-12.24,4.19-22.49,4.19-22.49l5.17-2,5.4,6.84,10.1-7.71,6,2.41S72,86.68,71,101l-3.27,3.69,3.69,8Zm-6.7-78.69c-1.51,10.24-15.8,11.52-16.72.08-3.27-1.08-5.59-2.89-5.59-5.42L43.31,61l2.57-6.47,9.64.55,2.6,6.24L64.17,63C64.17,65.36,62.13,67.06,59.18,68.12Z"/>
  </svg>
`,
  tracker: `
  <svg class="icon" viewBox="25 76 100 78" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d="M106.29,130.28a31.72,31.72,0,0,0,1.56-5.91l12.55,1.28a52.47,52.47,0,0,1-.67,9.29Zm2-16.46,10.09-1.89a50.2,50.2,0,0,1,1.6,7.57l-11.59-.09A47.22,47.22,0,0,0,108.25,113.82Zm-1.14-7.39c-.26-.48-.53-1-.82-1.43l6.47-5.32a44.65,44.65,0,0,1,3.34,6.16L107.63,109C107.48,108.1,107.31,107.25,107.11,106.43Zm-25.17,3.12L98,95.46C92.18,90.88,84.66,88,75.44,88,44.61,88,30,116.72,36.67,139l8.15-1.6,2.36,5.21-12.12,6.65c-14.47-27.07,0-68.64,40.52-68.64,11.88,0,21.39,3.62,28.54,9.4l5.11-4.49,2,4.34L90.92,118.3Zm-6.79,4.93c15.52,0,15.42,23.71.27,23.71C58.82,138.19,59.57,114.48,75.15,114.48Zm43.14,26.8A48,48,0,0,1,115,149.6l-16.54-8.86a20,20,0,0,0,5.8-6.14Z"/>
  </svg>
`,
  dice: wrap(
    '<path d="M12 2.2 21.5 7.6v8.8L12 21.8 2.5 16.4V7.6z"/><path d="M6.7 9 12 15.5 17.3 9z"/><path d="M12 2.2 6.7 9 2.5 7.6M12 2.2 17.3 9l4.2-1.4M6.7 9 2.5 16.4 12 21.8l9.5-5.4L17.3 9M12 15.5V21.8"/>',
  ),
};
