// Dock Train — two click-through layers per visible Dock. All distances in the
// simulation are in units of one icon. DeskGlaze applies monitor DPI itself.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const round = v => Math.round(v * 100) / 100;
const T = (zh, en) => desk.lang === 'en' ? en : zh;
const read = (key, d, lo, hi) => {
  const v = Number(desk.settings[key] ?? d);
  return Number.isFinite(v) ? clamp(v, lo, hi) : d;
};
function options() {
  return {
    speed: read('speed', 100, 40, 200) * .013,
    size: read('size', 100, 70, 130) / 100,
    cars: Math.round(read('cars', 2, 0, 2)),
    level: String(desk.settings.top) === '1' ? 'top' : 'desktop',
    home: desk.settings.screens === 'home',
    steam: String(desk.settings.steam ?? 1) === '1',
    hover: String(desk.settings.hover ?? 1) === '1',
  };
}

let opts = options(), space = null;
let shown = desk.storage.get('shown', true) !== false, paused = false;
let timer = null, last = 0;
const trains = new Map();
const ENGINE = 1.92, COACH = 1.40, PITCH = 1.54, R = .152, STACK = 1.405;
const valid = r => r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;

// Along the track, then away from the glass. Rotate the entire local coordinate
// system so that the wheel contact line is the same for all four Dock edges.
const axes = [
  { tx: 1, ty: 0, angle: 0 }, { tx: 0, ty: 1, angle: 90 },
  { tx: 0, ty: -1, angle: 270 }, { tx: -1, ty: 0, angle: 180 },
];
function layout(s) {
  const d = s.dock;
  if (!valid(d) || ![s.w, s.h].every(n => Number.isFinite(n) && n > 0)) return;
  const pos = d.pos ?? 0;
  if (!Number.isInteger(pos) || !axes[pos]) return;
  const { tx, ty, angle } = axes[pos];
  const items = (Array.isArray(d.items) ? d.items : []).filter(i => valid(i) && Math.min(i.w, i.h) > 4);
  if (Array.isArray(d.items) && !items.length) return;

  // Use a small unzoomed icon for the normal scale. Move the rail out of
  // the way of any enlarged icon instead of drawing over its face.
  const cross = tx ? d.h : d.w;
  const icon = clamp(Math.min(cross * .85, ...items.map(i => Math.min(i.w, i.h))), 16, 100);
  const face = r => [-r.y, r.x + r.w, -r.x, r.y + r.h][pos];
  // Non-bottom dock_area includes up to 6 px of extra reserved margin.
  let edge = face(d);
  if (items.length) edge = Math.max(edge - (pos ? 6 : 0),
    Math.max(...items.map(face)) + [2, 7, 7, 9][pos]);
  const room = [0, s.w, 0, s.h][pos] - edge;
  const start = Math.max(0, tx ? d.x : d.y);
  const end = Math.min(tx ? s.w : s.h, tx ? d.x + d.w : d.y + d.h);
  const inset = Math.min(icon * .48, (end - start) * .048);
  // The host clamps drawing coordinates at 4000.
  const span = Math.min(3980, end - start - 2 * inset);
  const unit = Math.min(icon * opts.size, span / 3.95, room / 2.8);
  if (!(unit >= 12)) return;
  const total = span / unit;
  let cars = opts.cars;
  while (cars && total < ENGINE + cars * PITCH + 2) cars--;
  const length = ENGINE + cars * PITCH;
  const run = total - length - .9;
  const a = (start + end - (tx + ty) * span) / 2;
  const lip = edge + .082 * unit;
  return {
    screen: String(s.id ?? ''), tx, ty, angle, unit, total, cars, length, run,
    ox: tx ? a : ty * lip, oy: ty ? a : -tx * lip,
    dpi: Number.isFinite(s.scale) ? clamp(s.scale, .5, 6) : 1,
  };
}

function point(g, x, y) {
  return [g.ox + (g.tx * x + g.ty * y) * g.unit, g.oy + (g.ty * x - g.tx * y) * g.unit];
}

