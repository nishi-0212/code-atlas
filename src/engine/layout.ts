/* Places boxes on the map. Two arrangements: by job (one column per colour) or by flow (users left, used right). */
import { adjacency, scc } from './analyzer.js';
import { JOBS, type Group, type Job, type Link } from './insights';

export const W = 232, H = 72;
const GAP_Y = 20;
export interface Lane { job: Job; x: number; y: number; w: number; h: number; count: number }
export interface Placed { at: Map<string, { x: number; y: number }>; lanes: Lane[] }

export function byJob(groups: Group[], links: Link[]): Placed {
  const at: Placed['at'] = new Map(), lanes: Lane[] = [], cols = JOBS.map(job => ({ job, list: groups.filter(g => g.job === job) })).filter(c => c.list.length);
  const near = new Map<string, string[]>(groups.map(g => [g.id, []])), pos = new Map<string, number>();
  for (const l of links) { near.get(l.from)?.push(l.to); near.get(l.to)?.push(l.from); }
  const place = (c: { list: Group[] }) => c.list.forEach((g, i) => pos.set(g.id, (i + 0.5) / c.list.length));
  cols.forEach(place);
  for (let pass = 0; pass < 8; pass++) for (const c of pass % 2 ? [...cols].reverse() : cols) {
    const score = new Map(c.list.map(g => { const n = near.get(g.id)!; return [g.id, n.length ? n.reduce((s, x) => s + pos.get(x)!, 0) / n.length : 2]; }));
    c.list.sort((a, b) => score.get(a.id)! - score.get(b.id)!); place(c);
  }
  const rows = Math.max(5, Math.ceil(Math.sqrt(groups.length) * 1.4)), tall = Math.min(rows, Math.max(...cols.map(c => c.list.length)));
  let x = 0;
  for (const { job, list } of cols) {
    const wide = Math.ceil(list.length / rows), w = wide * W + (wide - 1) * 20 + 36;
    const height = 104 + tall * (H + GAP_Y) + 6, used = Math.min(list.length, rows) * (H + GAP_Y), top = 104 + (tall * (H + GAP_Y) - used) / 2;
    list.forEach((g, i) => at.set(g.id, { x: x + 18 + Math.floor(i / rows) * (W + 20), y: top + (i % rows) * (H + GAP_Y) }));
    lanes.push({ job, x, y: 0, w, h: height, count: list.reduce((s, g) => s + g.files.length, 0) });
    x += w + 56;
  }
  return { at, lanes };
}

export interface FlowNode { id: string }
export interface FlowEdge { from: string; to: string; soft?: boolean }
export function byFlow<N extends FlowNode>(nodes: N[], edges: FlowEdge[], gapX = 120): Placed {
  const ids = new Set(nodes.map(n => n.id));
  edges = edges.filter(e => e.from !== e.to && ids.has(e.from) && ids.has(e.to));
  const touched = new Set(edges.flatMap(e => [e.from, e.to])), linked = nodes.filter(n => touched.has(n.id)), alone = nodes.filter(n => !touched.has(n.id)), names = linked.map(n => n.id);
  // Soft links that only close a loop are ignored for placement, so they do not pull everything into one column.
  const whole = new Map<string, number>();
  scc(names, adjacency(edges)).forEach((c, i) => c.forEach(v => whole.set(v, i)));
  const firm = edges.filter(e => !e.soft || whole.get(e.from) !== whole.get(e.to)), comps = scc(names, adjacency(firm)), compOf = new Map<string, number>();
  comps.forEach((c, i) => c.forEach(v => compOf.set(v, i)));
  // Tarjan emits what is used first, so walking backwards visits users before what they use.
  const rank = new Array<number>(comps.length).fill(0), out = comps.map(() => new Set<number>());
  for (const e of firm) if (compOf.get(e.from) !== compOf.get(e.to)) out[compOf.get(e.from)!]!.add(compOf.get(e.to)!);
  for (let i = comps.length - 1; i >= 0; i--) for (const t of out[i]!) rank[t] = Math.max(rank[t]!, rank[i]! + 1);
  const cols: N[][] = [];
  for (const n of linked) { const r = rank[compOf.get(n.id)!]!; (cols[r] ??= []).push(n); }
  const near = new Map<string, string[]>(linked.map(n => [n.id, []])), pos = new Map<string, number>(), place = (c: N[]) => c.forEach((n, i) => pos.set(n.id, (i + 0.5) / c.length));
  for (const e of edges) { near.get(e.from)!.push(e.to); near.get(e.to)!.push(e.from); }
  cols.forEach(place);
  for (let pass = 0; pass < 10; pass++) for (const c of pass % 2 ? [...cols].reverse() : cols) {
    const score = new Map(c.map(n => { const l = near.get(n.id)!; return [n.id, l.reduce((s, x) => s + pos.get(x)!, 0) / l.length]; }));
    c.sort((a, b) => score.get(a.id)! - score.get(b.id)!); place(c);
  }
  const rows = Math.max(8, Math.ceil(Math.sqrt(linked.length) * 1.4)), at: Placed['at'] = new Map(), split: { list: N[]; tight: boolean }[] = [];
  for (const c of cols) { const k = Math.ceil(c.length / rows), size = Math.ceil(c.length / k); for (let i = 0; i < k; i++) split.push({ list: c.slice(i * size, (i + 1) * size), tight: i > 0 }); }
  const bottom = linked.length ? Math.max(...split.map(s => s.list.length)) * (H + GAP_Y) : 0;
  let x = 0;
  split.forEach((s, i) => {
    if (i) x += W + (s.tight ? 36 : gapX);
    const top = (bottom - s.list.length * (H + GAP_Y)) / 2;
    s.list.forEach((n, j) => at.set(n.id, { x, y: top + j * (H + GAP_Y) }));
  });
  const perRow = Math.max(4, Math.round((x + W) / (W + 20)), Math.ceil(Math.sqrt(alone.length))), under = bottom + (linked.length ? 60 : 0);
  alone.forEach((n, i) => at.set(n.id, { x: (i % perRow) * (W + 20), y: under + Math.floor(i / perRow) * (H + GAP_Y) }));
  return { at, lanes: [] };
}
