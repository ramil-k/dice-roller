// Pointer-interaction state machine for the battle mat. One controller owns
// every pointer/wheel/key event on the map svg and dispatches on the active
// tool. Modes: idle, panning, pinching, draggingNode, resizingNode (a
// selected image's handle), drawing, erasing, painting / terrainErasing (the
// terrain brush and its eraser sweeping grid cells), terrainRect (the
// rectangle fill: drag a frame of cells, filled - or with a wall/door, outlined
// - on release, erased with the secondary button or the rectangle eraser
// tool), measuring, placing
// (armed from the token pool), plus pool drags that start on avatar buttons
// outside the svg. Locked nodes (canvas-doc isLocked) neither drag, resize nor erase;
// under the select tool a press on one pans the map, a tap still reports
// onNodeClick so the overlay can select it and offer the unlock.
//
// The `ctx` contract (built by overlay.js):
//   svg, root (shadow root, for elementFromPoint), refs (view.buildScene)
//   getDoc(), getGrid(), getViewport(), setViewport(vp)
//   commit()        — structure changed: re-render + autosave
//   save()          — geometry-only change (viewport): autosave, no re-render
//   getTool(), getColor(), getStrokeWidth(), setStatus(text)
//   getMaterial(), getBrush()   — terrain material id and brush size (cells)
//   placeToken(entry, wx, wy)      — create a pool token at a world point
//   onPlacingChange(entry | null)  — pool/cursor UI feedback
//   onNodeClick?(id, clientX, clientY) — select-tool click (no movement) on a
//                                        node; the overlay opens its card

import { screenToWorld, panBy, zoomAt, pinchUpdate } from './viewport.js';
import {
  snapTokenOrigin, measure, formatMeasure, brushCells, nearestEdge, EDGE_SNAP, cellOf, rectCells, rectEdges,
} from './grid.js';
import {
  EXT, getNode, moveNode, removeNode, resizeNode, makeStroke, addNode, nodeKind, isLocked,
  materialLayer, paintCells, eraseCells, paintEdges, eraseEdges, edgesInCells, resolveColor,
} from './canvas-doc.js';
import { resizeBox, isCorner } from './resize.js';
import {
  pathFrom, moveNodeEl, resizeNodeEl, renderSelection, showRuler, hideRuler, updateTerrainEl, showBrush, hideBrush,
} from './view.js';
import { svgEl, el } from './dom.js';

const DRAW_TOOLS = ['pen', 'line', 'rect', 'ellipse'];
const TERRAIN_TOOLS = ['terrain', 'terrain-erase', 'terrain-rect', 'terrain-rect-erase'];
const RECT_TOOLS = ['terrain-rect', 'terrain-rect-erase'];
const ERASE_TOOLS = ['terrain-erase', 'terrain-rect-erase'];
// the tools whose secondary button erases (see onContextMenu)
const RIGHT_ERASE_TOOLS = ['terrain', 'terrain-rect'];
const CLICK_SLOP = 5; // px of pointer travel that still counts as a click
const PEN_STEP = 2; // min world-px between recorded pen points

