// Draws build/icon.png (1024 x 1024): a photo card on a deep blue tile. No dependencies.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 1024, SS = 3;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const inTri = (x, y, [ax, ay], [bx, by], [cx, cy]) => {
  const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / d, v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / d;
  return u >= 0 && v >= 0 && u + v <= 1;
};

const C = {tileA: hex('#22408f'), tileB: hex('#0b1f4b'), card: hex('#ffffff'), skyA: hex('#5b7fc7'), skyB: hex('#f6c08c'),
  sun: hex('#ffd166'), back: hex('#8a7aa8'), front: hex('#e0115f'), bar: hex('#d5dbe8'), barAccent: hex('#e0115f')};
const photo = [272, 296, 752, 640];

function sample(x, y) {
  if (!inRound(x, y, 92, 92, 932, 932, 190)) return null;
  let c = mix(C.tileA, C.tileB, Math.min(1, Math.max(0, (x + y - 184) / 1680)));
  if (inRound(x + 0, y - 14, 232, 256, 792, 776, 60)) c = mix(c, [0, 0, 0], 0.18);          // soft shadow
  if (inRound(x, y, 232, 256, 792, 762, 60)) {
    c = C.card;
    if (inRound(x, y, photo[0], photo[1], photo[2], photo[3], 28)) {
      c = mix(C.skyA, C.skyB, (y - photo[1]) / (photo[3] - photo[1]));
      if ((x - 630) ** 2 + (y - 402) ** 2 <= 54 ** 2) c = C.sun;
      if (inTri(x, y, [250, 660], [430, 452], [610, 660])) c = C.back;
      if (inTri(x, y, [420, 660], [598, 418], [790, 660])) c = C.front;
    }
    if (inRound(x, y, 300, 682, 600, 704, 11)) c = C.bar;
    if (inRound(x, y, 300, 722, 470, 744, 11)) c = C.barAccent;
  }
  return c;
}

const px = Buffer.alloc(S * S * 4);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  let r = 0, g = 0, b = 0, a = 0;
  for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
    const c = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
    if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
  }
  const i = (y * S + x) * 4;
  if (a) { px[i] = Math.round(r / a); px[i + 1] = Math.round(g / a); px[i + 2] = Math.round(b / a); }
  px[i + 3] = Math.round(a / (SS * SS) * 255);
}

const crcTable = Array.from({length: 256}, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]), sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, {level: 9})), chunk('IEND', Buffer.alloc(0))]);
fs.mkdirSync(path.join(__dirname, '..', 'build'), {recursive: true});
fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), png);
console.log('Wrote build/icon.png', png.length, 'bytes');
