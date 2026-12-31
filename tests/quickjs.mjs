// Optional Windows smoke test. Run with the path to a DeskGlaze executable.
// Use only its QuickJS stdin/stdout bridge, with synthetic monitors.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { defaults, monitor, root, sprites } from './host.mjs';

if (!process.argv[2]) throw Error('Pass the path to deskglaze.exe');
const data = path.join(root, 'dist', 'quickjs-test');
fs.mkdirSync(data, { recursive: true });
const child = spawn(path.resolve(process.argv[2]), ['--plugin-host'], { windowsHide: true, cwd: root });
const done = once(child, 'exit');
const send = msg => child.stdin.write(JSON.stringify({ id: 'dock-train', ...msg }) + '\n');
const emit = (name, data) => send({ t: 'event', name, data });
let phase = 0, frames = 0;
const deadline = setTimeout(() => { child.kill(); }, 22000);
const stream = createInterface({ input: child.stdout });
try {
  send({ t: 'load', dir: root, file: 'main.js', data, api: 9, level: 9,
    lang: 'en', sets: { ...defaults, speed: '200' }, rev: 1, perms: ['layer', 'layout'] });
  const screens = [monitor(), monitor(1, { scale: 1.5 })];
  screens[0].dock.w = screens[1].dock.h = 480;
  screens[0].dock.plate = { x: 400, y: 920, w: 480, h: 64, radius: 26.88 };
  screens[1].dock.plate = { x: 11, y: 100, w: 64, h: 480, radius: 0 };
  for (const s of screens) s.dock.items = s.dock.items.slice(0, 7);
  emit('space', { ...screens[0], screens });
  const quarters = [new Set(), new Set()];
  const layers = new Map();
  for await (const line of stream) {
    const msg = JSON.parse(line);
    assert.notEqual(msg.t, 'error', line);
    if (msg.t !== 'layer') continue;
    if (msg.v) {
      assert.match(msg.name, /^train[01]$/);
      assert.equal(msg.v.hit, false);
      assert.ok(msg.v.draw.length > 0 && msg.v.draw.length <= 500);
      layers.set(msg.name, msg.v);
    } else layers.delete(msg.name);
    if (msg.name === 'train0' && msg.v) frames++;
    if (phase < 2 && msg.name.startsWith('train') && msg.v) {
      const i = Number(msg.name.slice(-1));
      const e = sprites(msg.v, 'engine')[0];
      assert.equal(e.dir, 1);
      const turn = (e.deg - i * 90 + 360) % 360;
      quarters[i].add(Math.floor(turn / 90));
      if (turn === 0 && quarters[i].has(3)) quarters[i].add(4);
    }
    if (phase === 0 && frames > 5 && layers.size === 2) {
      for (const l of layers.values()) assert.equal(l.level, 'desktop');
      emit('set', { top: '1' });
      phase++;
    } else if (phase === 1 && quarters.every(set => set.size === 5)) {
      emit('set', { route: 'shuttle' });
      phase++;
    } else if (phase === 2 && [...layers.values()].every(l => l.level === 'top') &&
      ['train0', 'train1'].every(k => sprites(layers.get(k), 'engine')[0].dir === -1)) {
      for (const [k, axis] of [['train0', 'x'], ['train1', 'y']]) {
        const layer = layers.get(k);
        assert.ok(sprites(layer, 'engine')[0][axis] < sprites(layer, 'amber')[0][axis]);
      }
      emit('space', monitor(0, { idle: true }));
      phase++;
    } else if (phase === 3 && !layers.size) {
      send({ t: 'unload' });
      child.stdin.end();
      phase++;
    }
  }
  assert.equal((await done)[0], 0);
  assert.equal(phase, 4);
  console.log('QuickJS passed. Two synthetic displays,', frames, 'train frames, top switch, full circuit, shuttle and cleanup.');
} finally {
  clearTimeout(deadline);
  if (child.exitCode === null) child.kill();
}
