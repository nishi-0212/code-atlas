import assert from 'node:assert';
import { test } from 'vitest';
import * as Analyzer from '../src/engine/analyzer.js';
const run = files => Analyzer.analyze(Object.entries(files).map(([p, text]) => ({ path: p, text, size: text.length })));
const edges = r => r.edges.map(e => e.from + ' > ' + e.to).sort();
const fn = (r, name) => { const f = r.functions.find(x => (x.cls ? x.cls + '.' : '') + x.name === name); assert(f, 'function not found: ' + name + ' in ' + r.functions.map(x => x.name)); return f; };
const callees = (r, name) => [...fn(r, name).callees.values()].map(e => (e.fn.cls ? e.fn.cls + '.' : '') + e.fn.name).sort();

const tests = {
  async 'JS: imports, aliases, barrels, calls and complexity'() {
    const r = await run({
      'tsconfig.json': '{ // comment\n "compilerOptions": { "baseUrl": ".", "paths": { "@app/*": ["src/*"], }, } }',
      'src/index.ts': "import { save } from '@app/lib';\nimport express from 'express';\nimport fs from 'node:fs';\nimport './missing';\nsave(1);\n",
      'src/lib/index.ts': "export * from './store';\nexport { default as Thing } from './thing.js';\n",
      'src/lib/store.ts': "import type { T } from './types';\nexport function save(x: number): void {\n  if (x && x > 1) { for (const y of []) { helper(y); } }\n  else if (x ?? 2) { helper(x ? 1 : 2); }\n}\nconst helper = (a: any) => a;\n",
      'src/lib/types.ts': "import { save } from './store';\nexport interface T { a: number }\nexport const q = () => save(1);\n",
      'src/lib/thing.ts': "export default class Thing {\n  go() { return this.stop(); }\n  stop() { switch (1) { case 1: return 1; case 2: return 2; default: return 3; } }\n}\n"
    });
    assert.deepEqual(edges(r), ['src/index.ts > src/lib/index.ts', 'src/lib/index.ts > src/lib/store.ts', 'src/lib/index.ts > src/lib/thing.ts', 'src/lib/store.ts > src/lib/types.ts', 'src/lib/types.ts > src/lib/store.ts']);
    assert.equal(fn(r, 'save').cx, 7); // 1 + if + && + for + else-if + ?? + ternary
    assert.equal(fn(r, 'Thing.stop').cx, 3);
    assert.equal(fn(r, 'save').depth, 2);
    assert.deepEqual(callees(r, 'Thing.go'), ['Thing.stop']);
    assert([...fn(r, 'save').callers.values()].some(c => c.fn.file === 'src/index.ts'), 'call followed through the barrel file');
    assert.deepEqual(r.externals.map(e => e.name + ':' + e.std).sort(), ['express:false', 'fs:true']);
    assert.deepEqual(r.unresolved, [{ file: 'src/index.ts', spec: './missing', line: 4 }]);
    assert.equal(r.cycles.length, 1); assert.equal(r.cycles[0].runtime, false, 'a type-only import does not make a runtime cycle');
  },
  async 'JS: CommonJS, JSX, Vue, lazy imports and syntax errors'() {
    const r = await run({
      'a.js': "const b = require('./b');\nconst { two } = require('./b');\nfunction main() { b.one(); two(); const c = require('./c'); }\n",
      'b.js': "function one() {}\nfunction two() {}\nmodule.exports = { one, two };\n", 'c.js': "require('./a');\n",
      'App.jsx': "import Card from './Card';\nexport default function App() { return <Card x={[1].map(i => i ? 1 : 2)} />; }\n", 'Card.jsx': "const Card = () => <div/>;\nexport default Card;\n",
      'V.vue': "<template><p>it's</p></template>\n<script setup lang=\"ts\">\nimport { x } from './b.js'\nconst f = (a: number) => a\n</script>\n", 'bad.js': 'function ( {{{\n'
    });
    assert.deepEqual(callees(r, 'main'), ['one', 'two']); assert.deepEqual(callees(r, 'App'), ['Card']);
    assert.equal(fn(r, 'App').cx, 2); assert.equal(fn(r, 'f').line, 4);
    assert(edges(r).includes('V.vue > b.js')); assert(r.problems.some(p => p.path === 'bad.js'));
    assert.equal(r.cycles.length, 1); assert.equal(r.cycles[0].runtime, false);
  },
  async 'JS: a method on a call result is not the local function of the same name'() {
    const r = await run({ 'db.ts': "let pool: any;\nexport function query(s: string) { return pool.promise().query(s); }\nfoo().then(() => 1);\n" });
    assert.deepEqual(callees(r, 'query'), []); fn(r, 'then() callback');
  },
  async 'Imports into folders that are left out are not called broken'() {
    const r = await run({ 'index.html': '<script src="vendor/x.js"></script><script src="js/gone.js"></script>', 'src/a.js': "import '../dist/b.js';" });
    assert.deepEqual(r.unresolved.map(u => u.spec), ['js/gone.js']);
  },
  async 'Cycles: grouping, loops and the suggested cut'() {
    const r = await run({ 'a.js': "import './b'", 'b.js': "import './c'", 'c.js': "import './a'; import './d'", 'd.js': "import './c'", 'e.js': "import './a'" });
    assert.equal(r.cycles.length, 1); const c = r.cycles[0];
    assert.deepEqual(c.files, ['a.js', 'b.js', 'c.js', 'd.js']); assert(c.runtime); assert.equal(c.loops.length, 2); assert.deepEqual(c.cuts.map(x => x.remaining), [2, 0]);
    assert.equal(r.byPath.get('e.js').cyclic, false);
  },
  async 'Python'() {
    const r = await run({
      'pkg/__init__.py': '', 'pkg/core.py': 'from __future__ import annotations\nfrom typing import TYPE_CHECKING\nfrom . import util\nfrom .util import (\n    helper as h,\n    other,\n)\nimport os, requests\nif TYPE_CHECKING:\n    from .models import Base\n\nclass Engine(Base):\n    """if for while"""\n    def __init__(self, a, b=(1, 2), *args):\n        self.a = a\n\n    def run(self, items: dict[str, int]) -> int:\n        # if if if\n        for i in items:\n            if i and self.check(i):\n                h(i)\n            elif i:\n                util.other()\n        return [x for x in items if x]\n\n    def check(self, i):\n        from pkg.lazy import thing\n        return thing(i)\n\ndef make():\n    e = Engine(1, 2)\n    return e.run([])\n',
      'pkg/util.py': 'def helper(x): return x\ndef other(): pass\n', 'pkg/models.py': 'import pkg.core\nclass Base: pass\n', 'pkg/lazy.py': 'from pkg.core import make\ndef thing(i): return i\n'
    });
    const run1 = fn(r, 'Engine.run'); assert.equal(run1.cx, 7); // for, if, and, elif, comprehension for + if
    assert.deepEqual([run1.line, run1.end, run1.depth, run1.params], [17, 24, 2, 1]); assert.equal(fn(r, 'Engine.__init__').params, 3);
    assert.deepEqual(callees(r, 'Engine.run'), ['Engine.check', 'helper', 'other']); assert.deepEqual(callees(r, 'Engine.check'), ['thing']); assert.deepEqual(callees(r, 'make'), ['Engine.__init__', 'Engine.run']);
    const kind = t => r.edges.find(e => e.from === 'pkg/core.py' && e.to === t).kind;
    assert.equal(kind('pkg/models.py'), 'type'); assert.equal(kind('pkg/lazy.py'), 'lazy'); assert.equal(kind('pkg/util.py'), 'static');
    assert.deepEqual(r.externals.filter(e => !e.std).map(e => e.name), ['requests']); assert(r.cycles.every(c => !c.runtime)); assert.equal(r.unresolved.length, 0);
  },
  async 'Java and Kotlin'() {
    const r = await run({
      'src/a/App.java': 'package a;\nimport b.Repo;\nimport java.util.List;\npublic class App extends Base {\n  private final Repo repo = new Repo();\n  @Get("/x{id}")\n  public List<String> load(@Q("a") String id, Map<String, Integer> m) throws IOException {\n    for (int i = 0; i < 3; i++) { if (id != null && i > 1) { repo.fetchAll(id); } }\n    String s = "if (x) {";\n    return id == null ? null : helper();\n  }\n  App() { super(); }\n  List<String> helper() { return new ArrayList<>() {{ add("x"); }}; }\n}\n',
      'src/a/Base.java': 'package a;\npublic abstract class Base { abstract void q(); }\n', 'src/b/Repo.java': 'package b;\npublic class Repo { public void fetchAll(String id) { while (true) { } } }\n',
      'src/b/K.kt': 'package b\nimport a.App\nclass K(val x: Int) {\n  fun go(a: Int): Int { return if (a > 1) twice(a) else 2 }\n  private fun twice(a: Int) = a * 2\n}\nfun String.shout() = this.uppercase()\n'
    });
    assert.deepEqual(edges(r), ['src/a/App.java > src/a/Base.java', 'src/a/App.java > src/b/Repo.java', 'src/b/K.kt > src/a/App.java']);
    const l = fn(r, 'App.load'); assert.deepEqual([l.cx, l.params, l.end, l.depth], [5, 2, 11, 2]); assert.deepEqual(callees(r, 'App.load'), ['App.helper', 'Repo.fetchAll']);
    assert.equal(fn(r, 'App.App').kind, 'constructor'); assert.deepEqual(callees(r, 'K.go'), ['K.twice']); fn(r, 'String.shout');
    assert.equal(r.byPath.get('src/a/App.java').functions.length, 3);
  },
  async 'C#'() {
    const r = await run({
      'A.cs': 'using System;\nusing Shop.Data;\nnamespace Shop.Web;\npublic class A : IA {\n  [HttpGet("x")]\n  public async Task<int> Get(int id) { if (id > 0 || id < -5) { return _s.LoadThing(id); } return 0; }\n  public int Twice(int x) => x > 1 ? x : Half(x);\n  int Half(int x) { return x; }\n  public string Name { get; set; }\n}\n',
      'S.cs': 'namespace Shop.Data { public class Store { public int LoadThing(int i) { foreach (var x in y) { } return 1; } } }\n', 'U.cs': 'using Shop.Data;\nnamespace Z { class U { Store s; } }'
    });
    assert.equal(fn(r, 'A.Get').cx, 3); assert.equal(fn(r, 'A.Twice').cx, 2); assert.deepEqual(callees(r, 'A.Twice'), ['A.Half']);
    assert.deepEqual(edges(r), ['U.cs > S.cs']); assert.equal(r.functions.length, 4);
  },
  async 'Go'() {
    const r = await run({
      'go.mod': 'module example.com/app\n', 'main.go': 'package main\nimport (\n\t"fmt"\n\tst "example.com/app/store"\n\t"github.com/x/y/z"\n)\nfunc main() {\n\ts := st.New()\n\tif s != nil && true {\n\t\ts.Put("a{")\n\t}\n\tfmt.Println(z.Q)\n}\n',
      'store/store.go': 'package store\ntype Store struct { m map[string]int }\nfunc New() *Store { return &Store{} }\nfunc (s *Store) Put(k string) { for range s.m { helper() } }\n', 'store/h.go': 'package store\nfunc helper() {}\n'
    });
    assert.deepEqual(edges(r), ['main.go > store/store.go']); assert.deepEqual(callees(r, 'main'), ['New', 'Store.Put']); assert.deepEqual(callees(r, 'Store.Put'), ['helper']);
    assert.equal(fn(r, 'main').cx, 3); assert.deepEqual(r.externals.map(e => e.name).sort(), ['fmt', 'github.com/x/y']);
  },
  async 'Rust'() {
    const r = await run({
      'src/main.rs': 'mod net;\nmod cfg;\nuse crate::net::{client::Client, server};\nuse std::io;\nfn main() { let c: char = \'{\'; match 1 { 1 => {}, _ => {} } cfg::load(); }\n', 'src/cfg.rs': "pub fn load<'a>(x: &'a str) -> &'a str { if x == \"}\" { x } else { x } }\n",
      'src/net/mod.rs': 'pub mod client;\npub mod server;\n', 'src/net/client.rs': 'use super::server::Srv;\npub struct Client;\nimpl Client { pub fn go(&self, n: u8) { self.stop() } fn stop(&self) {} }\n', 'src/net/server.rs': 'pub struct Srv;\n'
    });
    assert(edges(r).includes('src/net/client.rs > src/net/server.rs')); assert(edges(r).includes('src/main.rs > src/net/client.rs'));
    assert.deepEqual(callees(r, 'Client.go'), ['Client.stop']); assert.equal(fn(r, 'Client.go').params, 1); assert.equal(fn(r, 'load').cx, 2); assert.equal(r.cycles.length, 0); assert.equal(r.unresolved.length, 0);
  },
  async 'PHP, Ruby, C++, Swift'() {
    const r = await run({
      'app/User.php': "<?php\nnamespace App;\nuse App\\Db\\Conn;\nrequire_once __DIR__ . '/boot.php';\nclass User { public function save($a, $b = []) { if ($a && $b) { $this->log(); } Conn::open2(); } private function log() {} }\n", 'app/boot.php': '<?php # don\'t\nfunction boot() { }\n', 'app/Conn.php': '<?php\nnamespace App\\Db;\nclass Conn { static function open2() {} }\n',
      'lib/a.rb': "require_relative 'b'\nrequire 'json'\nclass A < B\n  def run(x, y)\n    return if x\n    [1].each do |i|\n      go(i) unless i\n    end\n  end\n  def go(i) = i\nend\n", 'lib/b.rb': 'class B\n  def zip; end\nend\n',
      'c/main.cpp': '#include "util/str.h"\n#include <vector>\n#define X(a) if (a) {\nnamespace n {\nint Foo::bar(int a, const char* b) const {\n  if (a) { return trim(b); }\n  return 0;\n}\ntemplate <class T> class Q : public Z { void k() { } };\n}\n', 'c/util/str.h': '#pragma once\nstatic int trim(const char* s) { while (*s) { s++; } return 1; }\n',
      's/V.swift': 'import UIKit\nclass V: W { func go(a: Int) { if a > 1 { stop() } } func stop() {} }\n', 's/W.swift': 'class W { init(x: Int) { } }\n'
    });
    const E = edges(r); for (const e of ['app/User.php > app/Conn.php', 'app/User.php > app/boot.php', 'lib/a.rb > lib/b.rb', 'c/main.cpp > c/util/str.h', 's/V.swift > s/W.swift']) assert(E.includes(e), e);
    assert.deepEqual(callees(r, 'User.save'), ['Conn.open2', 'User.log']); assert.equal(fn(r, 'User.save').cx, 3);
    assert.deepEqual(callees(r, 'A.run'), ['A.go']); assert.deepEqual([fn(r, 'A.run').cx, fn(r, 'A.run').end], [3, 9]);
    assert.deepEqual(callees(r, 'Foo.bar'), ['trim']); assert.equal(fn(r, 'Foo.bar').params, 2); fn(r, 'Q.k');
    assert.deepEqual(callees(r, 'V.go'), ['V.stop']);
  },
  async 'HTML and CSS, hostile names'() {
    const r = await run({ 'index.html': '<link rel="stylesheet" href="css/a.css"><script src="https://cdn.x.io/a.js"></script><script src="js/constructor.js"></script>', 'css/a.css': '@import "b";', 'css/b.css': 'a{}',
      'js/constructor.js': 'import { toString } from "./__proto__.js"; toString(); constructor(); export function hasOwnProperty() { valueOf(); }', 'js/__proto__.js': 'export function toString() {}' });
    assert.deepEqual(edges(r), ['css/a.css > css/b.css', 'index.html > css/a.css', 'index.html > js/constructor.js', 'js/constructor.js > js/__proto__.js']);
  }
};
for (const [name, t] of Object.entries(tests)) test(name, t);
