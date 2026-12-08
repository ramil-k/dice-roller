// The sync bridge: plain JSON Canvas doc <-> Y.Doc. Pure logic - no network,
// replication is simulated by exchanging Yjs updates between two docs.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { EXT, emptyDoc, makeImage, makeToken, paintCells, paintEdges, terrainNode } from '../src/battle-mat/canvas-doc.js';
import {
  createYHistory,
  dataImageNodes,
  displayName,
  hasContent,
  imageUrl,
  isDataImage,
  loadSyncBase,
  materializeDoc,
  mergeLocalEdits,
  parseRoomHash,
  pushDoc,
  saveSyncBase,
  syncBaseKey,
} from '../src/battle-mat/sync.js';

const sampleDoc = () => {
  const doc = emptyDoc();
  const a = makeToken({ x: 64, y: 64, url: 'a.png', name: 'Bakhit', hp: 12, hpMax: 12 });
  a.id = 'tok-a';
  const b = makeToken({ x: 128, y: 0, url: 'b.png', name: 'Goblin', tokenKind: 'monster', hp: 7 });
  b.id = 'tok-b';
  const map = makeImage({ x: 0, y: 0, width: 800, height: 600, url: 'map.png' });
  map.id = 'img-map';
  doc.nodes.push(a, b, map);
  doc[EXT].grid.cellSize = 50;
  doc[EXT].combat.round = 3;
  return doc;
};

const replicate = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
const syncBoth = (y1, y2) => {
  replicate(y1, y2);
  replicate(y2, y1);
};

