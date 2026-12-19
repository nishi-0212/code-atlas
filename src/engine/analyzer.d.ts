export type Lang = string;
export interface InputFile { path: string; size: number; text?: string; note?: string }
export interface CallLink { fn: Fn; line: number; count: number; guess: boolean }
export interface Fn {
  id: string; name: string; cls?: string | null; kind: string; file: string; line: number; end: number; cx: number; depth: number; params: number; exported?: boolean;
  callers: Map<string, CallLink>; callees: Map<string, CallLink>;
}
export interface ClassInfo { name: string; line: number; parent?: string | null }
export interface SourceFile {
  path: string; lang: Lang; text: string; size: number; lines: number; loc: number; role: string; deps: Set<string>; usedBy: Set<string>; externals: Set<string>;
  functions: Fn[]; classes: ClassInfo[]; moduleFn: Fn; cx: number; maxCx: number; cyclic: boolean; entry: boolean; failed?: boolean;
}
export interface Edge { from: string; to: string; kind: 'static' | 'lazy' | 'type' | 'implicit'; lines: number[] }
export interface Cut { from: string; to: string; lines: number[]; remaining: number }
export interface Cycle { files: string[]; loops: string[][]; runtime: boolean; edges: Edge[]; cuts: Cut[] }
export interface Project {
  name: string; files: SourceFile[]; byPath: Map<string, SourceFile>; edges: Edge[]; cycles: Cycle[];
  unresolved: { file: string; spec: string; line: number }[]; problems: { path: string; reason: string }[]; other: { path: string; size: number }[];
  externals: { name: string; std: boolean; files: Set<string> }[]; functions: Fn[]; callStats: { total: number; linked: number };
  readme: string; skipped: Record<string, number>; orphans: string[]; totals: { files: number; lines: number; loc: number; functions: number; classes: number };
}
export function analyze(input: InputFile[], opts?: { name?: string | null; skipped?: Record<string, number>; onProgress?: (done: number, total: number, file: string) => void }): Promise<Project>;
export function pause(): Promise<void>;
export function scc(nodes: string[], adj: Map<string, string[]>): string[][];
export function adjacency(edges: { from: string; to: string }[]): Map<string, string[]>;
export function isIgnored(path: string): string | null;
export function wantsText(path: string): boolean;
export const MAX_BYTES: number;
export function dir(p: string): string;
export function base(p: string): string;
