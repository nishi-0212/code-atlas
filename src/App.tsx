import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from './engine/analyzer.js';
import { fromDrop, fromHandle, fromInput, fromZip, type Loaded, type Progress } from './engine/loader';
import { SAMPLE } from './engine/sample';
import { restore, type Wire } from './engine/wire';
import { Landing, type OpenActions } from './components/Landing';
import { forget, load, recents, save, type Recent } from './lib/db';
import { useHash } from './lib/hooks';

const Workspace = lazy(() => import('./components/Workspace'));
interface Open { id: string; project: Project; kept: boolean }
interface Busy { text: string; done: number; total: number; file: string }
type Message = { type: 'progress'; done: number; total: number; file: string } | { type: 'done'; wire: Wire } | { type: 'error'; message: string };
const FIRST: Busy = { text: 'Reading files', done: 0, total: 0, file: '' };

const sampleFiles = (): Loaded => ({ name: 'Sample shop', skipped: {}, files: Object.entries(SAMPLE).map(([path, text]) => ({ path, text, size: text.length })) });

/* Address: #/ is the start page, #/p/<project>/<view> is an open project. */
export function App() {
  const [route, id, view] = useHash().split('/');
  const [open, setOpen] = useState<Open | null>(null), [busy, setBusy] = useState<Busy | null>(null), [error, setError] = useState(''), [recent, setRecent] = useState<Recent[]>([]), [over, setOver] = useState(false);
  const worker = useRef<Worker | null>(null), job = useRef(0);
  const refresh = useCallback(() => { void recents().then(setRecent); }, []);
  useEffect(refresh, [refresh]);

  const stop = useCallback(() => { job.current++; worker.current?.terminate(); worker.current = null; setBusy(null); }, []);
  const cancel = () => { stop(); location.hash = '#/'; };
  const start = useCallback(async (read: (p: Progress) => Promise<Loaded>, keepId?: string) => {
    stop();
    const mine = job.current, alive = () => job.current === mine;
    setError(''); setBusy(FIRST);
    try {
      const src = await read((text, done, total, file = '') => { if (alive()) setBusy({ text, done, total, file }); });
      if (!alive()) return;
      const project = await new Promise<Project>((ok, no) => {
        const w = (worker.current = new Worker(new URL('./engine/worker.ts', import.meta.url), { type: 'module' }));
        w.onerror = e => { e.preventDefault(); no(new Error('The analysis stopped unexpectedly. The project may be too large for this browser.')); };
        w.onmessage = (e: MessageEvent<Message>) => {
          const m = e.data;
          if (m.type === 'progress') setBusy({ text: m.done < m.total ? 'Working out how it fits together' : 'Drawing the connections', done: m.done, total: m.total, file: m.file });
          else if (m.type === 'done') ok(restore(m.wire)); else no(new Error(m.message));
        };
        w.postMessage({ files: src.files, name: src.name, skipped: src.skipped });
      });
      if (!alive()) return;
      worker.current?.terminate(); worker.current = null;
      if (!project.files.length) throw new Error(src.files.length ? 'No source code in a supported language was found there.' : 'That folder is empty, or contains only folders this app leaves out.');
      const newId = keepId ?? (src.name === 'Sample shop' && src.files.length === Object.keys(SAMPLE).length ? 'sample' : crypto.randomUUID().slice(0, 8));
      const kept = newId === 'sample' || (await save({ id: newId, name: project.name, opened: Date.now(), files: project.totals.files, input: src.files, skipped: src.skipped }));
      if (!alive()) return;
      setOpen({ id: newId, project, kept }); setBusy(null); refresh();
      if (!location.hash.startsWith(`#/p/${newId}`)) location.hash = `#/p/${newId}/overview`;
    } catch (e) {
      if (!alive()) return;
      console.error(e); stop(); setError((e as Error).message); location.hash = '#/';
    }
  }, [refresh, stop]);

  // After a refresh or a bookmark, bring the project back from this browser's own storage.
  useEffect(() => {
    if (route !== 'p' || !id || open?.id === id || busy) return;
    void start(async () => {
      if (id === 'sample') return sampleFiles();
      const s = await load(id);
      if (!s) throw new Error('That project is no longer saved in this browser. Open its folder again.');
      return { files: s.input, skipped: s.skipped, name: s.name };
    }, id);
  }, [route, id, open, busy, start]);

  useEffect(() => {
    const enter = (e: DragEvent) => { e.preventDefault(); if (e.dataTransfer?.types.includes('Files')) setOver(true); }, leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); const dt = e.dataTransfer; if (dt?.files.length) void start(p => fromDrop(dt, p)); };
    addEventListener('dragover', enter); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', enter); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, [start]);

  const actions: OpenActions = {
    folder: files => void start(p => fromInput(files, p)), handle: dir => void start(p => fromHandle(dir, p)), zip: file => void start(p => fromZip(file, p)), sample: () => { location.hash = '#/p/sample/overview'; },
    recent: r => { location.hash = `#/p/${r}/overview`; }, forget: r => { void forget(r).catch(console.error).then(refresh); if (open?.id === r) setOpen(null); },
  };
  const showProject = !busy && route === 'p' && open && open.id === id;
  useEffect(() => { document.title = showProject ? `${open.project.name} - Code Atlas` : 'Code Atlas'; }, [showProject, open]);
  const pct = busy?.total ? Math.round((busy.done / busy.total) * 100) : null;
  return <>
    {busy ? <main className="busy"><div className="busyline" aria-hidden><i style={pct === null ? undefined : { width: pct + '%' }} className={pct === null ? 'unknown' : ''} /></div><h1 role="status">{busy.text}</h1><p>{pct !== null ? `${pct}%` : busy.done ? `${busy.done.toLocaleString('en-US')} found` : ' '}</p><p className="dim file">{busy.file || ' '}</p><button type="button" className="btn" onClick={cancel}>Cancel</button></main>
      : showProject ? <Suspense fallback={<main className="busy"><h1>Opening</h1></main>}><Workspace key={open.id} id={open.id} project={open.project} kept={open.kept} view={view ?? 'overview'} /></Suspense>
      : route === 'p' ? null : <Landing actions={actions} error={error} recent={recent} />}
    {over && <div className="dropzone" aria-hidden><p>Drop it anywhere</p></div>}
  </>;
}
