import { useCallback, useEffect, useMemo, useState } from 'react';
import { base, type Fn } from '../engine/analyzer.js';
import { fnName, jobOf, levelOf, many, num } from '../engine/insights';
import { byFlow } from '../engine/layout';
import { Flow, type Box, type Wire } from '../components/Flow';
import { Empty, HowTo } from '../components/ui';
import { useWork } from '../lib/workspace';

const MAX = 25;
export function Calls() {
  const { p, fnById, callsTarget, showCalls, pick } = useWork(), [q, setQ] = useState(''), [steps, setSteps] = useState(1);
  const ranked = useMemo(() => [...p.functions].sort((a, b) => b.callers.size + b.callees.size - a.callers.size - a.callees.size), [p]);
  const id = callsTarget && fnById.has(callsTarget) ? callsTarget : ranked[0]?.id;
  useEffect(() => { if (!callsTarget && id) showCalls(id); }, [callsTarget, id, showCalls]);
  const graph = useMemo(() => {
    const centre = id && fnById.get(id);
    if (!centre) return null;
    const seen = new Map<string, Fn>([[id, centre]]), wires = new Map<string, Wire>();
    let cut = false;
    for (const way of ['callers', 'callees'] as const) {
      let ring = [centre];
      const visited = new Set([id]);
      for (let d = 0; d < steps; d++) {
        const next: Fn[] = [];
        for (const f of ring) for (const e of f[way].values()) {
          if (!seen.has(e.fn.id)) { if (seen.size >= MAX) { cut = true; continue; } seen.set(e.fn.id, e.fn); }
          const [from, to] = way === 'callers' ? [e.fn.id, f.id] : [f.id, e.fn.id];
          if (from !== to) wires.set(from + '\n' + to, { from, to, soft: e.guess, loop: false, title: `${fnName(from === f.id ? f : e.fn)} calls ${fnName(to === f.id ? f : e.fn)}`, width: 2.5 });
          if (!visited.has(e.fn.id)) { visited.add(e.fn.id); next.push(e.fn); }
        }
        ring = next;
      }
    }
    const boxes = [...seen.values()].map((f): Box => ({ id: f.id, label: f.kind === 'module' ? base(f.file) : fnName(f), title: `${fnName(f)} in ${f.file}`, sub: f.kind === 'module' ? 'when the file starts' : base(f.file), job: jobOf(p.byPath.get(f.file)!).id, level: levelOf(f.cx) })), list = [...wires.values()];
    return { boxes, wires: list, placed: byFlow(boxes, list, 76), cut };
  }, [id, steps, fnById, p]);
  const select = useCallback((x: string | null) => { if (!x) return; const f = fnById.get(x)!; if (f.kind === 'module') pick({ kind: 'file', path: f.file }); else showCalls(x); }, [fnById, pick, showCalls]);
  const t = q.trim().toLowerCase(), hits = ranked.filter(f => !t || (fnName(f) + ' ' + f.file).toLowerCase().includes(t));
  if (!graph || !id) return <Empty title="No functions found">This project has no functions to follow.</Empty>;
  return <div className="callsplit">
    <div className="fnlist"><input type="search" id="fnfind" placeholder="Find a function" aria-label="Find a function" value={q} onChange={e => setQ(e.target.value)} /><ul>{hits.slice(0, 200).map(f => <li key={f.id}><button type="button" aria-current={f.id === id ? 'true' : undefined} onClick={() => showCalls(f.id)}><i className={'dot j-' + jobOf(p.byPath.get(f.file)!).id} /><span>{fnName(f)}<small>{f.file}</small></span></button></li>)}</ul>{hits.length > 200 && <p className="dim">{num(hits.length - 200)} more. Type to narrow the list.</p>}{!hits.length && <p className="dim">Nothing matches.</p>}</div>
    <div className="stackview"><div className="tools"><div className="seg" role="group" aria-label="Distance">{[1, 2, 3].map(n => <button type="button" key={n} aria-pressed={steps === n} onClick={() => setSteps(n)}>{many(n, 'step')} away</button>)}</div>{graph.cut && <span className="dim">Showing {MAX}. The full lists are in the details.</span>}</div>
      <HowTo id="functions"><p>The highlighted box is the function you picked. <b>Boxes on its left use it. Boxes on its right are used by it.</b> Select any box to move there. A dashed line is a likely link, matched by name only.</p></HowTo>
      <div className="canvas"><Flow label="Which function calls which" boxes={graph.boxes} wires={graph.wires} placed={graph.placed} selected={id} onSelect={select} /></div></div>
  </div>;
}
