import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Gauge, House, LayoutGrid, Map as MapIcon, Network, RefreshCcwDot, Search, Workflow, type LucideIcon } from 'lucide-react';
import { base, type Project } from '../engine/analyzer.js';
import { fnName, jobOf, many } from '../engine/insights';
import { WorkContext, type Picked, type Work } from '../lib/workspace';
import { Details } from './Details';
import { Dialog, Logo, ThemeButton } from './ui';
import { Overview } from '../views/Overview';
import { MapView } from '../views/MapView';
import { FilesView } from '../views/FilesView';
import { Connections } from '../views/Connections';
import { Loops } from '../views/Loops';
import { Difficulty } from '../views/Difficulty';
import { Calls } from '../views/Calls';
import { Guide } from '../views/Guide';

const VIEWS: { id: string; name: string; icon: LucideIcon; hint: string; view: () => React.ReactNode }[] = [
  { id: 'overview', name: 'Summary', icon: House, hint: 'The project in plain words', view: () => <Overview /> },
  { id: 'map', name: 'Map', icon: MapIcon, hint: 'What depends on what', view: () => <MapView /> },
  { id: 'files', name: 'Files', icon: LayoutGrid, hint: 'What is big and where it lives', view: () => <FilesView /> },
  { id: 'connections', name: 'Connections', icon: Network, hint: 'Most used, missing and unused', view: () => <Connections /> },
  { id: 'loops', name: 'Loops', icon: RefreshCcwDot, hint: 'Files stuck in a circle', view: () => <Loops /> },
  { id: 'difficulty', name: 'Difficulty', icon: Gauge, hint: 'What is hard to change', view: () => <Difficulty /> },
  { id: 'functions', name: 'Functions', icon: Workflow, hint: 'Which step calls which', view: () => <Calls /> },
  { id: 'guide', name: 'Written guide', icon: FileText, hint: 'Download the documentation', view: () => <Guide /> },
];

function SearchBox({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), w = useWorkValue(), list = useRef<HTMLUListElement>(null);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase(), rank = (name: string) => (name.toLowerCase() === t ? 0 : name.toLowerCase().startsWith(t) ? 1 : 2);
    const views = VIEWS.filter(v => !t || (v.name + ' ' + v.hint).toLowerCase().includes(t)).map(v => ({ key: 'v' + v.id, name: v.name, sub: v.hint, job: '', run: () => w.go(v.id) }));
    if (!t) return views;
    const files = w.p.files.filter(f => f.path.toLowerCase().includes(t)).sort((a, b) => rank(base(a.path)) - rank(base(b.path))).slice(0, 30).map(f => ({ key: f.path, name: base(f.path), sub: f.path, job: jobOf(f).id, run: () => w.showOnMap(f.path) }));
    const fns = w.p.functions.filter(f => fnName(f).toLowerCase().includes(t)).sort((a, b) => rank(a.name) - rank(b.name)).slice(0, 30).map(f => ({ key: f.id, name: fnName(f) + '()', sub: f.file, job: '', run: () => w.showCalls(f.id) }));
    return [...files, ...fns, ...views];
  }, [q, w]);
  const run = (i: number) => { const h = hits[i]; if (h) { onClose(); h.run(); } };
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  return <Dialog label="Search" className="search" onClose={onClose}>
    <div className="searchfield"><Search size={20} aria-hidden /><input id="search-input" autoFocus type="text" role="combobox" aria-expanded aria-controls="hits" aria-activedescendant={hits[at] ? 'hit-' + at : undefined} placeholder="Find a file, function or page" aria-label="Find a file, function or page" value={q} onChange={e => { setQ(e.target.value); setAt(0); }}
      onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(hits.length - 1, i + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)); } else if (e.key === 'Enter') run(at); }} /></div>
    <ul id="hits" role="listbox" ref={list}>{hits.map((h, i) => <li key={h.key} id={'hit-' + i} role="option" aria-selected={i === at} onClick={() => run(i)} onMouseMove={() => setAt(i)}>{h.job ? <i className={'dot j-' + h.job} /> : <i className="dot none" />}<b>{h.name}</b><span>{h.sub}</span></li>)}</ul>
    {!hits.length && <p className="dim nothing">Nothing matches that.</p>}
  </Dialog>;
}
let current: Work; // the search box lives beside the provider, so it reads the same value directly
const useWorkValue = () => current;