// Keep the layer's pixel origin snapped but draw inside it at subpixel
// precision. This also keeps the sizes stable on mixed-DPI desktops.
function canvas(g, from, width, lo, hi, origin = 0, dir = 1) {
  const [x1, y1] = point(g, from, lo);
  const [x2, y2] = point(g, from + width, hi);
  const snap = x => Math.floor(x * g.dpi) / g.dpi;
  const x = round(snap(Math.min(x1, x2))), y = round(snap(Math.min(y1, y2)));
  const w = Math.ceil(Math.abs(x2 - x1) + 1 / g.dpi);
  const h = Math.ceil(Math.abs(y2 - y1) + 1 / g.dpi);
  const draw = [], unit = g.unit;
  const at = (u, v) => {
    const [a, b] = point(g, origin + dir * u, v);
    return [a - x, b - y];
  };
  return {
    layer: { screen: g.screen, x, y, w, h, level: opts.level, hit: false, draw },
    line(u, v, a, b, weight, colour) {
      const p = at(u, v), q = at(a, b);
      draw.push(['line', round(p[0]), round(p[1]), round(q[0]), round(q[1]), round(weight * unit), colour].join(' '));
    },
    dot(u, v, radius, colour) {
      const p = at(u, v);
      draw.push(['circle', round(p[0]), round(p[1]), round(radius * unit), colour].join(' '));
    },
    sprite(file, cx, cy, width, height, turn = 0) {
      const p = at(cx, cy), sw = width * unit, sh = height * unit;
      // The host mirrors negative widths about the unchanged sprite centre,
      // then rotates. Reverse wheel rotation before adding the Dock angle.
      draw.push(['sprite', round(p[0] - sw / 2), round(p[1] - sh / 2), round(dir * sw), round(sh),
        1, 1, 0, file, round(dir * turn + g.angle)].join(' '));
    },
  };
}

function paintRail(t, red) {
  const g = t.g, n = g.total;
  const c = canvas(g, 0, n, -.14, 1.14);
  const count = Math.min(170, Math.round(n / .245));
  c.line(.02, -.08, n - .02, -.08, .072, '#15273A4A');
  for (let i = 0; i < count; i++) {
    const x = (i + .5) * n / count;
    c.line(x - .06, -.075, x + .06, -.075, .062, '#513426');
    c.line(x - .06, -.046, x + .06, -.046, .042, '#BD8053');
  }
  c.line(0, -.022, n, -.022, .056, '#3D414A');
  c.line(0, 0, n, 0, .023, '#DFE9F3');

  // Brass signal post, stepped foot, black hood and coloured glass.
  const x = n - .31;
  c.line(x, .01, x, .92, .057, '#583C22');
  c.line(x - .01, .02, x - .01, .93, .021, '#F2C576');
  c.line(x - .092, .038, x + .092, .038, .066, '#5F4124');
  c.line(x - .08, .076, x + .08, .076, .033, '#E8B767');
  c.dot(x, .13, .056, '#956229');
  c.dot(x - .017, .145, .021, '#FFE2A3');
  c.line(x - .047, .49, x + .047, .49, .044, '#8E5426');
  c.line(x - .034, .505, x + .034, .505, .015, '#FFEAB5');
  c.dot(x, .94, .042, '#8C5622');
  c.dot(x - .012, .951, .021, '#FFD57B');
  c.dot(x, .732, .184, '#493729');
  c.dot(x, .743, .174, '#D8A761');
  c.dot(x, .735, .151, '#1F2C34');
  c.line(x - .18, .784, x - .04, .784, .084, '#202C2F');
  c.dot(x - .163, .77, .054, '#202C2F');
  c.dot(x - .033, .693, .123, '#0C1519');
  c.dot(x - .034, .695, .205, red ? '#FF451A30' : '#4DFF9930');
  c.dot(x - .033, .69, .097, red ? '#FD3324' : '#00C760');
  c.dot(x - .033, .69, .061, red ? '#FF9E72' : '#7FFFB2');
  c.dot(x - .057, .712, .031, '#FFFFF6');
  desk.layer(t.rail, c.layer);
  t.red = red;
}

