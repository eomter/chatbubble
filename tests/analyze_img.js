const fs = require('fs');
const zlib = require('zlib');
const buf = fs.readFileSync('C:/Users/CelestAurora/.gemini/antigravity/brain/dc1e0d6e-c3c6-4b72-93ad-10e61ccc1b43/.user_uploaded/media_1788961697635.png');

let offset = 8;
let idatChunks = [];
while (offset < buf.length) {
  const len = buf.readUInt32BE(offset);
  const type = buf.slice(offset + 4, offset + 8).toString('ascii');
  if (type === 'IDAT') idatChunks.push(buf.slice(offset + 8, offset + 8 + len));
  offset += 12 + len;
}
const raw = zlib.inflateSync(Buffer.concat(idatChunks));
const width = 672, height = 1024;
const bpp = 4;
const pixels = Buffer.alloc(width * height * 4);

let rawOffset = 0;
for (let y = 0; y < height; y++) {
  const filter = raw[rawOffset++];
  for (let x = 0; x < width * bpp; x++) {
    const rawByte = raw[rawOffset++];
    const a = x >= bpp ? pixels[(y * width * bpp) + (x - bpp)] : 0;
    const b = y > 0 ? pixels[((y - 1) * width * bpp) + x] : 0;
    const c = (y > 0 && x >= bpp) ? pixels[((y - 1) * width * bpp) + (x - bpp)] : 0;
    let val = 0;
    if (filter === 0) val = rawByte;
    else if (filter === 1) val = (rawByte + a) & 0xff;
    else if (filter === 2) val = (rawByte + b) & 0xff;
    else if (filter === 3) val = (rawByte + Math.floor((a + b) / 2)) & 0xff;
    else if (filter === 4) {
      const p = a + b - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      val = (rawByte + pr) & 0xff;
    }
    pixels[(y * width * bpp) + x] = val;
  }
}

// Find blue box '头像' (#5865f2: r=88, g=101, b=242)
let blueY = -1;
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const idx = (y * width + x) * 4;
    if (pixels[idx] === 88 && pixels[idx+1] === 101 && pixels[idx+2] === 242) {
      blueY = y;
      break;
    }
  }
  if (blueY !== -1) break;
}
console.log('Blue preview box starts at y =', blueY);

// Look at rows around blueY:
for (let y = blueY; y < blueY + 120; y += 4) {
  // sample x = 100, 300, 500
  const c = [100, 300, 500].map(x => {
    const idx = (y * width + x) * 4;
    return `(${pixels[idx]},${pixels[idx+1]},${pixels[idx+2]})`;
  }).join(' ');
  console.log(`y=${y}: ${c}`);
}
