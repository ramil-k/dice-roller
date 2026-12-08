// Scene rendering for the battle mat. The svg holds one `world` group that
// carries the whole viewport transform; inside it, layers stack in paint
// order: grid, attached images, terrain (painted cells and walls), drawings,
// tokens, labels, selection, live preview, ruler.
//
// Every document node renders as `<g data-id="..." transform="translate(x y)">`
// with its content drawn at the local origin, so dragging a node only touches
// that one transform (`moveNodeEl`) — full `render()` runs only on structural
// commits (add/remove/import), which is cheap at battle-map scale anyway.

import { svgEl } from './dom.js';
import { EXT, getExt, nodeKind, resolveColor, isLocked, materialLayer } from './canvas-doc.js';
import { HANDLES } from './resize.js';
import {
  PATTERNED,
  patternId,
  buildMaterialPattern,
  updateMaterialPatterns,
  cellsPathD,
  edgesPathD,
  edgeStyle,
  DOOR_INSET,
} from './terrain-art.js';

// The "infinite" grid: a pattern-filled rect this large covers any plausible
// pan range without the cost of real geometry.
const GRID_EXTENT = 500000;

export function buildScene(svg) {
  const defs = svgEl('defs');
  const pattern = svgEl('pattern', {
    id: 'bm-grid',
    patternUnits: 'userSpaceOnUse',
    width: 64,
    height: 64,
  });
  const patternPath = svgEl('path', { class: 'grid-line', fill: 'none' });
  pattern.appendChild(patternPath);
  defs.appendChild(pattern);
  const materialPatterns = PATTERNED.map(buildMaterialPattern);
  defs.append(...materialPatterns);

  const world = svgEl('g', { class: 'world' });
  const gridRect = svgEl('rect', {
    class: 'grid-rect',
    x: -GRID_EXTENT,
    y: -GRID_EXTENT,
    width: GRID_EXTENT * 2,
    height: GRID_EXTENT * 2,
    fill: 'url(#bm-grid)',
  });
  const images = svgEl('g', { class: 'layer-images' });
  // painted terrain above a map image, below the ink; fills, then overlays
  // (difficult-terrain hatching over any fill), then walls and doors. The
  // layer takes no pointer events: terrain is painted and erased by its own
  // tools and never selected or dragged.
  const terrain = svgEl('g', { class: 'layer-terrain' });
  const terrainFill = svgEl('g', { class: 'terrain-fill' });
  const terrainOverlay = svgEl('g', { class: 'terrain-overlay' });
  const terrainEdge = svgEl('g', { class: 'terrain-edge' });
  terrain.append(terrainFill, terrainOverlay, terrainEdge);
  const drawings = svgEl('g', { class: 'layer-drawings' });
  const tokens = svgEl('g', { class: 'layer-tokens' });
  // name plates live above every token so a neighboring token's image never
  // covers them
  const labels = svgEl('g', { class: 'layer-labels' });
  // the selected image's frame and resize handles: above the tokens so the
  // handles stay hittable, and outside the layers render() rebuilds
  const selection = svgEl('g', { class: 'layer-selection' });
  const preview = svgEl('g', { class: 'layer-preview' });
  const ruler = svgEl('g', { class: 'layer-ruler' });
  ruler.setAttribute('display', 'none');

  world.append(gridRect, images, terrain, drawings, tokens, labels, selection, preview, ruler);
  svg.append(defs, world);

  return {
    svg, world, pattern, patternPath, materialPatterns, gridRect, images,
    terrain, terrainFill, terrainOverlay, terrainEdge,
    drawings, tokens, labels, selection, preview, ruler,
  };
}

export function applyViewport(refs, vp) {
  // translate happens first, then scale: screen = (world - vp.xy) * zoom
  refs.world.setAttribute('transform', `scale(${vp.zoom}) translate(${-vp.x} ${-vp.y})`);
}

export function updateGrid(refs, grid) {
  const s = grid.cellSize;
  refs.pattern.setAttribute('width', s);
  refs.pattern.setAttribute('height', s);
  refs.pattern.setAttribute('x', grid.offsetX);
  refs.pattern.setAttribute('y', grid.offsetY);
  // one cell's top and left edge; tiling draws the full lattice
  refs.patternPath.setAttribute('d', `M ${s} 0 L 0 0 0 ${s}`);
  refs.gridRect.setAttribute('display', grid.visible ? 'inline' : 'none');
  updateMaterialPatterns(refs.materialPatterns, grid);
}