function paintWheels(c, x, spin) {
  const offset = .073 * Math.cos(spin), y = R - .073 * Math.sin(spin);
  const first = x + .365, last = first + .72;
  const size = R * 2.045; // account for the transparent rim of the driver sprite
  for (let i = 0; i < 3; i++) {
    c.sprite('driver.png', first + i * .36, R, size, size, spin * 180 / Math.PI);
  }
  // The crosshead slides along a horizontal guide while the driving pins orbit.
  const slide = last + offset + Math.sqrt(.40 ** 2 - (y - R) ** 2);
  c.line(x + 1.30, R, x + 1.56, R, .124, '#302D2C');
  c.line(x + 1.30, R + .037, x + 1.56, R + .037, .032, '#D3A15C');
  c.line(last + offset, y, slide, R, .047, '#A5A7AA');
  c.line(first + offset, y, last + offset, y, .062, '#403733');
  c.line(first + offset, y + .009, last + offset, y + .009, .035, '#D2DCE6');
  for (let i = 0; i < 3; i++) {
    const u = first + i * .36 + offset;
    c.dot(u, y, .043, '#B18650');
    c.dot(u - .005, y + .006, .024, '#FFF0C6');
  }
}

function paintCoach(c, x, file, spin) {
  c.line(x + COACH - .14, .19, x + PITCH + .20, .19, .062, '#322C2A');
  c.dot(x + COACH + .064, .19, .055, '#806245');
  for (const u of [x + .31, x + COACH - .31]) {
    c.dot(u, .113, .113, '#1D232C');
    c.dot(u, .113, .086, '#444347');
    c.dot(u, .113, .062, '#191D26');
    c.dot(u + Math.cos(spin) * .032, .113 - Math.sin(spin) * .032, .025, '#C7A170');
  }
  const h = COACH * 160 / 288;
  c.sprite(file, x + COACH / 2, .128 + h / 2, COACH, h);
}
// The smoke has its own velocity in track space. Braking and reversing do
// not instantaneously flip or drag the plume with the engine.
function steam(t, dt, travel) {
  if (!opts.steam) return;
  for (const p of t.puffs) {
    p.age += dt;
    p.dx += p.wind * dt - travel;
  }
  t.puffs = t.puffs.filter(p => p.age < p.life);
  t.gap -= dt;
  if (t.gap > 0) return;
  const burst = t.burst > 0;
  if (burst) t.burst--;
  t.puffs.push({
    age: 0, dx: 0, life: Math.min(1.1, 2 / (.82 * t.v + .46)),
    wind: t.dir * (.18 * t.v - .46), rise: burst ? 1.08 : .81,
    radius: (burst ? .176 : .122) * (.82 + .36 * Math.random()),
    phase: Math.random() * Math.PI * 2,
  });
  t.gap = burst ? .052 : .089 + .034 * Math.random() + (t.wait > 0 ? .18 : 0);
}
function whistle(t) {
  if (!opts.steam || paused) return;
  t.burst = 5;
  t.gap = 0;
}
function plume(t, c, stack, origin) {
  for (const p of t.puffs) {
    const f = p.age / p.life;
    const x = stack + t.dir * (p.dx + Math.sin(f * 8 + p.phase) * .024);
    const y = 1.184 + p.rise * (1.4 - .4 * f) * f + Math.cos(p.phase) * f * .052;
    const r = p.radius * (.40 + .79 * f);
    const trackX = origin + t.dir * x;
    const alpha = clamp(Math.min(trackX, t.g.total - trackX) / (r * 1.9), 0, 1) * (1 - f);
    const white = a => '#FFFFFF' + Math.round(alpha * a).toString(16).padStart(2, '0');
    c.dot(x, y, r * 1.52, white(26));
    c.dot(x, y, r * 1.18, white(42));
    c.dot(x, y, r * .94, white(59));
    for (let i = 0; i < 3; i++) {
      const a = p.phase + 2 * i + f;
      const u = x + t.dir * r * Math.cos(a) * .51, v = y + r * Math.sin(a) * .51;
      c.dot(u, v, .72 * r, white(36));
      c.dot(u, v, .52 * r, white(51));
    }
  }
}

