/* The shared map canvas used by the Map and Functions pages. */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BaseEdge, Controls, getBezierPath, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { FolderOpen, RefreshCcwDot } from 'lucide-react';
import type { Job, JobId } from '../engine/insights';
import { H, W, type Placed } from '../engine/layout';
import { JobIcon } from './ui';

export type Box = { id: string; label: string; sub: string; title: string; job: JobId; folder?: boolean; mix?: [Job, number][]; loop?: boolean; level?: number };
export interface Wire { from: string; to: string; soft: boolean; loop: boolean; title: string; width?: number }
type State = '' | 'sel' | 'in' | 'out' | 'far' | 'off';
type BoxData = Box & { state: State; byLevel: boolean; open?: (id: string) => void };
type BoxNode = Node<BoxData, 'box'>;
type LaneNode = Node<{ job: Job; count: number }, 'lane'>;

const BoxView = memo(({ data: d }: NodeProps<BoxNode>) => <div className={`box j-${d.job} ${d.state}${d.folder ? ' folder' : ''}${d.loop ? ' loop' : ''}${d.byLevel ? ' lv h' + (d.level ?? 0) : ''}`} title={d.title}>
  <Handle type="target" position={Position.Left} isConnectable={false} /><div className="tile"><JobIcon id={d.job} size={22} /></div>
  <div className="words"><b>{d.label}</b><small>{d.sub}</small></div>
  {d.loop && <RefreshCcwDot className="loopmark" size={17} aria-label="In a loop" />}
  {d.folder && d.open && <button type="button" className="open nodrag" aria-label={`Open folder ${d.label}`} title="Open this folder" onClick={e => { e.stopPropagation(); d.open!(d.id); }}><FolderOpen size={17} aria-hidden /></button>}
  {d.mix && d.mix.length > 1 && !d.byLevel && <div className="mix">{d.mix.map(([j, n]) => <i key={j.id} className={'j-' + j.id} style={{ flexGrow: n }} />)}</div>}
  <Handle type="source" position={Position.Right} isConnectable={false} /></div>);
const LaneView = memo(({ data }: NodeProps<LaneNode>) => <div className={'lane j-' + data.job.id}><header><JobIcon id={data.job.id} size={24} /><h3>{data.job.name}</h3><p>{data.job.plain}</p></header></div>);

/* Links to the same column or backwards swing round the side, so they never run through boxes. */
interface Ends { x1: number; y1: number; x2: number; y2: number }
const WireView = memo((raw: EdgeProps) => {
  const ends = raw.data as unknown as Ends, e = { ...raw, sourceX: ends.x1, sourceY: ends.y1, targetX: ends.x2, targetY: ends.y2 };
  const back = e.targetX < e.sourceX + 20;
  let d: string;
  if (!back) [d] = getBezierPath(e);
  else if (Math.abs(e.targetX + W - e.sourceX) < 30) { const bend = 46 + Math.min(60, Math.abs(e.targetY - e.sourceY) * 0.16), x = e.targetX + W + 6; d = `M${e.sourceX} ${e.sourceY + 5}C${e.sourceX + bend} ${e.sourceY + 5} ${x + bend} ${e.targetY - 5} ${x} ${e.targetY - 5}`; }
  else { const x = e.targetX + W + 6; d = `M${e.sourceX - W} ${e.sourceY}C${e.sourceX - W - 60} ${e.sourceY} ${x + 60} ${e.targetY} ${x} ${e.targetY}`; }
  return <BaseEdge id={e.id} path={d} markerEnd={e.markerEnd} style={e.style} interactionWidth={14} />;
});
/* Fixed attachment points, so links never wait for the browser to measure the boxes. */
const HANDLES = [{ type: 'target' as const, position: Position.Left, x: 0, y: H / 2, width: 1, height: 1 }, { type: 'source' as const, position: Position.Right, x: W, y: H / 2, width: 1, height: 1 }];
const nodeTypes = { box: BoxView, lane: LaneView }, edgeTypes = { wire: WireView };

