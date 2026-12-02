// Photo editor: a raster base (crop, rotate, cut-out, retouch), non-destructive light and colour,
// and editable layers on top (text, drawings, shapes, bubbles, images).
{
const $ = id => document.getElementById(id);
const toast = m => window.appToast && window.appToast(m);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const dims = i => [i.naturalWidth || i.width, i.naturalHeight || i.height];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const copyCanvas = src => { const c = canvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; };
const probe = t => { const c = canvas(1, 1); return c.toDataURL(t).startsWith('data:' + t); };
const MAXDIM = 4000;

// ---------- constants ----------
const ADJ = [['exposure', 'Exposure', -100, 100], ['brightness', 'Brightness', -100, 100], ['contrast', 'Contrast', -100, 100],
  ['saturation', 'Saturation', -100, 100], ['warmth', 'Warmth', -100, 100], ['tint', 'Tint', -100, 100],
  ['fade', 'Fade', 0, 100], ['vignette', 'Vignette', 0, 100], ['sharpen', 'Sharpen', 0, 100]];
const ZERO = Object.fromEntries(ADJ.map(a => [a[0], 0]));
const LOOKS = [['Original', {}], ['Vivid', {saturation: 35, contrast: 15, sharpen: 20}], ['Warm', {warmth: 35, saturation: 10}], ['Cool', {warmth: -30, tint: -5, contrast: 5}],
  ['Golden', {warmth: 45, exposure: 10, fade: 15, vignette: 25}], ['Faded', {fade: 45, contrast: -15, saturation: -25}],
  ['Mono', {saturation: -100, contrast: 20}], ['Noir', {saturation: -100, contrast: 45, exposure: -10, vignette: 50}]];
const FONTS = ['Red Hat Display', 'Anton', 'Bebas Neue', 'Playfair Display', 'Pacifico', 'Permanent Marker', 'Caveat', 'Roboto Mono'];
const SWATCH = ['#ffffff', '#111111', '#e0115f', '#ffcc00', '#2a5bd7', '#1f9d55', '#ff7a00', '#8a5cd6'];
const SHAPES = [['arrow', 'Arrow'], ['line', 'Line'], ['rect', 'Box'], ['ellipse', 'Oval'], ['bubble', 'Speech'], ['thought', 'Thought'], ['badge', 'Number'], ['star', 'Star']];
const ASPECTS = [['Free', 0], ['Original', -1], ['1:1', 1], ['4:5', 4 / 5], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9], ['9:16', 9 / 16]];
const OUT = {jpeg: ['JPEG', 'jpg', 'image/jpeg', true], png: ['PNG', 'png', 'image/png', false], webp: ['WebP', 'webp', 'image/webp', true]};
if (!probe('image/webp')) delete OUT.webp;

// ---------- state ----------
let doc = null;          // {W, H, base, orig, src, layers, adj, bg}
let ver = 0;             // bumps when base pixels change
const assets = new Map();
let nextLayer = 1, nextAsset = 1;
let sel = null, tool = 'move', pane = 'pTool';
let name = 'photo', scaledFrom = null, dl = null;
let hist = [], fut = [], pend = null;
let zoom = 'fit', vs = 1, ps = 1;
let hover = null, comparing = false, drag = null;
let cropR = null, cropAspect = 0;
let fmt = 'jpeg', q = 90, exportScale = 1;
const defs = {
  text: {text: 'Your text', font: 'Red Hat Display', size: 0, color: '#ffffff', bold: true, italic: false, align: 'center', stroke: '#111111', strokeW: 0, shadow: true, bgOn: false, bg: '#e0115f', opacity: 100},
  shape: {kind: 'arrow', stroke: '#e0115f', width: 0, fillOn: false, fill: '#ffffff', text: '', tsize: 0, tcolor: '#111111', opacity: 100},
  path: {color: '#e0115f', width: 0, hl: false, opacity: 100},
  cut: {mode: 'wand', tol: 30, soft: 2, size: 40},
  retouch: {mode: 'heal', size: 40}
};
let cloneSrc = null, badgeN = 1;
try { const s = JSON.parse(localStorage.getItem('imgedit2') || '{}'); if (OUT[s.fmt]) fmt = s.fmt; if (s.q) q = s.q; } catch (e) {}
const persist = () => { try { localStorage.setItem('imgedit2', JSON.stringify({fmt, q})); } catch (e) {} };

// ---------- pixels ----------
const isZero = a => ADJ.every(([k]) => !a[k]);
function apply(p, w, h, a) {
  if (isZero(a)) return;
  const ex = 2 ** (a.exposure / 100), br = a.brightness * 0.8, c = a.contrast * 1.28, cf = 259 * (c + 255) / (255 * (259 - c));
  const sat = 1 + a.saturation / 100, wr = a.warmth * 0.35, ti = a.tint * 0.35, fd = a.fade / 100, vg = a.vignette / 100;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = cf * (i * ex + br - 128) + 128;
  const cx = w / 2, cy = h / 2, fk = 1 - fd * 0.3, fa = fd * 45;
  let i = 0;
  for (let y = 0; y < h; y++) {
    const dy = (y + 0.5 - cy) / cy, dy2 = dy * dy;
    for (let x = 0; x < w; x++, i += 4) {
      let r = lut[p[i]], g = lut[p[i + 1]], b = lut[p[i + 2]];
      if (sat !== 1) { const L = 0.2126 * r + 0.7152 * g + 0.0722 * b; r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat; }
      r += wr; g -= ti; b -= wr;
      if (fd) { r = r * fk + fa; g = g * fk + fa; b = b * fk + fa; }
      if (vg) { const dx = (x + 0.5 - cx) / cx, d = (dx * dx + dy2) / 2, f = 1 - vg * 0.8 * d * Math.sqrt(d); r *= f; g *= f; b *= f; }
      p[i] = r; p[i + 1] = g; p[i + 2] = b;
    }
  }
  if (a.sharpen) {
    const k = a.sharpen / 100 * 0.9, src = new Uint8ClampedArray(p), row = w * 4;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const j = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) p[j + ch] = src[j + ch] * (1 + 4 * k) - k * (src[j + ch - 4] + src[j + ch + 4] + src[j + ch - row] + src[j + ch + row]);
    }
  }
}

// ---------- layers: geometry and drawing ----------
const fontOf = L => `${L.italic ? 'italic ' : ''}${L.bold ? 700 : 400} ${L.size}px "${L.font}", sans-serif`;
const mctx = canvas(1, 1).getContext('2d');
function textBox(L) {
  mctx.font = fontOf(L);
  const lines = String(L.text || ' ').split('\n'), lh = L.size * 1.2, pad = L.bgOn ? L.size * 0.35 : L.size * 0.08;
  const w = Math.max(...lines.map(s => mctx.measureText(s || ' ').width)) + pad * 2 + L.size * L.strokeW / 50;
  return {lines, lh, pad, w, h: lines.length * lh + pad * 2};
}
function wrap(text, maxW, font) {
  mctx.font = font;
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? line + ' ' + word : word;
      if (mctx.measureText(t).width > maxW && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}
// local box: centre (cx, cy), size (w, h), rotation rot (radians)
function box(L) {
  if (L.type === 'text') { const b = textBox(L); return {cx: L.x, cy: L.y, w: b.w, h: b.h, rot: L.rot || 0}; }
  if (L.type === 'image') return {cx: L.x, cy: L.y, w: L.w, h: L.h, rot: L.rot || 0};
  if (L.type === 'path') {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < L.pts.length; i += 2) { x0 = Math.min(x0, L.pts[i]); x1 = Math.max(x1, L.pts[i]); y0 = Math.min(y0, L.pts[i + 1]); y1 = Math.max(y1, L.pts[i + 1]); }
    const m = L.width / 2;
    return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m, rot: 0};
  }
  const x0 = Math.min(L.x1, L.x2), x1 = Math.max(L.x1, L.x2), y0 = Math.min(L.y1, L.y2), y1 = Math.max(L.y1, L.y2), m = L.width / 2;
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m, rot: 0};
}
const toLocal = (b, x, y) => { const c = Math.cos(-b.rot), s = Math.sin(-b.rot), dx = x - b.cx, dy = y - b.cy; return [dx * c - dy * s, dx * s + dy * c]; };
const toWorld = (b, lx, ly) => { const c = Math.cos(b.rot), s = Math.sin(b.rot); return [b.cx + lx * c - ly * s, b.cy + lx * s + ly * c]; };
const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };

function hit(L, x, y, tol) {
  if (L.hidden) return false;
  if (L.type === 'path') { for (let i = 2; i < L.pts.length; i += 2) if (segDist(x, y, L.pts[i - 2], L.pts[i - 1], L.pts[i], L.pts[i + 1]) < L.width / 2 + tol) return true; return L.pts.length === 2 && Math.hypot(x - L.pts[0], y - L.pts[1]) < L.width / 2 + tol; }
  if (L.type === 'shape' && (L.kind === 'line' || L.kind === 'arrow')) return segDist(x, y, L.x1, L.y1, L.x2, L.y2) < L.width / 2 + tol;
  const b = box(L), [lx, ly] = toLocal(b, x, y);
  return Math.abs(lx) <= b.w / 2 + tol && Math.abs(ly) <= b.h / 2 + tol;
}