function paint(t) {
  const g = t.g;
  const red = paused || (t.dir > 0 && g.run - t.x < Math.min(g.run * .35, .35 + opts.speed * .48));
  if (red !== t.red) paintRail(t, red);
  // Keep the same footprint while turning. All train parts, including rods
  // and lamps, use the rear as their origin and face the direction of travel.
  const left = .11 + t.x, engine = g.cars * PITCH;
  const origin = t.dir > 0 ? left : left + g.length;
  const span = Math.min(g.total, g.length + (g.cars ? 2.4 : 4.1));
  const rearMargin = g.cars ? .26 : 1.98;
  const from = clamp(left - (t.dir > 0 ? rearMargin : span - g.length - rearMargin), 0, g.total - span);
  const c = canvas(g, from, span, -.05, opts.steam ? 2.67 : 1.24, origin, t.dir);
  if (opts.steam) plume(t, c, engine + STACK, origin);
  c.line(.11, 0, engine + 1.67, 0, .054, '#14121A62');
  const bob = .008 * Math.sin(t.spin * 2);
  for (let i = 0; i < g.cars; i++) {
    paintCoach(c, i * PITCH, i === g.cars - 1 ? 'amber.png' : 'teal.png', t.spin * R / .113);
  }
  c.sprite('engine.png', engine + ENGINE / 2, .681 + bob, ENGINE, 1);
  paintWheels(c, engine, t.spin);
  const lamp = engine + 1.693;
  c.dot(lamp, .875 + bob, .148, '#FFCE563D');
  c.dot(lamp, .875 + bob, .081, '#FFEA8E7B');
  c.dot(lamp, .875 + bob, .038, '#FFFAD3');
  t.engineCenter = origin + t.dir * (engine + ENGINE / 2);
  c.layer.near = opts.steam && opts.hover && !paused ? 2 : 0;
  desk.layer(t.name, c.layer);
}

// Braking distance v²/2a sets the speed limit near each stop.
function step(t, dt) {
  let delta = 0;
  if (t.wait > 0) {
    t.wait -= dt;
    if (t.wait <= 0) {
      // Existing steam stays above the old chimney position.
      const shift = t.dir * (t.g.length - 2 * (ENGINE - STACK));
      for (const p of t.puffs) p.dx += shift;
      t.dir *= -1;
      t.over = false;
      t.burst = 3;
      t.gap = 0;
    }
  } else {
    const left = t.dir > 0 ? t.g.run - t.x : t.x;
    const accel = opts.speed * 1.75;
    t.v = Math.min(opts.speed, t.v + accel * dt, Math.sqrt(2 * accel * left));
    delta = t.dir * Math.min(left, t.v * dt);
    t.x = clamp(t.x + delta, 0, t.g.run);
    t.spin += Math.abs(delta) / R;
    if (left - Math.abs(delta) < 1e-5) {
      t.v = 0;
      t.wait = t.dir > 0 ? 1.35 : .68;
    }
  }
  steam(t, dt, delta);
}

function stopTimer() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}
function frame() {
  const now = Date.now(), dt = clamp((now - last) / 1000, 0, .085);
  last = now;
  for (const t of trains.values()) {
    if (!opts.steam && t.wait > dt) { t.wait -= dt; continue; }
    step(t, dt);
    paint(t);
  }
  timer = setTimeout(frame, Math.max(1, 1000 / 30 - (Date.now() - now)));
}

// Test the whole swept area, since a covered moving engine may be about
// to come out on the other side of a window. Merge tiled window intervals
// too. The window list never includes titles or process names.
function covered(g, windows) {
  if (opts.level === 'top' || !Array.isArray(windows)) return false;
  const [x, y] = point(g, 0, 0);
  const [u, v] = point(g, g.total, opts.steam ? 2.6 : 1.2);
  const l = Math.min(x, u), r = Math.max(x, u), a = Math.min(y, v), b = Math.max(y, v);
  const list = windows.filter(w => valid(w) && w.x < r && w.x + w.w > l && w.y < b && w.y + w.h > a);
  if (!list.length) return false;
  list.sort((i, j) => i.y - j.y);
  const cuts = [l, ...list.map(w => w.x + w.w).filter(z => z > l && z < r)];
  for (const z of cuts) {
    let bottom = a;
    for (const w of list) {
      if (w.y > bottom) break;
      if (w.x <= z && w.x + w.w > z) bottom = Math.max(bottom, w.y + w.h);
      if (bottom >= b) break;
    }
    if (bottom < b) return false;
  }
  return true;
}

