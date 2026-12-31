import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { host, monitor, root, sprites } from './host.mjs';

const engine = (h, i = 0) => sprites(h.layers.get('train' + i), 'engine')[0];
const puffs = h => h.layers.get('train0').draw.filter(op => op.includes('#FFFFFF')).length;
const empty = h => {
  assert.equal(h.timers.size, 0);
  assert.equal(h.layers.size, 0);
};

test('manifest, transparent body dimensions and store art', () => {
  const ini = fs.readFileSync(path.join(root, 'plugin.ini'), 'utf8');
  assert.match(ini, /^api=9$/m);
  assert.match(ini, /^set=route \| 行车路线 \| choice 环绕整圈:loop; 沿边往返:shuttle$/m);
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
  assert.equal(h.layers.size, 4);
  for (let i = 0; i < 4; i++) {
    const l = h.layers.get('train' + i);
    const e = engine(h, i);
    assert.equal(l.screen, screens[i].id);
    assert.equal(e.deg, [0, 90, 270, 180][i]);
    assert.equal(e.h, 48);
    assert.equal(sprites(l, 'teal').length + sprites(l, 'amber').length, 2);
    const wheels = sprites(l, 'driver');
    assert.equal(wheels.length, 3);
    for (const w of wheels) {
      const clearance = [920 - w.y, w.x - 75, 1525 - w.x, w.y - 75][i];
      assert.ok(Math.abs(clearance - w.w / 2) < .3, 'tyres must touch the Dock plate');
    }
    assert.ok([e.y < 920, e.x > 80, e.x < 1520, e.y > 80][i]);
  }
  for (const top of ['1', '0']) {
    h.emit('set', { top });
    h.run(80);
    for (const l of h.layers.values()) assert.equal(l.level, top === '1' ? 'top' : 'desktop');
    assert.equal(h.layers.size, 4);
  }
  h.emit('space', { screens: [screens[3], screens[0]] });
  assert.equal(h.layers.size, 2);
  h.emit('set', { screens: 'home' });
  assert.equal(h.layers.size, 1);
  for (const l of h.layers.values()) assert.equal(l.screen, screens[0].id);
  h.emit('space', { screens: [screens[1]] });
  assert.equal(h.layers.size, 1);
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
    assert.equal(h.layers.size, 1);
    h.emit('space', monitor(0, patch));
    h.run(200);
    empty(h);
  }
  const screens = Array.from({ length: 12 }, (_, i) => monitor(i % 4, { id: 'm' + i }));
  h.emit('space', { screens });
  assert.equal(h.layers.size, 8);
  h.emit('space', { screens: screens.map(s => ({ ...s, id: 'new-' + s.id })) });
  assert.equal(h.layers.size, 8);
  h.emit('space', { screens: [monitor(0, { full: true }), monitor(1)] });
  assert.equal(h.layers.size, 1);
  h.emit('space', { screens, saver: true });
  empty(h);
});

test('window coverage, desktop default and synchronized top switch', () => {
  const h = host();
  const left = { x: 0, y: 0, w: 800, h: 1000 }, right = { ...left, x: 800 };
  h.emit('space', monitor(0, { windows: [left] }));
  assert.equal(h.layers.get('train0').level, 'desktop');
  h.emit('space', monitor(0, { windows: [right, left] }));
  empty(h);
  h.emit('set', { top: '1' });
  h.run(100);
  assert.equal(h.layers.size, 1);
  for (const l of h.layers.values()) assert.equal(l.level, 'top');
  h.emit('set', { top: '0' });
  empty(h);
  h.emit('space', monitor(0, { windows: [{ ...left, w: 1600 }] }));
  empty(h);
  h.emit('space', monitor(0, { windows: [{ ...left, h: 880 }, right] }));
  assert.equal(h.layers.size, 1);
});

// Signed distance from an axle to the rounded plate, including the corners.
function checkContact(layer, x, y, w, h, r) {
  const tyre = .152 * sprites(layer, 'engine')[0].h;
  for (const wheel of sprites(layer, 'driver')) {
    const dx = Math.abs(wheel.x - x - w / 2) - w / 2 + r;
    const dy = Math.abs(wheel.y - y - h / 2) - h / 2 + r;
    const clearance = Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy)) - r;
    assert.ok(Math.abs(clearance - tyre) < .03, 'wheel touches Dock throughout turn');
  }
}

