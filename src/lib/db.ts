/* Remembers recent projects on this computer (IndexedDB), so a refresh does not lose your place. */
import type { InputFile } from '../engine/analyzer.js';

export interface Recent { id: string; name: string; opened: number; files: number }
export interface Saved extends Recent { input: InputFile[]; skipped: Record<string, number> }
const KEEP = 4, MAX_CHARS = 60_000_000;

const connect = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('code-atlas', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('list', { keyPath: 'id' }); r.result.createObjectStore('files', { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('Storage is busy'));
});
async function run<T>(mode: IDBTransactionMode, work: (list: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await connect();
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction(['list', 'files'], mode), r = work(t.objectStore('list'), t.objectStore('files'));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
}
export const recents = async (): Promise<Recent[]> => { try { return (await run<Recent[]>('readonly', l => l.getAll())).sort((a, b) => b.opened - a.opened); } catch { return []; } };
export const forget = (id: string) => run('readwrite', (l, f) => { f.delete(id); return l.delete(id); });
export async function load(id: string): Promise<Saved | null> {
  try { return (await run<Saved | undefined>('readonly', (_, f) => f.get(id))) ?? null; } catch { return null; }
}
/* Returns false when the project could not be kept. The app still works, but a refresh will need the folder again. */
export async function save(p: Saved): Promise<boolean> {
  if (p.input.reduce((s, f) => s + (f.text?.length ?? 0), 0) > MAX_CHARS) return false;
  try {
    const { input: _i, skipped: _s, ...row } = p;
    await run('readwrite', (l, f) => { f.put(p); return l.put(row); });
    for (const old of (await recents()).slice(KEEP)) await forget(old.id);
    return true;
  } catch { return false; }
}
