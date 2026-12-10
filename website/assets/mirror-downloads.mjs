const registry = 'https://mirrors.huaweicloud.com/repository/npm/';
const maxShard = 32 * 1024 * 1024;
const hex = buffer => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');

async function bounded(stream, size) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxShard + 65536) throw Error('Invalid shard size');
  const result = new Uint8Array(size);
  const reader = stream.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      result.set(value, offset);
      offset += value.length;
    }
    if (offset !== size) throw Error('Incomplete shard');
    return result;
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
}

export async function saveInstaller(artifact, handle, progress, fetcher = fetch) {
  const writer = await handle.createWritable();
  let written = 0;
  try {
    for (const part of artifact.parts) {
      if (!part.url.startsWith(`${registry}@zhuyan-tech/scimate-desktop-payload/-/`) ||
          new URL(part.url).origin !== new URL(registry).origin || part.compressedSize > maxShard) throw Error('Invalid shard URL or size');
      const response = await fetcher(part.url, { mode: 'cors', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(180000) });
      if (!response.ok) { await response.body?.cancel(); throw Error('Shard unavailable'); }
      const compressed = await bounded(response.body, part.compressedSize);
      if (hex(await crypto.subtle.digest('SHA-256', compressed)) !== part.compressedHash) throw Error('Archive checksum differs');
      const tar = await bounded(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')), part.tarSize);
      const payload = tar.subarray(part.offset, part.offset + part.size);
      if (payload.length !== part.size || hex(await crypto.subtle.digest('SHA-256', payload)) !== part.sha256) throw Error('Payload checksum differs');
      // The site verifier hashed this exact ordered sequence against the original SHA256SUMS.
      await writer.write(payload);
      written += payload.length;
      progress(written / artifact.size);
    }
    if (written !== artifact.size) throw Error('Incomplete installer');
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

export function setupDownloads() {
  if (!window.showSaveFilePicker || !window.DecompressionStream || !crypto.subtle || !AbortSignal.timeout) return;
  const rows = [...document.querySelectorAll('[data-platform]')].map(row => {
    const github = row.querySelector('dd a');
    const url = new URL(github.href);
    const name = url.pathname.split('/').pop();
    const version = url.pathname.split('/').at(-2).slice(1);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '国内镜像下载';
    button.hidden = true;
    github.before(button);
    const status = document.createElement('small');
    status.setAttribute('role', 'status');
    github.after(status);
    const label = github.textContent;
    let ready;
    button.onclick = async () => {
      const selected = ready;
      if (!selected || button.disabled) return;
      button.disabled = true;
      try {
        const handle = await window.showSaveFilePicker({ suggestedName: name });
        status.textContent = '正在连接镜像…';
        await saveInstaller(selected, handle, ratio => { status.textContent = `已校验 ${Math.floor(100 * ratio)}%`; });
        status.textContent = '下载完成，已校验文件。';
      } catch (error) {
        if (error.name === 'AbortError') status.textContent = '已取消下载。';
        else {
          ready = null;
          button.hidden = true;
          github.textContent = label;
          status.textContent = '国内下载失败，正在从 GitHub 下载原件。';
          github.click();
        }
      } finally { button.disabled = false; }
    };
    return catalog => {
      ready = catalog?.version === version && catalog.registry === registry && catalog.artifacts?.[name];
      button.hidden = !ready;
      github.textContent = ready ? 'GitHub 下载' : label;
    };
  });
  async function refresh() {
    let catalog;
    try {
      const response = await fetch('mirror-downloads.json', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (response.ok) {
        const data = await response.json();
        const age = Date.now() - data.checked;
        if (age >= -300000 && age < 48 * 3600000) catalog = data;
      }
    } catch { /* The original link works without mirror metadata. */ }
    rows.forEach(update => update(catalog));
  }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}

if (typeof window !== 'undefined') setupDownloads();
