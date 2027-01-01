const element = id => document.getElementById(id);
const bytes = size => size < 1000000 ? `${(size / 1000).toFixed(1)} KB` : `${(size / 1000000).toFixed(1)} MB`;
const shortTime = timestamp => new Date(timestamp).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const UPLOAD_CONCURRENCY = 6;
const DOWNLOAD_CONCURRENCY = 6;
const PROOF_TTL_MS = 8 * 60000;

let sending = false;
let picking = false;
let receiving;
let latestReceipt;
let limits;
let preparedProof;
let revokeConfirmTimer;

async function api(action, body) {
  const response = await fetch(`/api/${action}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '请求失败，请重试。');
  return result;
}

function notice(id, message, error = false) {
  const target = element(id);
  target.textContent = message;
  target.classList.toggle('error', error);
}

async function refreshStatus() {
  try {
    limits = await api('status');
    element('file-limit').textContent = `≤ ${bytes(limits.maxFileBytes)}`;
  } catch { limits = undefined; }
}

function solveProof(challenge) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('proof-worker.js');
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('验证超时，请重试。')); }, 60000);
    worker.onmessage = ({ data }) => {
      if (data.working) return;
      clearTimeout(timer);
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.nonce);
    };
    worker.onerror = () => { clearTimeout(timer); worker.terminate(); reject(new Error('浏览器无法完成验证。')); };
    worker.postMessage(challenge);
  });
}

function warmProof() {
  const createdAt = Date.now();
  const promise = api('challenge', {})
    .then(async challenge => ({ token: challenge.token, nonce: await solveProof(challenge), createdAt }))
    .catch(() => undefined);
  preparedProof = { promise, createdAt };
}

async function takeProof() {
  if (preparedProof && Date.now() - preparedProof.createdAt < PROOF_TTL_MS) {
    const pending = preparedProof.promise;
    preparedProof = undefined;
    const ready = await pending;
    if (ready) return ready;
  }
  const challenge = await api('challenge', {});
  return { token: challenge.token, nonce: await solveProof(challenge) };
}

async function uploadPart(uploadToken, index, part) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`/api/part?index=${index}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Token': uploadToken },
        body: part,
      });
      const output = await response.json();
      if (response.ok) return;
      if (response.status < 500 || attempt === 2) throw new Error(output.error || '上传失败。');
    } catch (error) {
      if (attempt === 2) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
  }
}

async function downloadPart(downloadToken, index) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: downloadToken, index }),
      });
      if (response.ok) return await response.arrayBuffer();
      const output = await response.json().catch(() => ({}));
      if (response.status < 500 || attempt === 2) throw new Error(output.error || '下载失败。');
    } catch (error) {
      if (attempt === 2) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
  }
}

async function copy(value, messageId, label = '已复制') {
  try { await navigator.clipboard.writeText(value); notice(messageId, label); }
  catch { notice(messageId, '复制失败，请手动复制。', true); }
}

function setFile(file) {
  if (!file) return;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  element('file').files = transfer.files;
  element('text').value = '';
  element('file-label').textContent = `${file.name} · ${bytes(file.size)}`;
  element('file-limit').textContent = limits ? `≤ ${bytes(limits.maxFileBytes)}` : '≤ 300 MB';
  element('file-picker').classList.add('selected');
  element('clear-file').hidden = false;
}

function clearFile() {
  element('file').value = '';
  element('file-label').textContent = '拖入、粘贴或选择文件';
  element('file-picker').classList.remove('selected');
  element('clear-file').hidden = true;
  element('file-limit').textContent = limits ? `≤ ${bytes(limits.maxFileBytes)}` : '≤ 300 MB';
}

function resetRevokeButton() {
  clearTimeout(revokeConfirmTimer);
  const btn = element('revoke-button');
  btn.dataset.confirming = '';
  btn.classList.remove('confirming');
  btn.textContent = '撤销';
}

element('file').addEventListener('change', () => {
  const file = element('file').files[0];
  if (!file) return;
  element('text').value = '';
  element('file-label').textContent = `${file.name} · ${bytes(file.size)}`;
  element('file-limit').textContent = limits ? `≤ ${bytes(limits.maxFileBytes)}` : '≤ 300 MB';
  element('file-picker').classList.add('selected');
  element('clear-file').hidden = false;
});
element('text').addEventListener('input', () => {
  if (element('file').files.length) clearFile();
});
element('text').addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    element('send-form').requestSubmit();
  }
});
element('clear-file').addEventListener('click', clearFile);