// Name plate under the token: shown while Shift is held, pinned via the tools
// toggle, or on token hover (overlay.js keys CSS visibility off data-labels /
// data-labels-shift on the svg and data-hover on the label). One size for
// every token regardless of its footprint, left-aligned with the token's
// edge. Lives in the labels layer (above all tokens, so neighbors never cover
// it); moveNodeEl keeps it in sync during drags via data-label-for.
const LABEL_FONT = 16; // world units — scales with the zoom, not the token

function tokenLabel(node) {
  const text = svgEl('text', {
    class: 'token-label',
    'data-label-for': node.id,
    transform: `translate(${node.x} ${node.y})`,
    x: 0,
    y: node.height + LABEL_FONT,
    'font-size': LABEL_FONT,
  });
  text.textContent = node[EXT].name || 'Token';
  return text;
}

function renderToken(node) {
  const size = node.width;
  const ext = node[EXT];
  const ring = svgEl('circle', {
    class: `token-ring token-${ext.tokenKind ?? 'player'}`,
    cx: size / 2,
    cy: size / 2,
    r: size / 2,
  });
  // inline style, not a presentation attribute: the token-ring class sets a
  // default stroke in CSS, which would win over setAttribute('stroke', ...)
  if (node.color) ring.style.stroke = resolveColor(node.color);

  // Photo avatars (roster / add-to-battle portraits) should fill the whole
  // token circle — clip to the ring and cover. The built-in registry icons
  // are transparent line-art and read better inset and fully visible, so they
  // keep the padded contain fit.
  // no <title>: the name plate in the labels layer doubles as the tooltip
  // (shown on hover), so a native browser tooltip would be redundant
  const parts = [ring];
  if (!node.url) return parts;

  if (ext.source === 'registry') {
    parts.push(svgEl('image', {
      x: size * 0.08,
      y: size * 0.08,
      width: size * 0.84,
      height: size * 0.84,
      href: node.url,
      preserveAspectRatio: 'xMidYMid meet',
    }));
  } else {
    const clipId = `bm-clip-${node.id}`;
    const clip = svgEl('clipPath', { id: clipId });
    // clip a hair inside the stroke so the ring stays a clean circle
    clip.appendChild(svgEl('circle', { cx: size / 2, cy: size / 2, r: size / 2 - 1 }));
    parts.push(clip);
    parts.push(svgEl('image', {
      x: 0,
      y: 0,
      width: size,
      height: size,
      href: node.url,
      preserveAspectRatio: 'xMidYMid slice',
      'clip-path': `url(#${clipId})`,
    }));
    // redraw the ring on top so its stroke sits above the covering image
    const ringTop = ring.cloneNode();
    ringTop.style.fill = 'none';
    parts.push(ringTop);
  }
  return parts;
}

function renderStroke(node) {
  const ext = node[EXT];
  const color = resolveColor(node.color);
  const attrs = {
    fill: 'none',
    stroke: color,
    'stroke-width': ext.strokeWidth ?? 3,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  };
  switch (ext.shape) {
    case 'line': {
      const [a = [0, 0], b = [node.width, node.height]] = ext.points ?? [];
      return [svgEl('line', { ...attrs, x1: a[0], y1: a[1], x2: b[0], y2: b[1] })];
    }
    case 'rect':
      return [svgEl('rect', { ...attrs, x: 0, y: 0, width: node.width, height: node.height })];
    case 'ellipse':
      return [
        svgEl('ellipse', {
          ...attrs,
          cx: node.width / 2,
          cy: node.height / 2,
          rx: node.width / 2,
          ry: node.height / 2,
        }),
      ];
    default:
      return [svgEl('path', { ...attrs, d: pathFrom(ext.points ?? []) })];
  }
}

export function pathFrom(points) {
  if (!points.length) return '';
  return `M ${points.map(([x, y]) => `${x} ${y}`).join(' L ')}`;
}

// A terrain node's whole content as one <path> in absolute world
// coordinates (cells are grid-keyed, so no node transform is involved).
// Fills get a hairline in the grid color so the lattice stays readable over
// the paint while the grid is visible.
function terrainPath(node, grid) {
  const ext = node[EXT];
  const layer = materialLayer(ext.material);
  if (layer === 'edge') {
    const inset = ext.material === 'door' ? DOOR_INSET : 0;
    return svgEl('path', { d: edgesPathD(ext.edges ?? [], grid, inset), ...edgeStyle(ext.material, grid.cellSize) });
  }
  const attrs = { d: cellsPathD(ext.cells ?? [], grid), fill: `url(#${patternId(ext.material)})` };
  if (layer === 'fill' && grid.visible) {
    attrs.class = 'terrain-cells';
  }
  return svgEl('path', attrs);
}

