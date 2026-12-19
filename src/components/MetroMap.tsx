/* The example project drawn as a transit map. Each coloured line is a kind of job, each stop is a file,
   and each thin line is a real import in the example. tests/insights.test.ts checks the numbers used here. */
import type { JobId } from '../engine/insights';
import { jobName } from './ui';

export type Stage = 'map' | 'jobs' | 'reach' | 'loops' | 'hard' | 'document';
const LINES: { id: JobId; d: string; tag: [number, number] }[] = [
  { id: 'screens', d: 'M40 90H560L650 180V222', tag: [40, 42] }, { id: 'requests', d: 'M40 235H520L570 285V312', tag: [40, 187] },
  { id: 'rules', d: 'M220 385H930', tag: [855, 470] }, { id: 'data', d: 'M250 525H470', tag: [250, 560] },
  { id: 'helpers', d: 'M420 655H930', tag: [308, 660] }, { id: 'setup', d: 'M70 430V655', tag: [40, 690] },
];
interface Stop { id: string; x: number; y: number; line: JobId; left?: boolean; below?: boolean }
const STOPS: Stop[] = [
  { id: 'App.tsx', x: 80, y: 90, line: 'screens' }, { id: 'ProductList.tsx', x: 250, y: 90, line: 'screens' }, { id: 'Cart.tsx', x: 450, y: 90, line: 'screens' }, { id: 'Price.tsx', x: 650, y: 205, line: 'screens' },
  { id: 'server.ts', x: 80, y: 235, line: 'requests' }, { id: 'products.ts', x: 270, y: 235, line: 'requests' }, { id: 'orders.ts ', x: 450, y: 235, line: 'requests' }, { id: 'auth.ts', x: 570, y: 300, line: 'requests' },
  { id: 'catalog.ts', x: 270, y: 385, line: 'rules' }, { id: 'orders.ts', x: 450, y: 385, line: 'rules' }, { id: 'notify.ts', x: 650, y: 385, line: 'rules' }, { id: 'pricing.ts', x: 840, y: 385, line: 'rules' },
  { id: 'db.ts', x: 360, y: 525, line: 'data' }, { id: 'types.ts', x: 450, y: 655, line: 'helpers', below: true }, { id: 'log.ts', x: 650, y: 655, line: 'helpers', below: true }, { id: 'money.ts', x: 840, y: 655, line: 'helpers', below: true },
  { id: 'report.py', x: 70, y: 470, line: 'setup' }, { id: 'sales.py', x: 70, y: 600, line: 'setup' },
];
const LINKS: [string, string, string][] = [
  ['products.ts', 'catalog.ts', 'M270 235V385'], ['orders.ts ', 'orders.ts', 'M450 235V385'], ['server.ts', 'db.ts', 'M80 235V325Q80 335 87 342L263 518Q270 525 280 525H360'],
  ['catalog.ts', 'db.ts', 'M270 385V425Q270 435 277 442L360 525'], ['orders.ts', 'db.ts', 'M450 385V425Q450 435 443 442L360 525'],
  ['orders.ts', 'types.ts', 'M450 385V655'], ['notify.ts', 'log.ts', 'M650 385V655'], ['db.ts', 'log.ts', 'M360 525H510Q520 525 527 532L650 655'],
  ['pricing.ts', 'money.ts', 'M840 385V655'], ['Price.tsx', 'money.ts', 'M650 205H930Q940 205 940 215V555Q940 560 935 565L840 655'],
];
const REACHED = new Set(['db.ts', 'catalog.ts', 'orders.ts', 'notify.ts', 'products.ts', 'orders.ts ', 'server.ts']), LOOPED = new Set(['catalog.ts', 'orders.ts', 'notify.ts']);
const KEEP: Partial<Record<Stage, Set<string>>> = { reach: REACHED, loops: LOOPED, hard: new Set(['pricing.ts']) };

export function MetroMap({ stage }: { stage: Stage }) {
  const keep = KEEP[stage];
  return <svg className={`metro s-${stage}`} viewBox="0 0 980 730" role="img" aria-label="The example project drawn as a colour-coded map of 18 files">
    {LINES.map(l => <path key={l.id} id={'line-' + l.id} className={`rail j-${l.id}`} d={l.d} />)}
    {LINKS.map(([a, b, d]) => <path key={a + b} className={`walk${keep && !(keep.has(a) && keep.has(b)) ? ' off' : ''}`} d={d} />)}
    <g className="loops"><path d="M450 385C420 318 300 318 270 385" /><path d="M270 385C300 452 420 452 450 385" /><path d="M450 385C480 318 620 318 650 385" /><path d="M650 385C620 452 480 452 450 385" /></g>
    {LINES.filter(l => l.id !== 'data').map((l, i) => <rect key={l.id} className="train" width="38" height="12" x="-19" y="-6" rx="4" style={{ offsetPath: `path("${l.d}")`, animationDelay: `${-i * 2.3}s`, animationDuration: `${9 + i * 1.5}s` }} />)}
    {STOPS.map(s => <g key={s.id} className={`stop${keep && !keep.has(s.id) ? ' off' : ''}${s.id === 'db.ts' ? ' source' : ''}${s.id === 'pricing.ts' ? ' big' : ''}`} transform={`translate(${s.x} ${s.y})`}>
      <circle r="12" /><text x="17" y={s.below ? 32 : -17}>{s.id.trim()}</text></g>)}
    <g className="score" transform="translate(840 385)"><text y="17" textAnchor="middle">16</text></g>
    {LINES.map(l => <g key={l.id} className={`sign j-${l.id}`} transform={`translate(${l.tag[0]} ${l.tag[1]})`}><rect y="-18" width={jobName(l.id).length * 9.2 + 24} height="28" rx="4" /><text x="11" y="2">{jobName(l.id)}</text></g>)}
  </svg>;
}