function remove(t) {
  desk.layer(t.name, null);
  desk.layer(t.rail, null);
  trains.delete(t.g.screen);
}
function create(g) {
  const slots = new Set(Array.from(trains.values(), t => t.slot));
  let slot = 0;
  while (slots.has(slot)) slot++;
  const t = {
    g, slot, name: 'train' + slot, rail: 'rail' + slot,
    dir: 1, x: .47 * g.run, v: 0, wait: 0, spin: 0,
    puffs: [], gap: 0, burst: 0, over: false, lastPuff: 0,
  };
  trains.set(g.screen, t);
  return t;
}

function sync(force = false) {
  const routes = new Map();
  if (shown && space && !space.idle && !space.saver) {
    const screens = space.screens?.length ? space.screens : [space];
    const home = screens.find(s => s?.home) ?? screens[0];
    for (const s of screens) {
      if (!s || s.full || s.idle || s.saver || (opts.home && s !== home)) continue;
      const g = layout(s);
      if (g && !covered(g, s.windows)) routes.set(g.screen, g);
      if (routes.size === 8) break; // host limit: 16 layers per plugin
    }
  }
  for (const t of trains.values()) if (!routes.has(t.g.screen)) remove(t);
  for (const g of routes.values()) {
    let t = trains.get(g.screen);
    if (!t) t = create(g);
    else {
      if (!force && Object.keys(g).every(k => t.g[k] === g[k])) continue;
      // Keep the current trip fraction as icons, monitor or orientation change.
      t.x = clamp(t.x / t.g.run, 0, 1) * g.run;
      t.g = g;
      t.red = undefined;
      t.over = false;
      if (paused || !opts.steam) { t.puffs = []; t.burst = t.gap = 0; }
    }
    paint(t);
  }
  if (paused || !trains.size) stopTimer();
  else if (timer === null) {
    last = Date.now();
    timer = setTimeout(frame, 33);
  }
}

function controls() {
  const label = !shown ? T('显示小火车', 'Show train') :
    paused ? T('继续行车', 'Resume') : T('暂停行车', 'Pause');
  desk.bar({ text: '', icon: shown && !paused ? 'EB4D' : 'E7C0', act: 'toggle' });
  const menu = [{ text: label, act: 'toggle' }];
  if (shown && !paused && opts.steam) menu.push({ text: T('喷一股蒸汽', 'Puff steam'), act: 'puff' });
  if (shown) menu.push({ text: T('收起铁路', 'Hide railway'), act: 'hide' });
  desk.menu(menu);
}

desk.on('space', s => { space = s; sync(); });
desk.on('set', () => { opts = options(); controls(); sync(true); });
desk.on('layer', e => {
  if (paused || !opts.steam || !opts.hover) return;
  for (const t of trains.values()) {
    if (e.name !== t.name) continue;
    if (e.type === 'far') { t.over = false; return; }
    if (e.type !== 'near' || ![e.x, e.y].every(Number.isFinite)) return;
    const [x, y] = point(t.g, t.engineCenter, .6);
    const dx = e.x - x, dy = e.y - y;
    const over = Math.abs(dx * t.g.tx + dy * t.g.ty) < t.g.unit &&
      Math.abs(dx * t.g.ty - dy * t.g.tx) < .64 * t.g.unit;
    if (over && !t.over && Date.now() - t.lastPuff >= 1500) {
      whistle(t);
      t.lastPuff = Date.now();
    }
    t.over = over;
    return;
  }
});
desk.on('act', ({ act }) => {
  if (act === 'puff') { for (const t of trains.values()) whistle(t); return; }
  if (act !== 'toggle' && act !== 'hide') return;
  if (act === 'hide' || !shown) {
    shown = act !== 'hide';
    desk.storage.set('shown', shown);
    paused = false;
  } else paused = !paused;
  controls();
  sync(true);
});
desk.on('unload', () => {
  stopTimer();
  for (const t of trains.values()) remove(t);
  space = null;
});
controls();
