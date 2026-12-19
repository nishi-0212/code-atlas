import { base, type Cycle } from '../engine/analyzer.js';
import { jobOf, many, shortName } from '../engine/insights';
import { FileLink } from '../components/Details';
import { Empty, HowTo, Term, ViewHead } from '../components/ui';
import { useWork } from '../lib/workspace';

function Ring({ loop, soft }: { loop: string[]; soft: boolean }) {
  const { p } = useWork(), n = loop.length, c = 170, R = 100, gap = Math.min(0.3, 1.3 / n);
  const pt = (i: number, r = R): [number, number] => { const a = -Math.PI / 2 + (i / n) * 2 * Math.PI; return [c + r * Math.cos(a), c + r * Math.sin(a)]; }, at = (v: [number, number]) => v.map(x => x.toFixed(1)).join(' '), g = (gap / (2 * Math.PI)) * n;
  return <svg className={'ring' + (soft ? ' soft' : '')} viewBox="-50 20 440 310" role="img" aria-label={`Circle of ${many(n, 'file')}: ${loop.map(base).join(', then ')}`}>
    <defs><marker id="ringarrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="3.6" markerHeight="3.6" orient="auto"><path d="M0 0L8 4L0 8z" fill="context-stroke" /></marker></defs>
    {loop.map((_, i) => <path key={i} d={`M${at(pt(i + g))}A${R} ${R} 0 0 1 ${at(pt(i + 1 - g))}`} markerEnd="url(#ringarrow)" />)}
    {loop.map((f, i) => { const [x, y] = pt(i), [lx, ly] = pt(i, R + 26), mid = Math.abs(x - c) < 30, name = shortName(p, f), t = name.length > 18 ? name.slice(0, 16) + '…' : name; return <g key={f}><circle cx={x} cy={y} r="15" className={'j-' + jobOf(p.byPath.get(f)!).id} />{n <= 10 && <text x={lx} y={ly + (mid ? (y < c ? 0 : 12) : 5)} textAnchor={mid ? 'middle' : x > c ? 'start' : 'end'}>{t}</text>}</g>; })}
  </svg>;
}
function Steps({ c, loop }: { c: Cycle; loop: string[] }) {
  const { p, source } = useWork();
  return <ol>{loop.map((f, i) => { const to = loop[(i + 1) % loop.length]!, e = c.edges.find(x => x.from === f && x.to === to)!; return <li key={f}><FileLink path={f} /> needs <b>{shortName(p, to)}</b> <button type="button" className="link" onClick={() => source(f, e.lines[0])}>line {e.lines[0]}</button></li>; })}</ol>;
}
export function Loops() {
  const { p, source } = useWork();
  return <div className="page"><ViewHead title="Loops">A <Term k="loop">loop</Term> is a circle of files that all need each other, so none of them can be changed or tested alone.</ViewHead>
    <HowTo id="loops"><p>Follow the arrows: each file needs the next one, until you are back where you started. <b>Breaking one link breaks the circle.</b> The suggestion under each loop shows which link a developer could remove.</p></HowTo>
    {!p.cycles.length && <Empty title="No loops found">Every link between files leads one way, which keeps the project easier to change.</Empty>}
    {p.cycles.map((c, k) => <section key={k} className="loopcase"><Ring loop={c.loops[0]!} soft={!c.runtime} /><div>
      <h2>{c.files.length} files need each other</h2>
      <p>{c.runtime ? 'These links are used as the program starts, so one file can see another before it is ready.' : 'Low risk: this circle only closes through links that are not used as the program starts.'}</p>
      <Steps c={c} loop={c.loops[0]!} />
      {c.loops.length > 1 && <details><summary>{many(c.loops.length - 1, 'more circle')} in this group</summary>{c.loops.slice(1).map((l, i) => <Steps key={i} c={c} loop={l} />)}</details>}
      {c.files.length > c.loops[0]!.length && <details><summary>All {c.files.length} files in this group</summary><ul className="rows">{c.files.slice(0, 200).map(f => <li key={f}><FileLink path={f} full /></li>)}</ul></details>}
      {c.cuts.length > 0 && <div className="fix"><h3>One way to break it</h3><p>Remove {c.cuts.length === 1 ? 'this link' : `these ${c.cuts.length} links`}, for example by moving what the files share into a new file.</p><ul>{c.cuts.map(x => <li key={x.from + x.to}><b>{shortName(p, x.from)}</b> needing <b>{shortName(p, x.to)}</b> <button type="button" className="link" onClick={() => source(x.from, x.lines[0])}>line {x.lines[0]}</button></li>)}</ul>{c.cuts[c.cuts.length - 1]!.remaining > 0 && <p>{many(c.cuts[c.cuts.length - 1]!.remaining, 'file')} would still be in a loop.</p>}</div>}
    </div></section>)}
  </div>;
}
