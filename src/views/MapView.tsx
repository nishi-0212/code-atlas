import { useCallback, useEffect, useMemo, useState } from 'react';
import { autoOpen, grouped, groupOf, JOBS, jobOf, LEVELS, levelOf, many, openAll, openTo, reach, type JobId } from '../engine/insights';
import { byFlow, byJob } from '../engine/layout';
import { Flow, type Box, type Wire } from '../components/Flow';
import { HowTo } from '../components/ui';
import { useWork } from '../lib/workspace';

const ALL_LIMIT = 1500;
export function MapView() {
  const { p, picked, pick, mapTarget, openFolder, say } = useWork();
  const start = useMemo(() => autoOpen(p), [p]), [opened, setOpened] = useState(() => (mapTarget ? openTo(start, mapTarget.path) : start));
  const [arrange, setArrange] = useState<'job' | 'flow'>('job'), [byLevel, setByLevel] = useState(false), [only, setOnly] = useState<Set<JobId> | null>(null), [focus, setFocus] = useState<{ id: string; n: number } | null>(mapTarget ? { id: mapTarget.path, n: mapTarget.n } : null);

  const open = useCallback((id: string) => {
    setOpened(o => { // skip through folders that hold only one other folder
      const next = new Set(o).add(id === '/' ? '' : id.slice(0, -1));
      for (let cur = id; ;) { const kids = new Set(p.files.filter(f => id === '/' || f.path.startsWith(cur)).map(f => groupOf(f.path, next))), only = [...kids][0]; if (kids.size !== 1 || !only?.endsWith('/') || only === cur) break; next.add(only.slice(0, -1)); cur = only; }
      return next;
    });
    pick(null); setFocus(null);
  }, [p, pick]);
  useEffect(() => { if (mapTarget) { setOpened(o => openTo(o, mapTarget.path)); setOnly(null); setFocus({ id: mapTarget.path, n: mapTarget.n }); } }, [mapTarget]);
  useEffect(() => { if (openFolder) open(openFolder.id); }, [openFolder, open]);

  const { groups, links } = useMemo(() => grouped(p, opened), [p, opened]);
  const placed = useMemo(() => (arrange === 'job' ? byJob(groups, links) : byFlow(groups, links.map(l => ({ from: l.from, to: l.to, soft: !l.hard })))), [groups, links, arrange]);
  const boxes = useMemo(() => groups.map((g): Box => ({ id: g.id, label: g.label, title: g.id === '/' ? p.name : g.id, folder: g.folder, job: g.job.id, mix: g.mix, loop: g.loop, level: g.files.some(f => f.functions.length) ? levelOf(g.maxCx) : 0, sub: g.folder ? many(g.files.length, 'file') : many(g.lines, 'line') })), [groups, p]);
  const wires = useMemo(() => links.map((l): Wire => ({ from: l.from, to: l.to, soft: !l.hard, loop: l.loop, width: 1.6 + Math.log2(l.count) * 0.6, title: `${l.from} relies on ${l.to}` })), [links]);
  const selected = picked?.kind === 'file' ? picked.path : picked?.kind === 'folder' ? picked.id : null;
  const far = useMemo(() => (picked?.kind === 'file' ? new Set([...reach(p, picked.path)].map(f => groupOf(f, opened))) : undefined), [p, picked, opened]);
  const select = useCallback((id: string | null) => pick(!id ? null : id.endsWith('/') ? { kind: 'folder', id, opened } : { kind: 'file', path: id }), [pick, opened]);
  const present = JOBS.filter(j => p.files.some(f => jobOf(f) === j)), reset = (o: Set<string>) => { setOpened(o); setFocus(null); pick(null); };
  const toggle = (id: JobId) => setOnly(s => { const n = new Set(s ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n.size ? n : null; });

  return <div className="stackview">
    <div className="tools">
      <div className="seg" role="group" aria-label="Arrange by"><button type="button" aria-pressed={arrange === 'job'} onClick={() => setArrange('job')}>By job</button><button type="button" aria-pressed={arrange === 'flow'} onClick={() => setArrange('flow')}>By who uses whom</button></div>
      <div className="seg" role="group" aria-label="Colour by"><button type="button" aria-pressed={!byLevel} onClick={() => setByLevel(false)}>Colour: job</button><button type="button" aria-pressed={byLevel} onClick={() => setByLevel(true)}>Colour: difficulty</button></div>
      <div className="seg" role="group" aria-label="Detail"><button type="button" onClick={() => reset(new Set(['']))}>Folders</button><button type="button" onClick={() => reset(start)}>Balanced</button><button type="button" data-act="all" onClick={() => (p.files.length > ALL_LIMIT ? say('There are too many files to draw at once. Open folders one at a time instead.') : reset(openAll(p)))}>Every file</button></div>
    </div>
    <div className="legend">{byLevel ? <>{LEVELS.map(l => <span key={l.level}><i className={'sq h' + l.level} />{l.name}</span>)}<span><i className="sq h0" />No functions</span></> : present.map(j => <button type="button" key={j.id} aria-pressed={!!only?.has(j.id)} title={j.plain} onClick={() => toggle(j.id)}><i className={'dot j-' + j.id} />{j.name}</button>)}<span className="ends"><i className="ln loop" />Loop</span><span><i className="ln soft" />Light link</span></div>
    <HowTo id="map"><p>Each box is a folder or file, and its colour is its job. <b>An arrow points at what a box needs.</b> Select a box to see everything a change could affect, or a colour above to see only that job. Light links are only needed some of the time.</p></HowTo>
    <div className="canvas"><Flow label="Map of the project" boxes={boxes} wires={wires} placed={placed} selected={selected} onSelect={select} onOpen={open} far={far} only={only} byLevel={byLevel} focus={focus} /></div>
  </div>;
}
