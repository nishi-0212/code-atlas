import type { Fn, Project } from './analyzer.js';

/* Functions point at each other, which can nest too deeply for the browser to copy between threads.
   For the trip, each link is replaced by the id of the function it points to. */
type FlatLink = [id: string, line: number, count: number, guess: boolean];
export interface Wire { project: Omit<Project, 'byPath' | 'functions'>; calls: [id: string, callees: FlatLink[]][] }

const everyFn = (p: Pick<Project, 'files'>): Fn[] => p.files.flatMap(f => [...f.functions, f.moduleFn]);

export function flatten(p: Project): Wire {
  const { byPath: _b, functions: _f, ...rest } = p;
  const calls = everyFn(p).filter(f => f.callees.size).map((f): Wire['calls'][number] => [f.id, [...f.callees.values()].map((e): FlatLink => [e.fn.id, e.line, e.count, e.guess])]);
  for (const f of everyFn(p)) { f.callers = new Map(); f.callees = new Map(); }
  return { project: rest, calls };
}
export function restore({ project, calls }: Wire): Project {
  const byId = new Map(everyFn(project).map(f => [f.id, f]));
  for (const [id, links] of calls) {
    const from = byId.get(id)!;
    for (const [to, line, count, guess] of links) {
      const fn = byId.get(to)!;
      from.callees.set(to, { fn, line, count, guess });
      fn.callers.set(id, { fn: from, line, count, guess });
    }
  }
  return { ...project, byPath: new Map(project.files.map(f => [f.path, f])), functions: project.files.flatMap(f => f.functions) };
}
