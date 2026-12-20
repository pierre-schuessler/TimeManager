// Self-contained QR Code encoder (byte mode, ECC level M, versions 1-10)
// plus a tiny SVG renderer. Pure JS, no dependencies, no DOM.
// The friends panel uses it to draw the friend-code QR locally/offline.

const ECC_LEVEL_M = 0; // format bits for level M are 00
export const QR_ECC_LEVEL = "M";
export const QR_MIN_VERSION = 1;
export const QR_MAX_VERSION = 10;

// Per-version tables for error correction level M:
// { version: { dataCodewords, ecPerBlock, groups: [[blockCount, dataLen], ...] } }
const VERSION_TABLE = {
  1: { dataCodewords: 16, ecPerBlock: 10, groups: [[1, 16]], align: [] },
  2: { dataCodewords: 28, ecPerBlock: 16, groups: [[1, 28]], align: [6, 18] },
  3: { dataCodewords: 44, ecPerBlock: 26, groups: [[1, 44]], align: [6, 22] },
  4: { dataCodewords: 64, ecPerBlock: 18, groups: [[2, 32]], align: [6, 26] },
  5: { dataCodewords: 86, ecPerBlock: 24, groups: [[2, 43]], align: [6, 30] },
  6: { dataCodewords: 108, ecPerBlock: 16, groups: [[4, 27]], align: [6, 34] },
  7: { dataCodewords: 124, ecPerBlock: 18, groups: [[4, 31]], align: [6, 22, 38] },
  8: { dataCodewords: 154, ecPerBlock: 22, groups: [[2, 38], [2, 39]], align: [6, 24, 42] },
  9: { dataCodewords: 182, ecPerBlock: 22, groups: [[3, 36], [2, 37]], align: [6, 26, 46] },
  10: { dataCodewords: 216, ecPerBlock: 26, groups: [[4, 43], [1, 44]], align: [6, 28, 50] },
};

// --- GF(256) arithmetic with primitive polynomial 0x11D ---
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGaloisField() {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, degree) {
  const gen = rsGeneratorPoly(degree);
  const result = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    if (factor !== 0) {
      for (let i = 0; i < degree; i += 1) {
        result[i] ^= gfMul(gen[i + 1], factor);
      }
    }
  }
  return result;
}

// --- bit/byte helpers ---

function byteLen(text) {
  return new TextEncoder().encode(String(text ?? "")).length;
}

function countBitsForVersion(version) {
  return version <= 9 ? 8 : 16;
}

function utf8Bytes(text) {
  return Array.from(new TextEncoder().encode(String(text ?? "")));
}

function chooseVersion(text) {
  const len = byteLen(text);
  for (let version = QR_MIN_VERSION; version <= QR_MAX_VERSION; version += 1) {
    const capacityBits = VERSION_TABLE[version].dataCodewords * 8;
    const needed = 4 + countBitsForVersion(version) + len * 8;
    if (needed <= capacityBits) return version;
  }
  return null;
}

function buildDataCodewords(bytes, version) {
  const info = VERSION_TABLE[version];
  const capacityBits = info.dataCodewords * 8;
  const bits = [];
  const appendBits = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };

  appendBits(0b0100, 4); // byte mode
  appendBits(bytes.length, countBitsForVersion(version));
  for (const byte of bytes) appendBits(byte, 8);

  const remaining = capacityBits - bits.length;
  const terminator = Math.min(4, remaining);
  for (let i = 0; i < terminator; i += 1) bits.push(0);

  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j += 1) value = (value << 1) | bits[i + j];
    codewords.push(value);
  }
  const pads = [0xec, 0x11];
  let padIndex = 0;
  while (codewords.length < info.dataCodewords) {
    codewords.push(pads[padIndex % 2]);
    padIndex += 1;
  }
  return codewords;
}

function addErrorCorrection(dataCodewords, version) {
  const info = VERSION_TABLE[version];
  const blocks = [];
  let offset = 0;
  for (const [blockCount, dataLen] of info.groups) {
    for (let i = 0; i < blockCount; i += 1) {
      const data = dataCodewords.slice(offset, offset + dataLen);
      offset += dataLen;
      const ecc = rsRemainder(data, info.ecPerBlock);
      blocks.push({ data, ecc });
    }
  }

  const result = [];
  const maxDataLen = Math.max(...blocks.map((block) => block.data.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of blocks) {
      if (i < block.data.length) result.push(block.data[i]);
    }
  }
  for (let i = 0; i < info.ecPerBlock; i += 1) {
    for (const block of blocks) result.push(block.ecc[i]);
  }
  return result;
}

// --- BCH / format info ---

function formatBits(mask) {
  const data = (ECC_LEVEL_M << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return (((data << 10) | rem) ^ 0x5412) & 0x7fff;
}

function versionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return ((version << 12) | rem) & 0x3ffff;
}

function maskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function penaltyScore(modules) {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: runs of 5+ same-colour modules in a row or column.
  const runPenalty = (getter) => {
    let run = 1;
    for (let i = 1; i <= size; i += 1) {
      if (i < size && getter(i) === getter(i - 1)) {
        run += 1;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
  };
  for (let y = 0; y < size; y += 1) runPenalty((x) => modules[y][x]);
  for (let x = 0; x < size; x += 1) runPenalty((y) => modules[y][x]);

  // Rule 2: 2x2 same-colour blocks.
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns with 4 light modules on a side.
  const patternA = [true, false, true, true, true, false, true, false, false, false, false];
  const patternB = [false, false, false, false, true, false, true, true, true, false, true];
  const matches = (getter, start) => {
    let a = true;
    let b = true;
    for (let k = 0; k < 11; k += 1) {
      const value = getter(start + k);
      if (value !== patternA[k]) a = false;
      if (value !== patternB[k]) b = false;
    }
    return a || b;
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x <= size - 11; x += 1) {
      if (matches((i) => modules[y][i], x)) penalty += 40;
    }
  }
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y <= size - 11; y += 1) {
      if (matches((i) => modules[i][x], y)) penalty += 40;
    }
  }

  // Rule 4: dark/light module balance.
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (modules[y][x]) dark += 1;
  }
  const total = size * size;
  penalty += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return penalty;
}