function terrainLayerOf(refs, node) {
  const layer = materialLayer(node[EXT].material);
  return layer === 'edge' ? refs.terrainEdge : layer === 'overlay' ? refs.terrainOverlay : refs.terrainFill;
}

function renderTerrainNode(refs, node, grid) {
  const g = svgEl('g', { 'data-id': node.id, class: 'terrain' });
  g.appendChild(terrainPath(node, grid));
  terrainLayerOf(refs, node).appendChild(g);
  return g;
}

// Redraw one terrain node in place during a brush stroke (the full render
// runs on commit). A node that appeared mid-stroke is added, one that was
// emptied and removed from the doc is dropped.
export function updateTerrainEl(refs, doc, id, grid) {
  const node = doc.nodes.find((n) => n.id === id);
  const g = refs.terrain.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!node) {
    g?.remove();
    return;
  }
  if (!g) {
    renderTerrainNode(refs, node, grid);
    return;
  }
  g.replaceChildren(terrainPath(node, grid));
}

// Brush footprint under the pointer (cells, or the edge a wall stroke would
// land on, or the edges a wall rectangle would outline) in the preview layer.
export function showBrush(refs, { cells, edge, edges }, grid) {
  const lines = edges ?? (edge ? [edge] : null);
  let d = '';
  if (cells) d = cellsPathD(cells, grid);
  else if (lines) d = edgesPathD(lines, grid);
  let p = refs.preview.querySelector('.brush-preview');
  if (!p) {
    p = svgEl('path', { class: 'brush-preview' });
    refs.preview.appendChild(p);
  }
  p.setAttribute('d', d);
  p.setAttribute('data-shape', cells ? 'cells' : 'edge');
  p.style.strokeWidth = lines ? grid.cellSize * 0.16 : '';
}

export function hideBrush(refs) {
  refs.preview.querySelector('.brush-preview')?.remove();
}

// Foreign JSON Canvas nodes (imported from other tools) render as labeled
// dashed boxes so the user sees them and can pan around them; they are kept
// in the document untouched.
function renderForeign(node) {
  const box = svgEl('rect', {
    class: 'foreign-box',
    x: 0,
    y: 0,
    width: node.width,
    height: node.height,
    rx: 4,
  });
  const label = svgEl('text', { class: 'foreign-label', x: 8, y: 20 });
  label.textContent = String(node.text ?? node.label ?? node.url ?? node.file ?? node.type ?? 'node').slice(0, 60);
  return [box, label];
}

export function render(refs, doc) {
  refs.images.replaceChildren();
  refs.terrainFill.replaceChildren();
  refs.terrainOverlay.replaceChildren();
  refs.terrainEdge.replaceChildren();
  refs.drawings.replaceChildren();
  refs.tokens.replaceChildren();
  refs.labels.replaceChildren();
  const ext = getExt(doc);
  const activeId = ext.combat.activeNodeId;

  for (const node of doc.nodes) {
    const kind = nodeKind(node);
    // reserve combatants (added to the fight but not yet dropped on the map)
    // live only in the tracker and the mat's Reserve pool — skip them here
    if (kind === 'token' && node[EXT]?.placed === false) continue;
    const g = svgEl('g', { 'data-id': node.id, transform: `translate(${node.x} ${node.y})` });
    if (kind === 'token') {
      g.classList.add('token');
      // whose turn it is (overlay.js gives it a yellow glow)
      if (node.id === activeId) g.classList.add('active-turn');
      g.append(...renderToken(node));
      refs.tokens.appendChild(g);
      refs.labels.appendChild(tokenLabel(node));
    } else if (kind === 'image') {
      g.classList.add('image');
      if (isLocked(node)) g.classList.add('locked');
      g.append(
        svgEl('image', {
          x: 0,
          y: 0,
          width: node.width,
          height: node.height,
          href: node.url,
          preserveAspectRatio: 'none',
        }),
      );
      refs.images.appendChild(g);
    } else if (kind === 'stroke') {
      g.append(...renderStroke(node));
      refs.drawings.appendChild(g);
    } else if (kind === 'terrain') {
      renderTerrainNode(refs, node, ext.grid);
    } else {
      g.append(...renderForeign(node));
      refs.drawings.appendChild(g);
    }
  }
}

