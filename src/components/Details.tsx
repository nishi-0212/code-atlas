import { useState, type ReactNode } from 'react';
import { Code, Map as MapIcon, X } from 'lucide-react';
import { base, dir, type Fn } from '../engine/analyzer.js';
import { aboutFile, fnName, grouped, jobOf, levelName, levelOf, many, num, reach, shortName } from '../engine/insights';
import { useWork } from '../lib/workspace';
import { JobIcon, JobTag, Term } from './ui';

export function FileLink({ path, full }: { path: string; full?: boolean }) {
  const { p, pick } = useWork(), f = p.byPath.get(path);
  return <button type="button" className="filelink" title={path} onClick={() => pick({ kind: 'file', path })}>{f && <i className={'dot j-' + jobOf(f).id} />}<span>{full ? path : shortName(p, path)}</span></button>;
}
export function FnLink({ f }: { f: Fn }) {
  const { pick, showCalls } = useWork();
  return f.kind === 'module' ? <button type="button" className="link" onClick={() => pick({ kind: 'file', path: f.file })}>{base(f.file)}, when it starts</button> : <button type="button" className="link" onClick={() => showCalls(f.id)}>{fnName(f)}</button>;
}
export const Level = ({ cx }: { cx: number }) => <span className={'level h' + levelOf(cx)}>{levelName(cx)}</span>;

function Part({ title, items, max = 8 }: { title: ReactNode; items: ReactNode[]; max?: number }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items.slice(0, 500) : items.slice(0, max);
  return <section><h3>{title} <span>{num(items.length)}</span></h3><ul>{shown.map((x, i) => <li key={i}>{x}</li>)}</ul>{items.length > shown.length && !all && <button type="button" className="link" onClick={() => setAll(true)}>Show all {num(items.length)}</button>}{all && items.length > 500 && <p className="dim">Showing the first 500.</p>}</section>;
}

