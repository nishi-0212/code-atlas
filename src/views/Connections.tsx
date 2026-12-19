import { useState } from 'react';
import { jobOf, many, num } from '../engine/insights';
import { FileLink } from '../components/Details';
import { Bars, Term, ViewHead } from '../components/ui';
import { useWork } from '../lib/workspace';

export function Connections() {
  const { p, source } = useWork(), [std, setStd] = useState(false);
  const top = (n: (f: (typeof p.files)[number]) => number) => p.files.filter(n).sort((a, b) => n(b) - n(a)).slice(0, 12).map(f => ({ key: f.path, label: <FileLink path={f.path} />, n: n(f), tone: 'j-' + jobOf(f).id }));
  const used = top(f => f.usedBy.size), needy = top(f => f.deps.size), ext = p.externals.filter(e => std || !e.std).slice(0, 40);
  return <div className="page"><ViewHead title="Connections">Which files the project leans on, what it borrows from outside, and which links lead nowhere.</ViewHead>
    {p.unresolved.length > 0 && <section className="trouble"><h2>{many(p.unresolved.length, 'missing piece')}</h2><p className="intro">The code asks for these, but they were not in the folder. They may be created later by a build step, or the link may be broken.</p>
      <ul className="rows">{p.unresolved.slice(0, 200).map((u, i) => <li key={i}><code>{u.spec}</code><span>wanted by <button type="button" className="link" onClick={() => source(u.file, u.line)}>{u.file}, line {u.line}</button></span></li>)}</ul>{p.unresolved.length > 200 && <p>And {num(p.unresolved.length - 200)} more.</p>}</section>}
    <div className="two"><section><h2>Most relied on</h2><p className="intro">How many files use each one directly. Changes here spread the furthest.</p>{used.length ? <Bars rows={used} /> : <p>No file uses another.</p>}</section>
      <section><h2>Rely on the most</h2><p className="intro">How many other files each one needs. These break most easily when others change.</p>{needy.length ? <Bars rows={needy} /> : <p>No file uses another.</p>}</section></div>
    <section><h2>Borrowed from outside</h2><p className="intro">Outside <Term k="package">packages</Term>, and how many files use each one.</p><label className="check"><input type="checkbox" id="std" checked={std} onChange={e => setStd(e.target.checked)} />Include parts built into the language</label>{ext.length ? <Bars rows={ext.map(e => ({ key: e.name, label: e.name, n: e.files.size }))} /> : <p>None found.</p>}</section>
    <div className="two">{p.orphans.length > 0 && <section><h2>Maybe unused</h2><p className="intro">No other file refers to these. Some tools load files by name, so ask a developer before removing any.</p><ul className="rows">{p.orphans.slice(0, 100).map(x => <li key={x}><FileLink path={x} full /></li>)}</ul>{p.orphans.length > 100 && <p>And {num(p.orphans.length - 100)} more.</p>}</section>}
      {p.problems.length > 0 && <section><h2>Not fully read</h2><p className="intro">Results for these files are incomplete.</p><ul className="rows">{p.problems.slice(0, 100).map((x, i) => <li key={i}>{p.byPath.has(x.path) ? <FileLink path={x.path} full /> : x.path}<span>{x.reason}</span></li>)}</ul></section>}</div>
  </div>;
}
