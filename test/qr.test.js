import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/qr.js';

test('DropQR encodes short and medium payloads into valid SVG matrices', () => {
  const { encodeMatrix, renderQrSvg } = globalThis.DropQR;
  const sample = 'drop-station-pickup-code-8799-ok';
  const matrix = encodeMatrix(sample);
  assert.ok(matrix);
  assert.equal(matrix.length, 29);
  for (let i = 0; i < 7; i += 1) {
    assert.equal(matrix[0][i], 1);
    assert.equal(matrix[6][i], 1);
    assert.equal(matrix[i][0], 1);
    assert.equal(matrix[i][6], 1);
  }
  const svg = renderQrSvg(sample);
  assert.match(svg, /^<svg viewBox="0 0 33 33"/);
  assert.match(svg, /<path fill="currentColor" d="M/);
});