interface Props { boxes: Box[]; wires: Wire[]; placed: Placed; selected: string | null; onSelect: (id: string | null) => void; onOpen?: (id: string) => void; far?: Set<string>; only?: Set<JobId> | null; byLevel?: boolean; focus?: { id: string; n: number } | null; label: string }
function Inner({ boxes, wires, placed, selected, onSelect, onOpen, far, only, byLevel = false, focus, label }: Props) {
  const flow = useReactFlow(), [over, setOver] = useState<string | null>(null), at = over ?? selected;
  const nodes = useMemo<(BoxNode | LaneNode)[]>(() => {
    const near = new Map<string, State>(), here = at && placed.at.has(at);
    if (here) { for (const w of wires) { if (w.to === at) near.set(w.from, 'in'); } for (const w of wires) if (w.from === at && !near.has(w.to)) near.set(w.to, 'out'); near.set(at, 'sel'); }
    return [...placed.lanes.map((l): LaneNode => ({ id: 'lane:' + l.job.id, type: 'lane', position: { x: l.x, y: l.y }, width: l.w, height: l.h, data: { job: l.job, count: l.count }, draggable: false, selectable: false, focusable: false, zIndex: -1, className: only && !only.has(l.job.id) ? 'dimlane' : '' })),
      ...boxes.map((b): BoxNode => { const state = here ? near.get(b.id) ?? (!over && far?.has(b.id) ? 'far' : 'off') : only && !only.has(b.job) ? 'off' : ''; return { id: b.id, type: 'box', position: placed.at.get(b.id)!, width: W, height: H, zIndex: 1, handles: HANDLES, data: { ...b, state, byLevel, open: onOpen }, ariaLabel: `${b.title}, ${b.sub}`, draggable: false, connectable: false }; })];
  }, [boxes, wires, placed, at, over, far, only, byLevel, onOpen]);
  const edges = useMemo<Edge[]>(() => {
    const job = new Map(boxes.map(b => [b.id, b.job])), here = at && placed.at.has(at);
    return wires.map(w => {
      const a = placed.at.get(w.from)!, b = placed.at.get(w.to)!, ends: Ends = { x1: a.x + W, y1: a.y + H / 2, x2: b.x - 3, y2: b.y + H / 2 };
      const mine = here && (w.from === at || w.to === at), off = here ? !mine : !!only && !only.has(job.get(w.from)!) && !only.has(job.get(w.to)!), color = w.loop ? 'var(--bad)' : `var(--job-${job.get(w.from)})`;
      return { id: w.from + '\n' + w.to, source: w.from, target: w.to, type: 'wire', data: { ...ends }, ariaLabel: w.title, className: (w.loop ? 'loopwire ' : '') + (mine ? 'mine' : ''), focusable: false, zIndex: 0,
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 22, height: 22, markerUnits: 'userSpaceOnUse' }, style: { stroke: color, strokeWidth: mine || w.loop ? 3.5 : Math.min(4, w.width ?? 2), opacity: off ? 0.07 : mine ? 1 : 0.6, strokeDasharray: w.soft ? '6 5' : undefined } };
    });
  }, [boxes, wires, placed, at, only]);
  const host = useRef<HTMLDivElement>(null), moved = useRef(false);
  const chosen = useRef(selected);
  chosen.current = selected;
  const fit = useCallback((ms: number, whole = false) => {
    const el = host.current, duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
    if (!el || !el.clientWidth || !placed.at.size) return;
    const w = el.clientWidth, h = el.clientHeight, pts = [...placed.at.values()], target = whole ? null : focus?.id ?? chosen.current, p = target && placed.at.get(target);
    const x1 = Math.min(...pts.map(q => q.x), ...placed.lanes.map(l => l.x)), y1 = Math.min(...pts.map(q => q.y), ...placed.lanes.map(l => l.y)), x2 = Math.max(...pts.map(q => q.x + W), ...placed.lanes.map(l => l.x + l.w)), y2 = Math.max(...pts.map(q => q.y + H), ...placed.lanes.map(l => l.y + l.h));
    const zoom = Math.max(0.05, Math.min(1.15, (w - 56) / (x2 - x1), (h - 48) / (y2 - y1)));
    if (p && zoom < 0.68) void flow.setViewport({ x: w / 2 - (p.x + W / 2) * 0.8, y: h / 2 - (p.y + H / 2) * 0.8, zoom: 0.8 }, { duration }); // too small to read, so stay near the chosen box
    else if (!whole && w < 700 && zoom < 0.5) void flow.setViewport({ x: 16 - x1 * 0.7, y: 20 - y1 * 0.7, zoom: 0.7 }, { duration }); // on a phone, begin readable and let people pan
    else void flow.setViewport({ x: (w - (x2 - x1) * zoom) / 2 - x1 * zoom, y: (h - (y2 - y1) * zoom) / 2 - y1 * zoom, zoom }, { duration });
  }, [flow, placed, focus]);
  const latest = useRef(fit);
  useEffect(() => { latest.current = fit; moved.current = false; fit(400); }, [fit]);
  useEffect(() => { const o = new ResizeObserver(() => { if (!moved.current) latest.current(0); }); o.observe(host.current!); return () => o.disconnect(); }, []);
  return <div className="flowhost" ref={host}><ReactFlow aria-label={label} nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} minZoom={0.05} maxZoom={2.5} nodesDraggable={false} nodesConnectable={false} edgesFocusable={false} deleteKeyCode={null} onlyRenderVisibleElements={boxes.length > 150} zoomOnDoubleClick={false}
    onNodeClick={(_, n) => n.type === 'box' && onSelect(n.id)} onNodeDoubleClick={(_, n) => n.type === 'box' && (n as BoxNode).data.folder && onOpen?.(n.id)} onPaneClick={() => onSelect(null)} onMoveStart={e => { if (e) moved.current = true; }} onNodeMouseEnter={(_, n) => { if (n.type === 'box' && !selected && boxes.length < 400) setOver(n.id); }} onNodeMouseLeave={() => setOver(null)}
    onKeyDown={e => { const id = (e.target as HTMLElement).closest('.react-flow__node')?.getAttribute('data-id'); if (id && e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) onSelect(id); }}>
    <Controls showInteractive={false} onFitView={() => { moved.current = false; fit(400, true); }} /><MiniMap pannable zoomable nodeStrokeWidth={0} nodeColor={n => (n.type === 'lane' ? 'transparent' : `var(--job-${(n as BoxNode).data.job})`)} ariaLabel="Small map for moving around" /></ReactFlow></div>;
}
export const Flow = (p: Props) => <ReactFlowProvider><Inner {...p} /></ReactFlowProvider>;