document.addEventListener('paste', event => {
  if (document.activeElement === element('code')) return;
  const files = [...(event.clipboardData?.files || [])];
  if (!files.length) return;
  event.preventDefault();
  const raw = files[0];
  const named = raw.name && raw.name !== 'image.png'
    ? raw
    : new File([raw], `paste-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${raw.type.split('/')[1] || 'png'}`, { type: raw.type });
  setFile(named);
  notice('send-notice', `已粘贴 ${named.name}`);
});

for (const eventName of ['dragenter', 'dragover']) element('composer').addEventListener(eventName, event => { event.preventDefault(); element('composer').classList.add('dragging'); });
for (const eventName of ['dragleave', 'drop']) element('composer').addEventListener(eventName, event => { event.preventDefault(); element('composer').classList.remove('dragging'); });
element('composer').addEventListener('drop', event => {
  const [file] = event.dataTransfer.files;
  if (file) setFile(file);
});

element('send-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (sending) return;
  let uploadToken;
  let committed = false;
  sending = true;
  resetRevokeButton();
  element('send-button').disabled = true;
  element('send-progress').hidden = false;
  element('send-progress').value = 0;
  try {
    const file = element('file').files[0];
    const text = element('text').value;
    const kind = file ? 'file' : 'text';
    if (kind === 'file' && (file.size === 0 || file.size > (limits?.maxFileBytes ?? 300000000))) throw new Error('文件不能为空或超过当前大小限制。');
    if (kind === 'text' && (!text || new TextEncoder().encode(text).byteLength > 1000000)) throw new Error('请输入文字，或选择一个文件。');
    notice('send-notice', '正在发送…');
    const proof = await takeProof();
    let result = await api('send', { kind, duration: Number(element('duration').value), challengeToken: proof.token, nonce: proof.nonce, ...(kind === 'file' ? { name: file.name, size: file.size } : { text }) });
    if (kind === 'file') {
      uploadToken = result.uploadToken;
      let nextIndex = 0;
      let uploaded = 0;
      const workerCount = Math.min(UPLOAD_CONCURRENCY, result.parts);
      notice('send-notice', '上传中 0%');
      await Promise.all(Array.from({ length: workerCount }, async () => {
        while (nextIndex < result.parts) {
          const index = nextIndex;
          nextIndex += 1;
          const part = file.slice(index * result.chunkBytes, Math.min(file.size, (index + 1) * result.chunkBytes));
          await uploadPart(uploadToken, index, part);
          uploaded += 1;
          const ratio = uploaded / result.parts;
          element('send-progress').value = ratio;
          notice('send-notice', `上传中 ${Math.round(ratio * 100)}%`);
        }
      }));
      notice('send-notice', '正在生成取件码…');
      result = await api('complete', { token: uploadToken });
    }
    committed = true;
    latestReceipt = { ...result, link: `${location.origin}/#code=${result.code}` };
    element('receipt').hidden = false;
    element('receipt-code').textContent = result.code;
    element('receipt-expiry').textContent = `有效至 ${shortTime(result.expiresAt)}`;
    element('receipt-qr').innerHTML = globalThis.DropQR?.renderQrSvg(latestReceipt.link) || '';
    element('send-progress').hidden = true;
    notice('send-notice', '');
  } catch (error) {
    element('send-progress').hidden = true;
    notice('send-notice', error.message, true);
    if (uploadToken && !committed) {
      try { await api('revoke', { token: uploadToken }); } catch { }
    }
  } finally {
    sending = false;
    element('send-button').disabled = false;
    warmProof();
  }
});

element('pickup-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (picking) return;
  picking = true;
  element('pickup-button').disabled = true;
  element('received').hidden = true;
  element('pickup-panel').classList.remove('has-received');
  receiving = undefined;
  try {
    const code = element('code').value.trim();
    if (!/^\d{4}$/.test(code)) throw new Error('请输入四位数字取件码。');
    notice('pickup-notice', '正在取件…');
    receiving = await api('pickup', { code });
    element('pickup-panel').classList.add('has-received');
    element('received').hidden = false;
    element('received-name').textContent = receiving.name;
    element('received-detail').textContent = `${bytes(receiving.size)} · 有效至 ${shortTime(receiving.expiresAt)}`;
    element('received-text').hidden = receiving.kind !== 'text';
    element('received-text').textContent = receiving.text || '';
    element('copy-text').hidden = receiving.kind !== 'text';
    element('download-button').hidden = receiving.kind !== 'file';
    notice('pickup-notice', '');
  } catch (error) { notice('pickup-notice', error.message, true); }
  finally {
    picking = false;
    element('pickup-button').disabled = false;
  }
});