function bubblePath(x, k, x0, y0, w, h) {
  const bh = h * 0.78, r = Math.min(w, bh) * 0.22, bot = y0 + bh;
  x.beginPath();
  x.moveTo(x0 + r, y0); x.lineTo(x0 + w - r, y0); x.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  x.lineTo(x0 + w, bot - r); x.quadraticCurveTo(x0 + w, bot, x0 + w - r, bot);
  x.lineTo(x0 + w * 0.42, bot); x.lineTo(x0 + w * 0.14, y0 + h); x.lineTo(x0 + w * 0.26, bot);
  x.lineTo(x0 + r, bot); x.quadraticCurveTo(x0, bot, x0, bot - r); x.lineTo(x0, y0 + r); x.quadraticCurveTo(x0, y0, x0 + r, y0);
  x.closePath();
}
function drawLayer(x, L) {
  if (L.hidden) return;
  const tf = x.getTransform(), sc = Math.hypot(tf.a, tf.b);
  x.save();
  x.globalAlpha = (L.opacity ?? 100) / 100;
  if (L.type === 'text') {
    const b = textBox(L);
    x.translate(L.x, L.y); x.rotate(L.rot || 0);
    if (L.bgOn) { x.fillStyle = L.bg; x.beginPath(); x.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, L.size * 0.22); x.fill(); }
    x.font = fontOf(L); x.textBaseline = 'middle'; x.textAlign = L.align;
    const tx = L.align === 'left' ? -b.w / 2 + b.pad : L.align === 'right' ? b.w / 2 - b.pad : 0;
    if (L.shadow && !L.bgOn) { x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = L.size * 0.18 * sc; x.shadowOffsetY = L.size * 0.05 * sc; }
    b.lines.forEach((ln, i) => {
      const ty = -b.h / 2 + b.pad + b.lh * (i + 0.5);
      if (L.strokeW) { x.lineWidth = L.size * L.strokeW / 50; x.lineJoin = 'round'; x.strokeStyle = L.stroke; x.strokeText(ln, tx, ty); x.shadowColor = 'transparent'; }
      x.fillStyle = L.color; x.fillText(ln, tx, ty);
    });
  } else if (L.type === 'image') {
    const a = assets.get(L.asset);
    x.translate(L.x, L.y); x.rotate(L.rot || 0);
    if (L.shadow) { x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = Math.max(L.w, L.h) * 0.04 * sc; x.shadowOffsetY = Math.max(L.w, L.h) * 0.015 * sc; }
    if (L.border) { x.fillStyle = L.bcolor; const bw = L.border * Math.max(L.w, L.h) / 400; x.fillRect(-L.w / 2 - bw, -L.h / 2 - bw, L.w + bw * 2, L.h + bw * 2); x.shadowColor = 'transparent'; }
    x.scale(L.fx ? -1 : 1, 1);
    if (a) x.drawImage(a, -L.w / 2, -L.h / 2, L.w, L.h);
  } else if (L.type === 'path') {
    const p = L.pts;
    x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = L.width; x.strokeStyle = L.color;
    if (L.hl) { x.globalCompositeOperation = 'multiply'; x.globalAlpha *= 0.45; x.lineCap = 'square'; }
    x.beginPath(); x.moveTo(p[0], p[1]);
    if (p.length === 2) x.lineTo(p[0] + 0.01, p[1]);
    for (let i = 2; i < p.length - 2; i += 2) x.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    if (p.length > 2) x.lineTo(p[p.length - 2], p[p.length - 1]);
    x.stroke();
  } else if (L.type === 'shape') {
    const x0 = Math.min(L.x1, L.x2), y0 = Math.min(L.y1, L.y2), w = Math.abs(L.x2 - L.x1), h = Math.abs(L.y2 - L.y1), k = L.kind;
    x.lineWidth = L.width; x.strokeStyle = L.stroke; x.fillStyle = L.fill; x.lineJoin = 'round'; x.lineCap = 'round';
    if (k === 'line' || k === 'arrow') {
      const ang = Math.atan2(L.y2 - L.y1, L.x2 - L.x1), len = Math.hypot(L.x2 - L.x1, L.y2 - L.y1), hl = Math.min(len * 0.6, Math.max(L.width * 3.6, 14));
      const ex = k === 'arrow' ? L.x2 - Math.cos(ang) * hl * 0.8 : L.x2, ey = k === 'arrow' ? L.y2 - Math.sin(ang) * hl * 0.8 : L.y2;
      x.beginPath(); x.moveTo(L.x1, L.y1); x.lineTo(ex, ey); x.stroke();
      if (k === 'arrow') {
        x.fillStyle = L.stroke; x.beginPath(); x.moveTo(L.x2, L.y2);
        x.lineTo(L.x2 - Math.cos(ang - 0.45) * hl, L.y2 - Math.sin(ang - 0.45) * hl);
        x.lineTo(L.x2 - Math.cos(ang + 0.45) * hl, L.y2 - Math.sin(ang + 0.45) * hl); x.closePath(); x.fill();
      }
    } else {
      if (k === 'rect') { x.beginPath(); x.roundRect(x0, y0, w, h, Math.min(w, h) * 0.06); }
      else if (k === 'ellipse' || k === 'badge') { x.beginPath(); x.ellipse(x0 + w / 2, y0 + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); }
      else if (k === 'bubble') bubblePath(x, 0, x0, y0, w, h);
      else if (k === 'thought') {
        x.beginPath(); x.ellipse(x0 + w / 2, y0 + h * 0.38, w / 2, h * 0.38, 0, 0, Math.PI * 2);
        const dots = [[0.22, 0.84, 0.07], [0.1, 0.96, 0.04]];
        for (const [fx, fy, fr] of dots) { const r = Math.min(w, h) * fr; x.moveTo(x0 + w * fx + r, y0 + h * fy); x.arc(x0 + w * fx, y0 + h * fy, r, 0, Math.PI * 2); }
      } else if (k === 'star') {
        x.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1; x.lineTo(x0 + w / 2 + Math.cos(a) * w / 2 * r, y0 + h / 2 + Math.sin(a) * h / 2 * r); }
        x.closePath();
      }
      if (L.fillOn || k === 'badge') { x.fillStyle = k === 'badge' && !L.fillOn ? L.stroke : L.fill; x.fill(); }
      if (L.width && !(k === 'badge' && !L.fillOn)) x.stroke();
      const txt = k === 'badge' ? String(L.text || '') : L.text;
      if (txt) {
        const area = k === 'bubble' ? [x0, y0, w, h * 0.78] : k === 'thought' ? [x0, y0, w, h * 0.76] : [x0, y0, w, h];
        const size = k === 'badge' ? h * 0.55 : L.tsize, font = `700 ${size}px "Red Hat Display", sans-serif`;
        const lines = k === 'badge' ? [txt] : wrap(txt, area[2] * (k === 'rect' ? 0.88 : 0.72), font), lh = size * 1.2;
        x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = k === 'badge' ? (L.fillOn ? L.stroke : '#fff') : L.tcolor;
        lines.forEach((ln, i) => x.fillText(ln, area[0] + area[2] / 2, area[1] + area[3] / 2 + (i - (lines.length - 1) / 2) * lh));
      }
    }
  }
  x.restore();
}
const fontAsked = new Set();
function ensureFonts() {
  if (!document.fonts) return;
  for (const L of doc.layers) if (L.type === 'text') { const f = fontOf({...L, size: 40}); if (!fontAsked.has(f) && !document.fonts.check(f)) { fontAsked.add(f); document.fonts.load(f).then(() => { adjC.k = adjC.k; req(); }).catch(() => {}); } }
}
function drawLayers(x, k) { x.save(); x.scale(k, k); for (const L of doc.layers) drawLayer(x, L); x.restore(); }

// ---------- history ----------
const snap = () => JSON.stringify({layers: doc.layers, adj: doc.adj, bg: doc.bg});
const begin = () => { if (!pend) pend = snap(); };
function end(px) {
  if (!pend && !px) return;
  const s0 = pend || snap(), s1 = snap(); pend = null;
  if (s0 === s1 && !px) return;
  hist.push({s0, s1, px}); fut = [];
  let bytes = 0;
  for (let i = hist.length - 1; i >= 0; i--) { bytes += pxBytes(hist[i].px); if (bytes > 450e6 || hist.length - i > 150) { hist.splice(0, i + 1); break; } }
  sync();
}
const pxBytes = px => !px ? 0 : px.kind === 'rect' ? px.data.data.length : px.W * px.H * 8;
function swapPx(px) {
  if (!px) return;
  if (px.kind === 'rect') { const x = doc.base.getContext('2d'), cur = x.getImageData(px.x, px.y, px.data.width, px.data.height); x.putImageData(px.data, px.x, px.y); px.data = cur; }
  else { const o = {base: doc.base, orig: doc.orig, W: doc.W, H: doc.H}; Object.assign(doc, {base: px.base, orig: px.orig, W: px.W, H: px.H}); Object.assign(px, o); }
  ver++;
}
function setState(s) { const o = JSON.parse(s); doc.layers = o.layers; doc.adj = o.adj; doc.bg = o.bg; if (!doc.layers.some(l => l.id === sel)) sel = null; }
function undo() { if (!hist.length || drag) return; const e = hist.pop(); swapPx(e.px); setState(e.s0); fut.push(e); cropR = null; refresh(true); }
function redo() { if (!fut.length || drag) return; const e = fut.pop(); swapPx(e.px); setState(e.s1); hist.push(e); cropR = null; refresh(true); }
const fullPx = () => ({kind: 'full', base: doc.base, orig: doc.orig, W: doc.W, H: doc.H});