describe('battle-mat sync bridge', () => {
  it('round-trips a doc through the Y.Doc', () => {
    const doc = sampleDoc();
    const ydoc = new Y.Doc();
    expect(hasContent(ydoc)).toBe(false);
    pushDoc(ydoc, doc, null);
    expect(hasContent(ydoc)).toBe(true);

    const out = materializeDoc(ydoc, { viewport: { x: 5, y: 6, zoom: 2 } });
    expect(out.nodes.map((n) => n.id)).toEqual(['tok-a', 'tok-b', 'img-map']);
    expect(out.nodes[0][EXT].name).toBe('Bakhit');
    expect(out.nodes[0].x).toBe(64);
    expect(out[EXT].grid.cellSize).toBe(50);
    expect(out[EXT].combat.round).toBe(3);
    expect(out[EXT].viewport).toEqual({ x: 5, y: 6, zoom: 2 }); // caller's, not synced
  });

  it('merges concurrent edits to different fields without losing either', () => {
    const y1 = new Y.Doc();
    const y2 = new Y.Doc();
    const base = sampleDoc();
    pushDoc(y1, base, null);
    replicate(y1, y2);

    // replica 1 moves tok-a; replica 2 damages tok-b - concurrently
    const doc1 = materializeDoc(y1, {});
    const moved = structuredClone(doc1);
    moved.nodes.find((n) => n.id === 'tok-a').x = 640;
    pushDoc(y1, moved, doc1);

    const doc2 = materializeDoc(y2, {});
    const hurt = structuredClone(doc2);
    hurt.nodes.find((n) => n.id === 'tok-b')[EXT].hp = 1;
    pushDoc(y2, hurt, doc2);

    syncBoth(y1, y2);
    for (const y of [y1, y2]) {
      const out = materializeDoc(y, {});
      expect(out.nodes.find((n) => n.id === 'tok-a').x).toBe(640);
      expect(out.nodes.find((n) => n.id === 'tok-b')[EXT].hp).toBe(1);
    }
  });

  it('propagates deletions and added nodes', () => {
    const y1 = new Y.Doc();
    const y2 = new Y.Doc();
    const base = sampleDoc();
    pushDoc(y1, base, null);
    replicate(y1, y2);

    const doc1 = materializeDoc(y1, {});
    const removed = structuredClone(doc1);
    removed.nodes = removed.nodes.filter((n) => n.id !== 'tok-b');
    pushDoc(y1, removed, doc1);

    const doc2 = materializeDoc(y2, {});
    const added = structuredClone(doc2);
    const c = makeToken({ x: 0, y: 0, url: 'c.png', name: 'Wolf' });
    c.id = 'tok-c';
    added.nodes.push(c);
    pushDoc(y2, added, doc2);

    syncBoth(y1, y2);
    const ids = materializeDoc(y1, {}).nodes.map((n) => n.id);
    expect(ids).toContain('tok-c');
    expect(ids).not.toContain('tok-b');
  });

  it('a peer that receives a deletion does not resurrect the node on its next push', () => {
    const y1 = new Y.Doc();
    const y2 = new Y.Doc();
    const base = sampleDoc();
    pushDoc(y1, base, null);
    replicate(y1, y2);
    const doc1 = materializeDoc(y1, {});
    const doc2 = materializeDoc(y2, {}); // replica 2's synced snapshot

    // replica 1 removes tok-b; the deletion reaches replica 2
    const removed = structuredClone(doc1);
    removed.nodes = removed.nodes.filter((n) => n.id !== 'tok-b');
    pushDoc(y1, removed, doc1);
    replicate(y1, y2);

    // replica 2 pushes its (still old) plain doc before materializing the
    // remote change - exactly what the live bridge does on every remote update.
    // Its own pending edit to tok-a must go through; tok-b must stay gone.
    const stale = structuredClone(doc2);
    stale.nodes.find((n) => n.id === 'tok-a')[EXT].hp = 3;
    const ops = [];
    pushDoc(y2, stale, doc2, ops);
    expect(ops.some((op) => op.startsWith('add node'))).toBe(false);

    syncBoth(y1, y2);
    for (const y of [y1, y2]) {
      const out = materializeDoc(y, {});
      expect(out.nodes.map((n) => n.id)).toEqual(['tok-a', 'img-map']);
      expect(out.nodes[0][EXT].hp).toBe(3);
    }
  });

  it('keeps node order stable across replicas via ext.seq', () => {
    const y1 = new Y.Doc();
    const doc = sampleDoc();
    pushDoc(y1, doc, null);
    // seq was assigned back into the plain doc
    expect(doc.nodes.map((n) => n[EXT].seq)).toEqual([1, 2, 3]);

    const y2 = new Y.Doc();
    replicate(y1, y2);
    expect(materializeDoc(y2, {}).nodes.map((n) => n.id)).toEqual(['tok-a', 'tok-b', 'img-map']);
  });

  it('meta edits merge with node edits', () => {
    const y1 = new Y.Doc();
    const y2 = new Y.Doc();
    const base = sampleDoc();
    pushDoc(y1, base, null);
    replicate(y1, y2);

    const doc1 = materializeDoc(y1, {});
    const next1 = structuredClone(doc1);
    next1[EXT].combat.round = 4;
    next1[EXT].combat.activeNodeId = 'tok-b';
    pushDoc(y1, next1, doc1);

    const doc2 = materializeDoc(y2, {});
    const next2 = structuredClone(doc2);
    next2[EXT].grid.cellSize = 70;
    pushDoc(y2, next2, doc2);

    syncBoth(y1, y2);
    const out = materializeDoc(y2, {});
    expect(out[EXT].combat.round).toBe(4);
    expect(out[EXT].combat.activeNodeId).toBe('tok-b');
    expect(out[EXT].grid.cellSize).toBe(70);
  });

  it('image lock and size are separate fields: a lock and a resize merge', () => {
    const y1 = new Y.Doc();
    const y2 = new Y.Doc();
    const base = sampleDoc();
    pushDoc(y1, base, null);
    replicate(y1, y2);

    // replica 1 pins the map down while replica 2 is still resizing it
    const doc1 = materializeDoc(y1, {});
    const locked = structuredClone(doc1);
    locked.nodes.find((n) => n.id === 'img-map')[EXT].locked = true;
    pushDoc(y1, locked, doc1);

    const doc2 = materializeDoc(y2, {});
    const resized = structuredClone(doc2);
    Object.assign(resized.nodes.find((n) => n.id === 'img-map'), { x: -40, y: -30, width: 1000, height: 750 });
    pushDoc(y2, resized, doc2);

    syncBoth(y1, y2);
    for (const y of [y1, y2]) {
      const img = materializeDoc(y, {}).nodes.find((n) => n.id === 'img-map');
      expect(img[EXT].locked).toBe(true);
      expect([img.x, img.y, img.width, img.height]).toEqual([-40, -30, 1000, 750]);
    }

    // unlocking deletes the key rather than writing false
    const doc1b = materializeDoc(y1, {});
    const unlocked = structuredClone(doc1b);
    delete unlocked.nodes.find((n) => n.id === 'img-map')[EXT].locked;
    pushDoc(y1, unlocked, doc1b);
    replicate(y1, y2);
    const img2 = materializeDoc(y2, {}).nodes.find((n) => n.id === 'img-map');
    expect('locked' in img2[EXT]).toBe(false);
  });
});

