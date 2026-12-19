import { useMemo, useState } from 'react';
import { ArrowRight, Check, Eye, TriangleAlert } from 'lucide-react';
import { describe, findings, JOBS, jobOf, many, num, reach, type JobId } from '../engine/insights';
import { FileLink } from '../components/Details';
import { JobIcon } from '../components/ui';
import { useWork } from '../lib/workspace';

const TONE = { bad: TriangleAlert, check: Eye, good: Check };

export function Overview() {
  const { p, go } = useWork(), [on, setOn] = useState<JobId | null>(null);
  const { lanes, uses } = useMemo(() => {
    const uses = new Map<JobId, Map<JobId, number>>();
    for (const e of p.edges) { const a = jobOf(p.byPath.get(e.from)!).id, b = jobOf(p.byPath.get(e.to)!).id; if (a === b) continue; const m = uses.get(a) ?? new Map<JobId, number>(); m.set(b, (m.get(b) ?? 0) + 1); uses.set(a, m); }
    return { uses, lanes: JOBS.map(job => ({ job, files: p.files.filter(f => jobOf(f) === job).sort((a, b) => b.usedBy.size - a.usedBy.size || b.lines - a.lines) })).filter(l => l.files.length) };
  }, [p]);
  const key = useMemo(() => p.files.filter(f => f.usedBy.size).map(f => ({ f, n: p.files.length > 4000 ? f.usedBy.size : reach(p, f.path).size })).sort((a, b) => b.n - a.n || b.f.usedBy.size - a.f.usedBy.size).slice(0, 6), [p]);
  const langs = useMemo(() => { const m = new Map<string, number>(); for (const f of p.files) m.set(f.lang, (m.get(f.lang) ?? 0) + f.lines); return [...m].sort((a, b) => b[1] - a[1]); }, [p]);
  const name = (id: JobId) => JOBS.find(j => j.id === id)!.name, related = (id: JobId) => !on || on === id || uses.get(on)?.has(id);
  return <div className="page overview">
    <header className="lead"><h1>{describe(p)}</h1><dl>{([['source file', p.totals.files], ['line of code', p.totals.lines], ['function', p.totals.functions]] as const).map(([n, v]) => <div key={n}><dd>{num(v)}</dd><dt>{v === 1 ? n : n === 'line of code' ? 'lines of code' : n + 's'}</dt></div>)}</dl></header>

    <section><h2>What to know first</h2>
      <div className="findings">{findings(p).map(f => { const I = TONE[f.tone]; return <button type="button" key={f.id} className={'finding t-' + f.tone} onClick={() => go(f.tab)}><I size={26} aria-hidden /><h3>{f.title}</h3><p>{f.why}</p><span>{f.action}<ArrowRight size={17} aria-hidden /></span></button>; })}</div></section>

    <section><h2>How it is built</h2><p className="intro">Each band is one kind of job. Point at a band to see which others it relies on.</p>
      <div className="bands" onPointerLeave={() => setOn(null)}>{lanes.map(({ job, files }) => <div key={job.id} className={`band j-${job.id}${related(job.id) ? '' : ' off'}`} onPointerEnter={e => e.pointerType === 'mouse' && setOn(job.id)}>
        <div className="bandname"><JobIcon id={job.id} size={30} /><div><h3>{job.name}</h3><p>{job.plain}</p></div></div>
        <div className="bandfiles">{files.slice(0, 6).map(f => <FileLink key={f.path} path={f.path} />)}{files.length > 6 && <button type="button" className="link" onClick={() => go('map')}>and {num(files.length - 6)} more</button>}</div>
        <div className="banduses"><b>{many(files.length, 'file')}</b>{uses.has(job.id) ? <><span>Relies on</span>{[...uses.get(job.id)!].sort((a, b) => b[1] - a[1]).map(([id]) => <span key={id} className="jobtag"><i className={'dot j-' + id} />{name(id)}</span>)}</> : <span>Relies on nothing else</span>}</div></div>)}</div></section>

    <div className="two">
      {key.length > 0 && <section><h2>Handle with care</h2><p className="intro">Changing one of these could affect the most other files.</p><ul className="care">{key.map(({ f, n }) => <li key={f.path}><FileLink path={f.path} /><b>{num(n)}</b><span>{n === 1 ? 'file' : 'files'}</span></li>)}</ul></section>}
      <section><h2>Languages</h2><p className="intro">Share of all lines.</p><ul className="langs">{langs.slice(0, 6).map(([l, n]) => <li key={l}><span>{l}</span><div><i style={{ width: (n / p.totals.lines) * 100 + '%' }} /></div><b>{n / p.totals.lines < 0.01 ? 'under 1' : Math.round((n / p.totals.lines) * 100)}%</b></li>)}</ul></section>
    </div>
  </div>;
}