element('download-button').addEventListener('click', async () => {
  if (!receiving) return;
  element('download-button').disabled = true;
  element('pickup-progress').hidden = false;
  element('pickup-progress').value = 0;
  const transfer = receiving;
  let writable;
  try {
    if ('showSaveFilePicker' in window) {
      const handle = await window.showSaveFilePicker({ suggestedName: transfer.name });
      writable = await handle.createWritable();
    }
    let completed = 0;
    const onChunkDone = () => {
      completed += 1;
      const ratio = completed / transfer.parts;
      element('pickup-progress').value = ratio;
      notice('pickup-notice', `下载中 ${Math.round(ratio * 100)}%`);
    };
    notice('pickup-notice', '下载中 0%');

    if (writable) {
      const inflight = new Map();
      let nextFetch = 0;
      const enqueue = () => {
        while (nextFetch < transfer.parts && inflight.size < DOWNLOAD_CONCURRENCY) {
          const idx = nextFetch;
          nextFetch += 1;
          inflight.set(idx, downloadPart(transfer.downloadToken, idx).then(buf => { onChunkDone(); return buf; }));
        }
      };
      enqueue();
      for (let index = 0; index < transfer.parts; index += 1) {
        const data = await inflight.get(index);
        inflight.delete(index);
        enqueue();
        await writable.write(data);
      }
      await writable.close();
    } else {
      const chunks = new Array(transfer.parts);
      let nextIndex = 0;
      const workerCount = Math.min(DOWNLOAD_CONCURRENCY, transfer.parts);
      await Promise.all(Array.from({ length: workerCount }, async () => {
        while (nextIndex < transfer.parts) {
          const index = nextIndex;
          nextIndex += 1;
          chunks[index] = await downloadPart(transfer.downloadToken, index);
          onChunkDone();
        }
      }));
      const url = URL.createObjectURL(new Blob(chunks, { type: 'application/octet-stream' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = transfer.name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    element('pickup-progress').hidden = true;
    notice('pickup-notice', '下载完成');
  } catch (error) {
    element('pickup-progress').hidden = true;
    if (writable) await writable.abort().catch(() => {});
    notice('pickup-notice', error.name === 'AbortError' ? '已取消下载' : error.message, error.name !== 'AbortError');
  } finally { element('download-button').disabled = false; }
});

element('copy-code').addEventListener('click', () => latestReceipt && copy(latestReceipt.code, 'send-notice', '已复制取件码'));
element('copy-link').addEventListener('click', () => latestReceipt && copy(latestReceipt.link, 'send-notice', '已复制链接'));
element('receipt-qr').addEventListener('click', () => latestReceipt && copy(latestReceipt.link, 'send-notice', '已复制链接'));
element('copy-text').addEventListener('click', () => receiving && copy(receiving.text, 'pickup-notice', '已复制文字'));
element('send-again').addEventListener('click', () => {
  element('text').value = '';
  clearFile();
  element('receipt').hidden = true;
  latestReceipt = undefined;
  resetRevokeButton();
  notice('send-notice', '');
  element('text').focus();
});
element('revoke-button').addEventListener('click', async () => {
  if (!latestReceipt) return;
  const btn = element('revoke-button');
  if (!btn.dataset.confirming) {
    btn.dataset.confirming = '1';
    btn.classList.add('confirming');
    btn.textContent = '确认撤销？';
    revokeConfirmTimer = setTimeout(resetRevokeButton, 4000);
    return;
  }
  resetRevokeButton();
  try {
    await api('revoke', { token: latestReceipt.revokeToken });
    element('receipt').hidden = true;
    latestReceipt = undefined;
    notice('send-notice', '已撤销分享');
  } catch (error) { notice('send-notice', error.message, true); }
});

async function init() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const presetCode = fragment.get('code') || '';
  if (/^\d{4}$/.test(presetCode)) {
    element('code').value = presetCode;
    element('code').dispatchEvent(new Event('input'));
  }
  if (fragment.has('revoke')) {
    const token = fragment.get('revoke');
    history.replaceState(null, '', location.pathname);
    try { await api('revoke', { token }); notice('send-notice', '已撤销分享'); }
    catch (error) { notice('send-notice', error.message, true); }
  }
  warmProof();
  await refreshStatus();
}
init();