// --- matrix construction ---

function createMatrix(version, codewords) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
  const info = VERSION_TABLE[version];

  const inBounds = (x, y) => x >= 0 && y >= 0 && x < size && y < size;
  const setFn = (x, y, dark) => {
    if (!inBounds(x, y)) return;
    modules[y][x] = Boolean(dark);
    isFunction[y][x] = true;
  };
  const getBit = (value, index) => ((value >>> index) & 1) !== 0;

  // Finder patterns + separators.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  }

  // Timing patterns.
  for (let i = 0; i < size; i += 1) {
    if (!isFunction[6][i]) setFn(i, 6, i % 2 === 0);
    if (!isFunction[i][6]) setFn(6, i, i % 2 === 0);
  }

  // Alignment patterns (skip only the three centres swallowed by finders;
  // centres that sit on the timing row/column are drawn over the timing).
  const centers = info.align;
  for (const cy of centers) {
    for (const cx of centers) {
      const overlapsFinder =
        (cx === 6 && cy === 6) ||
        (cx === 6 && cy === size - 7) ||
        (cx === size - 7 && cy === 6);
      if (overlapsFinder) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  const drawFormat = (mask) => {
    const bits = formatBits(mask);
    for (let i = 0; i <= 5; i += 1) setFn(8, i, getBit(bits, i));
    setFn(8, 7, getBit(bits, 6));
    setFn(8, 8, getBit(bits, 7));
    setFn(7, 8, getBit(bits, 8));
    for (let i = 9; i < 15; i += 1) setFn(14 - i, 8, getBit(bits, i));
    for (let i = 0; i < 8; i += 1) setFn(size - 1 - i, 8, getBit(bits, i));
    for (let i = 8; i < 15; i += 1) setFn(8, size - 15 + i, getBit(bits, i));
    setFn(8, size - 8, true); // always-dark module
  };

  // Reserve format areas (placeholder mask 0) before placing data.
  drawFormat(0);

  // Version information for versions 7 and up.
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = getBit(bits, i);
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, bit);
      setFn(b, a, bit);
    }
  }

  // Place data bits in the zigzag pattern.
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction[y][x] && bitIndex < totalBits) {
          modules[y][x] = getBit(codewords[bitIndex >>> 3], 7 - (bitIndex & 7));
          bitIndex += 1;
        }
      }
    }
  }

  // Pick the mask with the lowest penalty.
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row) => row.slice());
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (!isFunction[y][x] && maskBit(mask, x, y)) candidate[y][x] = !candidate[y][x];
      }
    }
    const penalty = penaltyScore(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Write the final format bits for the chosen mask.
  const finalFormat = formatBits(bestMask);
  const putFn = (x, y, dark) => {
    if (!inBounds(x, y)) return;
    bestModules[y][x] = Boolean(dark);
  };
  for (let i = 0; i <= 5; i += 1) putFn(8, i, getBit(finalFormat, i));
  putFn(8, 7, getBit(finalFormat, 6));
  putFn(8, 8, getBit(finalFormat, 7));
  putFn(7, 8, getBit(finalFormat, 8));
  for (let i = 9; i < 15; i += 1) putFn(14 - i, 8, getBit(finalFormat, i));
  for (let i = 0; i < 8; i += 1) putFn(size - 1 - i, 8, getBit(finalFormat, i));
  for (let i = 8; i < 15; i += 1) putFn(8, size - 15 + i, getBit(finalFormat, i));
  putFn(8, size - 8, true);

  return { matrix: bestModules, size, version, mask: bestMask };
}

/**
 * Encode text as a QR matrix.
 * Returns { matrix, size, version, mask } where matrix[y][x] is true for dark.
 * Throws when the text is too long for versions 1-10 at ECC level M.
 */
export function encodeQr(text) {
  const content = String(text ?? "");
  const bytes = utf8Bytes(content);
  const version = chooseVersion(content);
  if (!version) {
    throw new Error("QR payload is too long for versions 1-10 (ECC M)");
  }
  const dataCodewords = buildDataCodewords(bytes, version);
  const allCodewords = addErrorCorrection(dataCodewords, version);
  return createMatrix(version, allCodewords);
}

export function qrToSvg(qr, options = {}) {
  const { border = 4, dark = "#111111", light = "#ffffff", title = "QR code" } = options;
  const { matrix, size } = qr;
  const total = size + border * 2;

  // One path with one rectangle per horizontal dark run keeps the SVG small.
  const parts = [];
  for (let y = 0; y < size; y += 1) {
    let x = 0;
    while (x < size) {
      if (!matrix[y][x]) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < size && matrix[y][x + run]) run += 1;
      parts.push(`M${x + border} ${y + border}h${run}v1h-${run}z`);
      x += run;
    }
  }

  const safeTitle = String(title ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" ` +
    `width="${total * 6}" height="${total * 6}" role="img" aria-label="${safeTitle}" ` +
    `shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="${light}"/>` +
    `<path d="${parts.join("")}" fill="${dark}"/>` +
    `</svg>`
  );
}

/** Convenience: encode text and return a complete SVG string. */
export function renderQrSvg(text, options = {}) {
  return qrToSvg(encodeQr(text), options);
}

/** Version that encodeQr will use for a text, or null when too long. */
export function chooseQrVersion(text) {
  return chooseVersion(String(text ?? ""));
}
