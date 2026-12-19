/* Turns analysis results into things a person can read: jobs, groups, reach, difficulty and plain sentences. */
import { base, type Fn, type Project, type SourceFile } from './analyzer.js';

export type JobId = 'screens' | 'requests' | 'rules' | 'data' | 'helpers' | 'checks' | 'setup' | 'other';
export interface Job { id: JobId; name: string; plain: string; roles: string[] }
export const JOBS: Job[] = [
  { id: 'screens', name: 'Screens', plain: 'What people see and click', roles: ['Interface'] },
  { id: 'requests', name: 'Requests', plain: 'Takes requests in and passes them on', roles: ['Routes and API'] },
  { id: 'rules', name: 'Rules', plain: 'Decides how things work, such as prices and orders', roles: ['Business logic'] },
  { id: 'data', name: 'Data', plain: 'Saves and looks up information', roles: ['Data'] },
  { id: 'helpers', name: 'Helpers', plain: 'Small tools that many parts borrow', roles: ['Shared helpers'] },
  { id: 'checks', name: 'Checks', plain: 'Tests that make sure things still work', roles: ['Tests'] },
  { id: 'setup', name: 'Setup', plain: 'Settings, and scripts run by hand', roles: ['Configuration', 'Scripts'] },
  { id: 'other', name: 'Other', plain: 'Files whose job could not be guessed', roles: ['Other'] },
];
const byRole = new Map(JOBS.flatMap(j => j.roles.map(r => [r, j] as const)));
export const jobOf = (f: SourceFile): Job => byRole.get(f.role) ?? JOBS[7]!;
export const jobById = (id: JobId): Job => JOBS.find(j => j.id === id)!;

export const LEVELS = [
  { level: 1, name: 'Easy', range: '1 to 5' }, { level: 2, name: 'Moderate', range: '6 to 10' },
  { level: 3, name: 'Hard', range: '11 to 20' }, { level: 4, name: 'Very hard', range: 'over 20' },
] as const;
export const levelOf = (cx: number) => (cx > 20 ? 4 : cx > 10 ? 3 : cx > 5 ? 2 : 1);
export const levelName = (cx: number) => LEVELS[levelOf(cx) - 1]!.name;

export const num = (n: number) => n.toLocaleString('en-US');
export const many = (n: number, one: string, more = one + 's') => num(n) + ' ' + (n === 1 ? one : more);
export const fnName = (f: Fn) => (f.cls ? f.cls + '.' : '') + f.name;
export const sentenceList = (a: string[]) => new Intl.ListFormat('en').format(a);

/* A short name that still tells apart files that share one, such as two called index.ts. */
const shared = new WeakMap<Project, Map<string, number>>();
export function shortName(p: Project, path: string): string {
  let m = shared.get(p);
  if (!m) { m = new Map(); for (const f of p.files) m.set(base(f.path), (m.get(base(f.path)) ?? 0) + 1); shared.set(p, m); }
  return (m.get(base(path)) ?? 0) > 1 ? path.split('/').slice(-2).join('/') : base(path);
}

/* Every file that could notice a change: the ones that use this file, the ones that use those, and so on. */
export function reach(p: Project, path: string): Set<string> {
  const seen = new Set<string>(), todo = [path];
  while (todo.length) for (const u of p.byPath.get(todo.pop()!)?.usedBy ?? []) if (u !== path && !seen.has(u)) { seen.add(u); todo.push(u); }
  return seen;
}

/* ---------- folders ---------- */
export interface Group { id: string; files: SourceFile[]; label: string; folder: boolean; job: Job; mix: [Job, number][]; lines: number; maxCx: number; loop: boolean }
export interface Link { from: string; to: string; count: number; hard: boolean; loop: boolean }

/* The deepest closed folder that holds a file, or the file itself when all its folders are open. */
export function groupOf(path: string, opened: Set<string>): string {
  if (!opened.has('')) return '/';
  const parts = path.split('/');
  let d = '';
  for (let i = 0; i < parts.length - 1; i++) { d = d ? d + '/' + parts[i] : parts[i]!; if (!opened.has(d)) return d + '/'; }
  return path;
}
/* Opens the biggest folders for as long as the picture stays readable. */
export function autoOpen(p: Project, limit = 18): Set<string> {
  const opened = new Set(['']), tooBig = new Set<string>();
  const groups = (o: Set<string>) => { const m = new Map<string, number>(); for (const f of p.files) { const g = groupOf(f.path, o); m.set(g, (m.get(g) ?? 0) + 1); } return m; };
  let cur = groups(opened);
  for (let i = 0; i < 200; i++) {
    const best = [...cur].filter(([g]) => g.endsWith('/') && !tooBig.has(g)).sort((a, b) => b[1] - a[1])[0];
    if (!best) break;
    const folder = best[0].slice(0, -1), next = groups(new Set(opened).add(folder));
    if (next.size > limit && next.size > cur.size) tooBig.add(best[0]); else { opened.add(folder); cur = next; }
  }
  return opened;
}
export const openAll = (p: Project) => new Set(p.files.flatMap(f => { const s = f.path.split('/'); return s.map((_, i) => s.slice(0, i).join('/')); }));
export const openTo = (opened: Set<string>, path: string) => { const s = path.split('/'); return new Set([...opened, ...s.map((_, i) => s.slice(0, i).join('/'))]); };

