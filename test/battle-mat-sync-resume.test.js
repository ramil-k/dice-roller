// Resuming a room end to end: startSync with the in-page hub, a fake socket
// standing in for the server and a stubbed browser (window, document,
// localStorage). Guards the rollback seen in live rooms: a device that was
// away resumed with its old encounter and pushed it back into the room as
// if it were fresh edits - every field changed since reverted, removed
// tokens came back.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import { EXT, emptyDoc, makeToken, serialize } from '../src/battle-mat/canvas-doc.js';
import { getStore } from '../src/battle-mat/store.js';
import { loadSyncBase, materializeDoc, pushDoc, saveSyncBase, startSync, stopSync } from '../src/battle-mat/sync.js';

class FakeWS {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.OPEN = 1;
    this.sent = [];
    FakeWS.instances.push(this);
  }
  send(bytes) {
    this.sent.push(bytes);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  serve(serverDoc) {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    syncProtocol.writeSyncStep2(enc, serverDoc);
    this.onmessage?.({ data: encoding.toUint8Array(enc) });
  }
}

const memoryStorage = () => {
  const data = new Map([['battle-mat-debug', 'off']]);
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
};

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 2000) => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout waiting for condition');
    await tick();
  }
};

const SERVER = 'https://sync.example';
let storage;

beforeAll(() => {
  storage = memoryStorage();
  const win = new EventTarget();
  win.location = { hash: '', origin: 'https://example.org', pathname: '/', search: '' };
  const doc = new EventTarget();
  doc.visibilityState = 'visible';
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('WebSocket', FakeWS);
  vi.stubGlobal('SharedWorker', undefined); // the in-page hub
});
afterAll(() => vi.unstubAllGlobals());

const token = (id, name, hp) => {
  const t = makeToken({ x: 64, y: 64, url: `${id}.png`, name, tokenKind: 'monster', hp, hpMax: hp });
  t.id = id;
  return t;
};

// The room on the server: what the away device last saw (`stale`), then the
// session went on - one monster hurt, another renamed and then removed.
const roomThatMovedOn = () => {
  const server = new Y.Doc();
  const start = emptyDoc();
  start.nodes.push(token('kharruk', 'Kharruk', 90), token('fierce', 'Fierce Kharruk', 90));
  pushDoc(server, start, null);
  const stale = materializeDoc(server);
  const renamed = structuredClone(stale);
  renamed.nodes.find((n) => n.id === 'kharruk')[EXT].name = 'Dapper Kharruk';
  renamed.nodes.find((n) => n.id === 'fierce')[EXT].hp = 39;
  pushDoc(server, renamed, stale);
  const removed = structuredClone(renamed);
  removed.nodes = removed.nodes.filter((n) => n.id !== 'kharruk');
  pushDoc(server, removed, renamed);
  return { server, stale };
};

const resume = async (key, room, server) => {
  FakeWS.instances.length = 0;
  const session = startSync(key, { server: SERVER, room });
  await until(() => FakeWS.instances.some((ws) => ws.url.endsWith(`/ws/${room}`)));
  const ws = FakeWS.instances.find((w) => w.url.endsWith(`/ws/${room}`));
  ws.open();
  ws.serve(server);
  expect(await session.whenReady).toBe(true);
  return session;
};

describe('resuming a room on a device that was away', () => {
  it('takes the room as it is, without reverting it to the old local encounter', async () => {
    const key = 'resume-away';
    const room = 'hazy-lynx-1001';
    const { server, stale } = roomThatMovedOn();
    // the device's storage as it was left: the encounter and its sync base
    storage.setItem(key, serialize(stale));
    saveSyncBase(key, room, stale, storage);
    const store = getStore(key, { storage });

    const session = await resume(key, room, server);
    const replica = materializeDoc(session.ydoc);
    expect(replica.nodes.map((n) => n.id)).toEqual(['fierce']);
    expect(replica.nodes[0][EXT].hp).toBe(39);
    expect(store.doc.nodes.map((n) => n.id)).toEqual(['fierce']);
    expect(store.doc.nodes[0][EXT].hp).toBe(39);
    // the base on disk follows the room now
    expect(loadSyncBase(key, room, storage).nodes.map((n) => n.id)).toEqual(['fierce']);
    stopSync(key);
  });

  it('pushes the edits the device made while away', async () => {
    const key = 'resume-edits';
    const room = 'hazy-lynx-1002';
    const { server, stale } = roomThatMovedOn();
    const local = structuredClone(stale);
    local.nodes.find((n) => n.id === 'fierce').x = 640; // moved offline
    storage.setItem(key, serialize(local));
    saveSyncBase(key, room, stale, storage);
    getStore(key, { storage });

    const session = await resume(key, room, server);
    const replica = materializeDoc(session.ydoc);
    expect(replica.nodes.map((n) => n.id)).toEqual(['fierce']);
    expect(replica.nodes[0].x).toBe(640);
    expect(replica.nodes[0][EXT].hp).toBe(39);
    stopSync(key);
  });

  it('adopts the room when the device has no sync base for it', async () => {
    const key = 'resume-nobase';
    const room = 'hazy-lynx-1003';
    const { server, stale } = roomThatMovedOn();
    storage.setItem(key, serialize(stale));
    saveSyncBase(key, 'other-room-0001', stale, storage);
    const store = getStore(key, { storage });

    const session = await resume(key, room, server);
    expect(materializeDoc(session.ydoc).nodes.map((n) => n.id)).toEqual(['fierce']);
    expect(store.doc.nodes[0][EXT].hp).toBe(39);
    stopSync(key);
  });
});
