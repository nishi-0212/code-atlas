import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { base, type SourceFile } from '../engine/analyzer.js';
import { JOBS, jobOf, LEVELS, levelName, levelOf, many, num } from '../engine/insights';
import { treemap } from '../engine/treemap';
import { FileLink } from '../components/Details';
import { HowTo, ViewHead } from '../components/ui';
import { useWork } from '../lib/workspace';

interface Dir { name: string; path: string; lines: number; dirs: Map<string, Dir>; files: SourceFile[] }
const newDir = (name: string, path: string): Dir => ({ name, path, lines: 0, dirs: new Map(), files: [] });

function Tree({ d, level, few }: { d: Dir; level: number; few: boolean }) {
  const [open, setOpen] = useState(level < (few ? 3 : 1));
  return <details open={open} onToggle={e => { e.stopPropagation(); setOpen(e.currentTarget.open); }}><summary>{d.name}<span>{num(d.lines)}</span></summary>{open && <div>{[...d.dirs.values()].map(x => <Tree key={x.path} d={x} level={level + 1} few={few} />)}{d.files.map(f => <FileLink key={f.path} path={f.path} />)}</div>}</details>;
}

export function FilesView() {
  const { p, pick, picked } = useWork(), [root, setRoot] = useState(''), [byLevel, setByLevel] = useState(false), box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 });
  const tree = useMemo(() => {
    const t = newDir(p.name, '');
    for (const f of p.files) { let n = t; n.lines += f.lines; const s = f.path.split('/'); for (let i = 0; i < s.length - 1; i++) { const k = s[i]!; if (!n.dirs.has(k)) n.dirs.set(k, newDir(k, s.slice(0, i + 1).join('/'))); n = n.dirs.get(k)!; n.lines += f.lines; } n.files.push(f); }
    return t;
  }, [p]);
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: Math.floor(e!.contentRect.width), h: Math.floor(e!.contentRect.height) })); o.observe(box.current!); return () => o.disconnect(); }, []);
  const tiles = useMemo(() => {
    const out: ReactNode[] = [];
    let n = tree;
    for (const s of root ? root.split('/') : []) n = n.dirs.get(s) ?? n;
    const walk = (d: Dir, x: number, y: number, w: number, h: number) => {
      const items = [...[...d.dirs.values()].map(x => ({ v: Math.max(1, x.lines), d: x, f: null })), ...d.files.map(f => ({ v: Math.max(1, f.lines), d: null, f }))];
      for (const r of treemap(items, x, y, w, h)) {
        const roomy = r.w > 46 && r.h > 22, style = { left: r.x, top: r.y, width: Math.max(1, r.w - 2), height: Math.max(1, r.h - 2) };
        if (r.f) { const f = r.f, t = `${f.path}: ${jobOf(f).name}, ${many(f.lines, 'line')}${f.functions.length ? ', hardest part is ' + levelName(f.maxCx).toLowerCase() : ''}`; out.push(<button type="button" key={f.path} className={`tilef${roomy ? '' : ' tiny'} ${byLevel ? 'h' + (f.functions.length ? levelOf(f.maxCx) : 0) : 'j-' + jobOf(f).id}`} style={style} title={t} aria-label={t} aria-current={picked?.kind === 'file' && picked.path === f.path ? 'true' : undefined} onClick={() => pick({ kind: 'file', path: f.path })}>{roomy && <>{base(f.path)}{r.h > 44 && <small>{many(f.lines, 'line')}</small>}</>}</button>); }
        else { const x = r.d!, pad = r.w > 46 && r.h > 46 ? 24 : 2; out.push(<button type="button" key={x.path + '/'} className={roomy ? 'tiled' : 'tiled tiny'} style={style} title={`Open ${x.path}, ${many(x.lines, 'line')}`} aria-label={`Open folder ${x.path}`} onClick={() => setRoot(x.path)}>{roomy && x.name}</button>); if (r.w > 8 && r.h > 8) walk(x, r.x + 4, r.y + pad, r.w - 10, r.h - pad - 6); }
      }
    };
    if (size.w && size.h) walk(n, 0, 0, size.w, size.h);
    return out;
  }, [tree, root, size, byLevel, pick, picked]);
  const crumbs = root ? root.split('/') : [], skipped = Object.keys(p.skipped);
  return <div className="stackview">
    <ViewHead title="Files">Bigger blocks are longer files. Open a folder by selecting its name.</ViewHead>
    <div className="tools"><div className="crumbs"><button type="button" className="link" onClick={() => setRoot('')}>{p.name}</button>{crumbs.map((c, i) => <span key={i}> / <button type="button" className="link" onClick={() => setRoot(crumbs.slice(0, i + 1).join('/'))}>{c}</button></span>)}</div>
      <div className="seg" role="group" aria-label="Colour by"><button type="button" aria-pressed={!byLevel} onClick={() => setByLevel(false)}>Colour: job</button><button type="button" aria-pressed={byLevel} onClick={() => setByLevel(true)}>Colour: difficulty</button></div></div>
    <div className="legend">{byLevel ? <>{LEVELS.map(l => <span key={l.level}><i className={'sq h' + l.level} />{l.name}</span>)}<span><i className="sq h0" />No functions</span></> : JOBS.filter(j => p.files.some(f => jobOf(f) === j)).map(j => <span key={j.id}><i className={'dot j-' + j.id} />{j.name}</span>)}</div>
    <HowTo id="files"><p>A block's size is its number of lines. Its colour shows its job, or how hard its hardest part is to change if you switch to <b>difficulty</b>. Large, dark blocks in difficulty mode are usually the costliest to work on.</p></HowTo>
    <div className="filesplit"><div className="treebox"><Tree d={tree} level={0} few={p.files.length < 400} />{p.other.length > 0 && <p>{many(p.other.length, 'other file')} (data, images, settings) not drawn.</p>}{skipped.length > 0 && <p>Left out: {skipped.join(', ')}.</p>}</div><div className="treemap" ref={box}>{tiles}</div></div>
  </div>;
}
