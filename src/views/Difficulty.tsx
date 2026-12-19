import { useDeferredValue, useMemo, useState } from 'react';
import type { Fn } from '../engine/analyzer.js';
import { fnName, LEVELS, levelOf, many, num } from '../engine/insights';
import { FileLink, FnLink, Level } from '../components/Details';
import { Bars, Empty, HowTo, Term, ViewHead } from '../components/ui';
import { useWork } from '../lib/workspace';

type Key = 'name' | 'file' | 'cx' | 'lines' | 'depth' | 'params';
const COLS: { key: Key; name: string; n?: boolean; extra?: boolean }[] = [{ key: 'name', name: 'Function' }, { key: 'file', name: 'File' }, { key: 'cx', name: 'Score', n: true }, { key: 'lines', name: 'Lines', n: true, extra: true }, { key: 'depth', name: 'Nesting', n: true, extra: true }, { key: 'params', name: 'Inputs', n: true, extra: true }];
const value = (f: Fn, k: Key) => (k === 'name' ? fnName(f) : k === 'lines' ? f.end - f.line + 1 : f[k]);

export function Difficulty() {
  const { p } = useWork(), [q, setQ] = useState(''), [level, setLevel] = useState(0), [sort, setSort] = useState<{ key: Key; up: boolean }>({ key: 'cx', up: false }), [rows, setRows] = useState(50), find = useDeferredValue(q.trim().toLowerCase());
  const counts = useMemo(() => LEVELS.map(l => p.functions.filter(f => levelOf(f.cx) === l.level).length), [p]), hard = counts[2]! + counts[3]!;
  const list = useMemo(() => p.functions.filter(f => (!level || levelOf(f.cx) === level) && (!find || (fnName(f) + ' ' + f.file).toLowerCase().includes(find))).sort((a, b) => { const x = value(a, sort.key), y = value(b, sort.key); return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1); }), [p, level, find, sort]);
  if (!p.functions.length) return <Empty title="No functions found">There is nothing to score in this project.</Empty>;
  return <div className="page"><ViewHead title={hard ? `${many(hard, 'function')} ${hard === 1 ? 'is' : 'are'} hard to change` : 'Nothing here is very hard to change'}>Each <Term k="function">function</Term> gets a <Term k="complexity">score</Term> for how many decisions it makes. More decisions mean more ways to go wrong.</ViewHead>
    <HowTo id="difficulty"><p><b>Under 6 is easy</b>, up to 10 is normal, and above 10 is usually hard to test. A high score is not a fault, but it is a good reason to allow extra time for changes and to ask for tests first.</p></HowTo>
    <section><Bars rows={LEVELS.map((l, i) => ({ key: l.name, label: <>{l.name} <span className="dim">({l.range})</span></>, n: counts[i]!, tone: 'h' + l.level }))} /></section>
    <section><div className="filter"><input type="search" id="filter" placeholder="Filter by function or file" aria-label="Filter by function or file" value={q} onChange={e => { setQ(e.target.value); setRows(50); }} /><select id="level" aria-label="Level" value={level} onChange={e => { setLevel(+e.target.value); setRows(50); }}><option value={0}>All levels</option>{LEVELS.map(l => <option key={l.level} value={l.level}>{l.name}</option>)}</select></div>
      <div className="scroll"><table><thead><tr>{COLS.map(c => <th key={c.key} className={(c.n ? 'n' : '') + (c.extra ? ' extra' : '')} aria-sort={sort.key === c.key ? (sort.up ? 'ascending' : 'descending') : undefined}><button type="button" onClick={() => setSort(s => ({ key: c.key, up: s.key === c.key ? !s.up : !c.n }))}>{c.name}</button></th>)}</tr></thead>
        <tbody>{list.slice(0, rows).map(f => <tr key={f.id}><td><FnLink f={f} /></td><td><FileLink path={f.file} /></td><td className="n"><Level cx={f.cx} /> <b>{f.cx}</b></td><td className="n extra">{num(f.end - f.line + 1)}</td><td className="n extra">{f.depth}</td><td className="n extra">{f.params}</td></tr>)}</tbody></table></div>
      {!list.length && <p>Nothing matches.</p>}{list.length > rows && <button type="button" className="btn small" onClick={() => setRows(r => r + 100)}>Show more ({num(list.length - rows)} left)</button>}</section>
  </div>;
}
