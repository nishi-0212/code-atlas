import { createContext, useContext } from 'react';
import type { Fn, Project } from '../engine/analyzer.js';

export type Picked = { kind: 'file'; path: string } | { kind: 'folder'; id: string; opened: Set<string> } | { kind: 'fn'; id: string } | null;
export interface Work {
  p: Project; fnById: Map<string, Fn>; picked: Picked;
  go: (view: string) => void; pick: (p: Picked) => void;
  showOnMap: (path: string) => void; showCalls: (fnId: string) => void; source: (path: string, line?: number, end?: number) => void; say: (text: string) => void;
  mapTarget: { path: string; n: number } | null; callsTarget: string | null; openFolder: { id: string; n: number } | null; requestOpen: (id: string) => void;
}
export const WorkContext = createContext<Work | null>(null);
export const useWork = () => { const w = useContext(WorkContext); if (!w) throw new Error('Used outside an open project'); return w; };