describe('resume merge (local edits since the sync base go into the room)', () => {
  // the room as it evolved while this tab was away: a peer moved tok-b and
  // removed img-map (a replica of what the tab last synced, not a rebuild)
  const roomAfterOffline = (synced) => {
    const room = new Y.Doc();
    replicate(synced, room);
    room.getMap('nodes').get('tok-b').set('x', 999);
    room.getMap('nodes').delete('img-map');
    return room;
  };

  it('re-applies the edits made while away and keeps the peers\' changes', () => {
    const ydoc = new Y.Doc();
    pushDoc(ydoc, sampleDoc(), null); // what this tab last synced
    const room = roomAfterOffline(ydoc);
    const baseline = materializeDoc(ydoc);
    // offline: the DM hurt Bakhit and added a goblin
    const local = structuredClone(baseline);
    local.nodes.find((n) => n.id === 'tok-a')[EXT].hp = 3;
    const g = makeToken({ x: 0, y: 128, url: 'g.png', name: 'Goblin 2', tokenKind: 'monster', hp: 7 });
    g.id = 'tok-g';
    local.nodes.push(g);

    expect(mergeLocalEdits(ydoc, local, baseline)).toBe(true);
    syncBoth(ydoc, room);
    const merged = materializeDoc(ydoc);
    const ids = merged.nodes.map((n) => n.id);
    expect(ids).toContain('tok-g');
    expect(ids).not.toContain('img-map'); // the peer's deletion stands
    expect(merged.nodes.find((n) => n.id === 'tok-a')[EXT].hp).toBe(3);
    expect(merged.nodes.find((n) => n.id === 'tok-b').x).toBe(999);
  });

  it('pushes nothing when there is nothing new', () => {
    const ydoc = new Y.Doc();
    pushDoc(ydoc, sampleDoc(), null);
    const baseline = materializeDoc(ydoc);
    const ops = [];
    expect(mergeLocalEdits(ydoc, structuredClone(baseline), baseline, ops)).toBe(true);
    expect(ops).toEqual([]);
  });

  it('does not wipe a room from an emptied local encounter', () => {
    const ydoc = new Y.Doc();
    pushDoc(ydoc, sampleDoc(), null);
    const baseline = materializeDoc(ydoc);
    expect(mergeLocalEdits(ydoc, emptyDoc(), baseline)).toBe(false);
    expect(ydoc.getMap('nodes').size).toBe(3);
  });

  it('seeds an empty room from the local encounter (a freshly created room)', () => {
    const ydoc = new Y.Doc();
    const baseline = materializeDoc(ydoc);
    expect(mergeLocalEdits(ydoc, sampleDoc(), baseline)).toBe(true);
    expect(ydoc.getMap('nodes').size).toBe(3);
    expect(ydoc.getMap('meta').get('grid.cellSize')).toBe(50);
  });

  it('seeds an empty room without a sync base too', () => {
    const ydoc = new Y.Doc();
    expect(mergeLocalEdits(ydoc, sampleDoc(), null)).toBe(true);
    expect(ydoc.getMap('nodes').size).toBe(3);
  });

  // The rollback seen in the rooms: a device last in the room a week ago
  // resumes with its week-old encounter. The room moved on meanwhile - a
  // token was hurt, another one renamed and then removed.
  const roomMovedOn = () => {
    const ydoc = new Y.Doc();
    pushDoc(ydoc, sampleDoc(), null);
    const stale = materializeDoc(ydoc); // what the away device last saw
    const later = structuredClone(stale);
    later.nodes.find((n) => n.id === 'tok-a')[EXT].hp = 2;
    later.nodes.find((n) => n.id === 'tok-b')[EXT].name = 'Goblin boss';
    pushDoc(ydoc, later, stale);
    const removed = structuredClone(later);
    removed.nodes = removed.nodes.filter((n) => n.id !== 'tok-b');
    pushDoc(ydoc, removed, later);
    return { ydoc, stale };
  };

  it('does not revert the room from a device that was away', () => {
    const { ydoc, stale } = roomMovedOn();
    const ops = [];
    const before = Y.encodeStateVector(ydoc);
    expect(mergeLocalEdits(ydoc, structuredClone(stale), stale, ops)).toBe(true);
    expect(ops).toEqual(['node tok-b removed remotely - not re-added']);
    expect(Y.encodeStateVector(ydoc)).toEqual(before); // nothing written
    const room = materializeDoc(ydoc);
    expect(room.nodes.map((n) => n.id)).not.toContain('tok-b');
    expect(room.nodes.find((n) => n.id === 'tok-a')[EXT].hp).toBe(2);
  });

  it('keeps the away device\'s own edits on a field the room did not touch', () => {
    const { ydoc, stale } = roomMovedOn();
    const local = structuredClone(stale);
    local.nodes.find((n) => n.id === 'tok-a').x = 640;
    expect(mergeLocalEdits(ydoc, local, stale)).toBe(true);
    const room = materializeDoc(ydoc);
    const a = room.nodes.find((n) => n.id === 'tok-a');
    expect(a.x).toBe(640);
    expect(a[EXT].hp).toBe(2);
    expect(room.nodes.map((n) => n.id)).not.toContain('tok-b');
  });

  it('adopts a room with content when there is no sync base', () => {
    const { ydoc, stale } = roomMovedOn();
    const ops = [];
    expect(mergeLocalEdits(ydoc, structuredClone(stale), null, ops)).toBe(false);
    expect(ops).toHaveLength(1);
    const room = materializeDoc(ydoc);
    expect(room.nodes.map((n) => n.id)).not.toContain('tok-b');
    expect(room.nodes.find((n) => n.id === 'tok-a')[EXT].hp).toBe(2);
  });
});