test('closed circuit on four Dock edges, separate carriage turns and visible edge clipping', () => {
  const h = host({ speed: '200' });
  const screens = [0, 1, 2, 3].map((i) => {
    const s = monitor(i, { scale: 1 + .25 * i });
    const d = s.dock;
    if (i === 1 || i === 2) d.h = 480;
    else d.w = 480;
    d.items = d.items.slice(0, 7);
    return s;
  });
  h.emit('space', { screens });
  const angles = [0, 90, 270, 180];
  // Physical plates exclude the gap between each Dock and the screen edge.
  const plates = [[400,920,480,64], [11,100,64,480], [1525,100,64,480], [400,11,480,64]];
  const loops = screens.map(() => ({ turns: new Set(), returned: false, bent: false }));
  const delta = (a, b) => Math.abs((a - b + 540) % 360 - 180);
  for (let frame = 0; frame < 284; frame++) {
    h.run(34);
    for (const [i, s] of screens.entries()) {
      const l = h.layers.get('train' + i), trip = loops[i];
      assert.ok(l.x >= 0 && l.x + l.w <= s.w + .01);
      assert.ok(l.y >= 0 && l.y + l.h <= s.h + .01);
      const cars = ['engine', 'amber', 'teal'].map(k => sprites(l, k)[0]);
      checkContact(l, ...plates[i], 64 * .30);
      const heading = (cars[0].deg - angles[i] + 360) % 360;
      trip.turns.add(Math.floor(heading / 45));
      if (!heading && trip.turns.has(7)) trip.returned = true;
      if (delta(cars[0].deg, cars[1].deg) >= 45) trip.bent = true;
      for (const [j, car] of cars.entries()) {
        assert.equal(car.dir, 1, 'no reverse or mirroring');
        if (trip.last) {
          const p = trip.last[j];
          assert.ok(delta(car.deg, p.deg) < 25, 'smooth rotation');
          assert.ok(Math.hypot(car.x - p.x, car.y - p.y) < .5 * cars[0].h, 'no teleporting');
        }
        if (j) {
          const dist = Math.hypot(car.x - cars[j-1].x, car.y - cars[j-1].y) / cars[0].h;
          assert.ok(dist > 1.5 && dist < 2.2, 'coaches stay connected');
        }
      }
      if (heading === 180 && i === 0) {
        const wheel = sprites(l, 'driver')[1];
        assert.ok(cars[0].y > s.h && wheel.y < s.h, 'wheels show in the remaining margin');
      }
      trip.last = cars;
    }
  }
  for (const trip of loops) assert.ok(trip.turns.size === 8 && trip.returned && trip.bent);
  assert.equal(h.counts.has('rail0'), false);
  assert.equal(h.layers.size, 4);
  for (const layer of h.layers.values()) {
    assert.doesNotMatch(layer.draw.join(' '), /#513426|#DFE9F3|#00C760|#FD3324/);
  }
});

test('physical plate overrides reserved space at every edge, including 42% and square corners', () => {
  const plates = [[408,916,460,72], [8,108,72,460], [1520,108,72,460], [408,8,460,72]];
  const screens = plates.map((_, i) => {
    const s = monitor(i, { scale: 1 + i * .25 });
    s.dock.items = s.dock.items.slice(0, 7);
    return s;
  });
  const h = host({ speed: '200', steam: '0' });
  for (const radius of [72 * .42, 0]) {
    const turns = plates.map(() => new Set());
    for (const [i, [x, y, w, height]] of plates.entries()) {
      screens[i].dock.plate = { x, y, w, h: height, radius };
    }
    h.emit('space', { screens });
    for (let f = 0; f < 290; f++) {
      h.run(34);
      for (const [i, plate] of plates.entries()) {
        checkContact(h.layers.get('train' + i), ...plate, radius);
        turns[i].add(Math.floor(engine(h, i).deg / 90) % 4);
      }
    }
    for (const s of turns) assert.equal(s.size, 4);
  }
  h.emit('set', { route: 'shuttle' });
  const before = engine(h).y;
  screens[0].dock.items[2].y -= 35;
  h.emit('space', { screens });
  assert.ok(engine(h).y < before - 20, 'magnified icons still lift the train');
});

test('zero outer margin, route changes, pause and size changes in flight', () => {
  const s = monitor();
  s.dock.h = 64;
  s.dock.y += 16;
  s.dock.items.forEach(i => i.y += 16);
  const h = host({ speed: '200', size: '130', steam: '0', top: '1' });
  h.emit('space', s);
  h.run(4000);
  const layer = h.layers.get('train0');
  assert.equal(engine(h).deg, 180);
  assert.ok(sprites(layer, 'driver').every(w => w.y > s.h), 'no artificial gap');
  assert.ok(layer.y + layer.h <= s.h && layer.level === 'top');
  h.act('toggle');
  assert.equal(h.timers.size, 0);
  h.emit('set', { route: 'shuttle', steam: '1', size: '70' });
  assert.equal(engine(h).deg, 0);
  assert.ok(engine(h).y < s.dock.y);
  h.act('toggle');
  h.run(1000);
  h.emit('set', { route: 'loop', cars: '0', top: '0' });
  assert.equal(sprites(h.layers.get('train0'), 'amber').length, 0);
  assert.equal(h.layers.get('train0').level, 'desktop');
  h.run(1000);
  assert.ok(puffs(h) > 0);
  h.emit('unload');
  empty(h);
});

test('braking, stop, wheel phase and a complete return', () => {
  const h = host({ speed: '200', route: 'shuttle' });
  h.emit('space', monitor());
  const x = engine(h).x;
  const phase = () => sprites(h.layers.get('train0'), 'driver')[0].deg;
  const init = phase();
  h.run(1000);
  assert.ok(phase() > init && engine(h).x > x);
  assert.equal(h.counts.has('rail0'), false);
  let held = 0, reversed = false, returned = false, previous = engine(h).x;
  for (let i = 0; i < 150; i++) {
    h.run(100);
    const next = engine(h).x;
    if (engine(h).dir === 1 && previous === next) held++;
    if (held && previous > next) reversed = true;
    if (reversed && next < x && next > previous) returned = true;
    assert.ok(next + engine(h).w / 2 < 1177 && next > 423);
    previous = next;
  }
  assert.ok(held >= 10 && reversed && returned);
  assert.equal(h.layers.size, 1);
});

test('engine leads after both turns on every Dock edge, with zero, one or two coaches', () => {
  const along = (p, i) => [p.x, p.y, -p.y, -p.x][i];
  for (const cars of ['0', '1', '2']) {
    const h = host({ cars, speed: '200', route: 'shuttle' });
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
  const h = host({ speed: '200', steam: '0', route: 'shuttle' });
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
  assert.equal(h.layers.size, 1);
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
  assert.equal(fresh.layers.size, 1);
  fresh.emit('unload');
  fresh.run(500);
  empty(fresh);
});