function SourceView({ path, line, end, onClose, p }: { path: string; line: number; end: number; onClose: () => void; p: Project }) {
  const text = p.byPath.get(path)!.text, lines = useMemo(() => text.split('\n').length, [text]), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (line) box.current!.scrollTop = (line - 1) * 21 - 120; }, [line]);
  return <Dialog label={path} className="source" onClose={onClose}>
    <header><h2>{path}</h2><button type="button" className="btn small" onClick={onClose}>Close</button></header>
    <div className="code" tabIndex={0} ref={box}>{line > 0 && <div className="mark" style={{ top: 10 + (line - 1) * 21, height: (end - line + 1) * 21 }} />}<pre className="gutter" aria-hidden>{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre><pre>{text}</pre></div>
  </Dialog>;
}

export default function Workspace({ id, project: p, kept, view }: { id: string; project: Project; kept: boolean; view: string }) {
  const [picked, pick] = useState<Picked>(null), [search, setSearch] = useState(false), [src, setSrc] = useState<{ path: string; line: number; end: number } | null>(null), [toast, setToast] = useState(kept ? '' : 'This project is too large to remember, so refreshing the page will close it.');
  const [mapTarget, setMapTarget] = useState<Work['mapTarget']>(null), [callsTarget, setCalls] = useState<string | null>(null), [openFolder, setOpenFolder] = useState<Work['openFolder']>(null);
  const fnById = useMemo(() => new Map(p.files.flatMap(f => [...f.functions, f.moduleFn]).map(f => [f.id, f])), [p]);
  const active = VIEWS.find(v => v.id === view) ?? VIEWS[0]!, n = useRef(0), main = useRef<HTMLElement>(null), nav = useRef<HTMLElement>(null);
  const go = useCallback((v: string) => { location.hash = `#/p/${id}/${v}`; }, [id]);
  const work = useMemo<Work>(() => ({
    p, fnById, picked, pick, go, mapTarget, callsTarget, openFolder,
    showOnMap: path => { setMapTarget({ path, n: ++n.current }); pick({ kind: 'file', path }); go('map'); },
    showCalls: f => { setCalls(f); pick({ kind: 'fn', id: f }); go('functions'); },
    source: (path, line = 0, end = line) => setSrc({ path, line, end }), say: setToast, requestOpen: f => setOpenFolder({ id: f, n: ++n.current }),
  }), [p, fnById, picked, go, mapTarget, callsTarget, openFolder]);
  current = work;

  const last = useRef(active.id);
  useEffect(() => {
    main.current?.scrollTo(0, 0); nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (last.current !== active.id) { last.current = active.id; pick(s => (active.id === 'map' && s?.kind === 'file') || (active.id === 'functions' && s?.kind === 'fn') ? s : null); }
  }, [active.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).matches?.('input,select,textarea');
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setSearch(true); }
      else if (e.key === 'Escape' && !document.querySelector('dialog[open]')) pick(null);
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t); }, [toast]);

  return <WorkContext value={work}>
    <div className="workspace">
      <header className="signbar">
        <a className="brand" href="#/" aria-label="Code Atlas, back to the start"><Logo /></a><span className="project" title={p.name}><b>{p.name}</b><small>{many(p.totals.files, 'file')}</small></span>
        <button type="button" className="finder" onClick={() => setSearch(true)}><Search size={18} aria-hidden /><span>Find a file or function</span><kbd>Ctrl K</kbd></button>
        <ThemeButton /><a className="barbtn" href="#/"><span className="wide">Open another</span><span className="narrow">Close</span></a>
      </header>
      <nav className="side" aria-label="Views" ref={nav}>{VIEWS.map(v => <a key={v.id} href={`#/p/${id}/${v.id}`} data-tab={v.id} aria-current={v === active ? 'page' : undefined}><v.icon size={21} aria-hidden /><span>{v.name}<small>{v.hint}</small></span></a>)}</nav>
      <main className="view" ref={main} key={active.id}>{active.view()}</main>
      {picked && <Details key={JSON.stringify([picked.kind, picked.kind === 'file' ? picked.path : picked.id])} />}
    </div>
    {search && <SearchBox onClose={() => setSearch(false)} />}
    {src && <SourceView {...src} p={p} onClose={() => setSrc(null)} />}
    {toast && <div className="toast" role="status">{toast}</div>}
  </WorkContext>;
}
