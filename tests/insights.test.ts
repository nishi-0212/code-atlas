import { expect, test } from 'vitest';
import { analyze, type Project } from '../src/engine/analyzer.js';
import { SAMPLE } from '../src/engine/sample';
import { autoOpen, findings, grouped, jobOf, openAll, reach } from '../src/engine/insights';
import { byFlow, byJob, H, W } from '../src/engine/layout';
import { build, toHtml, toMarkdown, toPage } from '../src/engine/docs';
import { flatten, restore } from '../src/engine/wire';

const load = (files: Record<string, string>) => analyze(Object.entries(files).map(([path, text]) => ({ path, text, size: text.length })), { name: 'Sample shop' });
const jobs = (p: Project) => Object.fromEntries(p.files.map(f => [f.path, jobOf(f).id]));

test('the sample project shows the facts the landing page map is drawn from', async () => {
  const p = await load(SAMPLE);
  expect(jobs(p)).toMatchObject({ 'web/App.tsx': 'screens', 'src/server.ts': 'requests', 'src/services/pricing.ts': 'rules', 'src/data/db.ts': 'data', 'src/shared/log.ts': 'helpers', 'scripts/report.py': 'setup' });
  expect([...reach(p, 'src/data/db.ts')].sort()).toEqual(['src/api/orders.ts', 'src/api/products.ts', 'src/server.ts', 'src/services/catalog.ts', 'src/services/notify.ts', 'src/services/orders.ts']);
  expect(p.functions.find(f => f.name === 'priceOrder')!.cx).toBe(16);
  expect(p.cycles.map(c => c.files.length)).toEqual([3]);
  expect(findings(p).map(f => [f.id, f.title])).toEqual([['loops', '1 loop to untangle'], ['missing', '1 missing piece'], ['hard', '1 hard-to-change spot'], ['unused', '1 file may be unused']]);
});
test('a project survives the trip from the worker with its calls intact', async () => {
  const before = await load(SAMPLE), links = (p: Project) => p.functions.flatMap(f => [...f.callees.values()].map(e => f.id + '>' + e.fn.id + e.count + e.guess));
  const expected = links(before), after = restore(structuredClone(flatten(before)));
  expect(links(after)).toEqual(expected); expect(expected.length).toBeGreaterThan(10);
  expect(after.byPath.get('src/server.ts')).toBe(after.files.find(f => f.path === 'src/server.ts'));
});
test('a chain of 20,000 calls can be sent from the worker', async () => {
  const n = 20000, p = await load({ 'a.js': Array.from({ length: n }, (_, i) => `function f${i}() { f${i + 1}(); }`).join('\n') });
  const after = restore(structuredClone(flatten(p)));
  expect(after.functions.length).toBe(n); expect(after.functions[0]!.callees.size).toBe(1);
}, 30000);
test('no two boxes overlap in either map arrangement', async () => {
  const p = await load(SAMPLE);
  for (const open of [autoOpen(p), openAll(p), new Set([''])]) {
    const { groups, links } = grouped(p, open);
    for (const { at } of [byJob(groups, links), byFlow(groups, links)]) {
      expect(at.size).toBe(groups.length);
      const pts = [...at.values()];
      pts.forEach((a, i) => pts.slice(i + 1).forEach(b => expect(Math.abs(a.x - b.x) >= W || Math.abs(a.y - b.y) >= H).toBe(true)));
    }
  }
});
test('names from a project cannot turn into markup in documents', async () => {
  const p = await load({ 'src/<img src=x onerror=alert(1)>.js': 'export function a() {}', 'src/b.js': "import './<script>.js'" }), blocks = build(p, grouped(p, openAll(p)), { reference: true });
  for (const html of [toHtml(blocks), toPage('<b>x</b>', blocks)]) { expect(html).not.toContain('<img'); expect(html).not.toContain('<script'); expect(html).not.toContain('<b>x'); }
  expect(toMarkdown(blocks)).toContain('```mermaid');
});
test('the map marks exactly the files that are in a loop, not every folder circle', async () => {
  const p = await load({ 'a/one.js': "import '../b/two.js'", 'b/two.js': '', 'b/three.js': "import '../a/four.js'", 'a/four.js': '' });
  expect(p.cycles).toEqual([]);
  const folders = grouped(p, new Set(['']));
  expect(folders.links.length).toBe(2); expect(folders.links.some(l => l.loop)).toBe(false); expect(folders.groups.some(g => g.loop)).toBe(false);
  const s = await load(SAMPLE), all = grouped(s, openAll(s));
  expect(all.groups.filter(g => g.loop).map(g => g.id).sort()).toEqual(['src/services/catalog.ts', 'src/services/notify.ts', 'src/services/orders.ts']);
});
test('a file with an unhelpful name gets its job from the packages it uses', async () => {
  const p = await load({ 'src/thing.js': "import React from 'react'", 'src/stuff.py': 'import sqlalchemy', 'src/misc.js': 'let a = 1' });
  expect(jobs(p)).toEqual({ 'src/thing.js': 'screens', 'src/stuff.py': 'data', 'src/misc.js': 'other' });
});
