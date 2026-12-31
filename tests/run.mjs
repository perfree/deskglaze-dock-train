import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { host, monitor, root, sprites } from './host.mjs';

const engine = (h, i = 0) => sprites(h.layers.get('train' + i), 'engine')[0];
const red = h => h.layers.get('rail0').draw.some(op => op.endsWith('#FD3324'));
const puffs = h => h.layers.get('train0').draw.filter(op => op.includes('#FFFFFF')).length;
const empty = h => {
  assert.equal(h.timers.size, 0);
  assert.equal(h.layers.size, 0);
};

test('manifest, transparent body dimensions and store art', () => {
  const ini = fs.readFileSync(path.join(root, 'plugin.ini'), 'utf8');
  assert.match(ini, /^api=9$/m);
  assert.match(ini, /^permissions=layer,layout$/m);
  assert.match(ini, /^set=top \| 始终置顶 \| switch 0$/m);
  assert.match(ini, /^set.en=top \| Always on top \| switch 0$/m);
  for (const [file, w, h] of [['engine', 384, 200], ['teal', 288, 160], ['amber', 288, 160], ['driver', 112, 112], ['icon', 144, 144]]) {
    const bytes = fs.readFileSync(path.join(root, file + '.png'));
    assert.equal(bytes.readUInt32BE(16), w);
    assert.equal(bytes.readUInt32BE(20), h);
    assert.equal(bytes[25], 6, 'RGBA expected');
    if (file === 'icon') assert.ok(bytes.length <= 65536);
  }
  const preview = fs.readFileSync(path.join(root, 'preview.jpg'));
  assert.ok(preview.length <= 400 * 1024);
  const sof = preview.indexOf(Buffer.from([255, 192]));
  assert.ok(sof > 0 && preview.readUInt16BE(sof + 7) === 2 * preview.readUInt16BE(sof + 5));
});

test('four orientations, mixed DPI, wheel contacts, main monitor and unplug', () => {
  const h = host();
  const screens = [0, 1, 2, 3].map(i => monitor(i, { scale: 1 + i * .25, left: i * -2560 }));
  h.emit('space', { screens });
  h.run(1100);
  assert.equal(h.timers.size, 1);
  assert.equal(h.layers.size, 8);
  for (let i = 0; i < 4; i++) {
    const l = h.layers.get('train' + i), rail = h.layers.get('rail' + i);
    const e = engine(h, i);
    assert.equal(l.screen, screens[i].id);
    assert.equal(e.deg, [0, 90, 270, 180][i]);
    assert.equal(e.h, 48);
    assert.equal(sprites(l, 'teal').length + sprites(l, 'amber').length, 2);
    const top = rail.draw.find(op => op.endsWith('#DFE9F3')).split(' ').map(Number);
    const wheels = sprites(l, 'driver');
    assert.equal(wheels.length, 3);
    for (const w of wheels) {
      const clearance = i === 1 || i === 2 ? Math.abs(rail.x + top[1] - w.x) : Math.abs(rail.y + top[2] - w.y);
      assert.ok(Math.abs(clearance - w.w / 2) < .3, 'tyres must touch the rail');
    }
    assert.ok([e.y < 920, e.x > 80, e.x < 1520, e.y > 80][i]);
  }
  for (const top of ['1', '0']) {
    h.emit('set', { top });
    h.run(80);
    for (const l of h.layers.values()) assert.equal(l.level, top === '1' ? 'top' : 'desktop');
    assert.equal(h.layers.size, 8);
  }
  h.emit('space', { screens: [screens[3], screens[0]] });
  assert.equal(h.layers.size, 4);
  h.emit('set', { screens: 'home' });
  assert.equal(h.layers.size, 2);
  for (const l of h.layers.values()) assert.equal(l.screen, screens[0].id);
  h.emit('space', { screens: [screens[1]] });
  assert.equal(h.layers.size, 2);
  for (const l of h.layers.values()) assert.equal(l.screen, screens[1].id);
  h.emit('unload');
  empty(h);
});