describe('sync base storage', () => {
  const memoryStorage = () => {
    const data = new Map();
    return {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
      data,
    };
  };

  it('returns the base saved for the same room only', () => {
    const storage = memoryStorage();
    const doc = sampleDoc();
    expect(saveSyncBase('enc', 'brave-otter-4821', doc, storage)).toBe(true);
    expect(loadSyncBase('enc', 'brave-otter-4821', storage)).toEqual(JSON.parse(JSON.stringify(doc)));
    expect(loadSyncBase('enc', 'other-room-0000', storage)).toBe(null);
    expect(loadSyncBase('other-enc', 'brave-otter-4821', storage)).toBe(null);
  });

  it('drops the old base when a write fails', () => {
    const storage = memoryStorage();
    saveSyncBase('enc', 'brave-otter-4821', sampleDoc(), storage);
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(saveSyncBase('enc', 'brave-otter-4821', sampleDoc(), storage)).toBe(false);
    expect(storage.data.has(syncBaseKey('enc'))).toBe(false);
    expect(loadSyncBase('enc', 'brave-otter-4821', storage)).toBe(null);
  });

  it('ignores a corrupt base', () => {
    const storage = memoryStorage();
    storage.setItem(syncBaseKey('enc'), '{not json');
    expect(loadSyncBase('enc', 'brave-otter-4821', storage)).toBe(null);
  });
});

describe('images by link', () => {
  it('finds only the nodes whose picture is still inline', () => {
    const doc = sampleDoc();
    const inline = makeImage({ x: 0, y: 0, width: 10, height: 10, url: 'data:image/png;base64,AAAA' });
    inline.id = 'img-inline';
    const tokenInline = makeToken({ x: 0, y: 0, url: 'data:image/jpeg;base64,BBBB', name: 'Selfie' });
    tokenInline.id = 'tok-inline';
    doc.nodes.push(inline, tokenInline);
    expect(dataImageNodes(doc).map((n) => n.id)).toEqual(['img-inline', 'tok-inline']);
    expect(dataImageNodes({ nodes: [] })).toEqual([]);
    expect(isDataImage('https://x/y.png')).toBe(false);
    expect(isDataImage('data:text/plain,hi')).toBe(false);
    expect(isDataImage(undefined)).toBe(false);
  });

  it('builds the image URL from the server base and the returned path', () => {
    expect(imageUrl('https://sync.example:9443', '/rooms/brave-otter-4821/images/abc.png')).toBe(
      'https://sync.example:9443/rooms/brave-otter-4821/images/abc.png',
    );
    expect(imageUrl('https://sync.example:9443/', '/rooms/r/images/a.jpg')).toBe('https://sync.example:9443/rooms/r/images/a.jpg');
  });
});