// ---------- view ----------
const cv = $('cv'), cx = cv.getContext('2d'), stage = $('stage');
function layout() {
  if (!doc) return;
  const aw = Math.max(100, stage.clientWidth - 32), ah = Math.max(100, stage.clientHeight - 32);
  const fit = Math.min(aw / doc.W, ah / doc.H, 2);
  vs = zoom === 'fit' ? fit : zoom;
  const cw = doc.W * vs, ch = doc.H * vs, dpr = window.devicePixelRatio || 1;
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  const k = Math.min(dpr * vs, 4096 / Math.max(doc.W, doc.H));
  const pw = Math.max(1, Math.round(doc.W * k)), ph = Math.max(1, Math.round(doc.H * k));
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  ps = pw / doc.W;
  $('eZoom').textContent = zoom === 'fit' ? `Fit ${Math.round(vs * 100)}%` : Math.round(vs * 100) + '%';
}
let adjC = {k: '', c: null};
function adjusted() {
  const key = ver + JSON.stringify(doc.adj) + cv.width + doc.W;
  if (adjC.k === key) return adjC.c;
  const lim = Math.min(1, Math.sqrt(2.6e6 / (cv.width * cv.height)));
  const c = canvas(cv.width * lim, cv.height * lim), x = c.getContext('2d', {willReadFrequently: true});
  x.drawImage(doc.base, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height); apply(d.data, c.width, c.height, doc.adj); x.putImageData(d, 0, 0);
  adjC = {k: key, c};
  return c;
}
let raf = 0;
const req = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
function render() {
  if (!doc) return;
  layout();
  const W = cv.width, H = cv.height;
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, W, H);
  cx.imageSmoothingQuality = 'high';
  if (doc.bg) { cx.fillStyle = doc.bg; cx.fillRect(0, 0, W, H); }
  if (comparing || isZero(doc.adj)) cx.drawImage(doc.base, 0, 0, W, H); else cx.drawImage(adjusted(), 0, 0, W, H);
  if (!comparing) { ensureFonts(); drawLayers(cx, ps); }
  if (maskC && maskOn) { cx.globalAlpha = 0.5; cx.drawImage(maskC, 0, 0, W, H); cx.globalAlpha = 1; }
  overlay();
}
function overlay() {
  const k = ps, u = ps / vs;
  if (tool === 'crop' && cropR) {
    const r = cropR;
    cx.save(); cx.fillStyle = 'rgba(7,15,38,.6)'; cx.beginPath(); cx.rect(0, 0, cv.width, cv.height); cx.rect(r.x * k, r.y * k, r.w * k, r.h * k); cx.fill('evenodd');
    cx.strokeStyle = '#fff'; cx.lineWidth = 2 * u; cx.strokeRect(r.x * k, r.y * k, r.w * k, r.h * k);
    cx.strokeStyle = 'rgba(255,255,255,.5)'; cx.lineWidth = 1 * u; cx.beginPath();
    for (const f of [1 / 3, 2 / 3]) { cx.moveTo((r.x + r.w * f) * k, r.y * k); cx.lineTo((r.x + r.w * f) * k, (r.y + r.h) * k); cx.moveTo(r.x * k, (r.y + r.h * f) * k); cx.lineTo((r.x + r.w) * k, (r.y + r.h * f) * k); }
    cx.stroke();
    for (const [hx, hy] of cropHandles()) handle(hx * k, hy * k, u);
    const label = `${Math.round(r.w)} × ${Math.round(r.h)}`; cx.font = `700 ${13 * u}px "Red Hat Text", sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const tw = cx.measureText(label).width + 14 * u; cx.fillStyle = 'rgba(7,15,38,.8)'; cx.fillRect((r.x + r.w / 2) * k - tw / 2, (r.y + r.h / 2) * k - 12 * u, tw, 24 * u); cx.fillStyle = '#fff'; cx.fillText(label, (r.x + r.w / 2) * k, (r.y + r.h / 2) * k);
    cx.restore();
  }
  const L = selLayer();
  if (L && !comparing && tool !== 'crop') {
    cx.save(); cx.strokeStyle = '#e0115f'; cx.lineWidth = 1.5 * u; cx.setLineDash([5 * u, 4 * u]);
    if (isSeg(L)) { cx.beginPath(); cx.moveTo(L.x1 * k, L.y1 * k); cx.lineTo(L.x2 * k, L.y2 * k); cx.stroke(); cx.setLineDash([]); handle(L.x1 * k, L.y1 * k, u); handle(L.x2 * k, L.y2 * k, u); }
    else {
      const b = box(L), c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => toWorld(b, sx * b.w / 2, sy * b.h / 2));
      cx.beginPath(); c.forEach(([px, py], i) => i ? cx.lineTo(px * k, py * k) : cx.moveTo(px * k, py * k)); cx.closePath(); cx.stroke(); cx.setLineDash([]);
      handle(c[2][0] * k, c[2][1] * k, u);
      if (L.type === 'text' || L.type === 'image') { const [rx, ry] = toWorld(b, 0, -b.h / 2 - 28 / vs); cx.beginPath(); const [tx, ty] = toWorld(b, 0, -b.h / 2); cx.moveTo(tx * k, ty * k); cx.lineTo(rx * k, ry * k); cx.stroke(); handle(rx * k, ry * k, u, true); }
    }
    cx.restore();
  }
  if (hover && brushTool() && !comparing) {
    const r = brushSize() / 2;
    cx.save(); cx.lineWidth = 1.5 * u; cx.strokeStyle = '#fff'; cx.beginPath(); cx.arc(hover[0] * k, hover[1] * k, r * k, 0, Math.PI * 2); cx.stroke();
    cx.strokeStyle = '#111'; cx.setLineDash([3 * u, 3 * u]); cx.stroke(); cx.restore();
  }
  if (cloneSrc && tool === 'retouch' && defs.retouch.mode === 'clone') {
    const [sx, sy] = drag && drag.cloneOff ? [hover[0] - drag.cloneOff[0], hover[1] - drag.cloneOff[1]] : cloneSrc;
    cx.save(); cx.strokeStyle = '#2a5bd7'; cx.lineWidth = 2 * u; cx.beginPath(); cx.arc(sx * k, sy * k, brushSize() / 2 * k, 0, Math.PI * 2);
    cx.moveTo((sx - 6 / vs) * k, sy * k); cx.lineTo((sx + 6 / vs) * k, sy * k); cx.moveTo(sx * k, (sy - 6 / vs) * k); cx.lineTo(sx * k, (sy + 6 / vs) * k); cx.stroke(); cx.restore();
  }
}
function handle(x, y, u, round) { cx.save(); cx.setLineDash([]); cx.fillStyle = '#fff'; cx.strokeStyle = '#e0115f'; cx.lineWidth = 2.5 * u; cx.beginPath(); cx.arc(x, y, (round ? 8 : 9) * u, 0, Math.PI * 2); cx.fill(); cx.stroke(); cx.restore(); }
const isSeg = L => L.type === 'shape' && (L.kind === 'line' || L.kind === 'arrow');
const selLayer = () => doc && doc.layers.find(l => l.id === sel) || null;
const brushTool = () => (tool === 'cutout' && defs.cut.mode !== 'wand') || tool === 'retouch' || tool === 'draw';
const brushSize = () => tool === 'draw' ? (selLayer()?.type === 'path' ? selLayer().width : defs.path.width) : tool === 'cutout' ? defs.cut.size : defs.retouch.size;
const scaleDef = f => Math.max(1, Math.round(Math.max(doc.W, doc.H) * f));

// ---------- pointer ----------
const docPt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * doc.W, (e.clientY - r.top) / r.height * doc.H]; };
const near = (x, y, hx, hy) => Math.hypot(x - hx, y - hy) < 14 / vs;
function handleAt(x, y) {
  const L = selLayer(); if (!L) return null;
  if (isSeg(L)) return near(x, y, L.x1, L.y1) ? 'p1' : near(x, y, L.x2, L.y2) ? 'p2' : null;
  const b = box(L), [hx, hy] = toWorld(b, b.w / 2, b.h / 2);
  if (near(x, y, hx, hy)) return 'scale';
  if (L.type === 'text' || L.type === 'image') { const [rx, ry] = toWorld(b, 0, -b.h / 2 - 28 / vs); if (near(x, y, rx, ry)) return 'rotate'; }
  return null;
}
const topHit = (x, y) => { for (let i = doc.layers.length - 1; i >= 0; i--) if (hit(doc.layers[i], x, y, 6 / vs)) return doc.layers[i]; return null; };

function moveLayer(L, dx, dy) {
  if (L.type === 'text' || L.type === 'image') { L.x += dx; L.y += dy; }
  else if (L.type === 'path') for (let i = 0; i < L.pts.length; i += 2) { L.pts[i] += dx; L.pts[i + 1] += dy; }
  else { L.x1 += dx; L.x2 += dx; L.y1 += dy; L.y2 += dy; }
}
function scaleLayer(L, s, ox, oy) {
  if (L.type === 'text') { L.size = Math.max(4, L.size * s); }
  else if (L.type === 'image') { L.w *= s; L.h *= s; }
  else if (L.type === 'path') { for (let i = 0; i < L.pts.length; i += 2) { L.pts[i] = ox + (L.pts[i] - ox) * s; L.pts[i + 1] = oy + (L.pts[i + 1] - oy) * s; } L.width = Math.max(1, L.width * s); }
  else { L.x1 = ox + (L.x1 - ox) * s; L.x2 = ox + (L.x2 - ox) * s; L.y1 = oy + (L.y1 - oy) * s; L.y2 = oy + (L.y2 - oy) * s; L.width = L.width * s; if (L.tsize) L.tsize = Math.max(4, L.tsize * s); }
}

cv.addEventListener('pointerdown', e => {
  if (!doc || e.button > 0) return;
  e.preventDefault(); cv.focus({preventScroll: true});
  try { cv.setPointerCapture(e.pointerId); } catch (er) {}
  const [x, y] = docPt(e);
  hover = [x, y];
  const h = ['move', 'text', 'shape', 'image'].includes(tool) ? handleAt(x, y) : null;
  if (h) { const L = selLayer(); begin(); drag = {kind: h, L, start: JSON.parse(JSON.stringify(L)), x, y, b: box(L)}; return; }
  if (tool === 'move' || tool === 'image') {
    const L = topHit(x, y);
    sel = L ? L.id : null;
    if (L) { begin(); drag = {kind: 'move', L, x, y}; }
    sync(); req(); return;
  }
  if (tool === 'crop') return cropDown(x, y);
  if (tool === 'text') {
    const L = topHit(x, y);
    if (L && L.type === 'text') { sel = L.id; begin(); drag = {kind: 'move', L, x, y}; sync(); req(); return; }
    begin();
    const T = {...defs.text, id: nextLayer++, type: 'text', x, y, rot: 0, size: defs.text.size || scaleDef(0.07)};
    doc.layers.push(T); sel = T.id; end(); setTool('move', true); sync(); req();
    setTimeout(() => { const ta = $('pf-text'); if (ta) { ta.focus(); ta.select(); } }, 30);
    return;
  }
  if (tool === 'shape') {
    const S = selLayer();
    if (S && S.type === 'shape' && hit(S, x, y, 6 / vs) && !e.altKey) { begin(); drag = {kind: 'move', L: S, x, y}; return; }
    begin();
    const d = defs.shape, L = {...d, id: nextLayer++, type: 'shape', x1: x, y1: y, x2: x, y2: y, width: d.width || scaleDef(0.006), tsize: d.tsize || scaleDef(0.035)};
    if (d.kind === 'badge') { const r = scaleDef(0.03); Object.assign(L, {x1: x - r, y1: y - r, x2: x + r, y2: y + r, text: String(badgeN++)}); doc.layers.push(L); sel = L.id; end(); sync(); req(); return; }
    if (d.kind === 'bubble' || d.kind === 'thought') { L.fillOn = true; if (!L.text) L.text = 'Say something!'; }
    doc.layers.push(L); sel = L.id; drag = {kind: 'create', L, x, y, shift: e.shiftKey}; sync(); req(); return;
  }
  if (tool === 'draw') {
    begin();
    const d = defs.path, L = {...d, id: nextLayer++, type: 'path', pts: [x, y], width: d.width || scaleDef(0.008)};
    doc.layers.push(L); sel = null; drag = {kind: 'draw', L}; req(); return;
  }
  if (tool === 'cutout') {
    if (defs.cut.mode === 'wand') { wand(x, y); return; }
    drag = {kind: 'brush', snap: copyCanvas(doc.base), bb: [x, y, x, y], last: [x, y]}; stamp(x, y, x, y); return;
  }
  if (tool === 'retouch') {
    const m = defs.retouch.mode;
    if (m === 'clone') {
      if (e.altKey || !cloneSrc || cloneSetNext) { cloneSrc = [x, y]; cloneSetNext = false; sync(); toast('Clone source set. Now paint where you want to copy it.'); req(); return; }
      drag = {kind: 'brush', snap: copyCanvas(doc.base), bb: [x, y, x, y], last: [x, y], cloneOff: [x - cloneSrc[0], y - cloneSrc[1]]}; stamp(x, y, x, y); return;
    }
    ensureMask(); maskOn = true;
    drag = {kind: 'mask', bb: [x, y, x, y], last: [x, y]}; maskLine(x, y, x, y); req(); return;
  }
});
cv.addEventListener('pointermove', e => {
  if (!doc) return;
  const [x, y] = docPt(e);
  hover = [x, y];
  if (!drag) { if (brushTool() || cloneSrc) req(); cv.style.cursor = cursorFor(x, y); return; }
  const d = drag, L = d.L;
  if (d.kind === 'move') { moveLayer(L, x - d.x, y - d.y); d.x = x; d.y = y; }
  else if (d.kind === 'p1') { L.x1 = x; L.y1 = y; }
  else if (d.kind === 'p2') { L.x2 = x; L.y2 = y; }
  else if (d.kind === 'scale') {
    const b = d.b, d0 = Math.hypot(d.x - b.cx, d.y - b.cy), d1 = Math.hypot(x - b.cx, y - b.cy), s = d1 / Math.max(1, d0);
    Object.assign(L, JSON.parse(JSON.stringify(d.start))); scaleLayer(L, s, b.cx, b.cy);
  }
  else if (d.kind === 'rotate') { let a = Math.atan2(y - d.b.cy, x - d.b.cx) + Math.PI / 2; if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; L.rot = a; }
  else if (d.kind === 'create') {
    let nx = x, ny = y;
    if (e.shiftKey) {
      if (isSeg(L)) { const a = Math.round(Math.atan2(y - L.y1, x - L.x1) / (Math.PI / 4)) * Math.PI / 4, r = Math.hypot(x - L.x1, y - L.y1); nx = L.x1 + Math.cos(a) * r; ny = L.y1 + Math.sin(a) * r; }
      else { const s = Math.max(Math.abs(x - L.x1), Math.abs(y - L.y1)); nx = L.x1 + Math.sign(x - L.x1 || 1) * s; ny = L.y1 + Math.sign(y - L.y1 || 1) * s; }
    }
    L.x2 = nx; L.y2 = ny;
  }
  else if (d.kind === 'draw') { const p = L.pts, lx = p[p.length - 2], ly = p[p.length - 1]; if (Math.hypot(x - lx, y - ly) > 1.5 / vs) p.push(x, y); }
  else if (d.kind === 'crop') cropMove(x, y, e.shiftKey);
  else if (d.kind === 'brush') { stamp(d.last[0], d.last[1], x, y); d.last = [x, y]; }
  else if (d.kind === 'mask') { maskLine(d.last[0], d.last[1], x, y); d.last = [x, y]; }
  req();
});
const finish = () => {
  const d = drag; if (!d) return; drag = null;
  if (d.kind === 'create') {
    const L = d.L;
    if (Math.hypot(L.x2 - L.x1, L.y2 - L.y1) < 6 / vs) {
      const s = scaleDef(0.12);
      if (isSeg(L)) { L.x2 = L.x1 + s * 1.4; L.y2 = L.y1 - s * 0.5; } else { L.x1 -= s; L.y1 -= s * 0.7; L.x2 = L.x1 + s * 2; L.y2 = L.y1 + s * 1.4; }
    }
    end();
  } else if (d.kind === 'brush') endBrush(d);
  else if (d.kind === 'mask') applyMask(d);
  else if (d.kind !== 'crop') end();
  sync(); req();
};
cv.addEventListener('pointerup', finish);
cv.addEventListener('pointercancel', finish);
cv.addEventListener('pointerleave', () => { if (!drag) { hover = null; req(); } });
cv.addEventListener('dblclick', e => {
  const [x, y] = docPt(e), L = topHit(x, y);
  if (L && (L.type === 'text' || L.type === 'shape')) { sel = L.id; setTool('move', true); sync(); setTimeout(() => { const ta = $('pf-text'); if (ta) { ta.focus(); ta.select(); } }, 30); }
});
function cursorFor(x, y) {
  if (tool === 'crop') { const h = cropHandleAt(x, y); return h === 'nw' || h === 'se' ? 'nwse-resize' : h ? 'nesw-resize' : cropR && x > cropR.x && x < cropR.x + cropR.w && y > cropR.y && y < cropR.y + cropR.h ? 'move' : 'crosshair'; }
  const h = handleAt(x, y); if (h === 'rotate') return 'grab'; if (h) return 'nwse-resize';
  if (brushTool()) return 'none';
  if (tool === 'text') return 'text';
  if (tool === 'shape' || (tool === 'cutout' && defs.cut.mode === 'wand') || (tool === 'retouch')) return 'crosshair';
  return topHit(x, y) ? 'move' : 'default';
}

// ---------- crop ----------
const cropHandles = () => { const r = cropR; return [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]; };
function cropHandleAt(x, y) { if (!cropR) return null; const n = ['nw', 'ne', 'sw', 'se']; const i = cropHandles().findIndex(([hx, hy]) => near(x, y, hx, hy)); return i < 0 ? null : n[i]; }
const ratio = () => cropAspect === -1 ? doc.W / doc.H : cropAspect;
function cropDown(x, y) {
  const h = cropHandleAt(x, y), r = cropR;
  if (h) drag = {kind: 'crop', h, start: {...r}};
  else if (r && x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) drag = {kind: 'crop', h: 'move', start: {...r}, x, y};
  else { cropR = {x, y, w: 1, h: 1}; drag = {kind: 'crop', h: 'se', start: {...cropR}}; }
}
function cropMove(x, y) {
  const d = drag, s = d.start, W = doc.W, H = doc.H, MIN = 8;
  if (d.h === 'move') { cropR.x = clamp(s.x + x - d.x, 0, W - s.w); cropR.y = clamp(s.y + y - d.y, 0, H - s.h); return; }
  const sx = d.h.includes('e') ? 1 : -1, sy = d.h.includes('s') ? 1 : -1;
  const ax = sx > 0 ? s.x : s.x + s.w, ay = sy > 0 ? s.y : s.y + s.h, maxW = sx > 0 ? W - ax : ax, maxH = sy > 0 ? H - ay : ay;
  let w = clamp(sx * (x - ax), MIN, maxW), h = clamp(sy * (y - ay), MIN, maxH);
  const r = ratio();
  if (r) { h = w / r; if (h > maxH) { h = maxH; w = h * r; } }
  cropR = {x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w, h};
}
function setAspect(r) {
  cropAspect = r;
  const a = ratio();
  if (a) { let w = doc.W, h = w / a; if (h > doc.H) { h = doc.H; w = h * a; } w *= 0.92; h *= 0.92; cropR = {x: (doc.W - w) / 2, y: (doc.H - h) / 2, w, h}; }
  sync(); req();
}
function applyCrop() {
  if (!cropR) return;
  const r = {x: Math.round(cropR.x), y: Math.round(cropR.y), w: Math.round(cropR.w), h: Math.round(cropR.h)};
  if (r.w < 2 || r.h < 2 || (r.x === 0 && r.y === 0 && r.w === doc.W && r.h === doc.H)) { setTool('move'); return; }
  begin();
  const px = fullPx(), cut = c => { const n = canvas(r.w, r.h); n.getContext('2d').drawImage(c, -r.x, -r.y); return n; };
  doc.base = cut(doc.base); doc.orig = cut(doc.orig); doc.W = r.w; doc.H = r.h;
  for (const L of doc.layers) moveLayer(L, -r.x, -r.y);
  ver++; cropR = null; end(px); setTool('move'); refresh(true);
}

// ---------- rotate and flip ----------
function transformDoc(kind) {
  begin();
  const px = fullPx(), W = doc.W, H = doc.H, swap = kind !== 'h' && kind !== 'v';
  const tf = c => {
    const n = canvas(swap ? H : W, swap ? W : H), x = n.getContext('2d');
    if (kind === 'cw') { x.translate(H, 0); x.rotate(Math.PI / 2); } else if (kind === 'ccw') { x.translate(0, W); x.rotate(-Math.PI / 2); }
    else if (kind === 'h') { x.translate(W, 0); x.scale(-1, 1); } else { x.translate(0, H); x.scale(1, -1); }
    x.drawImage(c, 0, 0); return n;
  };
  const pt = (x, y) => kind === 'cw' ? [H - y, x] : kind === 'ccw' ? [y, W - x] : kind === 'h' ? [W - x, y] : [x, H - y];
  doc.base = tf(doc.base); doc.orig = tf(doc.orig);
  if (swap) { doc.W = H; doc.H = W; }
  for (const L of doc.layers) {
    if (L.type === 'text' || L.type === 'image') {
      [L.x, L.y] = pt(L.x, L.y);
      if (kind === 'cw') L.rot = (L.rot || 0) + Math.PI / 2; else if (kind === 'ccw') L.rot = (L.rot || 0) - Math.PI / 2;
      else { L.rot = -(L.rot || 0); if (L.type === 'image') { if (kind === 'h') L.fx = !L.fx; else { L.fx = !L.fx; L.rot += Math.PI; } } }
    } else if (L.type === 'path') { for (let i = 0; i < L.pts.length; i += 2) [L.pts[i], L.pts[i + 1]] = pt(L.pts[i], L.pts[i + 1]); }
    else { [L.x1, L.y1] = pt(L.x1, L.y1); [L.x2, L.y2] = pt(L.x2, L.y2); }
  }
  ver++; end(px); refresh(true);
}

// ---------- brushes: cut-out erase/restore and clone ----------
function stamp(ax, ay, bx, by) {
  const d = drag, x = doc.base.getContext('2d'), r = brushSize() / 2, n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (r / 4)));
  for (let i = 0; i <= n; i++) {
    const px = ax + (bx - ax) * i / n, py = ay + (by - ay) * i / n;
    d.bb = [Math.min(d.bb[0], px - r), Math.min(d.bb[1], py - r), Math.max(d.bb[2], px + r), Math.max(d.bb[3], py + r)];
    x.save();
    if (tool === 'cutout' && defs.cut.mode === 'erase') {
      x.globalCompositeOperation = 'destination-out';
      const g = x.createRadialGradient(px, py, r * 0.55, px, py, r); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
    } else {
      const src = tool === 'cutout' ? doc.orig : d.snap, [ox, oy] = tool === 'cutout' ? [0, 0] : d.cloneOff;
      x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.clip();
      if (tool === 'cutout') x.clearRect(px - r, py - r, r * 2, r * 2);
      x.drawImage(src, ox, oy);
    }
    x.restore();
  }
  ver++;
}
function endBrush(d) {
  const x0 = clamp(Math.floor(d.bb[0]), 0, doc.W), y0 = clamp(Math.floor(d.bb[1]), 0, doc.H), x1 = clamp(Math.ceil(d.bb[2]), 0, doc.W), y1 = clamp(Math.ceil(d.bb[3]), 0, doc.H);
  if (x1 <= x0 || y1 <= y0) return;
  const before = d.snap.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0);
  begin(); end({kind: 'rect', x: x0, y: y0, data: before});
}

// ---------- cut-out: magic wand and automatic ----------
const tolPx = () => defs.cut.tol * 2.2;
function regionFill(seeds, test) {
  const W = doc.W, H = doc.H, m = new Uint8Array(W * H), q = new Int32Array(W * H);
  let qh = 0, qt = 0;
  for (const s of seeds) if (!m[s] && test(s, s)) { m[s] = 1; q[qt++] = s; }
  while (qh < qt) {
    const p = q[qh++], x = p % W;
    if (x > 0 && !m[p - 1] && test(p - 1, p)) { m[p - 1] = 1; q[qt++] = p - 1; }
    if (x < W - 1 && !m[p + 1] && test(p + 1, p)) { m[p + 1] = 1; q[qt++] = p + 1; }
    if (p >= W && !m[p - W] && test(p - W, p)) { m[p - W] = 1; q[qt++] = p - W; }
    if (p < W * (H - 1) && !m[p + W] && test(p + W, p)) { m[p + W] = 1; q[qt++] = p + W; }
  }
  return {m, n: qt};
}
function blurMask(m, W, H, r) {
  if (r < 1) { const f = new Float32Array(m.length); for (let i = 0; i < m.length; i++) f[i] = m[i]; return f; }
  let a = new Float32Array(m.length), b = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) a[i] = m[i];
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { let s = 0; const o = y * W; for (let x = -r; x < W; x++) { if (x + r < W) s += a[o + x + r]; if (x - r - 1 >= 0) s -= a[o + x - r - 1]; if (x >= 0) b[o + x] = s / (2 * r + 1); } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H; y++) { if (y + r < H) s += b[(y + r) * W + x]; if (y - r - 1 >= 0) s -= b[(y - r - 1) * W + x]; if (y >= 0) a[y * W + x] = s / (2 * r + 1); } }
  }
  return a;
}
function removeMask(m) {
  const W = doc.W, H = doc.H, x = doc.base.getContext('2d'), img = x.getImageData(0, 0, W, H), p = img.data;
  const before = new ImageData(new Uint8ClampedArray(p), W, H);
  const f = blurMask(m, W, H, Math.round(defs.cut.soft * Math.max(W, H) / 1500));
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < f.length; i++) if (f[i] > 0.001) {
    const a = p[i * 4 + 3] * (1 - Math.min(1, f[i] * (m[i] ? 1 : 1.6)));
    p[i * 4 + 3] = m[i] ? 0 : a;
    const px = i % W, py = (i / W) | 0; if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
  }
  if (x1 < x0) { toast('Nothing matched. Try a higher tolerance.'); return; }
  x.putImageData(img, 0, 0);
  const tmp = canvas(W, H); tmp.getContext('2d').putImageData(before, 0, 0);
  const data = tmp.getContext('2d').getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  ver++; begin(); end({kind: 'rect', x: x0, y: y0, data}); req();
}
function wand(x, y) {
  const W = doc.W, d = doc.base.getContext('2d').getImageData(0, 0, W, doc.H).data, s = (Math.floor(y) * W + Math.floor(x)), t = tolPx() ** 2;
  if (d[s * 4 + 3] === 0) { toast('That spot is already transparent.'); return; }
  const r0 = d[s * 4], g0 = d[s * 4 + 1], b0 = d[s * 4 + 2];
  const {m} = regionFill([s], i => { const j = i * 4; return d[j + 3] > 0 && (d[j] - r0) ** 2 + (d[j + 1] - g0) ** 2 + (d[j + 2] - b0) ** 2 < t; });
  removeMask(m);
}
function autoCut() {
  const W = doc.W, H = doc.H, d = doc.base.getContext('2d').getImageData(0, 0, W, H).data, border = [];
  const step = Math.max(1, Math.floor((W + H) / 600));
  for (let x = 0; x < W; x += step) border.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y += step) border.push(y * W, y * W + W - 1);
  const buckets = new Map();
  for (const i of border) { const j = i * 4; if (d[j + 3] < 10) continue; const k = (d[j] >> 4) << 8 | (d[j + 1] >> 4) << 4 | (d[j + 2] >> 4); const b = buckets.get(k) || [0, 0, 0, 0]; b[0] += d[j]; b[1] += d[j + 1]; b[2] += d[j + 2]; b[3]++; buckets.set(k, b); }
  const tot = [...buckets.values()].reduce((s, b) => s + b[3], 0), top = [...buckets.values()].sort((a, b) => b[3] - a[3]);
  const cols = []; let cov = 0;
  for (const b of top) { if (cols.length >= 6 || cov > tot * 0.85) break; cols.push([b[0] / b[3], b[1] / b[3], b[2] / b[3]]); cov += b[3]; }
  if (!cols.length) { toast('The edges are already transparent.'); return; }
  const t = tolPx() ** 2, tl = (tolPx() * 0.45) ** 2;
  const nearBg = j => { for (const c of cols) if ((d[j] - c[0]) ** 2 + (d[j + 1] - c[1]) ** 2 + (d[j + 2] - c[2]) ** 2 < t) return true; return false; };
  const {m, n} = regionFill(border, (i, from) => {
    const j = i * 4, f = from * 4;
    if (d[j + 3] < 10) return true;
    if (nearBg(j)) return true;
    return i !== from && (d[j] - d[f]) ** 2 + (d[j + 1] - d[f + 1]) ** 2 + (d[j + 2] - d[f + 2]) ** 2 < tl && nearBgLoose(j);
  });
  function nearBgLoose(j) { for (const c of cols) if ((d[j] - c[0]) ** 2 + (d[j + 1] - c[1]) ** 2 + (d[j + 2] - c[2]) ** 2 < t * 2.6) return true; return false; }
  if (n > W * H * 0.97) { toast('That would remove almost everything. Lower the tolerance and try again.'); return; }
  removeMask(m);
  toast('Background removed. Use Erase and Restore to touch up the edges.');
}

// ---------- retouch: remove (fill), blur, pixelate ----------
let maskC = null, maskOn = false, cloneSetNext = false;
function ensureMask() { if (!maskC || maskC.width !== doc.W || maskC.height !== doc.H) maskC = canvas(doc.W, doc.H); }
function maskLine(ax, ay, bx, by) {
  const x = maskC.getContext('2d'), r = brushSize() / 2;
  x.strokeStyle = x.fillStyle = '#ff2d6f'; x.lineCap = 'round'; x.lineWidth = r * 2;
  x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx + 0.01, by); x.stroke();
  const d = drag; d.bb = [Math.min(d.bb[0], ax - r, bx - r), Math.min(d.bb[1], ay - r, by - r), Math.max(d.bb[2], ax + r, bx + r), Math.max(d.bb[3], ay + r, by + r)];
}
function applyMask(d) {
  const mode = defs.retouch.mode, r = brushSize() / 2, pad = Math.ceil(mode === 'heal' ? Math.max(12, r) : mode === 'pixelate' ? r : r + 4);
  const x0 = clamp(Math.floor(d.bb[0]) - pad, 0, doc.W), y0 = clamp(Math.floor(d.bb[1]) - pad, 0, doc.H);
  const x1 = clamp(Math.ceil(d.bb[2]) + pad, 0, doc.W), y1 = clamp(Math.ceil(d.bb[3]) + pad, 0, doc.H), w = x1 - x0, h = y1 - y0;
  const mx = maskC.getContext('2d'), mask = mx.getImageData(x0, y0, w, h).data;
  mx.clearRect(0, 0, maskC.width, maskC.height); maskOn = false;
  if (w < 2 || h < 2) return;
  const bx = doc.base.getContext('2d'), img = bx.getImageData(x0, y0, w, h), before = new ImageData(new Uint8ClampedArray(img.data), w, h);
  const a = new Float32Array(w * h); for (let i = 0; i < a.length; i++) a[i] = mask[i * 4 + 3] / 255;
  if (mode === 'heal') inpaint(img.data, w, h, a);
  else if (mode === 'blur') effectBlend(img.data, a, boxBlur(img.data, w, h, Math.max(3, Math.round(r / 2.5))));
  else effectBlend(img.data, a, pixelate(img.data, w, h, x0, y0, Math.max(6, Math.round(Math.max(doc.W, doc.H) / 70))));
  bx.putImageData(img, x0, y0); ver++;
  begin(); end({kind: 'rect', x: x0, y: y0, data: before});
}
function effectBlend(p, a, e) { for (let i = 0; i < a.length; i++) if (a[i]) for (let c = 0; c < 4; c++) p[i * 4 + c] += (e[i * 4 + c] - p[i * 4 + c]) * a[i]; }
function boxBlur(p, w, h, r) {
  let a = new Float32Array(p), b = new Float32Array(p.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) for (let c = 0; c < 4; c++) { let s = 0, n = 0; for (let x = -r; x < w; x++) { if (x + r < w) { s += a[(y * w + x + r) * 4 + c]; n++; } if (x - r - 1 >= 0) { s -= a[(y * w + x - r - 1) * 4 + c]; n--; } if (x >= 0) b[(y * w + x) * 4 + c] = s / n; } }
    for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let s = 0, n = 0; for (let y = -r; y < h; y++) { if (y + r < h) { s += b[((y + r) * w + x) * 4 + c]; n++; } if (y - r - 1 >= 0) { s -= b[((y - r - 1) * w + x) * 4 + c]; n--; } if (y >= 0) a[(y * w + x) * 4 + c] = s / n; } }
  }
  return a;
}
function pixelate(p, w, h, ox, oy, bs) {
  const out = new Float32Array(p.length);
  for (let by = -(oy % bs); by < h; by += bs) for (let bx = -(ox % bs); bx < w; bx += bs) {
    const s = [0, 0, 0, 0]; let n = 0;
    for (let y = Math.max(0, by); y < Math.min(h, by + bs); y++) for (let x = Math.max(0, bx); x < Math.min(w, bx + bs); x++) { const j = (y * w + x) * 4; for (let c = 0; c < 4; c++) s[c] += p[j + c]; n++; }
    for (let y = Math.max(0, by); y < Math.min(h, by + bs); y++) for (let x = Math.max(0, bx); x < Math.min(w, bx + bs); x++) { const j = (y * w + x) * 4; for (let c = 0; c < 4; c++) out[j + c] = s[c] / n; }
  }
  return out;
}
// Fill masked pixels from their surroundings: peel inward from the edge, smooth, then add matching grain.
function inpaint(p, w, h, a) {
  const N = w * h, known = new Uint8Array(N), f = new Float32Array(p);
  let todo = 0;
  for (let i = 0; i < N; i++) { if (a[i] > 0.02) todo++; else known[i] = 1; }
  if (!todo || todo === N) return;
  let ringSum = 0, ringSq = 0, ringN = 0;
  for (let i = 0; i < N; i++) if (!known[i]) { const x = i % w, y = (i / w) | 0; for (let dy = -3; dy <= 3; dy += 3) for (let dx = -3; dx <= 3; dx += 3) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && known[yy * w + xx]) { const j = (yy * w + xx) * 4, L = 0.3 * p[j] + 0.59 * p[j + 1] + 0.11 * p[j + 2]; ringSum += L; ringSq += L * L; ringN++; } } }
  const sd = ringN ? Math.sqrt(Math.max(0, ringSq / ringN - (ringSum / ringN) ** 2)) : 0;
  const filled = new Uint8Array(known);
  let rem = [];
  for (let i = 0; i < N; i++) if (!known[i]) rem.push(i);
  const unknown = rem.slice();
  for (let iter = 0; iter < 4000 && rem.length; iter++) {
    const add = [], next = [];
    for (const i of rem) {
      const x = i % w, y = (i / w) | 0; let s0 = 0, s1 = 0, s2 = 0, s3 = 0, ws = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = yy * w + xx; if (!filled[k]) continue;
        const wt = 1 / (dx * dx + dy * dy), j = k * 4; s0 += f[j] * wt; s1 += f[j + 1] * wt; s2 += f[j + 2] * wt; s3 += f[j + 3] * wt; ws += wt;
      }
      if (ws) add.push(i, s0 / ws, s1 / ws, s2 / ws, s3 / ws); else next.push(i);
    }
    rem = next;
    if (!add.length) break;
    for (let n = 0; n < add.length; n += 5) { const i = add[n], j = i * 4; f[j] = add[n + 1]; f[j + 1] = add[n + 2]; f[j + 2] = add[n + 3]; f[j + 3] = add[n + 4]; filled[i] = 1; todo--; }
  }
  for (let it = 0; it < 30; it++) for (const i of unknown) {
    const x = i % w, y = (i / w) | 0, nb = [x > 0 ? i - 1 : i, x < w - 1 ? i + 1 : i, y > 0 ? i - w : i, y < h - 1 ? i + w : i];
    for (let c = 0; c < 4; c++) f[i * 4 + c] = (f[nb[0] * 4 + c] + f[nb[1] * 4 + c] + f[nb[2] * 4 + c] + f[nb[3] * 4 + c]) / 4;
  }
  let s = 1234567;
  const rnd = () => ((s = s * 16807 % 2147483647) / 2147483647 - 0.5) * 2;
  for (const i of unknown) {
    const n = (rnd() + rnd() + rnd()) / 3 * sd * 0.9, j = i * 4, t = Math.min(1, a[i] * 1.4);
    for (let c = 0; c < 3; c++) p[j + c] += (f[j + c] + n - p[j + c]) * t;
    p[j + 3] += (f[j + 3] - p[j + 3]) * t;
  }
}

// ---------- panels ----------
const sw = (id, val) => `<div class="colr" data-colr="${id}">${SWATCH.map(c => `<button type="button" data-c="${c}" style="background:${c}" aria-label="Colour ${c}" title="${c}"></button>`).join('')}<input type="color" id="${id}" value="${val}" aria-label="Pick any colour"></div>`;
const rng = (id, label, mn, mx, v, unit = '') => `<div class="sl"><label for="${id}">${label}</label><input type="range" id="${id}" min="${mn}" max="${mx}" value="${v}"><output id="${id}-o">${v}${unit}</output></div>`;
const chk = (id, label, v) => `<label class="chk"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}>${label}</label>`;
const segB = (id, opts, v) => `<div class="seg" id="${id}" role="group">${opts.map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === v}">${l}</button>`).join('')}</div>`;

function propsFor(T, type) {
  const big = Math.max(doc.W, doc.H), z = T;
  if (type === 'text') return `
    <div class="fld"><label for="pf-text">Text</label><textarea id="pf-text">${esc(z.text)}</textarea></div>
    <div class="fld"><label for="pf-font">Font</label><select id="pf-font">${FONTS.map(f => `<option ${f === z.font ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></div>
    ${rng('pf-size', 'Size', 6, Math.round(big / 3), Math.round(z.size || scaleDef(0.07)))}
    <div class="fld"><span>Colour</span>${sw('pf-color', z.color)}</div>
    <div class="row" style="flex-wrap:wrap;gap:4px 16px">${chk('pf-bold', 'Bold', z.bold)}${chk('pf-italic', 'Italic', z.italic)}${chk('pf-shadow', 'Shadow', z.shadow)}</div>
    <div class="fld"><span>Align</span>${segB('pf-align', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], z.align)}</div>
    ${rng('pf-strokeW', 'Outline', 0, 20, z.strokeW)}
    <div class="fld"><span>Outline colour</span>${sw('pf-stroke', z.stroke)}</div>
    ${chk('pf-bgOn', 'Label background', z.bgOn)}
    <div class="fld"><span>Background colour</span>${sw('pf-bg', z.bg)}</div>
    ${rng('pf-opacity', 'Opacity', 5, 100, z.opacity, '%')}`;
  if (type === 'shape') {
    const segk = isSeg(z), txt = !segk;
    return `${z.id ? '' : `<div class="fld"><span>Shape</span>${segB('pf-kind', SHAPES, z.kind)}</div>`}
    <div class="fld"><span>${z.kind === 'badge' ? 'Colour' : 'Line colour'}</span>${sw('pf-stroke', z.stroke)}</div>
    ${z.kind === 'badge' ? '' : rng('pf-width', 'Line width', 0, Math.max(40, Math.round(big / 40)), Math.round(z.width || scaleDef(0.006)))}
    ${segk ? '' : chk('pf-fillOn', z.kind === 'badge' ? 'Outline style' : 'Fill', z.fillOn) + `<div class="fld"><span>Fill colour</span>${sw('pf-fill', z.fill)}</div>`}
    ${txt ? `<div class="fld"><label for="pf-text">${z.kind === 'badge' ? 'Number or letter' : 'Text inside'}</label><textarea id="pf-text" rows="2">${esc(z.text || '')}</textarea></div>` : ''}
    ${txt && z.kind !== 'badge' ? rng('pf-tsize', 'Text size', 6, Math.round(big / 6), Math.round(z.tsize || scaleDef(0.035))) + `<div class="fld"><span>Text colour</span>${sw('pf-tcolor', z.tcolor)}</div>` : ''}
    ${rng('pf-opacity', 'Opacity', 5, 100, z.opacity, '%')}
    ${z.id ? '' : '<p class="note">Drag on the photo to draw. Hold Shift for straight lines and even sizes. Click once for a default size.</p>'}`;
  }
  if (type === 'path') return `
    <div class="fld"><span>Colour</span>${sw('pf-color', z.color)}</div>
    ${rng('pf-width', 'Brush size', 1, Math.round(big / 8), Math.round(z.width || scaleDef(0.008)))}
    ${chk('pf-hl', 'Highlighter (see-through)', z.hl)}
    ${rng('pf-opacity', 'Opacity', 5, 100, z.opacity, '%')}
    ${z.id ? '' : '<p class="note">Draw freehand on the photo. Each stroke becomes its own layer you can move or delete.</p>'}`;
  if (type === 'image') return `
    ${rng('pf-opacity', 'Opacity', 5, 100, z.opacity, '%')}
    ${chk('pf-shadow', 'Drop shadow', z.shadow)}
    ${rng('pf-border', 'Border', 0, 40, z.border || 0)}
    <div class="fld"><span>Border colour</span>${sw('pf-bcolor', z.bcolor || '#ffffff')}</div>
    <button type="button" class="btn" id="pf-flip">Mirror this image</button>`;
  return '';
}
const NAMES = {text: 'Text', shape: 'Shape', path: 'Drawing', image: 'Image'};
function renderTool() {
  const L = selLayer(), el = $('pTool');
  if (!doc) { el.innerHTML = ''; return; }
  let h = '';
  if (L) {
    h = `<div class="between"><h3>${L.type === 'shape' ? SHAPES.find(s => s[0] === L.kind)[1] : NAMES[L.type]} layer</h3><button type="button" class="x" id="pf-desel">Done</button></div>${propsFor(L, L.type)}
      <div class="row" style="flex-wrap:wrap;gap:6px">
        <button type="button" class="tb" id="pf-fwd" title="Bring forward">Forward</button><button type="button" class="tb" id="pf-back" title="Send backward">Backward</button>
        <button type="button" class="tb" id="pf-dup" title="Duplicate (Ctrl+D)">Duplicate</button><button type="button" class="tb" id="pf-del" title="Delete (Del)">Delete</button></div>`;
  } else if (tool === 'move') h = `<h3>Move and select</h3><p class="note">Click a text, shape, drawing or image to edit it. Drag to move, the round corner handle to resize, and the top handle to rotate. Double-click text to edit it.</p>
      <div class="btns"><button type="button" class="btn" data-go="text">Add text</button><button type="button" class="btn" data-go="shape">Add an arrow or bubble</button><button type="button" class="btn" data-go="image">Add an image</button></div>`;
  else if (tool === 'text') h = `<h3>Text</h3><p class="note">Click on the photo where the text should go.</p>${propsFor(defs.text, 'text')}`;
  else if (tool === 'draw') h = `<h3>Draw</h3>${propsFor(defs.path, 'path')}`;
  else if (tool === 'shape') h = `<h3>Shapes, arrows and bubbles</h3>${propsFor(defs.shape, 'shape')}`;
  else if (tool === 'image') h = `<h3>Add an image</h3><p class="note">Put a logo, sticker or second photo on top. PNGs with transparency work best.</p><button type="button" class="btn pri" id="pf-addimg">Choose an image</button>`;
  else if (tool === 'crop') h = `<h3>Crop</h3><div class="fld"><span>Shape</span>${segB('pf-aspect', ASPECTS.map((a, i) => [i, a[0]]), ASPECTS.findIndex(a => a[1] === cropAspect))}</div>
      <p class="note">Drag the corners or move the box. Drag outside it to draw a new one. Enter applies, Esc cancels.</p>
      <div class="row" style="gap:8px"><button type="button" class="btn" id="pf-cropx" style="flex:1">Cancel</button><button type="button" class="btn pri" id="pf-cropok" style="flex:1">Apply crop</button></div>`;
  else if (tool === 'cutout') { const c = defs.cut; h = `<h3>Remove background</h3>
      <button type="button" class="btn pri" id="pf-auto">Remove background automatically</button>
      <p class="note">Automatic removal works best when the subject stands on a plain or evenly coloured background. Then tidy the edges with the tools below.</p>
      <div class="fld"><span>Touch-up tool</span>${segB('pf-cmode', [['wand', 'Magic wand'], ['erase', 'Erase'], ['restore', 'Restore']], c.mode)}</div>
      <p class="hint" style="margin:0">${c.mode === 'wand' ? 'Click an area to remove it and everything connected of a similar colour.' : c.mode === 'erase' ? 'Paint over what should become transparent.' : 'Paint to bring back the original photo.'}</p>
      ${c.mode === 'wand' ? '' : rng('pf-csize', 'Brush size', 4, Math.round(Math.max(doc.W, doc.H) / 4), c.size)}
      ${rng('pf-tol', 'Tolerance', 2, 100, c.tol)}${rng('pf-soft', 'Edge softness', 0, 10, c.soft)}
      <div class="fld"><span>Show behind the cut-out</span><div class="colr" id="pf-bgfill2"></div></div>`; }
  else if (tool === 'retouch') { const r = defs.retouch; h = `<h3>Retouch</h3>
      <div class="fld"><span>Tool</span>${segB('pf-rmode', [['heal', 'Remove'], ['clone', 'Clone'], ['blur', 'Blur'], ['pixelate', 'Pixelate']], r.mode)}</div>
      <p class="note">${{heal: 'Paint over a watermark, logo, text or small object. When you let go it is filled in from its surroundings. Works best on skies, walls and other simple areas; use Clone for detailed textures.', clone: 'Alt-click (or press Set source) to pick the area to copy from, then paint where it should go.', blur: 'Paint over faces, plates or details to blur them.', pixelate: 'Paint over anything to hide it behind large pixels.'}[r.mode]}</p>
      ${r.mode === 'clone' ? `<button type="button" class="btn" id="pf-csrc">${cloneSrc ? 'Pick a new source' : 'Set source'}</button>` : ''}
      ${rng('pf-rsize', 'Brush size', 4, Math.round(Math.max(doc.W, doc.H) / 4), r.size)}`; }
  el.innerHTML = h;
  if (tool === 'cutout') bgSwatches($('pf-bgfill2'));
}
function bgSwatches(el) {
  if (!el) return;
  const opts = [[null, 'Transparent'], '#ffffff', '#111111', '#e9eef7', '#ffe9b3', '#d7f0e0', '#e0115f'];
  el.innerHTML = opts.map(o => { const v = Array.isArray(o) ? o[0] : o; return `<button type="button" data-bg="${v || ''}" title="${v || 'Transparent'}" aria-label="${v || 'Transparent'}" style="background:${v || 'repeating-conic-gradient(#ccd 0 25%,#fff 0 50%) 0 0/10px 10px'};${(doc.bg || '') === (v || '') ? 'outline:3px solid var(--mag);outline-offset:2px' : ''}"></button>`; }).join('') + `<input type="color" data-bgc value="${doc.bg || '#ffffff'}" aria-label="Pick any background colour">`;
}
function target() { const L = selLayer(); if (L) return L; return tool === 'text' ? defs.text : tool === 'draw' ? defs.path : tool === 'shape' ? defs.shape : null; }
const KEYMAP = {'pf-text': 'text', 'pf-font': 'font', 'pf-size': 'size', 'pf-color': 'color', 'pf-bold': 'bold', 'pf-italic': 'italic', 'pf-shadow': 'shadow', 'pf-strokeW': 'strokeW', 'pf-stroke': 'stroke', 'pf-bgOn': 'bgOn', 'pf-bg': 'bg',
  'pf-opacity': 'opacity', 'pf-width': 'width', 'pf-fillOn': 'fillOn', 'pf-fill': 'fill', 'pf-tsize': 'tsize', 'pf-tcolor': 'tcolor', 'pf-hl': 'hl', 'pf-border': 'border', 'pf-bcolor': 'bcolor'};
function setProp(k, v) {
  const T = target(); if (!T) return;
  if (T === selLayer()) begin();
  T[k] = v;
  if (k === 'font') document.fonts.load(fontOf(T)).then(req).catch(() => {});
  const o = document.getElementById(Object.keys(KEYMAP).find(id => KEYMAP[id] === k) + '-o'); if (o) o.textContent = v + (k === 'opacity' ? '%' : '');
  req(); renderLayers();
}
const pTool = $('pTool');
pTool.addEventListener('input', e => {
  const id = e.target.id, k = KEYMAP[id];
  if (k) { setProp(k, e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value); return; }
  const v = +e.target.value, o = $(id + '-o');
  if (id === 'pf-csize') defs.cut.size = v; else if (id === 'pf-tol') defs.cut.tol = v; else if (id === 'pf-soft') defs.cut.soft = v; else if (id === 'pf-rsize') defs.retouch.size = v;
  if (o) o.textContent = v;
  if (e.target.dataset.bgc !== undefined) { begin(); doc.bg = e.target.value; req(); }
  req();
});
pTool.addEventListener('change', e => { if (KEYMAP[e.target.id] || e.target.dataset.bgc !== undefined) { end(); if (e.target.dataset.bgc !== undefined) renderTool(); } });
pTool.addEventListener('focusout', e => { if (e.target.id === 'pf-text') end(); });
pTool.addEventListener('click', e => {
  const t = e.target, colr = t.closest('[data-colr]');
  if (colr && t.dataset.c) { const id = colr.dataset.colr; $(id).value = t.dataset.c; setProp(KEYMAP[id], t.dataset.c); end(); return; }
  if (t.dataset.bg !== undefined) { begin(); doc.bg = t.dataset.bg || null; end(); renderTool(); renderLayers(); req(); return; }
  const sb = t.closest('.seg button');
  if (sb) {
    const g = sb.parentElement.id, v = sb.dataset.v;
    if (g === 'pf-align') { setProp('align', v); end(); }
    else if (g === 'pf-kind') { defs.shape.kind = v; }
    else if (g === 'pf-aspect') { setAspect(ASPECTS[+v][1]); }
    else if (g === 'pf-cmode') { defs.cut.mode = v; }
    else if (g === 'pf-rmode') { defs.retouch.mode = v; }
    renderTool(); req(); return;
  }
  const go = t.closest('[data-go]'); if (go) { setTool(go.dataset.go); return; }
  const id = t.id, L = selLayer();
  if (id === 'pf-desel') { sel = null; sync(); req(); }
  else if (id === 'pf-del') delLayer();
  else if (id === 'pf-dup') dupLayer();
  else if (id === 'pf-fwd' || id === 'pf-back') orderLayer(L, id === 'pf-fwd' ? 1 : -1);
  else if (id === 'pf-flip' && L) { begin(); L.fx = !L.fx; end(); req(); }
  else if (id === 'pf-addimg') $('edAddImg').click();
  else if (id === 'pf-cropok') applyCrop();
  else if (id === 'pf-cropx') setTool('move');
  else if (id === 'pf-auto') { t.disabled = true; t.textContent = 'Working…'; setTimeout(() => { try { autoCut(); } finally { renderTool(); } }, 30); }
  else if (id === 'pf-csrc') { cloneSetNext = true; toast('Click the area to copy from.'); }
});

function delLayer() { if (!sel) return; begin(); doc.layers = doc.layers.filter(l => l.id !== sel); sel = null; end(); refresh(); }
function dupLayer() { const L = selLayer(); if (!L) return; begin(); const c = JSON.parse(JSON.stringify(L)); c.id = nextLayer++; moveLayer(c, scaleDef(0.02), scaleDef(0.02)); doc.layers.push(c); sel = c.id; end(); refresh(); }
function orderLayer(L, d) { if (!L) return; const i = doc.layers.indexOf(L), j = clamp(i + d, 0, doc.layers.length - 1); if (i === j) return; begin(); doc.layers.splice(i, 1); doc.layers.splice(j, 0, L); end(); refresh(); }

const layerName = L => L.type === 'text' ? (L.text || 'Text').split('\n')[0].slice(0, 40) : L.type === 'shape' ? SHAPES.find(s => s[0] === L.kind)[1] + (L.text ? ': ' + L.text.slice(0, 30) : '') : L.type === 'path' ? (L.hl ? 'Highlighter' : 'Drawing') : 'Image';
const ICO = {text: 'T', shape: '◇', path: '~', image: 'IMG'};
function renderLayers() {
  if (!doc) return;
  $('layerList').innerHTML = [...doc.layers].reverse().map(L => `<li class="${L.id === sel ? 'on' : ''} ${L.hidden ? 'off' : ''}" data-lid="${L.id}">
      <span class="ic" aria-hidden="true">${ICO[L.type]}</span><span class="nm2">${esc(layerName(L))}</span>
      <span><button type="button" class="ib" data-vis="${L.id}" aria-label="${L.hidden ? 'Show' : 'Hide'} layer" title="${L.hidden ? 'Show' : 'Hide'}"><svg viewBox="0 0 24 24">${L.hidden ? '<path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 22 12a14 14 0 0 1-3 3.8M6.3 6.3A14 14 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 4-.9"/>' : '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'}</svg></button><button type="button" class="ib" data-ldel="${L.id}" aria-label="Delete layer" title="Delete"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button></span></li>`).join('')
    + `<li style="cursor:default" aria-label="Photo"><span class="ic">BG</span><span class="nm2">Photo${doc.bg ? ' on colour' : ''}</span><span></span></li>`;
  bgSwatches($('bgFill'));
}
$('layerList').addEventListener('click', e => {
  const v = e.target.closest('[data-vis]'), d = e.target.closest('[data-ldel]'), li = e.target.closest('[data-lid]');
  if (v) { const L = doc.layers.find(l => l.id == v.dataset.vis); begin(); L.hidden = !L.hidden; end(); refresh(); return; }
  if (d) { sel = +d.dataset.ldel; delLayer(); return; }
  if (li) { sel = +li.dataset.lid; if (tool !== 'move') setTool('move', true); refresh(); }
});
$('pLayers').addEventListener('click', e => { const t = e.target; if (t.dataset.bg !== undefined) { begin(); doc.bg = t.dataset.bg || null; end(); refresh(); } });
$('pLayers').addEventListener('input', e => { if (e.target.dataset.bgc !== undefined) { begin(); doc.bg = e.target.value; req(); } });
$('pLayers').addEventListener('change', e => { if (e.target.dataset.bgc !== undefined) { end(); renderLayers(); } });

// adjust pane
$('looks').innerHTML = LOOKS.map(([n], i) => `<button type="button" class="look" data-look="${i}"><img alt="">${n}</button>`).join('');
$('sliders').innerHTML = ADJ.map(([k, l, mn, mx]) => `<div class="sl"><label for="a-${k}">${l}</label><input type="range" id="a-${k}" data-k="${k}" min="${mn}" max="${mx}" step="1" value="0"><output id="o-${k}">0</output></div>`).join('');
function syncAdj() {
  for (const [k] of ADJ) { const v = doc.adj[k], o = $('o-' + k); $('a-' + k).value = v; o.textContent = v > 0 && !['fade', 'vignette', 'sharpen'].includes(k) ? '+' + v : v; o.classList.toggle('on', !!v); }
  const cur = JSON.stringify(doc.adj);
  document.querySelectorAll('.look').forEach((b, i) => b.setAttribute('aria-pressed', JSON.stringify({...ZERO, ...LOOKS[i][1]}) === cur));
}
function thumbs() {
  if (!doc) return;
  const S = 120, t = canvas(S, S), tx = t.getContext('2d', {willReadFrequently: true}), k = Math.max(S / doc.W, S / doc.H), w = doc.W * k, h = doc.H * k;
  tx.fillStyle = doc.bg || '#fff'; tx.fillRect(0, 0, S, S); tx.drawImage(doc.base, (S - w) / 2, (S - h) / 2, w, h);
  const base = tx.getImageData(0, 0, S, S);
  document.querySelectorAll('#looks img').forEach((im, i) => { const d = new ImageData(new Uint8ClampedArray(base.data), S, S); apply(d.data, S, S, {...ZERO, ...LOOKS[i][1]}); tx.putImageData(d, 0, 0); im.src = t.toDataURL('image/jpeg', 0.8); });
}
$('looks').addEventListener('click', e => { const b = e.target.closest('[data-look]'); if (b && doc) { begin(); doc.adj = {...ZERO, ...LOOKS[+b.dataset.look][1]}; end(); syncAdj(); req(); } });
$('sliders').addEventListener('input', e => { const k = e.target.dataset.k; if (!k) return; begin(); doc.adj[k] = +e.target.value; syncAdj(); req(); });
$('sliders').addEventListener('change', () => end());
$('sliders').addEventListener('dblclick', e => { const k = e.target.dataset.k; if (k) { begin(); doc.adj[k] = 0; end(); syncAdj(); req(); } });
$('adjReset').addEventListener('click', () => { begin(); doc.adj = {...ZERO}; end(); syncAdj(); req(); });

// save pane
$('edFmt').innerHTML = Object.entries(OUT).map(([k, f]) => `<button type="button" data-f="${k}">${f[0]}</button>`).join('');
function syncSave() {
  document.querySelectorAll('#edFmt button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === fmt));
  $('edQWrap').hidden = !OUT[fmt][3]; $('edQ').value = q; $('edQV').textContent = q;
  const transp = !doc?.bg && hasAlpha();
  $('edFmtHint').textContent = fmt === 'jpeg' && transp ? 'JPEG has no transparency, so the cut-out area will be white. Choose PNG or WebP to keep it see-through.' : '';
  $('edScale').value = String(exportScale);
  if (doc) $('edSizeHint').textContent = `${Math.round(doc.W * exportScale)} × ${Math.round(doc.H * exportScale)} px` + (scaledFrom ? `. Edited at ${doc.W > doc.H ? doc.W : doc.H} px on the long side; the original was ${scaledFrom} px.` : '');
  $('edSave').disabled = !doc || !dl; $('edToConv').disabled = !doc;
  $('edSave').textContent = dl ? `Save as .${OUT[fmt][1]}` : 'Saving works when opened in Claude';
}
let alphaCache = {v: -1, r: false};
function hasAlpha() {
  if (!doc) return false;
  if (alphaCache.v === ver) return alphaCache.r;
  const c = canvas(64, 64), x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(doc.base, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data; let r = false; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { r = true; break; }
  alphaCache = {v: ver, r}; return r;
}
$('edFmt').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { fmt = b.dataset.f; persist(); syncSave(); } });
$('edQ').addEventListener('input', e => { q = +e.target.value; $('edQV').textContent = q; persist(); });
$('edScale').addEventListener('change', e => { exportScale = +e.target.value; syncSave(); });

function renderFull(f, s) {
  const W = Math.max(1, Math.round(doc.W * s)), H = Math.max(1, Math.round(doc.H * s)), c = canvas(W, H), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  if (doc.bg || f === 'jpeg') { x.fillStyle = doc.bg || '#ffffff'; x.fillRect(0, 0, W, H); }
  let b = doc.base;
  if (!isZero(doc.adj)) { b = copyCanvas(doc.base); const bx = b.getContext('2d'), d = bx.getImageData(0, 0, b.width, b.height); apply(d.data, b.width, b.height, doc.adj); bx.putImageData(d, 0, 0); }
  x.drawImage(b, 0, 0, W, H);
  drawLayers(x, s);
  return c;
}
async function save() {
  if (!doc || !dl) return;
  const f = OUT[fmt], b = $('edSave'); b.disabled = true; b.textContent = 'Preparing…';
  try {
    await document.fonts.ready;
    const blob = await new Promise(r => renderFull(fmt, exportScale).toBlob(r, f[2], q / 100)), fn = `${name}-edited.${f[1]}`;
    await dl.save({filename: fn, data: blob}); toast('Saved ' + fn);
  } catch (e) { if (e && e.code !== 'declined') toast('Could not save: ' + (e.message || e.code)); }
  syncSave();
}
async function toConverter() {
  if (!doc || !window.convAdd) return;
  await document.fonts.ready;
  const blob = await new Promise(r => renderFull('png', exportScale).toBlob(r, 'image/png'));
  location.hash = '#convert';
  window.convAdd(new File([blob], `${name}-edited.png`, {type: 'image/png'}), `${name}-edited.png`);
}
$('edSave').addEventListener('click', save);
$('edToConv').addEventListener('click', toConverter);

// ---------- tools, tabs, sync ----------
function setTool(t, keepSel) {
  if (!doc) return;
  if (t === 'image' && tool !== 'image') { tool = 'image'; $('edAddImg').click(); }
  tool = t;
  if (!keepSel && t !== 'move') sel = null;
  if (t === 'crop') { cropR = {x: 0, y: 0, w: doc.W, h: doc.H}; if (cropAspect) setAspect(cropAspect); } else cropR = null;
  if (t !== 'retouch') { maskOn = false; }
  document.querySelectorAll('#rail [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  showPane('pTool'); sync(); req();
}
function showPane(id) {
  pane = id;
  document.querySelectorAll('.ptabs [data-pane]').forEach(b => b.setAttribute('aria-selected', b.dataset.pane === id));
  for (const p of ['pTool', 'pAdjust', 'pLayers', 'pSave']) $(p).hidden = p !== id;
  if (id === 'pAdjust') thumbs();
  if (id === 'pSave') syncSave();
}
function sync() {
  if (!doc) return;
  $('eUndo').disabled = !hist.length; $('eRedo').disabled = !fut.length;
  const L = selLayer(), ae = document.activeElement;
  if (!(ae && pTool.contains(ae) && (ae.tagName === 'TEXTAREA' || ae.type === 'range' || ae.type === 'color'))) renderTool();
  renderLayers(); syncAdj(); syncSave();
  $('tabTool').textContent = L ? NAMES[L.type] || 'Tool' : 'Tool';
  $('edInfo').textContent = `${name}, ${doc.W} × ${doc.H} px. ${doc.layers.length} layer${doc.layers.length === 1 ? '' : 's'}.`;
}
function refresh(full) { if (full) { adjC.k = ''; } sync(); req(); if (pane === 'pAdjust') thumbs(); }

document.querySelectorAll('#rail [data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
document.querySelector('.ptabs').addEventListener('click', e => { const b = e.target.closest('[data-pane]'); if (b) showPane(b.dataset.pane); });
$('eUndo').addEventListener('click', undo);
$('eRedo').addEventListener('click', redo);
$('eRotL').addEventListener('click', () => doc && transformDoc('ccw'));
$('eRotR').addEventListener('click', () => doc && transformDoc('cw'));
$('eFlipH').addEventListener('click', () => doc && transformDoc('h'));
$('eFlipV').addEventListener('click', () => doc && transformDoc('v'));
const zoomTo = z => { zoom = z === 'fit' ? 'fit' : clamp(z, 0.05, 4); req(); };
$('eZoom').addEventListener('click', () => zoomTo('fit'));
$('eZoomIn').addEventListener('click', () => zoomTo(vs * 1.25));
$('eZoomOut').addEventListener('click', () => zoomTo(vs / 1.25));
stage.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey) || !doc) return; e.preventDefault(); zoomTo(vs * (e.deltaY < 0 ? 1.12 : 1 / 1.12)); }, {passive: false});
const cmp = on => { if (!doc || comparing === on) return; comparing = on; $('eCompare').setAttribute('aria-pressed', on); req(); };
$('eCompare').addEventListener('pointerdown', () => cmp(true));
['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(t => $('eCompare').addEventListener(t, () => cmp(false)));
$('eCompare').addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); cmp(true); } });
$('eCompare').addEventListener('keyup', () => cmp(false));
$('eReset').addEventListener('click', () => {
  if (!doc) return;
  begin(); const px = fullPx();
  doc.base = copyCanvas(doc.src); doc.orig = copyCanvas(doc.src); doc.W = doc.src.width; doc.H = doc.src.height; doc.layers = []; doc.adj = {...ZERO}; doc.bg = null; sel = null;
  ver++; end(px); refresh(true); toast('Back to the original photo. Undo brings your edits back.');
});
new ResizeObserver(() => req()).observe(stage);

// ---------- open ----------
async function decodeAny(blob, n) { return window.convDecode ? (await window.convDecode(blob, n)).img : createImageBitmap(blob); }
async function open(blob, n) {
  let img;
  try { img = await decodeAny(blob, n); } catch (e) { toast(`Couldn't open ${n}: this file isn't an image the editor can read.`); return; }
  const [w, h] = dims(img), k = Math.min(1, MAXDIM / Math.max(w, h));
  scaledFrom = k < 1 ? Math.max(w, h) : null;
  const src = canvas(w * k, h * k); src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);
  doc = {W: src.width, H: src.height, src, base: copyCanvas(src), orig: copyCanvas(src), layers: [], adj: {...ZERO}, bg: null};
  name = n.replace(/\.[^.]+$/, '') || 'photo';
  hist = []; fut = []; pend = null; sel = null; ver++; adjC.k = ''; assets.clear(); cloneSrc = null; badgeN = 1; zoom = 'fit'; maskC = null;
  showEmpty();
  setTool('move');
  refresh(true);
  if (scaledFrom) toast(`Large photo: editing at ${MAXDIM} px on the long side.`);
}
async function addImageLayer(file) {
  if (!doc) return;
  let img;
  try { img = await decodeAny(file, file.name); } catch (e) { toast("Couldn't open that image."); return; }
  const [w, h] = dims(img), k = Math.min(1, 2000 / Math.max(w, h)), c = canvas(w * k, h * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const id = 'a' + nextAsset++; assets.set(id, c);
  const s = Math.min(doc.W * 0.4 / c.width, doc.H * 0.4 / c.height);
  begin();
  const L = {id: nextLayer++, type: 'image', asset: id, x: doc.W / 2, y: doc.H / 2, w: c.width * s, h: c.height * s, rot: 0, opacity: 100, shadow: false, border: 0, bcolor: '#ffffff', fx: false};
  doc.layers.push(L); sel = L.id; end(); setTool('move', true);
}
window.editorOpen = (blob, n) => { location.hash = '#edit'; open(blob, n); };

function showEmpty() {
  $('edEmpty').hidden = !!doc; cv.hidden = !doc;
  document.querySelectorAll('#rail button, #edTop .tb:not(#eOpen), .ptabs button').forEach(b => { if (!doc) b.disabled = true; else if (b.closest('#rail') || b.closest('.ptabs')) b.disabled = false; });
  if (!doc) { $('pTool').innerHTML = '<p class="note">Open a photo to see the editing tools.</p>'; $('edInfo').textContent = ''; }
}
$('edEmptyOpen').addEventListener('click', () => $('edFile').click());

// ---------- events: files, keys ----------
$('eOpen').addEventListener('click', () => $('edFile').click());
$('edFile').addEventListener('change', e => { const f = e.target.files[0]; if (f) open(f, f.name); e.target.value = ''; });
$('edAddImg').addEventListener('change', e => { const f = e.target.files[0]; if (f) addImageLayer(f); else if (tool === 'image') setTool('move'); e.target.value = ''; });
const onEdit = () => document.body.dataset.view === 'edit';
const firstImage = list => [...(list || [])].find(f => f.type.startsWith('image/') || /\.(heic|heif|tiff?|avif|ico|bmp)$/i.test(f.name));
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('over'));
document.addEventListener('drop', e => {
  stage.classList.remove('over'); if (!onEdit()) return;
  const f = firstImage(e.dataTransfer.files); if (!f) return;
  if (doc && e.shiftKey) addImageLayer(f); else open(f, f.name);
});
document.addEventListener('paste', e => {
  if (!onEdit()) return;
  const f = firstImage(e.clipboardData?.files); if (!f) return;
  if (doc) addImageLayer(f); else open(f, f.name || 'pasted.png');
});
document.addEventListener('keydown', e => {
  if (!onEdit() || !doc) return;
  const t = e.target, typing = t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(t.type)) || t.tagName === 'SELECT';
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y' && !typing) { e.preventDefault(); redo(); return; }
  if (typing) return;
  if (tool === 'crop') { if (e.key === 'Enter') { e.preventDefault(); applyCrop(); } else if (e.key === 'Escape') setTool('move'); return; }
  if (mod && k === 'd') { e.preventDefault(); dupLayer(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); delLayer(); return; }
  if (e.key === 'Escape') { sel = null; sync(); req(); return; }
  const L = selLayer();
  if (L && e.key.startsWith('Arrow')) { e.preventDefault(); const s = e.shiftKey ? 10 : 1; begin(); moveLayer(L, e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0); end(); req(); return; }
  if (mod || e.altKey) return;
  const map = {v: 'move', c: 'crop', t: 'text', b: 'draw', u: 'shape', i: 'image', k: 'cutout', j: 'retouch'};
  if (map[k]) { setTool(map[k]); return; }
  if (k === '[' || k === ']') { const d = k === ']' ? 1.2 : 1 / 1.2; if (tool === 'cutout') defs.cut.size = Math.max(4, Math.round(defs.cut.size * d)); else if (tool === 'retouch') defs.retouch.size = Math.max(4, Math.round(defs.retouch.size * d)); renderTool(); req(); }
});

window.addEventListener('viewchange', e => { if (e.detail === 'edit') req(); });
document.fonts && document.fonts.ready.then(req);
showEmpty();
if (window.claude && window.claude.use) window.claude.use('downloads').then(d => { dl = d; if (doc) syncSave(); }).catch(() => {});
}