test('one shared timer, no layers while inactive, release removed screens', () => {
  const h = host();
  empty(h);
  for (const patch of [{ full: true }, { idle: true }, { saver: true }, { dock: null },
    { dock: { ...monitor().dock, items: [] } }, { dock: { x: 0, y: 900, w: 34, h: 60 } }]) {
    h.emit('space', monitor());
    h.run(80);
    assert.equal(h.layers.size, 2);
    h.emit('space', monitor(0, patch));
    h.run(200);
    empty(h);
  }
  const screens = Array.from({ length: 12 }, (_, i) => monitor(i % 4, { id: 'm' + i }));
  h.emit('space', { screens });
  assert.equal(h.layers.size, 16);
  h.emit('space', { screens: screens.map(s => ({ ...s, id: 'new-' + s.id })) });
  assert.equal(h.layers.size, 16);
  h.emit('space', { screens: [monitor(0, { full: true }), monitor(1)] });
  assert.equal(h.layers.size, 2);
  h.emit('space', { screens, saver: true });
  empty(h);
});

test('window coverage, desktop default and synchronized top switch', () => {
  const h = host();
  const left = { x: 0, y: 0, w: 800, h: 1000 }, right = { ...left, x: 800 };
  h.emit('space', monitor(0, { windows: [left] }));
  assert.equal(h.layers.get('rail0').level, 'desktop');
  h.emit('space', monitor(0, { windows: [right, left] }));
  empty(h);
  h.emit('set', { top: '1' });
  h.run(100);
  assert.equal(h.layers.size, 2);
  for (const l of h.layers.values()) assert.equal(l.level, 'top');
  h.emit('set', { top: '0' });
  empty(h);
  h.emit('space', monitor(0, { windows: [{ ...left, w: 1600 }] }));
  empty(h);
  h.emit('space', monitor(0, { windows: [{ ...left, h: 880 }, right] }));
  assert.equal(h.layers.size, 2);
});

test('braking, red stop, wheel phase and a complete return', () => {
  const h = host({ speed: '200' });
  h.emit('space', monitor());
  const x = engine(h).x;
  const phase = () => sprites(h.layers.get('train0'), 'driver')[0].deg;
  const init = phase();
  h.run(1000);
  assert.ok(phase() > init && engine(h).x > x && !red(h));
  assert.equal(h.counts.get('rail0'), 1);
  let held = 0, reversed = false, returned = false, previous = engine(h).x;
  for (let i = 0; i < 150; i++) {
    h.run(100);
    const next = engine(h).x;
    if (red(h) && previous === next) held++;
    if (held && !red(h) && previous > next) reversed = true;
    if (reversed && next < x && next > previous) returned = true;
    assert.ok(next + engine(h).w / 2 < 1177 && next > 423);
    previous = next;
  }
  assert.ok(held >= 10 && reversed && returned);
  assert.ok(h.counts.get('rail0') < 10, 'static rail should not redraw each frame');
});

test('engine leads after both turns on every Dock edge, with zero, one or two coaches', () => {
  const along = (p, i) => [p.x, p.y, -p.y, -p.x][i];
  for (const cars of ['0', '1', '2']) {
    const h = host({ cars, speed: '200' });
    h.emit('space', { screens: [0, 1, 2, 3].map(i => monitor(i)) });
    for (const dir of [1, -1, 1]) {
      for (let i = 0; i < 90 && engine(h).dir !== dir; i++) h.run(100);
      const before = [0, 1, 2, 3].map(i => engine(h, i));
      const phase = sprites(h.layers.get('train0'), 'driver')[0].deg;
      h.run(400);
      for (let i = 0; i < 4; i++) {
        const layer = h.layers.get('train' + i);
        const e = engine(h, i);
        assert.equal(e.dir, dir);
        assert.equal(e.deg, [0, 90, 270, 180][i]);
        assert.ok((along(e, i) - along(before[i], i)) * dir > 0, 'travels nose first');
        let front = e;
        for (const name of ['amber', 'teal'].slice(0, Number(cars))) {
          const coach = sprites(layer, name)[0];
          assert.equal(coach.dir, dir);
          assert.ok((along(front, i) - along(coach, i)) * dir > (front.w + coach.w) / 2);
          front = coach;
        }
        const wheels = sprites(layer, 'driver');
        assert.ok(wheels.every(w => w.dir === dir && Math.abs(along(w, i) - along(e, i)) < e.w / 2));
        if (!i) assert.ok((wheels[0].deg - phase) * dir > 0, 'wheel rotation follows motion');
        const lamp = layer.draw.find(s => s.endsWith('#FFFAD3')).split(' ');
        const headlight = { x: layer.x + Number(lamp[1]), y: layer.y + Number(lamp[2]) };
        assert.ok((along(headlight, i) - along(e, i)) * dir > e.w * .35);
        const steam = layer.draw.filter(s => s.includes('#FFFFFF')).at(-1).split(' ');
        const puff = { x: layer.x + Number(steam[1]), y: layer.y + Number(steam[2]) };
        assert.ok((along(puff, i) - along(e, i)) * dir > e.w * .1, 'fresh steam above chimney');
      }
    }
  }
});

