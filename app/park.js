// The dog park: block-built dogs cross a field of grass, and picking one opens its card.
// Every dog is drawn here from its listed breed, age and id. No image files are used.
(() => {
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const rng = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };

/* ---------- blocks ---------- */
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(v * k)))).join()})`; };
// x runs along the lane, y is up, z comes toward the viewer.
const SKEW = 0.42, DROP = 0.46, RISE = 0.92;
const px = (x, z) => x - z * SKEW, py = (y, z) => z * DROP - y * RISE;

class Blocks {
  constructor() { this.m = new Map(); }
  set(x, y, z, c) { if (c) this.m.set(`${x},${y},${z}`, [x, y, z, c]); }
  box(x0, x1, y0, y1, z0, z1, c) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.set(x, y, z, typeof c === 'function' ? c(x, y, z) : c); }
  bounds() {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (const [x, y, z] of this.m.values()) { a = Math.min(a, px(x, z + 1)); c = Math.max(c, px(x + 1, z)); b = Math.min(b, py(y + 1, z)); d = Math.max(d, py(y, z + 1)); }
    return [a, b, c, d];
  }
  draw(g, u, ox, oy) {
    const has = (x, y, z) => this.m.has(`${x},${y},${z}`);
    const face = (pts, c) => { g.fillStyle = g.strokeStyle = c; g.beginPath(); pts.forEach(([x, y, z], i) => g[i ? 'lineTo' : 'moveTo']((px(x, z) + ox) * u, (py(y, z) + oy) * u)); g.closePath(); g.fill(); g.stroke(); };
    g.lineWidth = 0.6;
    for (const [x, y, z, c] of [...this.m.values()].sort((p, q) => p[2] - q[2] || p[1] - q[1] || p[0] - q[0])) {
      const k = 1 + ((hash(`${x}.${y}.${z}`) % 7) - 3) * 0.012;
      if (!has(x, y, z + 1)) face([[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], shade(c, 0.86 * k));
      if (!has(x + 1, y, z)) face([[x + 1, y, z], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x + 1, y + 1, z]], shade(c, 0.68 * k));
      if (!has(x, y + 1, z)) face([[x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], shade(c, 1.08 * k));
    }
  }
}

/* ---------- dogs ---------- */
const C = { black: '#33343c', white: '#f6f1e6', cream: '#efdcb4', gold: '#dfa451', tan: '#c98b4b', red: '#b5642f', brown: '#7d4e30', grey: '#8b919c', blue: '#7a8797', dark: '#4a3a33', fawn: '#d9b07a' };
// size: body length/height/leg, s: scale, e: ears, t: tail, n: muzzle length, f: fluffy, p: pattern, c: possible coats
const long = { L: 11, H: 4, leg: 2 }, lean = { L: 9, H: 4, leg: 5 }, stocky = { L: 9, H: 5, leg: 3 }, square = { L: 9, H: 5, leg: 4 }, tiny = { L: 7, H: 4, leg: 3 };
const KINDS = [
  [/dachshund/, { ...long, s: .74, e: 'flop', t: 'out', n: 3, p: 'tan', c: [['black', 'tan'], ['red', 'red'], ['brown', 'tan']] }],
  [/corgi/, { ...long, L: 10, H: 5, s: .78, e: 'point', t: 'stub', n: 2, p: 'white', c: [['gold', 'white'], ['red', 'white']] }],
  [/basset/, { ...long, H: 5, s: .84, e: 'long', t: 'up', n: 3, p: 'saddle', c: [['tan', 'black', 'white']] }],
  [/husky|malamute/, { ...square, s: 1, e: 'point', t: 'curl', n: 2, f: 1, p: 'mask', c: [['grey', 'white'], ['black', 'white'], ['red', 'white']] }],
  [/anatolian|pyrenees|maremma/, { ...square, L: 10, H: 6, s: 1.14, e: 'flop', t: 'plume', n: 3, f: 1, p: 'muzzle', c: [['cream', 'dark'], ['white', 'cream']] }],
  [/australian shep|shepherd, australian|aussie/, { ...square, s: .94, e: 'flop', t: 'stub', n: 2, f: 1, p: 'spots', c: [['blue', 'black', 'white'], ['red', 'brown', 'white'], ['black', 'black', 'white']] }],
  [/cattle|heeler/, { ...square, s: .88, e: 'point', t: 'out', n: 2, p: 'spots', c: [['blue', 'black', 'tan'], ['fawn', 'red', 'white']] }],
  [/catahoula|dalmatian|pointer|setter/, { ...lean, s: 1, e: 'flop', t: 'out', n: 3, p: 'spots', c: [['white', 'brown', 'white'], ['blue', 'black', 'tan'], ['white', 'black', 'white']] }],
  [/malinois|german shep|shepherd, german|belgian/, { ...square, H: 5, s: 1.06, e: 'point', t: 'plume', n: 3, p: 'saddle', c: [['tan', 'black', 'tan'], ['gold', 'black', 'gold']] }],
  [/border|collie|sheltie|bernese/, { ...square, s: .94, e: 'fold', t: 'plume', n: 2, f: 1, p: 'collar', c: [['black', 'white'], ['brown', 'white'], ['red', 'white']] }],
  [/rottweiler/, { ...stocky, leg: 4, s: 1.1, e: 'flop', t: 'stub', n: 2, p: 'tan', c: [['black', 'red']] }],
  [/pinscher, mini|miniature pin|min pin/, { ...tiny, leg: 4, s: .66, e: 'point', t: 'stub', n: 2, p: 'tan', c: [['black', 'red'], ['red', 'red']] }],
  [/doberman/, { ...lean, H: 5, s: 1.1, e: 'point', t: 'stub', n: 3, p: 'tan', c: [['black', 'red'], ['brown', 'tan']] }],
  [/dane|greyhound|whippet/, { ...lean, L: 10, leg: 6, s: 1.16, e: 'fold', t: 'out', n: 3, p: 'muzzle', c: [['fawn', 'black'], ['grey', 'grey'], ['black', 'black']] }],
  [/corso|mastiff|bernard|newfound/, { ...square, L: 10, H: 6, s: 1.18, e: 'flop', t: 'out', n: 2, p: 'muzzle', c: [['fawn', 'black'], ['grey', 'black'], ['black', 'black']] }],
  [/beagle/, { ...square, leg: 3, s: .8, e: 'long', t: 'up', n: 2, p: 'saddle', c: [['tan', 'black', 'white']] }],
  [/french|boston|bulldog, french/, { ...stocky, L: 7, s: .72, e: 'bat', t: 'stub', n: 1, p: 'chest', c: [['black', 'white'], ['fawn', 'black'], ['grey', 'white']] }],
  [/\bpug\b/, { ...stocky, L: 7, s: .68, e: 'flop', t: 'curl', n: 1, p: 'muzzle', c: [['fawn', 'black']] }],
  [/boxer/, { ...square, s: 1.02, e: 'flop', t: 'stub', n: 1, p: 'boxer', c: [['tan', 'black', 'white'], ['red', 'black', 'white']] }],
  [/bulldog/, { ...stocky, s: .92, e: 'fold', t: 'stub', n: 1, p: 'chest', c: [['white', 'tan'], ['fawn', 'white'], ['red', 'white']] }],
  [/chihuahua/, { ...tiny, s: .6, e: 'bat', t: 'up', n: 1, p: 'chest', c: [['fawn', 'cream'], ['black', 'tan'], ['cream', 'white']] }],
  [/pomeranian|spitz/, { ...tiny, H: 5, leg: 2, s: .66, e: 'point', t: 'curl', n: 1, f: 1, p: 'solid', c: [['gold'], ['cream'], ['red']] }],
  [/shiba|jindo|akita|basenji/, { ...square, s: .92, e: 'point', t: 'curl', n: 2, p: 'white', c: [['gold', 'white'], ['cream', 'white'], ['red', 'white']] }],
  [/yorkshire|yorkie|silky/, { ...tiny, leg: 2, s: .62, e: 'point', t: 'up', n: 1, f: 1, p: 'mane', c: [['blue', 'gold']] }],
  [/poodle|doodle|bichon|maltese|havanese|cavapoo|maltipoo|coton/, { ...tiny, H: 5, s: .74, e: 'flop', t: 'pom', n: 2, f: 1, p: 'solid', c: [['white'], ['cream'], ['red'], ['black']] }],
  [/shih|lhasa|pekin/, { ...tiny, L: 8, leg: 2, s: .68, e: 'long', t: 'curl', n: 1, f: 1, p: 'chest', c: [['white', 'gold'], ['gold', 'white'], ['grey', 'white']] }],
  [/schnauzer|scott/, { ...stocky, L: 8, s: .76, e: 'fold', t: 'up', n: 2, p: 'white', c: [['grey', 'white'], ['black', 'grey']] }],
  [/russell|fox|rat ter/, { ...tiny, leg: 4, L: 8, s: .72, e: 'fold', t: 'up', n: 2, p: 'spots', c: [['white', 'red', 'white'], ['white', 'black', 'white']] }],
  [/golden/, { ...square, s: 1.02, e: 'flop', t: 'plume', n: 2, f: 1, p: 'solid', c: [['gold']] }],
  [/lab/, { ...square, s: 1.02, e: 'flop', t: 'out', n: 2, p: 'solid', c: [['gold'], ['black'], ['brown'], ['cream']] }],
  [/spaniel|cocker|cavalier/, { ...stocky, s: .78, e: 'long', t: 'stub', n: 2, f: 1, p: 'chest', c: [['gold', 'cream'], ['black', 'white'], ['red', 'white']] }],
  [/hound|coon|plott|cur\b|ridgeback/, { ...lean, s: .98, e: 'long', t: 'up', n: 3, p: 'saddle', c: [['tan', 'black', 'tan'], ['red', 'brown', 'white']] }],
  [/pit|staff|bully/, { ...stocky, leg: 4, s: .96, e: 'fold', t: 'out', n: 2, p: 'chest', c: [['blue', 'white'], ['red', 'white'], ['fawn', 'white'], ['black', 'white'], ['white', 'tan'], ['brown', 'white']] }],
  [/shepherd/, { ...square, s: 1, e: 'point', t: 'plume', n: 3, p: 'saddle', c: [['tan', 'black', 'tan'], ['cream', 'grey', 'cream']] }],
  [/terrier/, { ...square, L: 8, s: .8, e: 'fold', t: 'up', n: 2, p: 'chest', c: [['tan', 'cream'], ['black', 'tan'], ['grey', 'white']] }],
];
const ANY = { ...square, n: 2, c: [['tan', 'white'], ['black', 'white'], ['brown', 'cream'], ['gold', 'cream'], ['grey', 'white'], ['fawn', 'black'], ['white', 'brown']] };

function recipe(dog) {
  const h = hash(dog.id), breed = dog.breed.toLowerCase(), pick = (a, n) => a[(h >>> n) % a.length];
  // The first breed named counts most.
  let kind;
  for (const part of [...breed.split('/'), breed]) { kind = KINDS.find(([re]) => re.test(part))?.[1]; if (kind) break; }
  const mix = !kind;
  kind ||= { ...ANY, s: /small/.test(breed) ? .72 : /large/.test(breed) ? 1.08 : .92, e: pick(['flop', 'fold', 'point'], 3), t: pick(['out', 'up', 'curl', 'plume'], 6), f: (h >>> 9) % 4 === 0 ? 1 : 0, p: pick(['chest', 'white', 'solid', 'spots', 'muzzle'], 11) };
  const age = dog.months == null ? 'adult' : dog.months < 12 ? 'puppy' : dog.months >= 96 ? 'senior' : 'adult';
  return { f: 0, ...kind, c: pick(kind.c, mix ? 15 : 5), age, s: kind.s * (age === 'puppy' ? .78 : 1) };
}

function dogBlocks(r, frame) {
  const b = new Blocks(), [ca, cb = ca, cc = cb] = r.c.map(k => C[k]);
  const { L, H, p } = r, leg = r.age === 'puppy' ? Math.max(2, r.leg - 1) : r.leg, W = 6;
  const spot = (x, y, z) => hash(`${x >> 1}:${y >> 1}:${z >> 1}:${r.c}`) % 5 < 2;
  const top = leg + H - 1, hx = L - 2, hy = leg + H - 2, hh = 5, hl = 5, light = r.age === 'senior' ? '#d9d6cf' : null;
  const body = (x, y, z) => {
    if (p === 'saddle') return y >= leg + H - 3 && x < L - 1 ? cb : y === leg ? cc : ca;
    if (p === 'mask') return y >= leg + H - 2 ? ca : cb;
    if (p === 'collar') return x >= L - 2 ? cb : ca;
    if (p === 'spots') return y === leg ? cc : spot(x, y, z) ? cb : ca;
    if (p === 'tan') return x === L - 1 && y < leg + 2 ? cb : ca;
    if (p === 'mane') return x >= L - 2 ? cb : ca;
    if (p === 'chest' || p === 'white' || p === 'boxer') return y === leg || (x === L - 1 && y < top) ? (p === 'boxer' ? cc : cb) : ca;
    return ca;
  };
  const paw = { saddle: cc, mask: cb, collar: cb, spots: cc, tan: cb, chest: cb, white: cb, boxer: cc, mane: cb }[p] || ca;
  // legs: diagonal pairs swing together
  const swing = [1, 0, -1, 0][frame];
  for (const [x, z, dir] of [[0, 0, 1], [L - 3, W - 2, 1], [0, W - 2, -1], [L - 3, 0, -1]]) {
    const s = swing * dir;
    for (let y = 0; y < leg; y++) { const off = y < leg / 2 ? s : 0; b.box(x + off, x + off + 1, y, y, z, z + 1, y < Math.ceil(leg / 2) ? paw : p === 'saddle' ? ca : p === 'mask' ? cb : ca); }
  }
  b.box(0, L - 1, leg, top, 0, W - 1, body);
  if (r.f) { b.box(1, L - 2, leg, top - 1, -1, -1, body); b.box(1, L - 2, leg, top - 1, W, W, body); b.box(1, L - 3, leg - 1, leg - 1, 1, W - 2, (x, y, z) => body(x, leg, z)); }
  // head
  const face = (x, y, z) => {
    const up = y - hy;
    if (p === 'mask' || p === 'white') return up <= 2 && x > hx ? cb : ca;
    if (p === 'collar') return (z === 2 || z === 3) && x === hx + hl - 1 ? cb : ca;
    if (p === 'mane') return cb;
    if (p === 'tan') return up === 4 && x === hx + hl - 1 && (z === 1 || z === 4) ? cb : ca;
    if (p === 'boxer') return up <= 1 && x > hx + 2 ? cb : (z === 2 || z === 3) && x === hx + hl - 1 ? cc : ca;
    if (p === 'spots') return z >= 3 ? cb : ca;
    return ca;
  };
  b.box(hx, hx + hl - 1, hy, hy + hh - 1, 0, W - 1, face);
  const muzzle = light || ({ saddle: cc === ca ? cb : cc, muzzle: cb, mask: cb, collar: cb, tan: cb, chest: cb, white: cb, boxer: cb, spots: cc, mane: cb }[p] || ca), mx = hx + hl;
  b.box(mx, mx + r.n - 1, hy, hy + 1, 1, W - 2, muzzle);
  b.box(mx + r.n - 1, mx + r.n - 1, hy + 1, hy + 1, 2, 3, '#1d1d24');
  for (const z of [0, W - 1]) { b.set(mx - 1, hy + 3, z, '#17171d'); if (['black', 'brown', 'dark'].includes(r.c[0]) && p !== 'mane') b.set(mx - 2, hy + 3, z, '#f6f1e6'); }
  if (frame === 1 || frame === 2) b.box(mx + r.n - 1, mx + r.n - 1, hy - 1, hy - 1, 2, 3, '#ef7d8e');
  // ears
  const ear = p === 'spots' || p === 'saddle' ? cb : p === 'muzzle' ? cb : p === 'collar' || p === 'chest' || p === 'boxer' ? ca : p === 'mane' ? cb : ca, ty = hy + hh;
  for (const [i, o] of [[0, -1], [W - 2, W]]) {
    if (r.e === 'point') { b.box(hx + 1, hx + 2, ty, ty, i, i + 1, ear); b.box(hx + 1, hx + 1, ty + 1, ty + 1, i, i + 1, ear); }
    if (r.e === 'bat') { b.box(hx + 1, hx + 2, ty, ty + 1, i, i + 1, ear); b.box(hx + 1, hx + 1, ty + 2, ty + 2, i, i + 1, ear); }
    if (r.e === 'fold') { b.box(hx + 1, hx + 2, ty, ty, i, i + 1, ear); }
    if (r.e === 'flop') b.box(hx + 1, hx + 2, ty - 3, ty - 1, o, o, shadeHex(ear));
    if (r.e === 'long') b.box(hx + 1, hx + 2, ty - 5, ty - 1, o, o, shadeHex(ear));
  }
  // tail, wagging
  const tail = p === 'mask' || p === 'collar' ? ca : p === 'saddle' ? cb : ca, tip = ['saddle', 'collar', 'white', 'chest'].includes(p) ? (p === 'saddle' ? cc : cb) : tail, wag = [2, 3, 2, 1][frame], T = (x, y, c, w = 0) => b.box(x, x, y, y, wag, wag + 1 + w, c);
  if (r.t === 'stub') T(-1, top, tail);
  if (r.t === 'out') { T(-1, top, tail); T(-2, top, tail); T(-3, top + 1, tip); }
  if (r.t === 'up') { T(-1, top, tail); T(-1, top + 1, tail); T(-2, top + 2, tail); T(-2, top + 3, tip); }
  if (r.t === 'curl') { T(-1, top, tail); T(-1, top + 1, tail); T(-1, top + 2, tail); T(0, top + 3, tail); T(1, top + 2, tip); }
  if (r.t === 'pom') { T(-1, top, tail); T(-1, top + 1, tail); b.box(-2, -1, top + 2, top + 3, wag, wag + 1, tail); }
  if (r.t === 'plume') { T(-1, top, tail, 1); T(-2, top, tail, 1); T(-2, top - 1, tail, 1); T(-3, top - 1, tail, 1); T(-3, top - 2, tip, 1); }
  return b;
}
const shadeHex = hex => { const n = parseInt(hex.slice(1), 16); return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * .82).toString(16).padStart(2, '0')).join(''); };

const FRAMES = 4, cache = new Map();
// A strip of walking frames for one dog: { url, w, h } in CSS pixels.
function sprite(dog, unit) {
  const r = recipe(dog), u = unit * r.s, dpr = Math.min(devicePixelRatio || 1, 2), key = JSON.stringify([r, u, dpr]);
  if (cache.has(key)) return cache.get(key);
  const poses = [...Array(FRAMES).keys()].map(f => dogBlocks(r, f)), bs = poses.map(m => m.bounds());
  const x0 = Math.min(...bs.map(b => b[0])) - .5, y0 = Math.min(...bs.map(b => b[1])) - 1, x1 = Math.max(...bs.map(b => b[2])) + .5, y1 = Math.max(...bs.map(b => b[3])) + .3;
  const w = Math.ceil((x1 - x0) * u), h = Math.ceil((y1 - y0) * u), cv = el('canvas'), g = (cv.width = w * dpr * FRAMES, cv.height = h * dpr, cv.getContext('2d'));
  poses.forEach((m, f) => {
    g.save(); g.beginPath(); g.rect(f * w * dpr, 0, w * dpr, h * dpr); g.clip(); g.translate(f * w * dpr, 0);
    m.draw(g, u * dpr, -x0, -y0 - (f % 2 ? 0 : .5)); g.restore();
  });
  const out = { url: cv.toDataURL(), w, h, scale: r.s };
  if (cache.size > 400) cache.clear();
  cache.set(key, out); return out;
}
function paint(node, s) { Object.assign(node.style, { width: s.w + 'px', height: s.h + 'px', backgroundImage: `url(${s.url})`, backgroundSize: `${s.w * FRAMES}px ${s.h}px` }); node.style.setProperty('--strip', `-${s.w * FRAMES}px`); }

/* ---------- scenery ---------- */
function still(blocks, u) {
  const dpr = Math.min(devicePixelRatio || 1, 2), [a, b, c, d] = blocks.bounds(), cv = el('canvas', 'prop');
  cv.width = Math.ceil((c - a + 1) * u * dpr); cv.height = Math.ceil((d - b + 1) * u * dpr);
  cv.style.width = cv.width / dpr + 'px'; cv.style.height = cv.height / dpr + 'px';
  blocks.draw(cv.getContext('2d'), u * dpr, -a + .5, -b + .5); return cv;
}
function tree(rand, greens) {
  const b = new Blocks(), h = 7 + Math.floor(rand() * 4), g = greens[Math.floor(rand() * greens.length)];
  b.box(3, 4, 0, 2, 3, 4, '#7a5233'); b.box(0, 7, 3, 2 + h, 0, 7, (x, y, z) => (hash(`${x >> 1}${y >> 1}${z >> 1}${h}`) % 9 ? g : shadeHex(g)));
  b.box(1, 6, 3 + h, 4 + h, 1, 6, g); return b;
}
function bush(rand, greens) { const b = new Blocks(), g = greens[Math.floor(rand() * greens.length)], w = 5 + Math.floor(rand() * 4); b.box(0, w, 0, 2, 0, 4, g); b.box(1, w - 1, 3, 3, 1, 3, g); for (let i = 0; i < 4; i++) b.set(1 + Math.floor(rand() * (w - 1)), 1 + Math.floor(rand() * 2), 5, ['#ffffff', '#ffd23f', '#ff8fa3'][i % 3]); return b; }
function rock(rand) { const b = new Blocks(), w = 3 + Math.floor(rand() * 3); b.box(0, w, 0, 1, 0, 3, '#9aa3a8'); b.box(1, w - 1, 2, 2, 1, 2, '#a9b1b6'); return b; }
const DAY = { a: '#8ed05a', b: '#83c650', tuft: '#6eb23f', lit: '#a5dd73', trees: ['#4f9d3a', '#5cab3f', '#468f38'] };
const NIGHT = { a: '#2f6238', b: '#2a5a33', tuft: '#224b2a', lit: '#3a7043', trees: ['#234d2c', '#2a5831', '#1f4629'] };

/* ---------- the house ---------- */
const HOUSE_DAY = { wall: '#f3cf96', stripe: '#edc384', trim: '#fff6e3', edge: '#c98f52', floor: ['#c98b4f', '#c08147', '#cf935a'], seam: '#a56c38', rug: ['#b8324a', '#f6e3b8', '#d9546a'], sky: '#a9dcf5', hill: '#7cc04c', sofa: '#3f7f8c', sofaTop: '#4f95a3' };
const HOUSE_NIGHT = { wall: '#5a4258', stripe: '#533c52', trim: '#c9b59a', edge: '#3d2b33', floor: ['#6d4a35', '#66442f', '#744f39'], seam: '#4b3022', rug: ['#7d2438', '#c9b27f', '#93354a'], sky: '#16263f', hill: '#1f4629', sofa: '#2c5b66', sofaTop: '#376d79' };
const FURNITURE = {
  sofa: t => { const b = new Blocks(); b.box(0, 19, 1, 3, 0, 6, t.sofa); b.box(0, 19, 4, 8, 0, 1, t.sofa); b.box(0, 1, 4, 5, 2, 6, t.sofa); b.box(18, 19, 4, 5, 2, 6, t.sofa); b.box(2, 9, 4, 4, 2, 6, t.sofaTop); b.box(10, 17, 4, 4, 2, 6, t.sofaTop); b.box(3, 5, 5, 7, 2, 2, '#ffd23f'); return b; },
  fire: () => { const b = new Blocks(); b.box(0, 13, 0, 11, 0, 2, (x, y) => ((x + (y % 2) * 2) % 4 ? '#b5563f' : '#9c4733')); b.box(3, 10, 0, 6, 2, 2, '#2b2126'); b.box(-1, 14, 12, 12, 0, 3, '#7a4a28'); b.box(4, 9, 0, 0, 3, 3, '#6b4226'); b.box(4, 9, 1, 2, 2, 3, '#f07f22'); b.box(5, 8, 3, 3, 2, 3, '#f9a825'); b.box(6, 7, 4, 5, 3, 3, '#ffe066'); b.box(1, 2, 13, 15, 1, 1, '#f6f1e6'); b.box(10, 12, 13, 14, 1, 1, '#ffd23f'); return b; },
  shelf: () => { const b = new Blocks(); b.box(0, 9, 0, 15, 0, 2, '#8a5a34'); for (const y of [1, 6, 11]) for (let x = 1; x < 9; x++) b.box(x, x, y, y + 2 + (x * 7 + y) % 2, 2, 2, ['#d9546a', '#3f7f8c', '#ffd23f', '#6fae4a', '#f6f1e6'][(x * 3 + y) % 5]); return b; },
  plant: () => { const b = new Blocks(); b.box(1, 4, 0, 3, 1, 4, '#d0693c'); b.box(0, 5, 4, 7, 0, 5, (x, y, z) => ((x * 5 + y * 3 + z) % 4 ? '#4f9d3a' : '#6fbb50')); b.box(1, 4, 8, 10, 1, 4, '#5cab3f'); return b; },
  bed: () => { const b = new Blocks(); b.box(0, 11, 0, 1, 0, 6, '#5a78b8'); b.box(0, 11, 2, 2, 0, 0, '#6f8dcc'); b.box(0, 0, 2, 2, 0, 6, '#6f8dcc'); b.box(11, 11, 2, 2, 0, 6, '#6f8dcc'); b.box(1, 10, 1, 1, 1, 5, '#f6e3b8'); return b; },
  bowl: () => { const b = new Blocks(); b.box(0, 4, 0, 1, 0, 3, '#d9364f'); b.box(1, 3, 1, 1, 1, 2, '#8a5a34'); return b; },
  ball: () => { const b = new Blocks(); b.box(0, 2, 0, 2, 0, 2, (x, y) => (y === 1 ? '#ffffff' : '#e5484d')); return b; },
  bone: () => { const b = new Blocks(); b.box(1, 6, 0, 0, 1, 1, '#f6f1e6'); for (const x of [0, 7]) { b.set(x, 0, 0, '#f6f1e6'); b.set(x, 0, 2, '#f6f1e6'); } return b; },
};

/* ---------- the park ---------- */
// With house: true the same dogs potter about indoors, for the ones that have left the listings.
window.createPark = ({ scene, onPick, label, tagLevel, house = false }) => {
  const ground = el('canvas', 'ground'), props = el('div'), pack = el('div'); props.setAttribute('aria-hidden', 'true');
  scene.append(ground, props, pack);
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let W = 0, H = 0, laneH = 100, topPad = 40, unit = 4, lanes = [], queue = [], next = 0, paused = false, stamp = '', last = 0, running = false;
  const rand = rng(Date.now() | 0);

  function room() {
    const t = dark.matches ? HOUSE_NIGHT : HOUSE_DAY, dpr = Math.min(devicePixelRatio || 1, 2), g = ground.getContext('2d'), q = Math.max(3, Math.round(unit)), wall = Math.round(topPad / q) * q;
    ground.width = W * dpr; ground.height = H * dpr; g.scale(dpr, dpr);
    const r = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x / q) * q, Math.round(y / q) * q, w * q, h * q); };
    g.fillStyle = t.wall; g.fillRect(0, 0, W, wall);
    for (let x = 0; x < W; x += q * 8) r(x, 0, 3, wall / q, t.stripe);
    const plank = q * 6;
    for (let y = wall, i = 0; y < H; y += plank, i++) {
      g.fillStyle = t.floor[i % 3]; g.fillRect(0, y, W, plank); g.fillStyle = t.seam; g.fillRect(0, y, W, 1.5);
      for (let x = (i * 37 % 26) * q; x < W; x += q * 34) r(x, y, .5, 6, t.seam);
    }
    r(0, wall - q * 3, W / q + 1, 2, t.trim); r(0, wall - q, W / q + 1, 1, t.edge);
    // a rug, rounded one block at a time
    const rw = Math.min(W * .74, 760) / q, rh = (H - wall) * .5 / q, rx = (W - rw * q) / 2, ry = wall + (H - wall) * .3;
    [[0, t.rug[0]], [2, t.rug[1]], [3, t.rug[2]]].forEach(([n, c]) => { for (const s of [0, 1, 2]) r(rx + (n + [4, 2, 0][s]) * q, ry + (n + s * 2) * q, rw - 2 * n - [8, 4, 0][s], rh - 2 * n - s * 4, c); });
    const tall = wall / q, windowAt = x => {
      const w = 20, h = Math.max(10, Math.min(18, tall - 10)), y = q * 3;
      r(x - q, y - q, w + 2, h + 2, t.trim); r(x, y, w, h, t.sky); r(x, y + (h - 4) * q, w, 4, t.hill); r(x + 3 * q, y + (h - 6) * q, 5, 2, t.hill);
      if (dark.matches) for (const [a, b] of [[3, 2], [8, 4], [15, 2], [17, 5]]) r(x + a * q, y + b * q, 1, 1, '#ffe9a8'); else { r(x + 12 * q, y + 2 * q, 5, 1, '#fff'); r(x + 13 * q, y + q, 3, 1, '#fff'); }
      r(x + 9 * q, y, 1, h, t.trim); r(x, y + Math.floor(h / 2) * q, w, 1, t.trim);
      for (const s of [-4, w]) r(x + s * q, y - q, 4, h + 2, t.rug[0]);
    };
    const heart = x => { const y = q * 4; r(x, y, 11, 10, t.edge); r(x + q, y + q, 9, 8, t.trim); ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'].forEach((row, j) => [...row].forEach((c, i) => +c && r(x + (2 + i) * q, y + (2 + j) * q, 1, 1, '#d9364f'))); };
    props.replaceChildren();
    const put = (kind, mid, base, z) => { const c = still(FURNITURE[kind](t), unit); c.style.left = mid - parseFloat(c.style.width) / 2 + 'px'; c.style.top = base - parseFloat(c.style.height) + 'px'; c.style.zIndex = z; props.append(c); };
    const back = wall + unit * 3, wide = W > 760;
    windowAt(W * (wide ? .14 : .2) - q * 10); if (wide) windowAt(W * .78 - q * 10);
    if (wide) heart(W * .33); heart(W * (wide ? .62 : .8) - q * 5);
    put('fire', W * .5, back, 2); put('sofa', W * (wide ? .15 : .17), back + unit, 2); put('plant', W * (wide ? .33 : .93), back, 2);
    if (wide) { put('shelf', W * .64, back, 2); put('sofa', W * .8, back + unit, 2); put('plant', W * .95, back, 2); }
    lanes.forEach((_, i) => {
      const y = topPad + (i + .5) * laneH, z = i * 10 + 11, kinds = [['bed', 'ball'], ['bowl', 'bone'], ['ball', 'bed']][i % 3];
      put(kinds[0], W * (i % 2 ? .86 : .13), y, z); put(kinds[1], W * (i % 2 ? .3 : .68), y, z);
    });
  }

  function landscape() {
    if (house) return room();
    const t = dark.matches ? NIGHT : DAY, r = rng(7), dpr = Math.min(devicePixelRatio || 1, 2), g = ground.getContext('2d'), q = Math.max(3, Math.round(unit));
    ground.width = W * dpr; ground.height = H * dpr; g.scale(dpr, dpr);
    g.fillStyle = t.a; g.fillRect(0, 0, W, H);
    const rows = lanes.length;
    for (let i = 0; i < rows; i++) { const y = topPad + i * laneH; if (i % 2) { g.fillStyle = t.b; g.fillRect(0, y, W, i === rows - 1 ? H - y : laneH); } }
    const dot = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x / q) * q, Math.round(y / q) * q, w * q, h * q); };
    for (let n = W * H / 5200; n > 0; n--) { const x = r() * W, y = r() * H; if (r() < .5) { dot(x, y, 1, 2, t.tuft); dot(x + q, y + q, 1, 1, t.tuft); dot(x + 2 * q, y, 1, 2, t.tuft); } else dot(x, y, 2 + Math.floor(r() * 3), 1, t.lit); }
    for (let n = W * H / 26000; n > 0; n--) { const x = r() * W, y = r() * H, c = ['#ffffff', '#ffd23f', '#ff8fa3'][Math.floor(r() * 3)]; dot(x - q, y, 3, 1, c); dot(x, y - q, 1, 3, c); dot(x, y, 1, 1, c === '#ffd23f' ? '#e58a1f' : '#ffd23f'); }
    props.replaceChildren();
    const put = (m, x, base, z, u = unit) => { const c = still(m, u); c.style.left = x + 'px'; c.style.top = base - parseFloat(c.style.height) + 'px'; c.style.zIndex = z; props.append(c); return parseFloat(c.style.width); };
    for (let x = -unit * 4; x < W;) x += put(tree(r, t.trees), x, topPad + unit * 2, 1) + unit * (r() * 5 - 1);
    lanes.forEach((_, i) => {
      const y = topPad + i * laneH;
      if (W > 760) { put(tree(r, t.trees), -unit * (3 + r() * 5), y + laneH, i * 10 + 14); put(tree(r, t.trees), W - unit * (5 + r() * 4), y + laneH * .98, i * 10 + 14); }
      for (let n = Math.round(W / 620 + r() * .9); n > 0; n--) put(r() < .55 ? bush(r, t.trees) : rock(r), (.08 + r() * .84) * W, y + laneH * .42, i * 10 + 11, unit * .8);
    });
  }

  function layout() {
    const w = scene.clientWidth, h = scene.clientHeight;
    if (!w || (w === W && h === H)) return false;
    W = w; H = h;
    const floor = house ? H * .7 : H, rows = Math.max(3, Math.round((floor - 50) / Math.max(92, Math.min(132, W * .24))));
    unit = Math.max(3.1, Math.min(5.6, (floor / rows) / 23)); topPad = house ? H * .3 : unit * 11; laneH = (H - topPad) / rows;
    lanes.forEach(l => l.dogs.forEach(d => d.node.remove()));
    let dir = 1;
    lanes = Array.from({ length: rows }, (_, i) => ({ i, dir: (dir = -dir), speed: (24 + rand() * 26) * (unit / 4) * (house ? .5 : 1), dogs: [], gap: 0 }));
    landscape(); fill(); return true;
  }

  const onScreen = () => new Set(lanes.flatMap(l => l.dogs.map(d => d.dog.id)));
  function nextDog() {
    const busy = onScreen();
    for (let n = 0; n < queue.length; n++) { const d = queue[next++ % queue.length]; if (!busy.has(d.id)) return d; }
    return null;
  }

  // "at" is how far the dog's nose is along its lane.
  function enter(lane, at) {
    const dog = nextDog(); if (!dog) return null;
    const s = sprite(dog, unit), node = el('button', 'walker'), pic = el('span', 'sprite'), tag = el('span', 'tag'), name = el('span');
    node.type = 'button'; node.setAttribute('aria-label', label(dog)); name.textContent = dog.name;
    const level = tagLevel(dog); if (level) { const dot = el('i', level); tag.append(dot); }
    tag.append(name); paint(pic, s); pic.style.animationDuration = `${.62 * Math.sqrt(s.scale) * 42 / (lane.speed / (unit / 4))}s`; pic.style.animationDelay = `-${rand()}s`;
    if (lane.dir < 0) pic.classList.add('left');
    node.append(tag, pic); node.style.zIndex = lane.i * 10 + 12;
    const w = Math.max(s.w, 60), d = { dog, node, w, at, held: false };
    node.style.width = w + 'px'; node.style.bottom = H - (topPad + (lane.i + .93) * laneH) + 'px';
    const hold = v => () => { d.held = v; };
    node.addEventListener('pointerenter', hold(true)); node.addEventListener('pointerleave', () => { d.held = document.activeElement === node && node.matches(':focus-visible'); });
    node.addEventListener('focus', () => { if (node.matches(':focus-visible')) d.held = true; }); node.addEventListener('blur', hold(false));
    node.addEventListener('click', () => onPick(dog, node));
    lane.dogs.push(d); place(lane, d); pack.append(node);
    lane.gap = unit * (14 + rand() * 34);
    return d;
  }
  const place = (lane, d) => { d.node.style.transform = `translate3d(${(lane.dir > 0 ? d.at - d.w : W - d.at).toFixed(1)}px,0,0)`; };

  function fill() {
    const spots = [];
    for (const lane of lanes) for (let at = W * (.75 + rand() * .3); at > 0; at -= unit * (36 + rand() * 34)) spots.push([lane, at, rand()]);
    // With only a few dogs, spread them over random lanes, but keep front to back order inside each lane.
    const use = spots.sort((a, b) => a[2] - b[2]).slice(0, queue.length).sort((a, b) => a[0].i - b[0].i || b[1] - a[1]);
    for (const [lane, at] of use) enter(lane, at);
  }

  function step(now) {
    if (!running) return;
    requestAnimationFrame(step);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (paused || !scene.offsetParent) return;
    for (const lane of lanes) {
      let ahead = Infinity;
      for (const d of lane.dogs) {
        const to = Math.min(d.at + (d.held ? 0 : lane.speed * dt), ahead - unit * 3), moves = to > d.at + .001;
        if (moves) { d.at = to; place(lane, d); }
        if (d.stopped !== !moves) { d.stopped = !moves; d.node.classList.toggle('stop', !moves); }
        ahead = d.at - d.w;
      }
      const first = lane.dogs[0];
      if (first && first.at - first.w > W && document.activeElement !== first.node) { first.node.remove(); lane.dogs.shift(); }
      const tail = lane.dogs.at(-1);
      if (tail ? tail.at - tail.w > lane.gap : rand() < dt * 1.2) enter(lane, 0);
    }
  }

  new ResizeObserver(() => layout()).observe(scene);
  dark.addEventListener('change', () => W && landscape());
  return {
    show(found) {
      const key = found.map(d => d.id).join();
      if (!running) { running = true; last = performance.now(); requestAnimationFrame(step); }
      if (key === stamp) return layout();
      stamp = key; queue = found; next = 0;
      if (!layout()) { lanes.forEach(l => { l.dogs.forEach(d => d.node.remove()); l.dogs = []; }); fill(); }
    },
    stop() { running = false; },
    pause(v) { paused = v; scene.classList.toggle('paused', v); },
    portrait(node, dog, u) { paint(node, sprite(dog, u)); },
  };
};
})();