describe('invite-link hash', () => {
  it('parses valid room hashes', () => {
    expect(parseRoomHash('#bm-room=brave-otter-4821')).toBe('brave-otter-4821');
    expect(parseRoomHash('#bm-room=silent-basilisk-8900')).toBe('silent-basilisk-8900');
    expect(parseRoomHash('#bm-room=%20brave-otter-4821%20')).toBe('brave-otter-4821');
  });

  it('rejects anything else', () => {
    for (const bad of ['', '#', '#toc-anchor', '#bm-room=', '#bm-room=UPPER-case-1234', '#bm-room=a-b-12', '#bm-room=../etc', null, undefined]) {
      expect(parseRoomHash(bad)).toBe(null);
    }
  });
});

describe('player display name', () => {
  const adjectives = ['Reckless', 'Sneaky'];

  it('prefixes the name with the adjective picked by client id', () => {
    expect(displayName('Ramil', 1, { adjectives })).toBe('Sneaky Ramil');
  });

  it('shows the generic word in place of a missing name', () => {
    expect(displayName(null, 0, { adjectives, word: 'игрок' })).toBe('Reckless игрок');
    expect(displayName('   ', 0, { adjectives, word: 'игрок' })).toBe('Reckless игрок');
    expect(displayName(null, 0, { adjectives })).toBe('Reckless Player');
  });

  it('is stable for the same seed across connections', () => {
    const seed = 123456789;
    expect(displayName('Ramil', seed, { adjectives })).toBe(displayName('Ramil', seed, { adjectives }));
    expect(displayName(null, seed, { adjectives, word: 'Player' })).toBe(displayName(null, seed, { adjectives, word: 'Player' }));
  });

  it('numbers nameless players when there are no adjectives', () => {
    expect(displayName(null, 5, { word: 'игрок' })).toBe('игрок 15');
    expect(displayName('Ramil', 5)).toBe('Ramil');
  });

  it('round-trips terrain nodes and merges painting of different materials', () => {
    const grid = { cellSize: 64, offsetX: 0, offsetY: 0 };
    const base = sampleDoc();
    paintCells(base, 'grass', [[0, 0], [1, 0]], grid);
    paintEdges(base, 'wall', [[2, 2, 'n']], grid);
    const y1 = new Y.Doc();
    const y2 = new Y.Doc();
    pushDoc(y1, base, null);
    replicate(y1, y2);

    const out = materializeDoc(y2, {});
    expect(terrainNode(out, 'grass')[EXT].cells).toEqual([[0, 0], [1, 0]]);
    expect(terrainNode(out, 'wall')[EXT].edges).toEqual([[2, 2, 'n']]);

    // peer 1 paints water, peer 2 extends the grass: both survive the merge
    // (structuredClone: like the bridge's snapshot, since materializeDoc
    // hands out the arrays stored in the Y.Doc by reference)
    const prev1 = materializeDoc(y1, {});
    const d1 = structuredClone(prev1);
    paintCells(d1, 'water', [[5, 5]], grid);
    pushDoc(y1, d1, prev1);
    const prev2 = materializeDoc(y2, {});
    const d2 = structuredClone(prev2);
    paintCells(d2, 'grass', [[2, 0]], grid);
    pushDoc(y2, d2, prev2);
    syncBoth(y1, y2);
    const merged = materializeDoc(y1, {});
    expect(terrainNode(merged, 'water')[EXT].cells).toEqual([[5, 5]]);
    expect(terrainNode(merged, 'grass')[EXT].cells).toEqual([[0, 0], [1, 0], [2, 0]]);
  });
});