// Cheap per-frame position update while dragging; render() re-syncs on commit.
// The token's name plate lives in the labels layer, and a selected image's
// frame in the selection layer, so drag those along too.
export function moveNodeEl(refs, id, x, y) {
  const g = refs.world.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (g) g.setAttribute('transform', `translate(${x} ${y})`);
  const label = refs.labels.querySelector(`[data-label-for="${CSS.escape(id)}"]`);
  if (label) label.setAttribute('transform', `translate(${x} ${y})`);
  const sel = refs.selection.querySelector(`[data-selection-for="${CSS.escape(id)}"]`);
  if (sel) sel.setAttribute('transform', `translate(${x} ${y})`);
}

// Per-frame box update while resizing an image (the handle drag); the node's
// content is drawn at the local origin, so only the transform and the
// <image> size change. render() re-syncs on commit.
export function resizeNodeEl(refs, id, box) {
  const g = refs.world.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!g) return;
  g.setAttribute('transform', `translate(${box.x} ${box.y})`);
  const image = g.querySelector('image');
  if (image) {
    image.setAttribute('width', box.width);
    image.setAttribute('height', box.height);
  }
}

// Selection frame around a node box, with the eight resize handles unless
// the node is locked (then the frame is dashed and there is nothing to
// grab). Handles are counter-scaled by the zoom so they keep a screen size;
// each visible square sits inside a larger transparent hit square (touch),
// both tagged data-handle / data-selection-for for the tools controller.
const HANDLE_SIZE = 10; // screen px
const HANDLE_HIT = 22;

const HANDLE_POS = {
  nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5],
  se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5],
};

export function renderSelection(refs, box, { zoom = 1, locked = false } = {}) {
  const g = svgEl('g', {
    class: `selection${locked ? ' locked' : ''}`,
    'data-selection-for': box.id,
    transform: `translate(${box.x} ${box.y})`,
  });
  const frame = svgEl('rect', {
    class: `sel-frame${locked ? ' locked' : ''}`,
    x: 0,
    y: 0,
    width: box.width,
    height: box.height,
    'stroke-width': 1.5 / zoom,
  });
  if (locked) frame.setAttribute('stroke-dasharray', `${6 / zoom} ${4 / zoom}`);
  g.appendChild(frame);
  if (!locked) {
    const size = HANDLE_SIZE / zoom;
    const hit = HANDLE_HIT / zoom;
    for (const handle of HANDLES) {
      const [fx, fy] = HANDLE_POS[handle];
      const cx = box.width * fx;
      const cy = box.height * fy;
      const common = { 'data-handle': handle, 'data-selection-for': box.id };
      g.append(
        svgEl('rect', { ...common, class: 'sel-hit', x: cx - hit / 2, y: cy - hit / 2, width: hit, height: hit }),
        svgEl('rect', {
          ...common,
          class: 'sel-handle',
          x: cx - size / 2,
          y: cy - size / 2,
          width: size,
          height: size,
          'stroke-width': 1.5 / zoom,
        }),
      );
    }
  }
  refs.selection.replaceChildren(g);
}

export function clearSelection(refs) {
  refs.selection.replaceChildren();
}

// Ruler overlay: a line with end ticks and a floating label. The label's
// font size is divided by the zoom so it stays readable at any scale (the
// ruler group lives inside the world transform).
export function showRuler(refs, x1, y1, x2, y2, label, zoom) {
  refs.ruler.replaceChildren(
    svgEl('line', { class: 'ruler-line', x1, y1, x2, y2 }),
    svgEl('circle', { class: 'ruler-end', cx: x1, cy: y1, r: 3 / zoom }),
    svgEl('circle', { class: 'ruler-end', cx: x2, cy: y2, r: 3 / zoom }),
  );
  const text = svgEl('text', {
    class: 'ruler-label',
    x: (x1 + x2) / 2,
    y: (y1 + y2) / 2 - 10 / zoom,
    'font-size': 14 / zoom,
    'text-anchor': 'middle',
  });
  text.textContent = label;
  refs.ruler.appendChild(text);
  refs.ruler.setAttribute('display', 'inline');
  const line = refs.ruler.querySelector('.ruler-line');
  line.setAttribute('stroke-width', 2 / zoom);
  line.setAttribute('stroke-dasharray', `${6 / zoom} ${4 / zoom}`);
}

export function hideRuler(refs) {
  refs.ruler.setAttribute('display', 'none');
  refs.ruler.replaceChildren();
}
