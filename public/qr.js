(() => {
  const VERSIONS = [
    null,
    { size: 21, total: 26, data: 16, blocks: 1, ec: 10, align: [] },
    { size: 25, total: 44, data: 28, blocks: 1, ec: 16, align: [6, 18] },
    { size: 29, total: 70, data: 44, blocks: 1, ec: 26, align: [6, 22] },
    { size: 33, total: 100, data: 64, blocks: 2, ec: 18, align: [6, 26] },
    { size: 37, total: 134, data: 86, blocks: 2, ec: 24, align: [6, 30] },
    { size: 41, total: 172, data: 108, blocks: 4, ec: 16, align: [6, 34] },
  ];

  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];

  const gfMul = (a, b) => (a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0);

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i += 1) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j += 1) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const rem = new Uint8Array(ecLen);
    for (const byte of data) {
      const factor = byte ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecLen - 1] = 0;
      for (let i = 0; i < ecLen; i += 1) rem[i] ^= gfMul(gen[i + 1], factor);
    }
    return rem;
  }

  function formatBits(mask) {
    const data = mask; // ECC Level M = 00
    let rem = data << 10;
    for (let i = 4; i >= 0; i -= 1) {
      if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  function encodeMatrix(text) {
    const bytes = new TextEncoder().encode(text);
    const version = VERSIONS.findIndex((v, i) => i > 0 && bytes.length <= v.data - 2);
    if (version < 1) return null;
    const spec = VERSIONS[version];

    const bits = [];
    const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1); };
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);
    const capBits = spec.data * 8;
    pushBits(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
      dataBytes.push(b);
    }
    for (let pad = 0; dataBytes.length < spec.data; pad += 1) dataBytes.push(pad % 2 === 0 ? 0xec : 0x11);

    const blockSize = spec.data / spec.blocks;
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < spec.blocks; b += 1) {
      const slice = dataBytes.slice(b * blockSize, (b + 1) * blockSize);
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ec));
    }
    const codewords = [];
    for (let i = 0; i < blockSize; i += 1) for (const blk of dataBlocks) codewords.push(blk[i]);
    for (let i = 0; i < spec.ec; i += 1) for (const blk of ecBlocks) codewords.push(blk[i]);

    const n = spec.size;
    const grid = Array.from({ length: n }, () => new Int8Array(n));
    const fixed = Array.from({ length: n }, () => new Uint8Array(n));
    const set = (r, c, val) => { grid[r][c] = val ? 1 : 0; fixed[r][c] = 1; };

    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr += 1) {
        for (let dc = -1; dc <= 7; dc += 1) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || c < 0 || r >= n || c >= n) continue;
          const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          set(r, c, dark);
        }
      }
    };
    finder(0, 0);
    finder(0, n - 7);
    finder(n - 7, 0);

    for (let i = 8; i < n - 8; i += 1) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    set(n - 8, 8, 1);

    for (const r0 of spec.align) {
      for (const c0 of spec.align) {
        if (fixed[r0][c0]) continue;
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            set(r0 + dr, c0 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }

    for (let i = 0; i < 9; i += 1) {
      if (i !== 6) { fixed[8][i] = 1; fixed[i][8] = 1; }
    }
    for (let i = 0; i < 8; i += 1) {
      fixed[8][n - 1 - i] = 1;
      fixed[n - 1 - i][8] = 1;
    }

    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    for (let col = n - 1; col > 0; col -= 2) {
      if (col === 6) col -= 1;
      const upward = ((n - 1 - col) >> 1) % 2 === 0;
      for (let i = 0; i < n; i += 1) {
        const row = upward ? n - 1 - i : i;
        for (let dx = 0; dx < 2; dx += 1) {
          const c = col - dx;
          if (fixed[row][c]) continue;
          const bit = bitIdx < totalBits ? (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1 : 0;
          grid[row][c] = bit;
          bitIdx += 1;
        }
      }
    }

    let bestGrid = null;
    let bestPenalty = Infinity;
    for (let m = 0; m < 8; m += 1) {
      const candidate = grid.map((row, r) => row.map((v, c) => (fixed[r][c] ? v : v ^ (MASKS[m](r, c) ? 1 : 0))));
      const fb = formatBits(m);
      for (let i = 0; i < 6; i += 1) candidate[8][i] = (fb >> (14 - i)) & 1;
      candidate[8][7] = (fb >> 8) & 1;
      candidate[8][8] = (fb >> 7) & 1;
      candidate[7][8] = (fb >> 6) & 1;
      for (let i = 0; i < 6; i += 1) candidate[5 - i][8] = (fb >> (5 - i)) & 1;
      for (let i = 0; i < 7; i += 1) candidate[n - 1 - i][8] = (fb >> (14 - i)) & 1;
      for (let i = 0; i < 8; i += 1) candidate[8][n - 8 + i] = (fb >> (7 - i)) & 1;

      let penalty = 0;
      let dark = 0;
      for (let r = 0; r < n; r += 1) {
        let runR = 1;
        let runC = 1;
        for (let c = 0; c < n; c += 1) {
          if (candidate[r][c]) dark += 1;
          if (c > 0) {
            if (candidate[r][c] === candidate[r][c - 1]) runR += 1;
            else { if (runR >= 5) penalty += runR - 2; runR = 1; }
            if (candidate[c][r] === candidate[c - 1][r]) runC += 1;
            else { if (runC >= 5) penalty += runC - 2; runC = 1; }
          }
          if (r > 0 && c > 0 && candidate[r][c] === candidate[r - 1][c] && candidate[r][c] === candidate[r][c - 1] && candidate[r][c] === candidate[r - 1][c - 1]) {
            penalty += 3;
          }
        }
        if (runR >= 5) penalty += runR - 2;
        if (runC >= 5) penalty += runC - 2;
      }
      penalty += Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5) * 10;
      if (penalty < bestPenalty) { bestPenalty = penalty; bestGrid = candidate; }
    }
    return bestGrid;
  }

  function renderQrSvg(text) {
    const matrix = encodeMatrix(text);
    if (!matrix) return '';
    const margin = 2;
    const size = matrix.length + margin * 2;
    let d = '';
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix.length; c += 1) {
        if (matrix[r][c]) d += `M${c + margin},${r + margin}h1v1h-1z`;
      }
    }
    return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="取件二维码" shape-rendering="crispEdges"><path fill="currentColor" d="${d}"/></svg>`;
  }

  globalThis.DropQR = { encodeMatrix, renderQrSvg };
})();
