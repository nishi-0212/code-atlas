/* Builds an architecture document as blocks, then renders it as Markdown or HTML. */
import type { Project } from './analyzer.js';
import { describe, fnName, jobOf, JOBS, levelName, many, num, reach, type Group, type Link } from './insights';
import { byFlow, H, W } from './layout';

type Cell = string | { code: string } | (string | { code: string })[];
interface MapData { groups: Group[]; links: Link[] }
export type Block = { h: 1 | 2 | 3; text: string } | { p: string } | { items: Cell[] } | { head: string[]; rows: Cell[][] } | { graph: MapData };

export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const list = (a: string[], max: number) => (a.length <= max ? a.join(', ') : a.slice(0, max).join(', ') + ' and ' + (a.length - max) + ' more');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function build(p: Project, map: MapData, { reference }: { reference: boolean }): Block[] {
  const b: Block[] = [], t = p.totals;
  const h = (n: 1 | 2 | 3, text: string) => b.push({ h: n, text }), para = (text: string) => b.push({ p: text }), table = (head: string[], rows: Cell[][]) => b.push({ head, rows }), bullets = (items: Cell[]) => b.push({ items });
  const langs = new Map<string, { n: number; lines: number }>();
  for (const f of p.files) { const l = langs.get(f.lang) ?? { n: 0, lines: 0 }; l.n++; l.lines += f.lines; langs.set(f.lang, l); }
  h(1, p.name + ' architecture');
  para(`Generated from the source code on ${today()}. The job of each file is guessed from its name, its folder and the packages it uses.`);
  const intro = p.readme.replace(/```[\s\S]*?```/g, '').split(/\n\s*\n/).map(s => s.trim()).find(s => s.length > 40 && !/^[#<[!|=*-]/.test(s));
  if (intro) para('From the README: ' + intro.replace(/\s+/g, ' ').replace(/[*_`]/g, '').slice(0, 500));
  h(2, 'In short');
  para(describe(p) + ` It has ${many(t.files, 'source file')}, ${many(t.lines, 'line')}, ${many(t.functions, 'function')} and ${many(t.classes, 'class', 'classes')}.`);
  table(['Language', 'Files', 'Lines'], [...langs].sort((x, y) => y[1].lines - x[1].lines).map(([n, l]) => [n, num(l.n), num(l.lines)]));
  h(2, 'What the parts do');
  table(['Job', 'What it means', 'Files', 'Lines'], JOBS.map(j => ({ j, files: p.files.filter(f => jobOf(f) === j) })).filter(x => x.files.length).map(({ j, files }) => [j.name, j.plain, num(files.length), num(files.reduce((s, f) => s + f.lines, 0))]));
  const entries = p.files.filter(f => f.entry);
  if (entries.length) { h(2, 'Starting points'); para('Likely places where the program starts running.'); bullets(entries.slice(0, 20).map(f => [{ code: f.path }, ` (${f.lang}, uses ${many(f.deps.size, 'file')})`])); }
  h(2, 'How the parts depend on each other'); para('An arrow points from a part to something it uses. Colours show the main job of each part.');
  b.push({ graph: map });
  h(2, 'Parts');
  const name = new Map(map.groups.map(g => [g.id, g.label]));
  table(['Part', 'Main job', 'Files', 'Lines', 'Uses', 'Used by'], map.groups.map(g => [{ code: g.label }, g.job.name, num(g.files.length), num(g.lines),
    list(map.links.filter(l => l.from === g.id).map(l => name.get(l.to)!), 5) || 'nothing', list(map.links.filter(l => l.to === g.id).map(l => name.get(l.from)!), 5) || 'nothing']));
  const key = p.files.filter(f => f.usedBy.size > 1).sort((x, y) => y.usedBy.size - x.usedBy.size).slice(0, 10);
  if (key.length) { h(2, 'Files that matter most'); para('A change in one of these can affect many others.'); table(['File', 'Used directly by', 'Could affect', 'Lines'], key.map(f => [{ code: f.path }, num(f.usedBy.size), many(reach(p, f.path).size, 'file'), num(f.lines)])); }
  h(2, 'Loops (circular dependencies)');
  if (!p.cycles.length) para('None found.');
  p.cycles.slice(0, 20).forEach((c, i) => {
    h(3, `Loop ${i + 1}: ${many(c.files.length, 'file')}${c.runtime ? '' : ', low risk (type-only or deferred)'}`);
    bullets(c.loops.slice(0, 5).map(l => ({ code: [...l, l[0]].join(' → ') })));
    if (c.cuts.length) {
      const rest = c.cuts[c.cuts.length - 1]!.remaining;
      para('One way to break it is to remove these imports' + (rest ? `. ${many(rest, 'file')} would still be in a loop.` : ':'));
      bullets(c.cuts.map(x => [{ code: x.from + ':' + x.lines[0] }, ' importing ', { code: x.to }]));
    }
  });
  const hot = p.functions.filter(f => f.cx > 10).sort((x, y) => y.cx - x.cx);
  h(2, 'Hard-to-change spots');
  para(hot.length ? `${many(hot.length, 'function')} scored above 10 for cyclomatic complexity (the number of separate paths through the code), a common threshold for considering a split.` : 'No function scored above 10 for cyclomatic complexity.');
  if (hot.length) table(['Function', 'Location', 'Score', 'Level', 'Lines'], hot.slice(0, 15).map(f => [{ code: fnName(f) }, { code: f.file + ':' + f.line }, num(f.cx), levelName(f.cx), num(f.end - f.line + 1)]));
  const ext = p.externals.filter(e => !e.std);
  if (ext.length) { h(2, 'Outside packages'); table(['Package', 'Used in'], ext.slice(0, 60).map(e => [{ code: e.name }, many(e.files.size, 'file')])); if (ext.length > 60) para(`And ${ext.length - 60} more.`); }
  if (p.unresolved.length) { h(2, 'Missing pieces'); para('Imports whose target was not in the folder.'); bullets(p.unresolved.slice(0, 30).map(u => [{ code: u.spec }, ' in ', { code: u.file + ':' + u.line }])); if (p.unresolved.length > 30) para(`And ${p.unresolved.length - 30} more.`); }
  if (reference) {
    h(2, 'File reference');
    for (const f of p.files) {
      h(3, f.path);
      para(`${jobOf(f).name}. ${f.lang}, ${many(f.lines, 'line')}.${f.deps.size ? ' Uses ' + list([...f.deps], 6) + '.' : ''}${f.usedBy.size ? ' Used by ' + list([...f.usedBy], 6) + '.' : ''}`);
      const items: Cell[] = [...f.classes.map((c): Cell => [{ code: c.name }, ` class, line ${c.line}${c.parent ? ', extends ' + c.parent : ''}`]),
        ...f.functions.filter(x => x.kind !== 'callback').map((x): Cell => [{ code: fnName(x) }, ` line ${x.line}, score ${x.cx}${x.exported ? ', exported' : ''}`])];
      if (items.length) bullets(items);
    }
  }
  return b;
}

const cells = (c: Cell) => (Array.isArray(c) ? c : [c]);
/* Text from the code is escaped so that names cannot turn into markup. */
const mdText = (s: string) => s.replace(/[\\`*_<>[\]|#]/g, '\\$&').replace(/\n/g, ' ');
const mdCode = (s: string) => { s = s.replace(/\n/g, ' ').replace(/\|/g, '\\|'); return s.includes('`') ? '`` ' + s + ' ``' : '`' + s + '`'; };
const md = (c: Cell) => cells(c).map(x => (typeof x === 'string' ? mdText(x) : mdCode(x.code))).join('');
const COLORS: Record<string, string> = { screens: '#257de0', requests: '#f47230', rules: '#00b894', data: '#f2a600', helpers: '#ee7fac', checks: '#008a17', setup: '#6a4ce2', other: '#8b8f96' };
function mermaid(map: MapData) {
  const id = new Map(map.groups.map((g, i) => [g.id, 'n' + i])), q = (s: string) => s.replace(/["<>&#`]/g, c => '#' + c.charCodeAt(0) + ';'), used = JOBS.filter(j => map.groups.some(g => g.job === j));
  return ['```mermaid', 'flowchart LR', ...map.groups.map(g => `  ${id.get(g.id)}["${q(g.label)}"]:::${g.job.id}`), ...map.links.map(l => `  ${id.get(l.from)} -->|${l.count}| ${id.get(l.to)}`),
    ...used.map(j => `  classDef ${j.id} fill:${COLORS[j.id]}22,stroke:${COLORS[j.id]},stroke-width:2px`), '```'].join('\n');
}
export const toMarkdown = (blocks: Block[]) => blocks.map(b => 'h' in b ? '#'.repeat(b.h) + ' ' + mdText(b.text) : 'p' in b ? mdText(b.p) : 'items' in b ? b.items.map(i => '- ' + md(i)).join('\n') : 'graph' in b ? mermaid(b.graph)
  : `| ${b.head.join(' | ')} |\n|${b.head.map(() => ' --- |').join('')}\n` + b.rows.map(r => '| ' + r.map(md).join(' | ') + ' |').join('\n')).join('\n\n') + '\n';

const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, Math.ceil(n * 0.4)) + '…' + s.slice(s.length - Math.floor(n * 0.6) + 1));
function svg(map: MapData) {
  const { at } = byFlow(map.groups, map.links.map(l => ({ from: l.from, to: l.to, soft: !l.hard }))), pts = [...at.values()], job = new Map(map.groups.map(g => [g.id, g.job.id]));
  const w = Math.max(...pts.map(p => p.x)) + W + 80, h = Math.max(...pts.map(p => p.y)) + H + 24;
  const edge = (l: Link) => {
    const a = at.get(l.from)!, b = at.get(l.to)!, x1 = a.x + W, y1 = a.y + H / 2, y2 = b.y + H / 2, cls = `class="ge${l.loop ? ' loop' : ''}" ${l.hard ? '' : 'stroke-dasharray="5 4"'} style="stroke:var(--job-${job.get(l.from)},${COLORS[job.get(l.from)!]})"`;
    if (b.x > x1) { const dx = (b.x - x1) / 2; return `<path ${cls} d="M${x1} ${y1}C${x1 + dx} ${y1} ${b.x - dx} ${y2} ${b.x} ${y2}" marker-end="url(#arrow)"/>`; }
    const x2 = b.x + W, bend = Math.max(x1, x2) + 26 + Math.min(60, Math.abs(y2 - y1) * 0.18);
    return `<path ${cls} d="M${x1} ${y1 + 6}C${bend} ${y1 + 6} ${bend} ${y2 - 6} ${x2} ${y2 - 6}" marker-end="url(#arrow)"/>`;
  };
  return `<svg class="docmap" viewBox="-12 -12 ${w} ${h}" width="${Math.round(w)}" role="img" aria-label="Map of how the parts depend on each other"><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8z" fill="context-stroke"/></marker></defs>` +
    map.links.map(edge).join('') + map.groups.map(g => { const p = at.get(g.id)!, c = `var(--job-${g.job.id},${COLORS[g.job.id]})`; return `<g class="gn" transform="translate(${p.x} ${p.y})"><title>${esc(g.label)}</title><rect width="${W}" height="${H}" rx="8" style="stroke:${c}"/><rect class="tab" width="10" height="${H}" rx="4" style="fill:${c}"/><text x="22" y="31">${esc(clip(g.label, 26))}</text><text class="s" x="22" y="52">${g.job.name}, ${g.folder ? many(g.files.length, 'file') : many(g.lines, 'line')}</text></g>`; }).join('') + '</svg>';
}
const ht = (c: Cell) => cells(c).map(x => (typeof x === 'string' ? esc(x) : '<code>' + esc(x.code) + '</code>')).join('');
export const toHtml = (blocks: Block[]) => blocks.map(b => 'h' in b ? `<h${b.h}>${esc(b.text)}</h${b.h}>` : 'p' in b ? `<p>${esc(b.p)}</p>` : 'items' in b ? '<ul>' + b.items.map(i => `<li>${ht(i)}</li>`).join('') + '</ul>'
  : 'graph' in b ? `<div class="scroll">${svg(b.graph)}</div>`
  : `<div class="scroll"><table><thead><tr>${b.head.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => '<tr>' + r.map(c => `<td>${ht(c)}</td>`).join('') + '</tr>').join('')}</tbody></table></div>`).join('\n');
export const toPage = (title: string, blocks: Block[]) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)} architecture</title><style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#111214);--ink:light-dark(#111214,#f3f3f1);--dim:light-dark(#5a5e66,#a5a9b1);--line:light-dark(#dcdee2,#34363b)}
body{margin:0 auto;max-width:1000px;padding:40px 20px;font:16px/1.55 "Hanken Grotesk",system-ui,sans-serif;color:var(--ink);background:var(--bg)}h1{font-size:40px;line-height:1.05}h2{margin-top:52px}h3{margin-top:28px;overflow-wrap:anywhere}
code{font:14px ui-monospace,Consolas,monospace;overflow-wrap:anywhere}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:7px 16px 7px 0;border-bottom:1px solid var(--line);vertical-align:top}svg{max-width:100%;height:auto}
.gn rect{fill:var(--bg);stroke-width:2}.gn text{font:600 14px system-ui,sans-serif;fill:var(--ink)}.gn .s{font-weight:400;font-size:12.5px;fill:var(--dim)}.ge{fill:none;stroke-width:2}.ge.loop{stroke:#d92d20!important;stroke-width:3}
</style></head><body>${toHtml(blocks)}</body></html>`;
export const toJson = (p: Project) => JSON.stringify({ name: p.name, generated: today(), totals: p.totals,
  files: p.files.map(f => ({ path: f.path, language: f.lang, job: jobOf(f).name, role: f.role, lines: f.lines, codeLines: f.loc, imports: [...f.deps], importedBy: [...f.usedBy], externals: [...f.externals], maxComplexity: f.maxCx, classes: f.classes })),
  dependencies: p.edges, functions: p.functions.map(f => ({ name: fnName(f), file: f.file, line: f.line, end: f.end, complexity: f.cx, nesting: f.depth, params: f.params, calls: [...f.callees.values()].map(e => ({ to: e.fn.id, inferred: e.guess })) })),
  cycles: p.cycles.map(c => ({ runtime: c.runtime, files: c.files, loops: c.loops, suggestedCuts: c.cuts })), externals: p.externals.map(e => ({ name: e.name, standardLibrary: e.std, files: [...e.files] })), unresolved: p.unresolved, problems: p.problems }, null, 2);