describe('undo in a room (Y.UndoManager over local transactions)', () => {
  const tokA = (y) => materializeDoc(y, {}).nodes.find((n) => n.id === 'tok-a');
  const tokB = (y) => materializeDoc(y, {}).nodes.find((n) => n.id === 'tok-b');

  // two replicas of a seeded room; the history is created after the seed,
  // as the session does, so seeding is not a step
  const room = () => {
    const y1 = new Y.Doc();
    const y2 = new Y.Doc();
    pushDoc(y1, sampleDoc(), null);
    replicate(y1, y2);
    const history = createYHistory(y1, { captureTimeout: 0 });
    return { y1, y2, history };
  };

  it('reverts only this client\'s edit, keeping a peer\'s concurrent edit to the same document', () => {
    const { y1, y2, history } = room();
    expect(history.canUndo()).toBe(false);

    const doc1 = materializeDoc(y1, {});
    const moved = structuredClone(doc1);
    moved.nodes.find((n) => n.id === 'tok-a').x = 640;
    pushDoc(y1, moved, doc1);
    expect(history.canUndo()).toBe(true);

    const doc2 = materializeDoc(y2, {});
    const hurt = structuredClone(doc2);
    hurt.nodes.find((n) => n.id === 'tok-b')[EXT].hp = 1;
    pushDoc(y2, hurt, doc2);

    syncBoth(y1, y2);
    expect(tokA(y1).x).toBe(640);
    expect(tokB(y1)[EXT].hp).toBe(1);

    expect(history.undo()).toBe(true);
    syncBoth(y1, y2);
    for (const y of [y1, y2]) {
      expect(tokA(y).x).toBe(64); // our move undone everywhere
      expect(tokB(y)[EXT].hp).toBe(1); // the peer's edit untouched
    }
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
    history.redo();
    syncBoth(y1, y2);
    expect(tokA(y2).x).toBe(640);
  });

  it('a peer\'s edits are not undoable from here', () => {
    const { y1, y2, history } = room();
    const doc2 = materializeDoc(y2, {});
    const hurt = structuredClone(doc2);
    hurt.nodes.find((n) => n.id === 'tok-b')[EXT].hp = 1;
    pushDoc(y2, hurt, doc2);
    syncBoth(y1, y2);
    expect(tokB(y1)[EXT].hp).toBe(1);
    expect(history.canUndo()).toBe(false);
    expect(history.undo()).toBe(false);
    expect(tokB(y1)[EXT].hp).toBe(1);
  });

  it('undoes a local node addition while a peer\'s concurrent addition stays', () => {
    const { y1, y2, history } = room();
    const doc1 = materializeDoc(y1, {});
    const withMine = structuredClone(doc1);
    const mine = makeToken({ x: 0, y: 256, url: 'm.png', name: 'Mine' });
    mine.id = 'tok-mine';
    withMine.nodes.push(mine);
    pushDoc(y1, withMine, doc1);

    const doc2 = materializeDoc(y2, {});
    const withTheirs = structuredClone(doc2);
    const theirs = makeToken({ x: 256, y: 256, url: 't.png', name: 'Theirs' });
    theirs.id = 'tok-theirs';
    withTheirs.nodes.push(theirs);
    pushDoc(y2, withTheirs, doc2);

    syncBoth(y1, y2);
    expect(materializeDoc(y1, {}).nodes.map((n) => n.id)).toContain('tok-mine');

    history.undo();
    syncBoth(y1, y2);
    for (const y of [y1, y2]) {
      const ids = materializeDoc(y, {}).nodes.map((n) => n.id);
      expect(ids).not.toContain('tok-mine');
      expect(ids).toContain('tok-theirs');
    }
  });

  it('reports stack changes and runs the pre-undo hook', () => {
    const { y1, history } = room();
    const changes = [];
    const off = history.onChange(() => changes.push(history.canUndo()));
    const doc1 = materializeDoc(y1, {});
    const edited = structuredClone(doc1);
    edited[EXT].combat.round = 9;
    pushDoc(y1, edited, doc1);
    expect(changes).toEqual([true]);
    history.undo(); // popped from undo, pushed onto redo - one or two events
    expect(changes.length).toBeGreaterThanOrEqual(2);
    expect(changes.at(-1)).toBe(false);
    expect(materializeDoc(y1, {})[EXT].combat.round).toBe(3);
    off();
    const seen = changes.length;
    history.redo();
    expect(changes).toHaveLength(seen);

    let flushed = 0;
    const hooked = createYHistory(y1, { beforeUndo: () => flushed++ });
    hooked.undo();
    hooked.redo();
    expect(flushed).toBe(2);
    hooked.destroy();
    history.destroy();
  });
});
