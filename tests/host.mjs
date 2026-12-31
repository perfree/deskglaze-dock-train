// Minimal event bridge with a manual clock, no DOM or timers in real time.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export const root = path.resolve(import.meta.dirname, '..');
const code = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const ini = fs.readFileSync(path.join(root, 'plugin.ini'), 'utf8');
export const defaults = Object.fromEntries(Array.from(ini.matchAll(/^set=(\w+)\s*\|[^|]+\|\s*(.+)$/gm),
  ([, k, def]) => {
    const [kind, ...args] = def.trim().split(/\s+/);
    return [k, kind === 'choice' ? def.split(';')[0].split(':')[1] : kind === 'slider' ? args[3] : args[0]];
  }));

export function monitor(pos = 0, overrides = {}) {
  const side = pos === 1 || pos === 2;
  const dock = [
    { x: 400, y: 920, w: 800, h: 80 },
    { x: 0, y: 100, w: 80, h: 800 },
    { x: 1520, y: 100, w: 80, h: 800 },
    { x: 400, y: 0, w: 800, h: 80 },
  ][pos];
  dock.pos = pos;
  dock.items = Array.from({ length: 12 }, (_, i) => ({
    x: side ? (pos === 1 ? 20 : 1532) : 425 + i * 63,
    y: side ? 125 + i * 63 : (pos === 0 ? 927 : 18),
    w: 48, h: 48, kind: 'app', id: i,
  }));
  return { w: 1600, h: 1000, id: 'screen-' + pos, home: pos === 0, scale: 1, dock, ...overrides };
}

export function host(settings = {}, lang = 'zh', store = {}) {
  const layers = new Map(), events = new Map(), timers = new Map(), counts = new Map();
  let now = 1e6, id = 0, seed = 123;
  const desk = {
    lang, settings: { ...defaults, ...settings },
    on: (k, f) => events.set(k, f),
    bar(v) { desk.item = v; }, menu(v) { desk.items = v; },
    storage: { get: (k, d) => store[k] ?? d, set: (k, v) => { store[k] = v; } },
    layer(name, patch) {
      if (!patch) return layers.delete(name);
      const l = { ...layers.get(name), ...patch };
      assert.equal(l.hit, false);
      assert.ok(['desktop', 'top'].includes(l.level));
      assert.ok([l.x, l.y, l.w, l.h].every(Number.isFinite) && l.w > 0 && l.h > 0);
      assert.ok(l.draw.length > 0 && l.draw.length <= 500);
      for (const op of l.draw) {
        assert.doesNotMatch(op, /NaN|undefined|Infinity/);
        const [kind, ...p] = op.split(' ');
        const n = { circle: 3, line: 5, sprite: 7 }[kind];
        assert.equal(p.length, kind === 'sprite' ? 9 : n + 1);
        assert.ok(p.slice(0, n).every(a => Number.isFinite(+a) && Math.abs(+a) <= 4000));
        if (kind === 'sprite') {
          assert.ok(Number.isFinite(+p[8]) && +p[2] !== 0 && p[3] > 0 && p.slice(4, 7).join(' ') === '1 1 0');
          assert.match(p[7], /^(engine|driver|teal|amber)\.png$/);
        } else assert.match(p[n], /^#[a-f0-9]{6}([a-f0-9]{2})?$/i);
      }
      layers.set(name, l);
      counts.set(name, (counts.get(name) ?? 0) + 1);
      assert.ok(layers.size <= 16);
    },
  };
  const randomMath = Object.create(Math);
  randomMath.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  vm.runInNewContext(code, {
    desk, Date: { now: () => now }, Math: randomMath,
    setTimeout(f, ms) {
      assert.equal(timers.size, 0, 'one shared timer');
      timers.set(++id, { at: now + Math.max(ms, 1), f });
      return id;
    },
    clearTimeout: i => timers.delete(i),
  }, { filename: 'main.js' });
  return {
    desk, layers, counts, store, timers,
    emit(k, v) { if (k === 'set') Object.assign(desk.settings, v); events.get(k)(v); },
    act(act) { this.emit('act', { act }); },
    run(ms) {
      const end = now + ms;
      while (timers.size) {
        const [i, t] = timers.entries().next().value;
        if (t.at > end) break;
        now = t.at;
        timers.delete(i);
        t.f();
      }
      now = end;
    },
  };
}

export function sprites(l, file) {
  return l.draw.filter(op => op.includes(' ' + file + '.png ')).map(op => {
    const [, x, y, w, h, , , , , deg] = op.split(' ').map(Number);
    return { x: l.x + x + Math.abs(w) / 2, y: l.y + y + h / 2, w: Math.abs(w), h, dir: Math.sign(w), deg };
  });
}