test('hover follows the returning engine instead of the rear coach', () => {
  const h = host({ speed: '200', steam: '0' });
  h.emit('space', monitor());
  h.run(4300);
  assert.equal(engine(h).dir, -1);
  h.emit('set', { steam: '1' });
  const { x, y } = engine(h);
  h.emit('layer', { name: 'train0', type: 'near', x, y });
  h.run(300);
  assert.ok(puffs(h) >= 5 * 9);
});

test('speed, size, zoom clearance and very short Docks', () => {
  function distance(speed) {
    const h = host({ speed });
    h.emit('space', monitor());
    const x = engine(h).x;
    h.run(1100);
    return engine(h).x - x;
  }
  assert.ok(distance('200') > distance('40') * 4);
  const h = host({ size: '130', speed: 'bad' });
  const s = monitor();
  h.emit('space', s);
  assert.equal(engine(h).h, 62.4);
  const y = engine(h).y;
  s.dock.items[3].y -= 40;
  h.emit('space', s);
  assert.ok(engine(h).y < y - 30);
  h.emit('set', { size: '100', cars: '1' });
  assert.equal(sprites(h.layers.get('train0'), 'teal').length, 0);
  assert.equal(sprites(h.layers.get('train0'), 'amber').length, 1);
  h.emit('space', monitor(0, { dock: { x: 225, y: 940, w: 115, h: 55, pos: 0 } }));
  assert.equal(sprites(h.layers.get('train0'), 'amber').length, 0);
  assert.ok(engine(h).h < 30);
  h.run(2000);
});

test('hover and menu steam, pause, resume and remembered visibility', () => {
  const h = host({}, 'en'), s = monitor();
  h.emit('space', s);
  h.run(1000);
  const before = puffs(h);
  h.emit('layer', { name: 'train0', type: 'near', x: engine(h).x, y: engine(h).y });
  h.run(300);
  assert.ok(puffs(h) > before);
  h.emit('set', { steam: '0' });
  h.act('puff');
  h.run(1000);
  assert.equal(puffs(h), 0);
  assert.equal(h.layers.get('train0').near, 0);
  h.act(h.desk.item.act);
  assert.equal(h.timers.size, 0);
  assert.ok(red(h));
  assert.equal(h.desk.items[0].text, 'Resume');
  h.emit('set', { top: '1' });
  assert.equal(h.layers.get('train0').level, 'top');
  h.act('toggle');
  h.emit('set', { steam: '1', hover: '0' });
  assert.equal(h.layers.get('train0').near, 0);
  h.act('puff');
  h.run(300);
  assert.ok(puffs(h) > 0);
  h.act('hide');
  empty(h);
  const fresh = host({}, 'zh', h.store);
  fresh.emit('space', s);
  empty(fresh);
  fresh.act('toggle');
  assert.equal(fresh.layers.size, 2);
  fresh.emit('unload');
  fresh.run(500);
  empty(fresh);
});