export function grouped(p: Project, opened: Set<string>): { groups: Group[]; links: Link[] } {
  /* Only real file loops are marked, so the map always agrees with the Loops page. */
  const circle = new Map(p.cycles.flatMap((c, i) => (c.runtime ? c.files.map(f => [f, i] as const) : [])));
  const members = new Map<string, SourceFile[]>(), of = new Map<string, string>(), links = new Map<string, Link>();
  for (const f of p.files) { const g = groupOf(f.path, opened); of.set(f.path, g); if (!members.has(g)) members.set(g, []); members.get(g)!.push(f); }
  for (const e of p.edges) {
    const from = of.get(e.from)!, to = of.get(e.to)!;
    if (from === to) continue;
    const k = from + '\n' + to, l = links.get(k) ?? { from, to, count: 0, hard: false, loop: false };
    l.count++; l.hard ||= e.kind === 'static'; l.loop ||= e.kind === 'static' && circle.has(e.from) && circle.get(e.from) === circle.get(e.to); links.set(k, l);
  }
  const names = new Map<string, number>();
  for (const g of members.keys()) if (!g.endsWith('/')) names.set(base(g), (names.get(base(g)) ?? 0) + 1);
  const groups = [...members].map(([id, files]): Group => {
    const folder = id.endsWith('/'), count = new Map<Job, number>();
    for (const f of files) count.set(jobOf(f), (count.get(jobOf(f)) ?? 0) + 1);
    const mix = [...count].sort((a, b) => b[1] - a[1]);
    return { id, files, folder, mix, job: mix[0]![0], loop: files.some(f => circle.has(f.path)), lines: files.reduce((s, f) => s + f.lines, 0), maxCx: files.reduce((m, f) => Math.max(m, f.maxCx), 0),
      label: id === '/' ? p.name : folder ? id.slice(0, -1) : names.get(base(id))! > 1 ? id.split('/').slice(-2).join('/') : base(id) };
  });
  return { groups, links: [...links.values()] };
}

/* ---------- plain sentences ---------- */
export interface Finding { id: string; tone: 'bad' | 'check' | 'good'; title: string; why: string; tab: string; action: string }
export function findings(p: Project): Finding[] {
  const out: Finding[] = [], loops = p.cycles.filter(c => c.runtime).length, hard = p.functions.filter(f => f.cx > 10).length;
  if (loops) out.push({ id: 'loops', tone: 'bad', title: many(loops, 'loop') + ' to untangle', why: 'Some files depend on each other in a circle, so none of them can be changed or tested alone.', tab: 'loops', action: 'See the loops' });
  else out.push({ id: 'loops', tone: 'good', title: 'No loops', why: 'No files depend on each other in a circle when the program starts.', tab: 'loops', action: 'See how it was checked' });
  if (p.unresolved.length) out.push({ id: 'missing', tone: 'bad', title: many(p.unresolved.length, 'missing piece'), why: 'The code asks for files that are not in this folder. They may be created later, or the link may be broken.', tab: 'connections', action: 'See what is missing' });
  if (hard) out.push({ id: 'hard', tone: 'check', title: many(hard, 'hard-to-change spot'), why: 'These functions make many decisions, so mistakes are easier to make and harder to notice.', tab: 'difficulty', action: 'See the hard spots' });
  else out.push({ id: 'hard', tone: 'good', title: 'No very tangled functions', why: 'Every function stays below the usual limit for being hard to test.', tab: 'difficulty', action: 'See how it was measured' });
  if (p.orphans.length) out.push({ id: 'unused', tone: 'check', title: many(p.orphans.length, 'file') + ' may be unused', why: 'No other file refers to them. Ask a developer before removing any.', tab: 'connections', action: 'See the files' });
  return out;
}
export function describe(p: Project): string {
  const langs = new Map<string, number>(), jobs = new Map<Job, number>();
  for (const f of p.files) { langs.set(f.lang, (langs.get(f.lang) ?? 0) + f.lines); const j = jobOf(f); if (j.id !== 'other') jobs.set(j, (jobs.get(j) ?? 0) + f.lines); }
  const size = p.totals.lines < 2000 ? 'small' : p.totals.lines < 20000 ? 'medium-sized' : p.totals.lines < 150000 ? 'large' : 'very large';
  const lang = [...langs].sort((a, b) => b[1] - a[1])[0]![0], top = [...jobs].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([j]) => j.name.toLowerCase());
  return `A ${size} project written mostly in ${lang}.` + (top.length ? ` Most of its code is for ${sentenceList(top)}.` : '');
}
export function aboutFile(p: Project, f: SourceFile): string {
  const n = reach(p, f.path).size, job = jobOf(f);
  const what = job.id === 'other' ? 'Its job could not be guessed from its name or contents.' : `${job.plain}.`;
  const effect = !n ? (f.entry ? 'It looks like a starting point, so no other file depends on it.' : 'No other file depends on it.')
    : n === 1 ? 'A change here could affect 1 other file.' : `A change here could affect ${num(n)} other files.`;
  return what + ' ' + effect;
}
