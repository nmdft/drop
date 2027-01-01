const encoder = new TextEncoder();

function hasLeadingZeroBits(digest, bits) {
  const fullBytes = bits >> 3;
  for (let i = 0; i < fullBytes; i += 1) {
    if (digest[i] !== 0) return false;
  }
  const rem = bits & 7;
  return rem === 0 || digest[fullBytes] < (1 << (8 - rem));
}

self.onmessage = async ({ data: { salt, difficulty } }) => {
  if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 24) {
    self.postMessage({ error: '验证参数无效。' });
    return;
  }
  for (let nonce = 0; nonce < 100000000; nonce += 1) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`${salt}:${nonce}`)));
    if (hasLeadingZeroBits(digest, difficulty)) {
      self.postMessage({ nonce });
      return;
    }
    if (nonce % 5000 === 0) self.postMessage({ working: true });
  }
  self.postMessage({ error: '计算验证未完成，请重试。' });
};