export function attachTools(ctx) {
  let mode = 'idle';
  let drag = null; // mode-specific scratch state
  let placingEntry = null;
  let spaceHeld = false;
  let rulerTimer = null;
  const pointers = new Map(); // pointerId -> last svg-local position

  const svgPoint = (e) => {
    const r = ctx.svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const worldPoint = (e) => {
    const sp = svgPoint(e);
    return screenToWorld(ctx.getViewport(), sp.x, sp.y);
  };

  const setMode = (m) => {
    mode = m;
    ctx.svg.setAttribute('data-mode', m);
  };

  const setPlacing = (entry) => {
    placingEntry = entry;
    if (entry) setMode('placing');
    else if (mode === 'placing') setMode('idle');
    ctx.onPlacingChange(entry);
  };

  // ---- drawing preview -----------------------------------------------------

  const previewAttrs = () => ({
    fill: 'none',
    // the drawing color is a JSON Canvas preset id ('1'-'6') or a hex value:
    // resolve it like renderStroke does, a bare '1' is no CSS color
    stroke: resolveColor(ctx.getColor()),
    'stroke-width': ctx.getStrokeWidth?.() ?? 3,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });

  function startDrawing(shape, wp) {
    const elByShape = {
      pen: () => svgEl('path', { ...previewAttrs(), d: `M ${wp.x} ${wp.y}` }),
      line: () => svgEl('line', { ...previewAttrs(), x1: wp.x, y1: wp.y, x2: wp.x, y2: wp.y }),
      rect: () => svgEl('rect', { ...previewAttrs(), x: wp.x, y: wp.y, width: 0, height: 0 }),
      ellipse: () => svgEl('ellipse', { ...previewAttrs(), cx: wp.x, cy: wp.y, rx: 0, ry: 0 }),
    };
    const preview = elByShape[shape]();
    ctx.refs.preview.appendChild(preview);
    drag = { shape, anchor: wp, points: [[wp.x, wp.y]], last: wp, preview };
    setMode('drawing');
  }

  function updateDrawing(wp) {
    const { shape, anchor, preview } = drag;
    if (shape === 'pen') {
      if (Math.hypot(wp.x - drag.last.x, wp.y - drag.last.y) < PEN_STEP) return;
      drag.points.push([wp.x, wp.y]);
      drag.last = wp;
      preview.setAttribute('d', pathFrom(drag.points));
      return;
    }
    drag.last = wp;
    if (shape === 'line') {
      preview.setAttribute('x2', wp.x);
      preview.setAttribute('y2', wp.y);
    } else if (shape === 'rect') {
      preview.setAttribute('x', Math.min(anchor.x, wp.x));
      preview.setAttribute('y', Math.min(anchor.y, wp.y));
      preview.setAttribute('width', Math.abs(wp.x - anchor.x));
      preview.setAttribute('height', Math.abs(wp.y - anchor.y));
    } else if (shape === 'ellipse') {
      preview.setAttribute('cx', (anchor.x + wp.x) / 2);
      preview.setAttribute('cy', (anchor.y + wp.y) / 2);
      preview.setAttribute('rx', Math.abs(wp.x - anchor.x) / 2);
      preview.setAttribute('ry', Math.abs(wp.y - anchor.y) / 2);
    }
  }

  function finishDrawing(commit) {
    const { shape, anchor, points, last, preview } = drag;
    preview.remove();
    if (commit) {
      const strokePoints = shape === 'pen' ? points : [[anchor.x, anchor.y], [last.x, last.y]];
      const span = Math.hypot(last.x - anchor.x, last.y - anchor.y);
      const isReal = shape === 'pen' ? points.length > 1 : span >= 2;
      if (isReal) {
        addNode(ctx.getDoc(), makeStroke({
          shape, points: strokePoints, color: ctx.getColor(), strokeWidth: ctx.getStrokeWidth?.() ?? 3,
        }));
        ctx.commit();
      }
    }
    drag = null;
    setMode('idle');
  }

  // ---- erase ---------------------------------------------------------------

  // Pointer capture retargets events to the svg, so `e.target` goes stale
  // during an erase drag; hit-test through the shadow root instead.
  function eraseAt(e) {
    const hit = ctx.root.elementFromPoint(e.clientX, e.clientY);
    const g = hit?.closest?.('[data-id]');
    if (!g || !ctx.refs.world.contains(g)) return;
    const id = g.getAttribute('data-id');
    if (isLocked(getNode(ctx.getDoc(), id))) return;
    if (removeNode(ctx.getDoc(), id)) ctx.commit();
  }

  // ---- terrain brush --------------------------------------------------------

  const terrainIds = () => ctx.getDoc().nodes.filter((n) => nodeKind(n) === 'terrain').map((n) => n.id);

  // What the brush would touch at a world point: the cells under it, or for
  // a wall/door the nearest grid line when the pointer is close enough to
  // one (else nothing, so a wall stroke only lands along the lattice).
  function brushTarget(wp, erase, from = null) {
    const grid = ctx.getGrid();
    // the rectangle tool hovers a single cell: the corner a drag starts from
    if (RECT_TOOLS.includes(ctx.getTool())) return { cells: brushCells(wp.x, wp.y, 1, grid) };
    const material = ctx.getMaterial();
    if (!erase && materialLayer(material) === 'edge') {
      // mid-stroke, follow the line the pointer is travelling along
      let prefer = null;
      if (from) {
        const dx = Math.abs(wp.x - from.x);
        const dy = Math.abs(wp.y - from.y);
        if (dx + dy > 0.5) prefer = dx >= dy ? 'n' : 'w';
      }
      const e = nearestEdge(wp.x, wp.y, grid, prefer);
      if (e.distance > EDGE_SNAP * grid.cellSize) return null;
      return { edge: [e.col, e.row, e.side] };
    }
    return { cells: brushCells(wp.x, wp.y, ctx.getBrush(), grid) };
  }

  // id -> cells/edges count: what paintAt compares to find the nodes a brush
  // step actually changed (a fill replacing another fill touches two)
  const terrainSizes = () => {
    const sizes = new Map();
    for (const n of ctx.getDoc().nodes) {
      if (nodeKind(n) !== 'terrain') continue;
      sizes.set(n.id, (n[EXT].cells ?? n[EXT].edges ?? []).length);
    }
    return sizes;
  };

  function previewBrush(wp, erase) {
    const target = brushTarget(wp, erase);
    if (target) showBrush(ctx.refs, target, ctx.getGrid());
    else hideBrush(ctx.refs);
  }

  function startPainting(e, erase) {
    const doc = ctx.getDoc();
    // a snapshot of the terrain nodes so Escape mid-stroke can roll back
    const snapshot = doc.nodes.filter((n) => nodeKind(n) === 'terrain').map((n) => structuredClone(n));
    drag = { erase, snapshot, changed: false, last: null };
    setMode(erase ? 'terrainErasing' : 'painting');
    paintAt(e);
  }

  function paintAt(e) {
    const wp = worldPoint(e);
    const doc = ctx.getDoc();
    const grid = ctx.getGrid();
    const target = brushTarget(wp, drag.erase, drag.last);
    drag.last = wp;
    if (target) showBrush(ctx.refs, target, grid);
    if (!target) return;
    const before = terrainSizes();
    let changed = false;
    if (drag.erase) {
      const walls = edgesInCells(doc, target.cells);
      changed = eraseCells(doc, target.cells, grid);
      if (walls.length && eraseEdges(doc, walls, grid)) changed = true;
    } else if (target.edge) {
      changed = paintEdges(doc, ctx.getMaterial(), [target.edge], grid);
    } else {
      changed = paintCells(doc, ctx.getMaterial(), target.cells, grid);
    }
    if (!changed) return;
    drag.changed = true;
    const after = terrainSizes();
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      if (before.get(id) !== after.get(id)) updateTerrainEl(ctx.refs, doc, id, grid);
    }
  }

  function finishPainting(commit) {
    const { snapshot, changed } = drag;
    drag = null;
    setMode('idle');
    if (!changed) return;
    if (commit) {
      ctx.commit();
      return;
    }
    // roll back: put the pre-stroke terrain nodes back in place of the current ones
    const doc = ctx.getDoc();
    const grid = ctx.getGrid();
    const touched = new Set([...terrainIds(), ...snapshot.map((n) => n.id)]);
    for (let i = doc.nodes.length - 1; i >= 0; i--) if (nodeKind(doc.nodes[i]) === 'terrain') doc.nodes.splice(i, 1);
    doc.nodes.push(...snapshot);
    for (const id of touched) updateTerrainEl(ctx.refs, doc, id, grid);
  }

  // ---- rectangle fill -------------------------------------------------------

  const cellAt = (wp) => {
    const { col, row } = cellOf(wp.x, wp.y, ctx.getGrid());
    return [col, row];
  };

  // What releasing the frame would change: its cells, or with a wall/door
  // material the edges around it. Erasing always takes the cells (and the
  // walls inside them, like the eraser).
  function rectTarget() {
    const { a, b, erase } = drag;
    if (!erase && materialLayer(ctx.getMaterial()) === 'edge') return { edges: rectEdges(a, b) };
    return { cells: rectCells(a, b) };
  }

  function startRect(e, erase) {
    const a = cellAt(worldPoint(e));
    drag = { erase, a, b: a };
    setMode('terrainRect');
    showBrush(ctx.refs, rectTarget(), ctx.getGrid());
  }

  function updateRect(e) {
    const b = cellAt(worldPoint(e));
    if (b[0] === drag.b[0] && b[1] === drag.b[1]) return;
    drag.b = b;
    showBrush(ctx.refs, rectTarget(), ctx.getGrid());
  }

  function finishRect(apply) {
    const target = apply ? rectTarget() : null;
    const { erase } = drag;
    drag = null;
    setMode('idle');
    hideBrush(ctx.refs);
    if (!target) return;
    const doc = ctx.getDoc();
    const grid = ctx.getGrid();
    let changed = false;
    if (erase) {
      const walls = edgesInCells(doc, target.cells);
      changed = eraseCells(doc, target.cells, grid);
      if (walls.length && eraseEdges(doc, walls, grid)) changed = true;
    } else if (target.edges) {
      changed = paintEdges(doc, ctx.getMaterial(), target.edges, grid);
    } else {
      changed = paintCells(doc, ctx.getMaterial(), target.cells, grid);
    }
    // one commit for the whole frame: one undo step, one sync push
    if (changed) ctx.commit();
  }

  // ---- resize (selection handles) ------------------------------------------

  const boxOf = (node) => ({ x: node.x, y: node.y, width: node.width, height: node.height });

  function previewResize(id, box) {
    resizeNodeEl(ctx.refs, id, box);
    renderSelection(ctx.refs, { id, ...box }, { zoom: ctx.getViewport().zoom });
  }

  // ---- pointer handlers ----------------------------------------------------

  function onPointerDown(e) {
    const sp = svgPoint(e);
    pointers.set(e.pointerId, sp);

    // Two touch pointers anywhere on the map = pinch, whatever the tool.
    if (pointers.size === 2 && e.pointerType === 'touch') {
      abortActive();
      setMode('pinching');
      drag = null;
      ctx.svg.setPointerCapture(e.pointerId);
      return;
    }
    if (mode !== 'idle' && mode !== 'placing') return;
    // the terrain brush erases with the secondary button (see onContextMenu)
    const terrainRightErase = e.button === 2 && RIGHT_ERASE_TOOLS.includes(ctx.getTool()) && !spaceHeld;
    if (e.button !== 0 && e.button !== 1 && !terrainRightErase) return;
    e.preventDefault();
    ctx.svg.setPointerCapture(e.pointerId);
    if (terrainRightErase) return ctx.getTool() === 'terrain-rect' ? startRect(e, true) : startPainting(e, true);

    // keyed off placingEntry, not mode: a space-pan can interrupt placing
    // without disarming it
    if (placingEntry && e.button === 0 && !spaceHeld) {
      const wp = worldPoint(e);
      ctx.placeToken(placingEntry, wp.x, wp.y);
      setPlacing(null);
      return;
    }

    const startPan = (click = null) => {
      drag = { last: sp, start: sp, click };
      setMode('panning');
    };

    if (e.button === 1 || spaceHeld) return startPan();

    const tool = ctx.getTool();
    if (tool === 'pan') return startPan();

    if (tool === 'select') {
      const handleEl = e.target.closest?.('[data-handle]');
      const selected = handleEl && getNode(ctx.getDoc(), handleEl.getAttribute('data-selection-for'));
      if (selected && !isLocked(selected)) {
        drag = { id: selected.id, handle: handleEl.getAttribute('data-handle'), box: boxOf(selected), pos: null };
        setMode('resizingNode');
        return;
      }
      const g = e.target.closest?.('[data-id]');
      const node = g && getNode(ctx.getDoc(), g.getAttribute('data-id'));
      if (node && isLocked(node)) {
        // pinned down: the press pans the map, a tap still selects it
        startPan(node.id);
      } else if (node) {
        const wp = worldPoint(e);
        drag = { id: node.id, dx: wp.x - node.x, dy: wp.y - node.y, pos: null, start: sp, moved: false };
        setMode('draggingNode');
      } else {
        startPan();
      }
      return;
    }

    if (DRAW_TOOLS.includes(tool)) return startDrawing(tool, worldPoint(e));

    if (tool === 'eraser') {
      setMode('erasing');
      eraseAt(e);
      return;
    }

    if (tool === 'terrain') return startPainting(e, false);
    if (tool === 'terrain-erase') return startPainting(e, true);
    if (tool === 'terrain-rect') return startRect(e, false);
    if (tool === 'terrain-rect-erase') return startRect(e, true);

    if (tool === 'ruler') {
      clearTimeout(rulerTimer);
      const wp = worldPoint(e);
      drag = { ax: wp.x, ay: wp.y };
      setMode('measuring');
    }
  }

  function onPointerMove(e) {
    // hover (no button down): the terrain brush shows its footprint
    if (!pointers.has(e.pointerId)) {
      if (mode === 'idle' && TERRAIN_TOOLS.includes(ctx.getTool()) && !spaceHeld) {
        previewBrush(worldPoint(e), ERASE_TOOLS.includes(ctx.getTool()));
      }
      return;
    }
    const sp = svgPoint(e);

    if (mode === 'pinching') {
      const prev = [...pointers.values()];
      pointers.set(e.pointerId, sp);
      const cur = [...pointers.values()];
      if (prev.length >= 2) {
        ctx.setViewport(pinchUpdate(ctx.getViewport(), prev[0], prev[1], cur[0], cur[1]));
      }
      return;
    }
    pointers.set(e.pointerId, sp);

    if (mode === 'panning') {
      ctx.setViewport(panBy(ctx.getViewport(), sp.x - drag.last.x, sp.y - drag.last.y));
      drag.last = sp;
    } else if (mode === 'draggingNode') {
      // Under CLICK_SLOP px of screen travel this is still a click (pointer
      // jitter must not turn it into a micro-drag that eats the token card
      // and nudges the node); the real drag starts once past the slop.
      if (!drag.moved && Math.hypot(sp.x - drag.start.x, sp.y - drag.start.y) < CLICK_SLOP) return;
      drag.moved = true;
      const node = getNode(ctx.getDoc(), drag.id);
      if (!node) return;
      const wp = worldPoint(e);
      let x = wp.x - drag.dx;
      let y = wp.y - drag.dy;
      const grid = ctx.getGrid();
      if (grid.snap && nodeKind(node) === 'token') {
        ({ x, y } = snapTokenOrigin(x, y, node.width, grid));
      }
      drag.pos = { x, y };
      moveNodeEl(ctx.refs, drag.id, x, y);
    } else if (mode === 'resizingNode') {
      // corners keep the aspect ratio, edges pull one side; Shift flips a corner
      const keepAspect = isCorner(drag.handle) !== e.shiftKey;
      drag.pos = resizeBox(drag.box, drag.handle, worldPoint(e), { keepAspect });
      previewResize(drag.id, drag.pos);
    } else if (mode === 'drawing') {
      updateDrawing(worldPoint(e));
    } else if (mode === 'erasing') {
      eraseAt(e);
    } else if (mode === 'painting' || mode === 'terrainErasing') {
      paintAt(e);
    } else if (mode === 'terrainRect') {
      updateRect(e);
    } else if (mode === 'measuring') {
      const wp = worldPoint(e);
      const label = formatMeasure(measure(drag.ax, drag.ay, wp.x, wp.y, ctx.getGrid()));
      showRuler(ctx.refs, drag.ax, drag.ay, wp.x, wp.y, label, ctx.getViewport().zoom);
      ctx.setStatus(label);
    }
  }

  function onPointerUp(e) {
    pointers.delete(e.pointerId);

    if (mode === 'pinching') {
      if (pointers.size < 2) {
        setMode('idle');
        ctx.save();
      }
      return;
    }
    if (mode === 'panning') {
      const { click, start } = drag;
      const sp = svgPoint(e);
      setMode('idle');
      drag = null;
      ctx.save();
      // a press on a locked node that never travelled is a click on it
      if (click && Math.hypot(sp.x - start.x, sp.y - start.y) < CLICK_SLOP) {
        ctx.onNodeClick?.(click, e.clientX, e.clientY);
      }
    } else if (mode === 'resizingNode') {
      if (drag.pos) {
        resizeNode(ctx.getDoc(), drag.id, drag.pos);
        ctx.commit();
      }
      drag = null;
      setMode('idle');
    } else if (mode === 'draggingNode') {
      if (drag.pos) {
        moveNode(ctx.getDoc(), drag.id, drag.pos.x, drag.pos.y);
        ctx.commit();
      } else {
        // never moved: a plain click on the node, not a drag
        ctx.onNodeClick?.(drag.id, e.clientX, e.clientY);
      }
      drag = null;
      setMode('idle');
    } else if (mode === 'drawing') {
      finishDrawing(true);
    } else if (mode === 'erasing') {
      setMode('idle');
    } else if (mode === 'painting' || mode === 'terrainErasing') {
      finishPainting(true);
    } else if (mode === 'terrainRect') {
      finishRect(true);
    } else if (mode === 'measuring') {
      drag = null;
      setMode('idle');
      // leave the measurement on screen just long enough to read it
      rulerTimer = setTimeout(() => {
        hideRuler(ctx.refs);
        ctx.setStatus('');
      }, 800);
    }
  }

  // Abort whatever is in flight without committing (pointercancel, Escape).
  function abortActive() {
    if (mode === 'drawing') {
      finishDrawing(false);
    } else if (mode === 'draggingNode') {
      const node = getNode(ctx.getDoc(), drag.id);
      if (node) moveNodeEl(ctx.refs, node.id, node.x, node.y);
      drag = null;
      setMode('idle');
    } else if (mode === 'resizingNode') {
      previewResize(drag.id, drag.box);
      drag = null;
      setMode('idle');
    } else if (mode === 'measuring') {
      hideRuler(ctx.refs);
      ctx.setStatus('');
      drag = null;
      setMode('idle');
    } else if (mode === 'painting' || mode === 'terrainErasing') {
      finishPainting(false);
    } else if (mode === 'terrainRect') {
      finishRect(false);
    } else if (mode === 'panning' || mode === 'erasing') {
      drag = null;
      setMode('idle');
    }
  }

  function onPointerLeave() {
    if (mode === 'idle') hideBrush(ctx.refs);
  }

  // no browser menu where the right button erases terrain
  function onContextMenu(e) {
    if (RIGHT_ERASE_TOOLS.includes(ctx.getTool()) || mode === 'terrainErasing' || mode === 'terrainRect') e.preventDefault();
  }

  function onPointerCancel(e) {
    pointers.delete(e.pointerId);
    if (mode !== 'pinching' || pointers.size < 2) abortActive();
    if (mode === 'pinching') setMode('idle');
  }

  function onWheel(e) {
    e.preventDefault();
    const sp = svgPoint(e);
    const factor = Math.exp(-e.deltaY * 0.0015);
    ctx.setViewport(zoomAt(ctx.getViewport(), factor, sp.x, sp.y));
    ctx.save();
  }

  // Space temporarily turns any primary drag into a pan (held, not toggled).
  // Shift shows every token's name plate while held (data-labels-shift; the
  // tools bar has a click toggle for the same thing on touch devices).
  function onKeyDown(e) {
    const tag = e.composedPath()[0]?.tagName;
    if (e.key === 'Shift' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      ctx.svg.setAttribute('data-labels-shift', '');
    }
    if (e.code !== 'Space') return;
    if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'TEXTAREA') return;
    spaceHeld = true;
    ctx.svg.setAttribute('data-space', '');
    e.preventDefault();
  }
  function onKeyUp(e) {
    if (e.key === 'Shift') ctx.svg.removeAttribute('data-labels-shift');
    if (e.code !== 'Space') return;
    spaceHeld = false;
    ctx.svg.removeAttribute('data-space');
  }

  // ---- pool drags (start on avatar buttons, land on the map) ---------------

  // Drag an avatar out of the pool onto the map. Under CLICK_SLOP px of
  // travel it is a click instead, which arms click-to-place — the touch and
  // keyboard friendly path (keyboard "clicks" arrive via the overlay's click
  // handler with event.detail === 0 and call armPlacement directly).
  function startPoolDrag(entry, e) {
    const btn = e.currentTarget;
    const start = { x: e.clientX, y: e.clientY };
    let ghost = null;
    btn.setPointerCapture(e.pointerId);

    const move = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) >= CLICK_SLOP) {
        ghost = el('div', 'pool-ghost');
        const img = el('img');
        img.src = entry.image;
        img.alt = '';
        // photos clip to the circle like their pool avatar (registry glyphs fit inside)
        if (entry.source !== 'registry' && !entry.art) img.classList.add('photo');
        ghost.appendChild(img);
        ctx.root.querySelector('.mat-root').appendChild(ghost);
      }
      if (ghost) {
        ghost.style.left = `${ev.clientX}px`;
        ghost.style.top = `${ev.clientY}px`;
      }
    };
    const finish = (ev) => {
      btn.removeEventListener('pointermove', move);
      btn.removeEventListener('pointerup', finish);
      btn.removeEventListener('pointercancel', cancel);
      if (!ghost) return; // a plain click: the button's click handler arms placement
      ghost.remove();
      const r = ctx.svg.getBoundingClientRect();
      if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) {
        const wp = screenToWorld(ctx.getViewport(), ev.clientX - r.left, ev.clientY - r.top);
        ctx.placeToken(entry, wp.x, wp.y);
      }
      // flag the drag so the click that follows it does not arm placement
      // (the overlay's click handler checks and clears this)
      btn.dataset.dragged = '1';
    };
    const cancel = () => {
      btn.removeEventListener('pointermove', move);
      btn.removeEventListener('pointerup', finish);
      btn.removeEventListener('pointercancel', cancel);
      if (ghost) ghost.remove();
    };
    btn.addEventListener('pointermove', move);
    btn.addEventListener('pointerup', finish);
    btn.addEventListener('pointercancel', cancel);
  }

  // ---- wiring ---------------------------------------------------------------

  ctx.svg.addEventListener('pointerdown', onPointerDown);
  ctx.svg.addEventListener('pointermove', onPointerMove);
  ctx.svg.addEventListener('pointerup', onPointerUp);
  ctx.svg.addEventListener('pointercancel', onPointerCancel);
  ctx.svg.addEventListener('pointerleave', onPointerLeave);
  ctx.svg.addEventListener('contextmenu', onContextMenu);
  ctx.svg.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  setMode('idle');

  return {
    startPoolDrag,
    armPlacement(entry) {
      setPlacing(entry);
    },
    // the overlay switched tools: drop a stale brush footprint
    toolChanged() {
      if (!TERRAIN_TOOLS.includes(ctx.getTool())) hideBrush(ctx.refs);
    },
    // Escape hook: cancel the in-flight interaction if any; report whether
    // something was cancelled so the overlay knows not to close yet.
    cancelActive() {
      if (placingEntry) {
        setPlacing(null);
        return true;
      }
      if (mode !== 'idle') {
        abortActive();
        return true;
      }
      return false;
    },
    detach() {
      clearTimeout(rulerTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}