function FileDetails({ path }: { path: string }) {
  const { p, source, showOnMap, go } = useWork(), f = p.byPath.get(path);
  if (!f) return null;
  const job = jobOf(f), hit = [...reach(p, path)].sort(), direct = hit.filter(x => f.usedBy.has(x)), later = hit.filter(x => !f.usedBy.has(x)), problem = p.problems.find(x => x.path === path);
  const missing = p.unresolved.filter(u => u.file === path);
  return <>
    <div className={`plate j-${job.id}`}><JobIcon id={job.id} size={26} /><div><h2>{base(path)}</h2><p>{job.name}{f.entry ? ', starting point' : ''}</p></div></div>
    <p className="about">{aboutFile(p, f)}</p>
    <div className="acts"><button type="button" className="btn small" onClick={() => showOnMap(path)}><MapIcon size={17} aria-hidden />Show on map</button><button type="button" className="btn small" data-act="source" onClick={() => source(path)}><Code size={17} aria-hidden />Read the code</button></div>
    {f.cyclic && <p className="warn">This file is part of a loop. <button type="button" className="link" onClick={() => go('loops')}>See the loop</button></p>}
    {missing.length > 0 && <p className="warn">It asks for {missing.length === 1 ? 'a file that is' : 'files that are'} not here: {missing.map(m => m.spec).join(', ')}</p>}
    {problem && <p className="warn">{problem.reason}</p>}
    <Part title="Directly affected by a change" items={direct.map(x => <FileLink path={x} />)} />
    <Part title="Affected further away" items={later.map(x => <FileLink path={x} />)} max={5} />
    <Part title="Needs these files" items={[...f.deps].map(x => <FileLink path={x} />)} />
    <Part title={<>Outside <Term k="package">packages</Term></>} items={[...f.externals]} />
    <Part title={<Term k="function">Functions</Term>} items={[...f.functions].sort((a, b) => b.cx - a.cx).map(x => <><FnLink f={x} /><Level cx={x.cx} /></>)} />
    <dl><dt>Folder</dt><dd>{dir(path) || 'Top of the project'}</dd><dt>Language</dt><dd>{f.lang}</dd><dt>Length</dt><dd>{many(f.lines, 'line')}</dd></dl>
  </>;
}
function FolderDetails({ id, opened }: { id: string; opened: Set<string> }) {
  const { p, requestOpen, pick } = useWork(), { groups, links } = grouped(p, opened), g = groups.find(x => x.id === id);
  if (!g) return null;
  const byId = new Map(groups.map(x => [x.id, x])), other = (k: string, n: number) => { const o = byId.get(k)!; return <><button type="button" className="filelink" onClick={() => pick(o.folder ? { kind: 'folder', id: k, opened } : { kind: 'file', path: k })}><i className={'dot j-' + o.job.id} /><span>{o.label}</span></button><em>{many(n, 'link')}</em></>; };
  const list = (way: 'from' | 'to') => links.filter(l => l[way] === id).sort((a, b) => b.count - a.count).map(l => other(way === 'from' ? l.to : l.from, l.count));
  return <>
    <div className={`plate j-${g.job.id}`}><JobIcon id={g.job.id} size={26} /><div><h2>{g.label}</h2><p>Folder with {many(g.files.length, 'file')}</p></div></div>
    <p className="about">{g.mix.length === 1 ? `Everything in here has the same job: ${g.job.name.toLowerCase()}.` : `Mostly ${g.job.name.toLowerCase()}, mixed with ${g.mix.length - 1 === 1 ? 'one other job' : g.mix.length - 1 + ' other jobs'}.`}</p>
    <div className="mix" role="img" aria-label={g.mix.map(([j, n]) => `${j.name} ${n}`).join(', ')}>{g.mix.map(([j, n]) => <i key={j.id} className={'j-' + j.id} style={{ flexGrow: n }} />)}</div>
    <ul className="mixkey">{g.mix.map(([j, n]) => <li key={j.id}><JobTag job={j} /><em>{many(n, 'file')}</em></li>)}</ul>
    <div className="acts"><button type="button" className="btn small main" onClick={() => requestOpen(id)}>Open this folder</button></div>
    <Part title="Used by" items={list('to')} /><Part title="Needs" items={list('from')} />
    <Part title="Files inside" items={[...g.files].sort((a, b) => b.lines - a.lines).map(f => <><FileLink path={f.path} /><em>{many(f.lines, 'line')}</em></>)} />
  </>;
}
function FnDetails({ id }: { id: string }) {
  const { p, fnById, source } = useWork(), f = fnById.get(id);
  if (!f) return null;
  const job = jobOf(p.byPath.get(f.file)!), row = (e: { fn: Fn; guess: boolean }) => <><FnLink f={e.fn} />{e.guess && <em>likely</em>}</>;
  return <>
    <div className={`plate j-${job.id}`}><JobIcon id={job.id} size={26} /><div><h2>{fnName(f)}</h2><p><Term k="function">Function</Term> in {base(f.file)}</p></div></div>
    <p className="about">{f.callers.size ? `${many(f.callers.size, 'place')} in the code ${f.callers.size === 1 ? 'uses' : 'use'} it. ` : 'No use of it was found. It may be started by a tool, or in a way that cannot be traced. '}It makes {f.cx === 1 ? 'no decisions' : many(f.cx - 1, 'decision')}, which counts as {levelName(f.cx).toLowerCase()}.</p>
    <div className="acts"><button type="button" className="btn small" data-act="source" onClick={() => source(f.file, f.line, f.end)}><Code size={17} aria-hidden />Read the code</button></div>
    <Part title="Used by" items={[...f.callers.values()].map(row)} /><Part title="Calls" items={[...f.callees.values()].map(row)} />
    <dl><dt>File</dt><dd><FileLink path={f.file} full /></dd><dt>Lines</dt><dd>{f.line} to {f.end}</dd><dt><Term k="complexity">Score</Term></dt><dd>{f.cx} <Level cx={f.cx} /></dd><dt>Inputs</dt><dd>{f.params}</dd><dt>Deepest nesting</dt><dd>{f.depth}</dd></dl>
  </>;
}
export function Details() {
  const { picked, pick } = useWork();
  if (!picked) return null;
  return <aside className="details" aria-label="Details"><button type="button" className="iconbtn close" aria-label="Close details" onClick={() => pick(null)}><X size={20} aria-hidden /></button>
    {picked.kind === 'file' ? <FileDetails path={picked.path} /> : picked.kind === 'folder' ? <FolderDetails id={picked.id} opened={picked.opened} /> : <FnDetails id={picked.id} />}</aside>;
}
