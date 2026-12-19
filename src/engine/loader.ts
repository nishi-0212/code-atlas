/* Reads a project from a folder picker, a drop, or a ZIP file. Nothing leaves the browser. */
import { isIgnored, wantsText, MAX_BYTES, pause, type InputFile } from './analyzer.js';

export type Progress = (text: string, done: number, total: number, file?: string) => void;
export interface Loaded { files: InputFile[]; skipped: Record<string, number>; name: string | null }
interface Item { path: string; size: number; read: () => Promise<ArrayBuffer | Uint8Array> }

function decode(buf: ArrayBuffer | Uint8Array) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(enc).decode(b);
}
async function collect(items: Item[], name: string | null, onProgress: Progress): Promise<Loaded> {
  // When everything sits in one top folder, that folder is the project.
  const firsts = new Set(items.map(i => i.path.split('/')[0]!));
  if (firsts.size === 1 && items.every(i => i.path.includes('/'))) {
    const first = [...firsts][0]!;
    name = name || first;
    for (const i of items) i.path = i.path.slice(first.length + 1);
  }
  const skipped: Record<string, number> = {}, files: InputFile[] = [];
  let last = Date.now();
  for (const [i, it] of items.entries()) {
    const ignored = isIgnored(it.path);
    if (Date.now() - last > 60) { onProgress('Reading files', i, items.length, it.path); await pause(); last = Date.now(); }
    if (ignored) { skipped[ignored] = (skipped[ignored] || 0) + 1; continue; }
    const rec: InputFile = { path: it.path, size: it.size };
    files.push(rec);
    if (!wantsText(it.path)) continue;
    if (it.size > MAX_BYTES) { rec.note = 'Larger than 1.5 MB, so it was not analyzed.'; continue; }
    try { rec.text = decode(await it.read()); } catch (e) { rec.note = 'Could not be read: ' + (e as Error).message; }
  }
  return { files, skipped, name };
}
const fromFile = (f: File, path: string): Item => ({ path, size: f.size, read: () => f.arrayBuffer() });

export const fromInput = (list: File[], onProgress: Progress) => collect(list.map(f => fromFile(f, f.webkitRelativePath || f.name)), null, onProgress);

/* Walks folders itself, so ignored ones such as node_modules are never even listed. */
function walker(onProgress: Progress) {
  const items: Item[] = [], skipped: Record<string, number> = {};
  const skip = (path: string) => { const ig = path.includes('/') && isIgnored(path + '/x'); if (ig) skipped[ig] = (skipped[ig] || 0) + 1; return !!ig; };
  const found = (f: Item) => { items.push(f); if (items.length % 100 === 0) onProgress('Finding files', items.length, 0); };
  const walkHandle = async (h: FileSystemHandle, path: string): Promise<void> => {
    if (h.kind === 'file') return found(fromFile(await (h as FileSystemFileHandle).getFile(), path));
    if (!skip(path)) for await (const c of (h as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) await walkHandle(c, path + '/' + c.name);
  };
  const finish = async () => {
    const res = await collect(items, null, onProgress);
    for (const k in skipped) res.skipped[k] = (res.skipped[k] || 0) + skipped[k]!;
    return res;
  };
  return { skip, found, walkHandle, finish };
}
export async function fromHandle(handle: FileSystemDirectoryHandle, onProgress: Progress): Promise<Loaded> {
  const w = walker(onProgress);
  await w.walkHandle(handle, handle.name || 'Project');
  return w.finish();
}

export async function fromDrop(dt: DataTransfer, onProgress: Progress): Promise<Loaded> {
  // Everything must be taken from the drop synchronously, before the first await.
  type WithHandle = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };
  const handles = [...dt.items].filter(i => i.kind === 'file' && (i as WithHandle).getAsFileSystemHandle).map(i => (i as WithHandle).getAsFileSystemHandle!().catch(() => null));
  const entries = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(e => !!e), loose = [...dt.files];
  if (loose.length === 1 && /\.zip$/i.test(loose[0]!.name)) return fromZip(loose[0]!, onProgress);
  const { skip, found, walkHandle, finish } = walker(onProgress);
  const walk = async (e: FileSystemEntry, path: string): Promise<void> => {
    if (e.isFile) return found(fromFile(await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)), path));
    if (skip(path)) return;
    const r = (e as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no));
      if (!batch.length) break;
      for (const c of batch) await walk(c, path + '/' + c.name);
    }
  };
  const ready = (await Promise.all(handles)).filter(h => !!h);
  try {
    if (ready.length && ready.length === handles.length) for (const h of ready) await walkHandle(h, h.name);
    else for (const e of entries) await walk(e, e.name);
  } catch (e) {
    console.error(e);
    throw new Error('The browser would not read that dropped folder. Use the "Choose a folder" button instead.');
  }
  return finish();
}

/* Minimal ZIP reader: central directory plus the browser's built-in inflate. */
export async function fromZip(file: File, onProgress: Progress): Promise<Loaded> {
  if (file.size > 1024 ** 3) throw new Error('This ZIP is larger than 1 GB. Remove node_modules and build folders, then try again.');
  const bad = (m?: string) => new Error(m || 'This does not look like a valid ZIP file.');
  const buf = await file.arrayBuffer(), v = new DataView(buf), bytes = new Uint8Array(buf);
  let e = buf.byteLength - 22;
  const min = Math.max(0, e - 65535);
  while (e >= min && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < min || e < 0) throw bad();
  const count = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw bad('This ZIP uses the ZIP64 format, which is not supported. Unzip it and choose the folder instead.');
  const items: Item[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.byteLength || v.getUint32(p, true) !== 0x02014b50) throw bad();
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), packed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nameLength = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true), raw = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength));
    const path = raw.replace(/\\/g, '/').split('/').filter(s => s && s !== '.' && s !== '..').join('/');
    p += 46 + nameLength + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (/[\\/]$/.test(raw) || !path || path.startsWith('__MACOSX/')) continue;
    items.push({ path, size, read: async () => {
      if (flags & 1) throw new Error('the file is password protected');
      const s = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), data = bytes.subarray(s, s + packed);
      if (method === 0) return data;
      if (method !== 8) throw new Error('unsupported compression');
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts: BlobPart[] = [];
      let n = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > MAX_BYTES * 2) { void reader.cancel(); throw new Error('it unpacks to more than its stated size'); }
        parts.push(value as BlobPart);
      }
      return new Blob(parts).arrayBuffer();
    } });
  }
  return collect(items, file.name.replace(/\.zip$/i, ''), onProgress);
}
