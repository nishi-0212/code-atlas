/* Codebase analyzer. Runs in the browser and in Node (for tests).
   No network access. The only dependency is @babel/parser. */
import * as BabelParser from '@babel/parser';

const LANGS = {
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  vue: 'Vue', svelte: 'Svelte', py: 'Python', pyw: 'Python', java: 'Java', kt: 'Kotlin', kts: 'Kotlin',
  cs: 'C#', go: 'Go', rs: 'Rust', php: 'PHP', rb: 'Ruby', swift: 'Swift',
  c: 'C', h: 'C', cpp: 'C++', cc: 'C++', cxx: 'C++', hpp: 'C++', hh: 'C++', hxx: 'C++',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'CSS', sass: 'CSS', less: 'CSS'
};
const JS_LANGS = new Set(['JavaScript', 'TypeScript', 'Vue', 'Svelte']);
const IGNORED_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', 'target', 'vendor', 'coverage', 'venv', '.venv', 'env',
  '__pycache__', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', '.idea', '.vscode', '.gradle', '.tox', '.mypy_cache', '.pytest_cache',
  'site-packages', 'bower_components', 'obj', 'Pods', '.terraform', '__MACOSX']);
const MANIFESTS = /(^|\/)(package\.json|[tj]sconfig[\w.-]*\.json|go\.mod|readme(\.md|\.txt|\.rst)?)$/i;
const MAX_BYTES = 1.5 * 1024 * 1024;

const base = p => p.slice(p.lastIndexOf('/') + 1);
const ext = p => { const b = base(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : ''; };
const dir = p => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
/* Joins and normalises. Returns null when the path climbs out of the project. */
const join = (a, b) => {
  const out = [];
  for (const s of (a ? a + '/' + b : b).split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..') { if (!out.length) return null; out.pop(); } else out.push(s);
  }
  return out.join('/');
};
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const langOf = p => own(LANGS, ext(p)) ? LANGS[ext(p)] : null;
const isIgnored = p => p.split('/').slice(0, -1).find(s => IGNORED_DIRS.has(s)) || null;
const wantsText = p => !!langOf(p) || MANIFESTS.test(p);

/* Lets the page repaint. Timers would do, but browsers slow them to one per second in background tabs. */
const pause = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

/* ---------- text helpers ---------- */
function lineIndex(text) {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return off => {
    let a = 0, b = starts.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= off) a = m; else b = m - 1; }
    return a + 1;
  };
}
/* Blanks out comments (and, in `code`, strings too) while keeping every offset and newline in place. */
function mask(text, lang) {
  const hash = lang === 'Python' || lang === 'Ruby' || lang === 'PHP';
  const slash = lang !== 'Python' && lang !== 'Ruby';
  const triple = ['Python', 'Kotlin', 'Java', 'Swift', 'C#'].includes(lang);
  const n = text.length, cuts = []; // [start, end, isComment], in order
  const wipe = (a, b) => { if (b > a) cuts.push([a, Math.min(b, n), false]); };
  const comment = (a, b) => { cuts.push([a, b, true]); return b; };
  let i = 0;
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if ((slash && c === '/' && d === '/') || (hash && c === '#' && !(lang === 'PHP' && d === '['))) {
      const e = text.indexOf('\n', i); i = comment(i, e < 0 ? n : e); continue;
    }
    if (slash && c === '/' && d === '*') {
      const e = text.indexOf('*/', i + 2); i = comment(i, e < 0 ? n : e + 2); continue;
    }
    if (lang === 'Ruby' && c === '=' && (i === 0 || text[i - 1] === '\n') && text.startsWith('=begin', i)) {
      const e = text.indexOf('\n=end', i); i = comment(i, e < 0 ? n : e + 5); continue;
    }
    if (c === '"' || c === "'" || (c === '`' && (lang === 'Go' || lang === 'Kotlin'))) {
      const q3 = c + c + c;
      if (triple && text.startsWith(q3, i) && (c === '"' || lang === 'Python')) {
        let e = i + 3;
        while (e < n && !text.startsWith(q3, e)) e += text[e] === '\\' ? 2 : 1;
        e = Math.min(n, e + 3); wipe(i + 1, e - 1); i = e; continue;
      }
      // Rust lifetimes ('a) and C++ digit separators (1'000) are not strings.
      if (c === "'" && lang === 'Rust' && !/^'(\\[^\n]{1,10}?|[^'\\\n]{1,2})'/.test(text.slice(i, i + 14))) { i++; continue; }
      if (c === "'" && (lang === 'C' || lang === 'C++') && /[0-9a-fA-F]/.test(text[i - 1] || '')) { i++; continue; }
      const verbatim = lang === 'C#' && c === '"' && (text[i - 1] === '@' || (text[i - 1] === '$' && text[i - 2] === '@'));
      const multi = c === '`' || verbatim || (c === '"' && lang === 'Rust') || (['PHP', 'Ruby'].includes(lang) && text.slice(i + 1, i + 4000).includes(c));
      let e = i + 1;
      while (e < n) {
        if (text[e] === '\\' && c !== '`' && !verbatim) { e += 2; continue; }
        if (text[e] === c) { if (verbatim && text[e + 1] === c) { e += 2; continue; } break; }
        if (text[e] === '\n' && !multi) break;
        e++;
      }
      wipe(i + 1, e); i = e + 1; continue;
    }
    i++;
  }
  const build = list => {
    const out = []; let pos = 0;
    for (const [a, b] of list) { out.push(text.slice(pos, a), text.slice(a, b).replace(/[^\n]+/g, s => ' '.repeat(s.length))); pos = b; }
    return out.join('') + text.slice(pos);
  };
  return { code: build(cuts), noComments: build(cuts.filter(c => c[2])) };
}
function countLines(text, codeText) {
  const total = text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0;
  let loc = 0;
  for (const l of codeText.split('\n')) if (l.trim()) loc++;
  return { lines: total, loc };
}
/* Splits on commas that are not inside brackets. */
function splitTop(s) {
  const out = []; let d = 0, cur = '';
  for (const ch of s) {
    if ('([{<'.includes(ch)) d++; else if (')]}>'.includes(ch)) d--;
    if (ch === ',' && d <= 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
const fnRec = o => Object.assign({ name: '?', cls: null, line: 1, end: 1, params: 0, cx: 1, depth: 0, kind: 'function', exported: false, calls: [] }, o);
const newResult = () => ({ imports: [], functions: [], classes: [], bindings: {}, reexports: [], exportsMap: {}, loc: 0, ns: '', masked: '' });

/* ---------- JavaScript / TypeScript: full syntax tree through Babel ---------- */
const FN = /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod)$/;
const NEST = /^(IfStatement|ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement|SwitchStatement|TryStatement)$/;
const AST_SKIP = new Set(['loc', 'start', 'end', 'leadingComments', 'trailingComments', 'innerComments', 'extra', 'errors', 'tokens', 'comments']);

function calleeName(c) {
  if (!c) return '';
  if (c.type === 'Identifier') return c.name;
  if (c.type === 'ThisExpression') return 'this';
  if (c.type === 'Super') return 'super';
  if (/MemberExpression$/.test(c.type) && !c.computed) {
    const p = c.property;
    return (calleeName(c.object) || '?') + '.' + // '?' marks an object that has no simple name, as in a().b()
       (p.type === 'PrivateName' ? '#' + p.id.name : p.name || '');
  }
  return '';
}
function keyName(k) {
  if (!k) return '?';
  if (k.type === 'PrivateName') return '#' + k.id.name;
  return k.name || (k.value !== undefined ? String(k.value) : '[computed]');
}
function analyzeJs(file, Babel) {
  let src = file.text;
  const e = ext(file.path);
  let ts = /^[mc]?tsx?$/.test(e);
  if (e === 'vue' || e === 'svelte') {
    // Keep only the <script> bodies; the rest becomes blank so line numbers stay correct.
    const blank = s => s.replace(/[^\n]/g, ' '), re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let out = '', last = 0, m;
    while ((m = re.exec(src))) {
      if (/lang\s*=\s*["']tsx?["']/.test(m[1])) ts = true;
      const s = m.index + m[0].indexOf('>') + 1;
      out += blank(src.slice(last, s)) + m[2]; last = s + m[2].length;
    }
    src = out + blank(src.slice(last));
  }
  const tsPlugin = ['typescript', { dts: /\.d\.[mc]?ts$/.test(file.path) }];
  const tries = ts ? [[tsPlugin, ...(e === 'tsx' ? ['jsx'] : []), 'decorators-legacy', 'decoratorAutoAccessors']]
                   : [['jsx', 'decorators-legacy'], ['jsx', 'flow', 'decorators-legacy']];
  let ast, err;
  for (const plugins of tries) {
    try {
      ast = Babel.parse(src, { sourceType: 'unambiguous', errorRecovery: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true,
        allowImportExportEverywhere: true, allowUndeclaredExports: true, allowSuperOutsideMethod: true, plugins });
      break;
    } catch (x) { err = err || x; }
  }
  if (!ast) throw err;

  const r = newResult();
  const moduleFn = fnRec({ name: '(top level)', kind: 'module', end: src.split('\n').length });
  const addImport = (spec, node, kind) => r.imports.push({ spec, line: node.loc.start.line, kind });
  const call = (n, node, st) => { if (n) st.fn.calls.push({ n, line: node.loc.start.line, cls: st.cls }); };

  function enterFunction(node, parent, key, st, hint) {
    let name = null, kind = 'function', cls = null;
    if (node.type === 'ClassMethod' || node.type === 'ClassPrivateMethod') {
      name = keyName(node.key); kind = node.kind === 'constructor' ? 'constructor' : 'method'; cls = st.cls;
    } else if (node.type === 'ObjectMethod') { name = keyName(node.key); kind = 'method'; }
    else if (node.id) name = node.id.name;
    else if (hint) { name = hint.name; if (hint.cls) { cls = hint.cls; kind = 'method'; } }
    else if (key === 'declaration') name = 'default';
    if (!name && st.fn === moduleFn) {
      kind = 'callback';
      name = parent && /Call|New/.test(parent.type) ? (calleeName(parent.callee).replace(/^\?\./, '') || 'anonymous') + '() callback' : 'anonymous';
    }
    if (!name) return st; // unnamed inline callbacks count towards the function that contains them
    const f = fnRec({ name, kind, cls, line: node.loc.start.line, end: node.loc.end.line, params: node.params.length });
    r.functions.push(f);
    return { fn: f, cls: st.cls, depth: 0 };
  }
  function recordExports(node) {
    const typeOnly = node.exportKind === 'type' ? 'type' : 'static';
    if (node.source) addImport(node.source.value, node, typeOnly);
    for (const s of node.specifiers || []) {
      const out = s.exported && (s.exported.name || s.exported.value);
      if (node.source) r.reexports.push({ spec: node.source.value, name: out, from: s.local ? s.local.name || s.local.value : '*' });
      else if (s.local) r.exportsMap[out] = s.local.name;
    }
    const d = node.declaration;
    if (!d) return;
    if (d.id && d.id.name) r.exportsMap[d.id.name] = d.id.name;
    for (const v of d.declarations || []) if (v.id.type === 'Identifier') r.exportsMap[v.id.name] = v.id.name;
  }
  function recordCjsExport(node) {
    const l = calleeName(node.left), v = node.right;
    if (l === 'module.exports') {
      if (v.type === 'ObjectExpression') for (const p of v.properties) {
        if (p.type === 'ObjectProperty') r.exportsMap[keyName(p.key)] = p.value.type === 'Identifier' ? p.value.name : keyName(p.key);
        else if (p.type === 'ObjectMethod') r.exportsMap[keyName(p.key)] = keyName(p.key);
      } else r.exportsMap.default = v.type === 'Identifier' ? v.name : (v.id && v.id.name) || 'module.exports';
    } else {
      const m = /^(?:module\.)?exports\.([\w$]+)$/.exec(l);
      if (m) r.exportsMap[m[1]] = v.type === 'Identifier' ? v.name : m[1];
    }
  }
  function recordCall(node, parent, st) {
    const c = node.callee, a = node.arguments[0], isStr = a && a.type === 'StringLiteral';
    if (c.type === 'Import') { if (isStr) addImport(a.value, node, 'lazy'); return; }
    if (c.type === 'Identifier' && c.name === 'require' && isStr) {
      addImport(a.value, node, st.fn === moduleFn ? 'static' : 'lazy');
      if (parent && parent.type === 'VariableDeclarator') {
        if (parent.id.type === 'Identifier') r.bindings[parent.id.name] = { spec: a.value, name: '*', cjs: true };
        else if (parent.id.type === 'ObjectPattern') for (const p of parent.id.properties)
          if (p.type === 'ObjectProperty' && p.value.type === 'Identifier') r.bindings[p.value.name] = { spec: a.value, name: keyName(p.key) };
      }
      return;
    }
    call(calleeName(c), node, st);
  }
  function walk(node, parent, key, st, hint) {
    const t = node.type;
    if (/^TS(Type|Interface|.*Keyword|.*Type$)/.test(t) && t !== 'TSTypeAssertion') return;
    let next = st;
    if (FN.test(t)) { if (!node.body) return; next = enterFunction(node, parent, key, st, hint); }
    switch (t) {
      case 'ImportDeclaration': {
        const isType = k => k === 'type' || k === 'typeof';
        const typeOnly = isType(node.importKind) || (node.specifiers.length > 0 && node.specifiers.every(s => isType(s.importKind)));
        addImport(node.source.value, node, typeOnly ? 'type' : 'static');
        for (const s of node.specifiers) r.bindings[s.local.name] = { spec: node.source.value,
          name: s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : s.imported.name || s.imported.value };
        return;
      }
      case 'ExportAllDeclaration':
        addImport(node.source.value, node, node.exportKind === 'type' ? 'type' : 'static');
        r.reexports.push({ spec: node.source.value, star: true });
        return;
      case 'ExportNamedDeclaration': recordExports(node); break;
      case 'ExportDefaultDeclaration': {
        const d = node.declaration;
        r.exportsMap.default = d.type === 'Identifier' ? d.name : (d.id && d.id.name) || 'default';
        break;
      }
      case 'TSImportEqualsDeclaration':
        if (node.moduleReference.type === 'TSExternalModuleReference') {
          const spec = node.moduleReference.expression.value;
          addImport(spec, node, 'static'); r.bindings[node.id.name] = { spec, name: '*', cjs: true };
        }
        return;
      case 'ClassDeclaration': case 'ClassExpression': {
        const name = (node.id && node.id.name) || (hint && hint.name) || (key === 'declaration' ? 'default' : 'anonymous class');
        r.classes.push({ name, line: node.loc.start.line, end: node.loc.end.line, parent: calleeName(node.superClass) || null });
        next = { ...st, cls: name };
        break;
      }
      case 'ImportExpression': if (node.source.type === 'StringLiteral') addImport(node.source.value, node, 'lazy'); break;
      case 'CallExpression': case 'OptionalCallExpression': case 'NewExpression': recordCall(node, parent, st); break;
      case 'JSXOpeningElement': {
        const j = x => x.type === 'JSXIdentifier' ? x.name : x.type === 'JSXMemberExpression' ? j(x.object) + '.' + x.property.name : '';
        const n = j(node.name); if (/^[A-Z]|\./.test(n)) call(n, node, st);
        break;
      }
      case 'AssignmentExpression':
        recordCjsExport(node); if (/^(\?\?|\|\||&&)=$/.test(node.operator)) st.fn.cx++; break;
      case 'IfStatement': case 'ConditionalExpression': case 'ForStatement': case 'ForInStatement': case 'ForOfStatement':
      case 'WhileStatement': case 'DoWhileStatement': case 'CatchClause': case 'LogicalExpression': st.fn.cx++; break;
      case 'SwitchCase': if (node.test) st.fn.cx++; break;
    }
    if (NEST.test(t) && !(t === 'IfStatement' && key === 'alternate')) {
      next = { ...next, depth: next.depth + 1 };
      next.fn.depth = Math.max(next.fn.depth, next.depth);
    }
    for (const k in node) {
      if (AST_SKIP.has(k)) continue;
      const v = node[k];
      if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') walk(x, node, k, next); continue; }
      if (!v || typeof v.type !== 'string') continue;
      const wrapped = v.type === 'CallExpression' && v.arguments.length > 0 && FN.test(v.arguments[0].type) && /(memo|forwardRef|useCallback|debounce|throttle)$/i.test(calleeName(v.callee));
      let h;
      if (FN.test(v.type) || v.type === 'ClassExpression' || wrapped) {
        if (t === 'VariableDeclarator' && node.id.type === 'Identifier') h = { name: node.id.name };
        else if (t === 'AssignmentExpression' && k === 'right') { const n = calleeName(node.left); if (n) h = { name: n === 'module.exports' ? n : n.split('.').pop() }; }
        else if (t === 'ObjectProperty' && k === 'value') h = { name: keyName(node.key) };
        else if (/^Class(Private)?Property$/.test(t) && k === 'value') h = { name: keyName(node.key), cls: st.cls };
      }
      if (wrapped && h) { for (const a of v.arguments) walk(a, v, 'arguments', next, FN.test(a.type) ? h : undefined); }
      else walk(v, node, k, next, h);
    }
  }
  walk(ast.program, null, null, { fn: moduleFn, cls: null, depth: 0 });

  const exported = new Set(Object.values(r.exportsMap));
  for (const f of r.functions) f.exported = !f.cls && exported.has(f.name);
  r.moduleFn = moduleFn;
  let pos = 0, clean = '';
  for (const c of ast.comments || []) { clean += src.slice(pos, c.start) + src.slice(c.start, c.end).replace(/[^\n]/g, ''); pos = c.end; }
  r.loc = countLines(src, clean + src.slice(pos)).loc;
  r.warning = ast.errors && ast.errors.length ? ast.errors[0].message : null;
  return r;
}

/* ---------- Python ---------- */
const PY_WORDS = /^(if|elif|for|while|and|or|not|in|is|return|yield|lambda|print|with|assert|del|raise|except|await|else|match|case|import|from)$/;
function analyzePython(file) {
  const { code } = mask(file.text, 'Python'), lines = code.split('\n'), r = newResult();
  r.loc = countLines(file.text, code).loc;
  const moduleFn = fnRec({ name: '(top level)', kind: 'module', end: lines.length });
  const stack = []; // open def and class blocks
  const top = () => stack[stack.length - 1];
  let lastLine = 0, typeBlock = -1;

  function measure(s, scope, indent, line) {
    const f = scope ? scope.rec : moduleFn;
    f.cx += (s.match(/\b(if|elif|for|while|except|and|or)\b/g) || []).length + (/^case\s+(?!_\s*:)[\s\S]*:/.test(s) ? 1 : 0);
    if (scope) {
      while (scope.blocks.length && scope.blocks[scope.blocks.length - 1] >= indent) scope.blocks.pop();
      if (/^(async\s+)?(if|elif|else|for|while|with|try|except|finally|match)\b/.test(s)) { scope.blocks.push(indent); f.depth = Math.max(f.depth, scope.blocks.length); }
    }
    const outer = [...stack].reverse().find(x => !x.isFn), cls = outer ? outer.rec.name : null;
    for (const m of s.matchAll(/(?<![\w.])([A-Za-z_]\w*(?:\s*\.\s*\w+)*)\s*\(/g)) {
      const n = m[1].replace(/\s/g, '').replace(/^(self|cls)\./, 'this.');
      if (!PY_WORDS.test(n)) f.calls.push({ n, line, cls });
    }
    if (/\bsuper\(\)\s*\.\s*(\w+)/.test(s)) f.calls.push({ n: 'super.' + /\bsuper\(\)\s*\.\s*(\w+)/.exec(s)[1], line, cls });
  }
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    // Join continuation lines into one logical line.
    const start = i; let bal = 0;
    const count = s => { for (const ch of s) { if ('([{'.includes(ch)) bal++; else if (')]}'.includes(ch)) bal--; } };
    count(lines[i]);
    const continued = s => { const x = s.trimEnd(); return x.endsWith('\\') ? x.slice(0, -1) : null; };
    const parts = [lines[i]];
    for (let c; ((c = continued(lines[i])) !== null || bal > 0) && i + 1 < lines.length;) {
      if (c !== null) parts[parts.length - 1] = c;
      parts.push(lines[++i]); count(lines[i]);
    }
    const logical = parts.join('\n');
    const indent = /^[ \t]*/.exec(logical)[0].replace(/\t/g, '        ').length, s = logical.trim();
    while (stack.length && top().indent >= indent) stack.pop().rec.end = lastLine;
    if (typeBlock >= 0 && indent <= typeBlock) typeBlock = -1;
    lastLine = i + 1;
    const scope = [...stack].reverse().find(x => x.isFn), inClass = top() && !top().isFn ? top().rec.name : null;
    let m;
    if ((m = /^(?:async\s+)?def\s+(\w+)\s*(?:\[[^\]]*\])?\s*\(/.exec(s))) {
      const open = m[0].length - 1; let d = 0, j = open;
      for (; j < s.length; j++) { if ('([{'.includes(s[j])) d++; else if (')]}'.includes(s[j]) && --d === 0) break; }
      const params = splitTop(s.slice(open + 1, j)).filter(p => p.trim() && !/^(self|cls|\*|\/)$/.test(p.trim())).length;
      const rec = fnRec({ name: m[1], cls: inClass, kind: inClass ? (m[1] === '__init__' ? 'constructor' : 'method') : 'function',
        line: start + 1, end: i + 1, params, exported: !stack.length && !m[1].startsWith('_') });
      r.functions.push(rec); stack.push({ indent, rec, isFn: true, blocks: [] });
      const tail = s.slice(j + 1).replace(/^[^:]*:/, ''); if (tail.trim()) measure(tail.trim(), top(), indent + 1, start + 1);
      continue;
    }
    if ((m = /^class\s+(\w+)\s*(?:\[[^\]]*\])?\s*(?:\(([\s\S]*?)\))?\s*:/.exec(s))) {
      const parent = m[2] ? splitTop(m[2]).map(x => x.trim()).find(x => x && !x.includes('=')) || null : null;
      const rec = { name: m[1], line: start + 1, end: i + 1, parent };
      r.classes.push(rec); stack.push({ indent, rec, isFn: false });
      continue;
    }
    if (/^if\s+(typing\.)?TYPE_CHECKING\s*:/.test(s)) typeBlock = indent;
    const kind = typeBlock >= 0 && indent > typeBlock ? 'type' : scope ? 'lazy' : 'static';
    if ((m = /^from\s+(\.*)\s*([\w.]*)\s*import\s*([\s\S]+)/.exec(s)) && (m[1] || m[2])) {
      const spec = m[1] + m[2];
      const names = m[3].replace(/[()]/g, ' ').split(',').map(x => x.trim().split(/\s+as\s+/)).filter(x => x[0]);
      r.imports.push({ spec, names: names.map(x => x[0]), line: start + 1, kind });
      for (const [n, a] of names) r.bindings[a || n] = { spec, name: n };
      continue;
    }
    if ((m = /^import\s+([\s\S]+)/.exec(s))) {
      for (const part of m[1].split(',')) {
        const [n, a] = part.trim().split(/\s+as\s+/); if (!/^[\w.]+$/.test(n)) continue;
        r.imports.push({ spec: n, line: start + 1, kind }); r.bindings[a || n] = { spec: n, name: '*' };
      }
      continue;
    }
    measure(s, scope, indent, start + 1);
  }
  while (stack.length) stack.pop().rec.end = lastLine;
  r.moduleFn = moduleFn;
  return r;
}

/* ---------- Curly-brace languages: block scanner ---------- */
const CONTROL = new Set(('if for foreach while switch catch return new else do try using lock fixed synchronized when match sizeof typeof ' +
  'defined elseif throw await guard where assert in and or not base this super').split(' '));
const DECISION = {
  default: /\b(if|for|foreach|while|case|catch)\b|&&|\|\||\s\?\s/g,
  'C#': /\b(if|for|foreach|while|case|catch)\b|&&|\|\||\?\?|\s\?\s/g,
  PHP: /\b(if|elseif|for|foreach|while|case|catch)\b|&&|\|\||\?\?|\s\?\s/g,
  Go: /\b(if|for|case)\b|&&|\|\|/g,
  Rust: /\b(if|for|while)\b|&&|\|\||=>/g,
  Kotlin: /\b(if|for|while|catch)\b|&&|\|\||\?:|->/g,
  Swift: /\b(if|for|while|case|catch|guard)\b|&&|\|\||\?\?|\s\?\s/g
};
const TYPE_HEAD = /\b(class|interface|struct|enum|trait|impl|object|record|union|protocol|extension|actor)\b\s*(?:class\s+|struct\s+)?(?:<[^{]*?>\s*)?([\w:]+)/;
const FUNC_HEAD = {
  Go: /\bfunc\s*(?:\(\s*\w*\s*\*?\s*(\w+)[^)]*\)\s*)?(\w+)\s*(?:\[[^\]]*\])?\s*\(/,
  Rust: /\bfn\s+()(\w+)/,
  Kotlin: /\bfun\s+(?:<[^>]*>\s*)?(?:(\w+)(?:<[^>]*>)?\??\.)?(\w+)\s*\(/,
  PHP: /\bfunction\s+()&?\s*(\w+)\s*\(/,
  Swift: /\b(?:func\s+()(\w+)|()(init|deinit)\b)/
};
const CALL_NOISE = /^(func|fn|fun|function|print|println|echo|isset|empty|array|list|len|append|make|panic|var|let|init)$/;

function expandUse(s, pre = '') { // Rust: use a::{b, c::d}
  s = s.trim();
  const b = s.indexOf('{');
  if (b < 0) return [pre + s.replace(/\s+as\s+\w+$/, '').replace(/\s/g, '')];
  return splitTop(s.slice(b + 1, s.lastIndexOf('}'))).flatMap(x => expandUse(x, pre + s.slice(0, b).replace(/\s/g, '')));
}
function braceImports(lang, code, noComments, at, r) {
  let m;
  const imp = (m, spec, kind = 'static', extra) => r.imports.push({ spec, line: at(m.index + Math.max(0, m[0].search(/\S/))), kind, ...extra });
  if (lang === 'Java' || lang === 'Kotlin') {
    if ((m = /^\s*package\s+([\w.]+)/m.exec(code))) r.ns = m[1];
    for (m of code.matchAll(/^[ \t]*import\s+(static\s+)?([\w.]+(?:\.\*)?)/gm)) imp(m, m[2], 'static', { stat: !!m[1] });
  } else if (lang === 'C#') {
    if ((m = /\bnamespace\s+([\w.]+)/.exec(code))) r.ns = m[1];
    for (m of code.matchAll(/^[ \t]*(?:global\s+)?using\s+(static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;/gm)) imp(m, m[2], 'static', { stat: !!m[1] });
  } else if (lang === 'PHP') {
    if ((m = /\bnamespace\s+([\w\\]+)/.exec(code))) r.ns = m[1];
    for (m of code.matchAll(/^[ \t]*use\s+(?:function\s+|const\s+)?\\?([\w\\]+)(?:\{([^}]*)\})?/gm))
      for (const x of m[2] ? m[2].split(',').map(x => m[1] + x.trim()) : [m[1]]) imp(m, x);
    for (m of noComments.matchAll(/\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*|dirname\(__FILE__\)\s*\.\s*)?['"]([^'"]+)['"]/g)) imp(m, m[1], 'static', { path: true });
  } else if (lang === 'Go') {
    for (const b of noComments.matchAll(/^import\s*(?:\(([\s\S]*?)\)|([^\n]*))/gm)) {
      const body = b[1] !== undefined ? b[1] : b[2], off = b.index + b[0].indexOf(body);
      for (m of body.matchAll(/(?:([\w.]+)\s+)?"([^"]+)"/g)) r.imports.push({ spec: m[2], alias: m[1], line: at(off + m.index), kind: 'static' });
    }
  } else if (lang === 'Rust') {
    for (m of code.matchAll(/^[ \t]*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/gm)) imp(m, m[1], 'implicit', { mod: true });
    for (m of code.matchAll(/^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/gm)) for (const p of expandUse(m[1].replace(/\s+/g, ' '))) imp(m, p);
  } else if (lang === 'C' || lang === 'C++') {
    for (m of noComments.matchAll(/^[ \t]*#\s*include\s*([<"])([^>"\n]+)[>"]/gm)) imp(m, m[2], 'static', { sys: m[1] === '<' });
  } else if (lang === 'Swift') {
    for (m of code.matchAll(/^[ \t]*(?:@\w+\s+)*import\s+(?:(?:class|struct|func|enum|protocol)\s+)?([\w.]+)/gm)) imp(m, m[1]);
  }
}
function analyzeBraces(file, lang) {
  const { code: masked, noComments } = mask(file.text, lang), at = lineIndex(file.text), r = newResult();
  const isC = lang === 'C' || lang === 'C++', FUNC = FUNC_HEAD[lang];
  // Preprocessor lines would confuse the headers in front of "{".
  const code = isC ? masked.replace(/^[ \t]*#(?:.*\\\n)*.*$/gm, s => s.replace(/[^\n]/g, ' ')) : masked;
  r.loc = countLines(file.text, masked).loc; r.masked = code;
  const moduleFn = r.moduleFn = fnRec({ name: '(top level)', kind: 'module', end: at(file.text.length) });
  braceImports(lang, code, noComments, at, r);

  const stack = [], spans = new Map(); // function -> [bodyStart, bodyEnd]
  const classOf = () => { for (let i = stack.length - 1; i >= 0; i--) if (stack[i].type) return stack[i].type; return null; };
  const fnOf = () => { for (let i = stack.length - 1; i >= 0; i--) { if (stack[i].fn) return stack[i].fn; if (stack[i].type) return null; } return null; };
  const paramsAt = (text, open) => {
    let d = 0, j = open;
    for (; j < text.length; j++) { if (text[j] === '(') d++; else if (text[j] === ')' && --d === 0) break; }
    return { n: splitTop(text.slice(open + 1, j)).filter(p => p.trim() && !/^\s*(&?\s*('\w+\s+)?(mut\s+)?self\b.*|void)\s*$/.test(p)).length, end: j };
  };
  /* Given the text in front of "{", decide whether it declares a function. */
  function findFn(text) {
    if (FUNC) {
      const x = FUNC.exec(text); if (!x) return null;
      const open = text.indexOf('(', x.index + x[0].length - 1);
      return { recv: x[1] || null, name: x[2] || x[4], at: x.index, params: open < 0 ? 0 : paramsAt(text, open).n };
    }
    const blank = s => s.replace(/[^\n]/g, ' ');
    const clean = text.replace(/\[[^\]]*\]/g, blank).replace(/@[\w.]+(\s*\([^()]*(?:\([^()]*\)[^()]*)*\))?/g, blank);
    const i = clean.indexOf('('); if (i < 0) return null;
    const before = clean.slice(0, i); if (/=/.test(before) && !/operator/.test(before)) return null;
    const nm = /([\w~:]+)\s*$/.exec(before); if (!nm) return null;
    const lead = before.slice(0, nm.index), parts = nm[1].split('::'), name = parts.pop();
    if (!name || /^\d/.test(name) || CONTROL.has(nm[1]) || /\b(new|return|throw|else)\s+$/.test(lead) || /\.\s*$/.test(lead)) return null;
    if (!lead.trim() && !parts.length && classOf() !== name.replace('~', '') && !isC) return null;
    const p = paramsAt(text, i); if (lang === 'Java' && /->/.test(clean.slice(p.end))) return null;
    return { recv: parts.filter(Boolean).pop() || null, name, at: Math.max(0, clean.search(/\S/)), params: p.n };
  }
  function addFn(start, text, end, hit) {
    const cls = hit.recv || classOf();
    const isPublic = lang === 'Go' ? /^[A-Z]/.test(hit.name) : lang === 'Rust' ? /\bpub\b/.test(text) : lang === 'Kotlin' ? !/\bprivate\b/.test(text) : /\bpublic\b/.test(text);
    const f = fnRec({ name: hit.name, cls, kind: !cls ? 'function' : hit.name === cls || /^(init|__construct)$/.test(hit.name) ? 'constructor' : 'method',
      line: at(start + hit.at), end: at(end), params: hit.params, exported: isPublic });
    r.functions.push(f);
    return f;
  }
  function typeHeader(head, bound) {
    if (lang === 'Go') {
      const m = /\btype\s+(\w+)(?:\[[^\]]*\])?\s+(struct|interface)\s*$/.exec(head);
      return m && { name: m[1], rec: { name: m[1], line: at(bound + m.index), end: 0, parent: null } };
    }
    const ty = TYPE_HEAD.exec(head);
    if (!ty || (FUNC && FUNC.test(head)) || (isC && /\w\s*\(/.test(head.slice(ty.index).split(':')[0])) || /=/.test(head.slice(0, ty.index))) return null;
    const impl = /\bimpl\b.*\bfor\s+(?:\w+::)*(\w+)/s.exec(head), name = impl ? impl[1] : ty[2].split(':')[0];
    if (ty[1] === 'impl' || ty[1] === 'extension') return { name };
    const tail = head.slice(ty.index);
    const pm = /\b(?:extends|implements)\s+([\w.\\]+)/.exec(tail) || /\w\s*(?:<[^>]*>)?\s*(?:\([^)]*\))?\s*:\s*(?:(?:public|private|protected|virtual)\s+)*([\w.]+)/.exec(tail);
    return { name, rec: { name, line: at(bound + ty.index), end: 0, parent: pm ? pm[1] : null } };
  }
  let bound = 0, parens = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '(') parens++;
    else if (c === ')') parens = Math.max(0, parens - 1);
    else if (c === ';' && parens === 0) {
      if (lang === 'C#' && !fnOf() && classOf()) { // expression-bodied member
        const text = code.slice(bound, i), arrow = text.indexOf('=>');
        if (arrow > 0 && /\)\s*(where[^=]*)?$/.test(text.slice(0, arrow))) {
          const hit = findFn(text.slice(0, arrow)); if (hit) spans.set(addFn(bound, text, i, hit), [bound + arrow, i]);
        }
      }
      bound = i + 1;
    } else if (c === '{') {
      const head = code.slice(bound, i).replace(/\btemplate\s*<[^{}]*?>\s*(?=\w)/g, s => ' '.repeat(s.length));
      const entry = { parens }, ty = typeHeader(head, bound), outer = fnOf();
      parens = 0;
      if (ty) { entry.type = ty.name; if (ty.rec) r.classes.push(entry.rec = ty.rec); }
      else if (!outer || FUNC) { const hit = findFn(head); if (hit) { entry.fn = addFn(bound, head, i, hit); spans.set(entry.fn, [i, i]); } }
      stack.push(entry); bound = i + 1;
      const f = fnOf();
      if (f && !entry.fn && /\b(if|for|foreach|while|switch|try|match|when|select|loop|do|guard)\b/.test(head)) {
        entry.ctl = true; let d = 0;
        for (let k = stack.length - 1; k >= 0 && !stack[k].fn; k--) if (stack[k].ctl) d++;
        f.depth = Math.max(f.depth, d);
      }
    } else if (c === '}') {
      const s = stack.pop();
      if (s) { parens = s.parens; if (s.fn) { s.fn.end = at(i); spans.get(s.fn)[1] = i; } if (s.rec) s.rec.end = at(i); }
      bound = i + 1;
    }
  }
  if (lang === 'Kotlin') for (const m of code.matchAll(/\bfun\s+(?:<[^>]*>\s*)?(?:(\w+)(?:<[^>]*>)?\??\.)?(\w+)\s*\(((?:[^()]|\([^()]*\))*)\)[^={\n]*=(?!=)/g)) {
    const s = m.index + m[0].length; let e = s, d = 0; // "fun f() = expression"
    for (; e < code.length; e++) {
      if ('({['.includes(code[e])) d++; else if (')}]'.includes(code[e])) { if (--d < 0) break; }
      else if (code[e] === '\n' && d === 0 && code.slice(s, e).trim() && !/^\s*(\.|\?|else\b|&&|\|\|)/.test(code.slice(e + 1, e + 60))) break;
    }
    const line = at(m.index), holder = r.classes.filter(c => c.line <= line && c.end >= line).pop();
    const f = fnRec({ name: m[2], cls: m[1] || (holder ? holder.name : null), kind: holder ? 'method' : 'function', line, end: at(Math.min(e, code.length - 1)),
      params: splitTop(m[3]).length, exported: true });
    r.functions.push(f); spans.set(f, [s, Math.min(e, code.length - 1)]);
  }
  // Complexity and calls. Nested functions are removed from the function around them.
  const decision = DECISION[lang] || DECISION.default;
  const CALL = /(?<![\w.$>:\\])((?:\$?[A-Za-z_]\w*!?\s*(?:\.|\?\.|->|::|\\)\s*)*[A-Za-z_]\w*)\s*(?:::)?(?:<[\w\s,.<>?\[\]]{0,80}>)?\s*\(/g;
  const list = [...spans];
  for (const [f, [a, b]] of list) {
    let body = code.slice(a, b + 1);
    for (const [g, [x, y]] of list) if (g !== f && x > a && y <= b) body = body.slice(0, x - a) + ' '.repeat(y - x + 1) + body.slice(y - a + 1);
    f.cx = 1 + (body.match(decision) || []).length;
    for (const x of body.matchAll(CALL)) {
      const n = x[1].replace(/\s/g, '').replace(/\?\.|->|::|\\/g, '.').replace(/^\$/, '').replace(/^(self|Self|static)\./, 'this.');
      if (!CONTROL.has(n) && !CALL_NOISE.test(n)) f.calls.push({ n, line: at(a + x.index), cls: f.cls });
    }
  }
  return r;
}

/* ---------- Ruby ---------- */
function analyzeRuby(file) {
  const { code, noComments } = mask(file.text, 'Ruby'), raw = noComments.split('\n'), lines = code.split('\n'), r = newResult(), stack = [];
  r.loc = countLines(file.text, code).loc;
  const moduleFn = r.moduleFn = fnRec({ name: '(top level)', kind: 'module', end: lines.length });
  lines.forEach((l, i) => {
    const s = l.trim(); let m; if (!s) return;
    if ((m = /^\s*require(_relative)?\s*\(?\s*['"]([^'"]+)['"]/.exec(raw[i]))) { r.imports.push({ spec: m[2], rel: !!m[1], line: i + 1, kind: 'static' }); return; }
    const open = [...stack].reverse(), f = open.find(x => x.fn), c = open.find(x => x.cls), cls = c ? c.cls.name : null, oneLine = /\bend\s*$/.test(s);
    if ((m = /^(?:(?:private|public|protected|private_class_method)\s+)?def\s+(?:self\.)?(\w+[?!=]?)\s*(?:\(([^)]*)\)|([^=;]*))?/.exec(s))) {
      const rec = fnRec({ name: m[1], cls, kind: m[1] === 'initialize' ? 'constructor' : cls ? 'method' : 'function', line: i + 1, end: i + 1, params: splitTop(m[2] || m[3] || '').length, exported: true });
      r.functions.push(rec); if (!oneLine && !/\bdef\s+[\w.?!]+\s*(\([^)]*\))?\s*=\s/.test(s)) stack.push({ fn: rec });
      return;
    }
    if (/^class\s*<</.test(s)) { stack.push({}); return; }
    if ((m = /^(class|module)\s+([\w:]+)(?:\s*<\s*([\w:]+))?/.exec(s))) {
      const rec = { name: m[2].split('::').pop(), line: i + 1, end: i + 1, parent: m[3] || null };
      r.classes.push(rec); if (!oneLine) stack.push({ cls: rec });
      return;
    }
    const t = f ? f.fn : moduleFn;
    t.cx += (s.match(/\b(if|elsif|unless|while|until|for|when|rescue|and|or)\b|&&|\|\||\s\?\s/g) || []).length;
    for (const x of s.matchAll(/(?<![\w.:@])((?:@{0,2}[A-Za-z_]\w*(?:\.|::))*[a-z_]\w*[?!]?)\s*\(/g)) t.calls.push({ n: x[1].replace(/::/g, '.').replace(/^self\./, 'this.'), line: i + 1, cls });
    for (const x of s.matchAll(/\b([A-Z]\w*)\.(\w+)\b(?!\s*\()/g)) t.calls.push({ n: x[1] + '.' + x[2], line: i + 1, cls });
    if (/^(if|unless|while|until|case|begin|for)\b/.test(s) || /=\s*(if|unless|case|begin)\b/.test(s) || /\bdo\b\s*(\|[^|]*\|)?\s*$/.test(s)) {
      stack.push({ ctl: true });
      if (f) { let d = 0; for (let k = stack.length - 1; k >= 0 && !stack[k].fn; k--) if (stack[k].ctl) d++; t.depth = Math.max(t.depth, d); }
    }
    if (/(^|[\s;])end\b(?!\s*[:=])/.test(s)) { const e = stack.pop(), x = e && (e.fn || e.cls); if (x) x.end = i + 1; }
  });
  return r;
}

/* ---------- HTML / CSS ---------- */
function analyzeMarkup(file, lang) {
  const r = newResult(), at = lineIndex(file.text), html = lang === 'HTML';
  const t = file.text.replace(html ? /<!--[\s\S]*?-->/g : /\/\*[\s\S]*?\*\//g, s => s.replace(/[^\n]/g, ' '));
  r.loc = countLines(file.text, t).loc;
  const re = html ? /<(?:script\b[^>]*?\bsrc|link\b(?=[^>]*stylesheet)[^>]*?\bhref)\s*=\s*["']([^"']+)["']/gi : /@(?:import|use|forward)\s+(?:url\()?\s*["']([^"']+)["']/g;
  for (const m of t.matchAll(re)) r.imports.push({ spec: m[1], line: at(m.index), kind: 'static' });
  r.moduleFn = fnRec({ name: '(top level)', kind: 'module' });
  return r;
}

/* ---------- import resolution ---------- */
const NODE_BUILTINS = new Set(('assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https ' +
  'inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder timers tls trace_events tty url util v8 vm wasi worker_threads zlib').split(' '));
const PY_STD = new Set(('__future__ abc argparse array ast asyncio atexit base64 binascii bisect builtins bz2 calendar cmath cmd code codecs collections colorsys compileall concurrent ' +
  'configparser contextlib contextvars copy copyreg cProfile csv ctypes curses dataclasses datetime dbm decimal difflib dis doctest email encodings enum errno faulthandler fcntl filecmp ' +
  'fileinput fnmatch fractions ftplib functools gc getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword ' +
  'linecache locale logging lzma mailbox marshal math mimetypes mmap multiprocessing numbers operator os pathlib pdb pickle pickletools pkgutil platform plistlib poplib posixpath pprint ' +
  'profile pstats pty pwd py_compile queue quopri random re readline reprlib resource runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 ' +
  'ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tarfile telnetlib tempfile termios textwrap threading time timeit tkinter token tokenize tomllib trace ' +
  'traceback tracemalloc tty turtle types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo').split(' '));
const JS_EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte', '.d.ts', '.json',
  '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs', '/index.cjs', '/index.vue', '/index.d.ts'];
const FAMILY = { Java: 'jvm', Kotlin: 'jvm', 'C#': 'cs', PHP: 'php', Swift: 'swift' };

function parseJsonc(t) {
  let out = '', i = 0;
  t = t.replace(/^\uFEFF/, '');
  while (i < t.length) {
    if (t[i] === '"') { let e = i + 1; while (e < t.length && t[e] !== '"') e += t[e] === '\\' ? 2 : 1; out += t.slice(i, e + 1); i = e + 1; }
    else if (t[i] === '/' && t[i + 1] === '/') { const e = t.indexOf('\n', i); i = e < 0 ? t.length : e; }
    else if (t[i] === '/' && t[i + 1] === '*') { const e = t.indexOf('*/', i); i = e < 0 ? t.length : e + 2; }
    else out += t[i++];
  }
  try { const o = JSON.parse(out.replace(/,(\s*[}\]])/g, '$1')); return o && typeof o === 'object' ? o : null; } catch { return null; }
}
const push = (map, k, v) => { const l = map.get(k); if (l) l.push(v); else map.set(k, [v]); };

/* Returns resolve(file, emit). emit(import, result): result is {file}|{files}|{ext,std}|{file:null,local}|{skip}. */
function makeResolver(all, parsed) {
  const paths = new Set(all.map(f => f.path)), has = p => p !== null && paths.has(p), texts = all.filter(f => f.text !== undefined);

  /* JavaScript and TypeScript */
  const tryJs = p => {
    if (p === null) return null;
    for (const e of JS_EXT) { const c = p ? p + e : e.replace(/^\//, ''); if (has(c)) return c; }
    const m = /^(.*)\.([mc]?)jsx?$/.exec(p); // TypeScript sources imported with a .js extension
    if (m) for (const e of ['.' + m[2] + 'ts', '.tsx', '.d.ts']) if (has(m[1] + e)) return m[1] + e;
    return null;
  };
  const configs = texts.filter(f => /(^|\/)[tj]sconfig[\w.-]*\.json$/.test(f.path)).map(f => {
    const o = parseJsonc(f.text), c = o && o.compilerOptions;
    if (!c || (!c.paths && !c.baseUrl)) return null;
    return { dir: dir(f.path), base: join(dir(f.path), String(c.baseUrl || '.')) || '', hasBase: !!c.baseUrl, paths: c.paths || {} };
  }).filter(Boolean).sort((a, b) => b.dir.length - a.dir.length);
  const packages = new Map();
  for (const f of texts) if (base(f.path) === 'package.json') {
    const o = parseJsonc(f.text); if (o && typeof o.name === 'string') packages.set(o.name, { dir: dir(f.path), main: [o.source, o.module, o.main].find(x => typeof x === 'string') });
  }
  function viaConfig(from, spec) {
    for (const c of configs) {
      if (c.dir && !from.startsWith(c.dir + '/')) continue;
      for (const [k, targets] of Object.entries(c.paths)) {
        const star = k.indexOf('*'), pre = star < 0 ? k : k.slice(0, star), post = star < 0 ? '' : k.slice(star + 1);
        if (star < 0 ? spec !== k : !(spec.startsWith(pre) && spec.endsWith(post))) continue;
        const mid = star < 0 ? '' : spec.slice(pre.length, spec.length - post.length);
        for (const t of [].concat(targets)) { const f = tryJs(join(c.base, String(t).replace('*', mid))); if (f) return { file: f }; }
        if (star !== 0) return { file: null, local: true };
      }
      if (c.hasBase) { const f = tryJs(join(c.base, spec)); if (f) return { file: f }; }
    }
    return null;
  }
  function js(from, rawSpec) {
    const spec = rawSpec.replace(/(.)[?#].*$/, '$1');
    if (/^(https?:|data:|virtual:|\/\/)/.test(spec)) return { ext: spec };
    if (spec.startsWith('.')) return { file: tryJs(join(dir(from), spec)), local: true };
    if (spec.startsWith('/')) return { file: tryJs(spec.slice(1)) || tryJs('public' + spec), local: true };
    const c = viaConfig(from, spec); if (c) return c;
    if (spec.startsWith('node:')) return { ext: spec.slice(5).split('/')[0], std: true };
    const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (packages.has(name)) { // another package in the same monorepo
      const p = packages.get(name), sub = spec.slice(name.length + 1), under = x => tryJs(join(p.dir, x));
      const f = sub ? under(sub) || under('src/' + sub) : (p.main && under(p.main)) || under('src/index') || under('index');
      if (f) return { file: f };
    }
    if (/^[@~]\//.test(spec)) { // common "@/": the nearest src folder
      const s = spec.slice(2), up = from.split('/');
      for (let i = up.length - 1; i >= 0; i--) { const d = up.slice(0, i).join('/'), f = tryJs(join(d, 'src/' + s)) || tryJs(join(d, s)); if (f) return { file: f }; }
      return { file: null, local: true };
    }
    if (spec.startsWith('#')) return { file: null, local: true };
    return { ext: name, std: NODE_BUILTINS.has(name) };
  }

  /* Python */
  const pyTry = p => { if (p === null) return null; const i = (p ? p + '/' : '') + '__init__.py'; return p && has(p + '.py') ? p + '.py' : has(i) ? i : null; };
  const tops = [...new Set(all.map(f => f.path.split('/')[0]))].filter(t => !t.includes('.'));
  function py(from, im) {
    const dots = /^\.*/.exec(im.spec)[0].length, tail = im.spec.slice(dots).replace(/\./g, '/');
    let roots = [];
    if (dots) { let d = dir(from); for (let i = 1; i < dots; i++) d = dir(d); roots = [d]; }
    else { const seg = dir(from).split('/').filter(Boolean); for (let i = seg.length; i >= 0; i--) roots.push(seg.slice(0, i).join('/')); roots.push('src', 'lib', ...tops); }
    for (const root of roots) {
      const p = tail ? join(root, tail) : root, hit = pyTry(p), out = new Set();
      for (const n of im.names || []) { const sub = n !== '*' && pyTry(join(p, n)); if (sub) out.add(sub); else if (hit) out.add(hit); }
      if (!im.names && hit) out.add(hit);
      // "import logging" inside logging.py means the standard library, not the file itself.
      if (!dots && out.size === 1 && out.has(from)) continue;
      out.delete(from);
      if (out.size || hit) return { files: [...out] };
    }
    if (dots) return { file: null, local: true };
    const name = im.spec.split('.')[0];
    return { ext: name, std: PY_STD.has(name) };
  }

  /* Java, Kotlin, C#, PHP, Swift: import by type name, so index every declared type */
  const families = {};
  for (const f of parsed) {
    const fam = FAMILY[f.lang]; if (!fam) continue;
    const T = families[fam] = families[fam] || { fq: new Map(), ns: new Map() }, pre = f.ns ? f.ns + (fam === 'php' ? '\\' : '.') : '';
    if (!T.ns.has(f.ns)) T.ns.set(f.ns, new Map());
    for (const c of f.classes) { if (!T.fq.has(pre + c.name)) T.fq.set(pre + c.name, f.path); if (!T.ns.get(f.ns).has(c.name)) T.ns.get(f.ns).set(c.name, f.path); }
    if (fam === 'jvm') for (const fn of f.functions) if (!fn.cls && !T.fq.has(pre + fn.name)) T.fq.set(pre + fn.name, f.path);
  }
  function byType(f, emit) {
    const fam = FAMILY[f.lang], T = families[fam], sep = fam === 'php' ? '\\' : '.', words = new Map(), lineAt = lineIndex(f.masked);
    for (const m of f.masked.matchAll(/[A-Za-z_]\w*/g)) if (!words.has(m[0])) words.set(m[0], m.index);
    const visible = new Map([[f.ns, 0]]);
    if (fam === 'cs') { const s = f.ns.split('.'); while (s.length > 1) { s.pop(); visible.set(s.join('.'), 0); } }
    for (const im of f.imports) {
      if (im.path) { const p = join(dir(f.path), im.spec.replace(/^\//, '')); emit(im, { file: has(p) ? p : has(im.spec) ? im.spec : null, local: true }); continue; }
      const spec = im.spec.replace(/\.\*$/, '');
      const hit = T.fq.get(spec) || (fam === 'jvm' ? T.fq.get(spec.slice(0, Math.max(0, spec.lastIndexOf(sep)))) : null);
      if (hit) emit(im, { file: hit });
      else if (T.ns.has(spec)) { if (!visible.has(spec)) visible.set(spec, im.line); }
      else if ([...T.ns.keys()].some(k => k.startsWith(spec + sep))) continue; // a parent of known namespaces: nothing concrete to link
      else { const s = spec.split(sep), std = /^(java|javax|kotlin|System|Foundation|Swift)$/.test(s[0]); emit(im, { ext: fam === 'jvm' && !std ? s.slice(0, 3).join('.') : s[0], std }); }
    }
    for (const [ns, line] of visible) for (const [name, p] of T.ns.get(ns) || [])
      if (p !== f.path && words.has(name)) emit({ spec: name, line: line || lineAt(words.get(name)), kind: 'static' }, { file: p });
  }

  /* Go: an import names a folder; link to the files in it that define what is used */
  const gomods = texts.filter(f => base(f.path) === 'go.mod').map(f => ({ dir: dir(f.path), name: (/^module\s+(\S+)/m.exec(f.text) || [])[1] })).filter(x => x.name).sort((a, b) => b.name.length - a.name.length);
  const goPkgs = new Map();
  for (const f of parsed) if (f.lang === 'Go' && !/_test\.go$/.test(f.path)) push(goPkgs, dir(f.path), f);
  function go(f, emit) {
    f.goAlias = {};
    for (const im of f.imports) {
      const mod = gomods.find(m => im.spec === m.name || im.spec.startsWith(m.name + '/')), seg = im.spec.split('/');
      if (!mod) { const std = !seg[0].includes('.'); emit(im, { ext: std ? im.spec : seg.slice(0, 3).join('/'), std }); continue; }
      const files = goPkgs.get(join(mod.dir, im.spec.slice(mod.name.length + 1) || '.')) || [];
      if (!files.length) { emit(im, { file: null, local: true }); continue; }
      const pkg = (/^\s*package\s+(\w+)/m.exec(files[0].masked) || [])[1], alias = im.alias && !/^[_.]$/.test(im.alias) ? im.alias : pkg || base(im.spec);
      const used = new Set([...f.masked.matchAll(new RegExp('\\b' + alias.replace(/\W/g, '\\$&') + '\\.(\\w+)', 'g'))].map(m => m[1]));
      const hits = files.filter(g => g.functions.some(x => !x.cls && used.has(x.name)) || g.classes.some(c => used.has(c.name)));
      emit(im, { files: (hits.length ? hits : [files[0]]).map(g => g.path) });
      f.goAlias[alias] = files.map(g => g.path);
    }
  }

  function rust(f, im) {
    const self = /^(mod|lib|main)\.rs$/.test(base(f.path)) ? dir(f.path) : f.path.replace(/\.rs$/, '');
    const t = p => p === null ? null : has(p + '.rs') ? p + '.rs' : has(p + '/mod.rs') ? p + '/mod.rs' : null;
    if (im.mod) return { file: t(join(self, im.spec)), local: true };
    const s = im.spec.split('::').filter(Boolean), seg = f.path.split('/'), si = seg.lastIndexOf('src');
    const crate = si >= 0 ? seg.slice(0, si + 1).join('/') : dir(f.path);
    let cur = self;
    if (s[0] === 'crate') { cur = crate; s.shift(); } else if (s[0] === 'self') s.shift();
    else if (s[0] === 'super') while (s[0] === 'super') { cur = dir(cur); s.shift(); }
    else if (!t(join(self, s[0] || '?'))) return s[0] ? { ext: s[0], std: /^(std|core|alloc)$/.test(s[0]) } : { skip: true };
    let best = null, at = cur;
    for (const x of s) { at = join(at, x); if (t(at)) best = t(at); }
    if (!best) best = t(cur) || ['lib.rs', 'main.rs'].map(n => join(cur, n)).find(has) || null; // an item in the module itself
    return !best || best === f.path ? { skip: true } : { file: best };
  }
  const byName = new Map(); for (const p of paths) push(byName, base(p), p);
  const suffix = s => { const c = (byName.get(base(s)) || []).filter(p => p === s || p.endsWith('/' + s)); return c.length === 1 ? c[0] : null; };
  function cInclude(f, im) {
    const p = join(dir(f.path), im.spec), hit = has(p) ? p : suffix(im.spec);
    return hit ? { file: hit } : im.sys ? { ext: im.spec, std: !im.spec.includes('/') } : { file: null, local: true };
  }
  function ruby(f, im) {
    const s = im.spec.endsWith('.rb') ? im.spec : im.spec + '.rb', p = im.rel ? join(dir(f.path), s) : suffix('lib/' + s) || suffix(s);
    return has(p) ? { file: p } : im.rel ? { file: null, local: true } : { ext: im.spec.split('/')[0] };
  }
  function markup(f, im) {
    const s = im.spec.replace(/[?#].*$/, ''), host = /^(?:https?:)?\/\/([^/]+)/.exec(s);
    if (host) return { ext: host[1] };
    if (!s || /^(data:|sass:|~)|[{}$<>]/.test(s)) return s.startsWith('~') ? { ext: s.slice(1) } : { skip: true };
    const p = s.startsWith('/') ? s.slice(1) : join(dir(f.path), s); if (p === null) return { file: null, local: true };
    const hit = [p, 'public/' + p, p + '.css', p + '.scss', p + '.sass', p + '.less', join(dir(p), '_' + base(p) + '.scss'), p + '/_index.scss', p + '/index.scss'].find(has);
    return hit ? { file: hit } : s.startsWith('.') || f.lang === 'HTML' ? { file: null, local: true } : { ext: s };
  }
  return function resolve(f, emit) {
    if (FAMILY[f.lang]) return f.failed ? undefined : byType(f, emit);
    if (f.lang === 'Go') return go(f, emit);
    for (const im of f.imports) emit(im,
      JS_LANGS.has(f.lang) ? js(f.path, im.spec) : f.lang === 'Python' ? py(f.path, im) : f.lang === 'Rust' ? rust(f, im)
      : f.lang === 'C' || f.lang === 'C++' ? cInclude(f, im) : f.lang === 'Ruby' ? ruby(f, im) : markup(f, im));
  };
}

/* ---------- graph algorithms ---------- */
function adjacency(edges) { const a = new Map(); for (const e of edges) push(a, e.from, e.to); return a; }
function scc(ids, adj) { // Tarjan's strongly connected components, without recursion
  const idx = new Map(), low = new Map(), on = new Set(), st = [], out = []; let n = 0;
  const open = v => { idx.set(v, n); low.set(v, n++); st.push(v); on.add(v); return [v, 0]; };
  for (const start of ids) {
    if (idx.has(start)) continue;
    const work = [open(start)];
    while (work.length) {
      const frame = work[work.length - 1], v = frame[0], a = adj.get(v) || [];
      if (frame[1] < a.length) {
        const w = a[frame[1]++];
        if (!idx.has(w)) work.push(open(w)); else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
        continue;
      }
      work.pop();
      if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
      if (low.get(v) === idx.get(v)) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v); out.push(c); }
    }
  }
  return out;
}
function shortestLoop(start, adj) { // breadth-first search back to the start
  const prev = new Map(), q = [start];
  for (let i = 0; i < q.length; i++) for (const w of adj.get(q[i]) || []) {
    if (w === start) { const p = [q[i]]; while (p[0] !== start) p.unshift(prev.get(p[0])); return p; }
    if (!prev.has(w)) { prev.set(w, q[i]); q.push(w); }
  }
  return null;
}
function findCycles(nodes, edges) {
  const loose = edges.filter(e => e.kind !== 'implicit'), hard = loose.filter(e => e.kind === 'static');
  const tangled = (ids, es) => scc(ids, adjacency(es)).filter(c => c.length > 1);
  const build = (comp, es, runtime) => {
    const set = new Set(comp), inner = es.filter(e => set.has(e.from) && set.has(e.to)), adj = adjacency(inner), loops = [], seen = new Set();
    for (const v of comp) {
      if (loops.length >= 8) break;
      const p = shortestLoop(v, adj), k = [...p].sort().join('|');
      if (!seen.has(k)) { seen.add(k); loops.push(p); }
    }
    loops.sort((a, b) => a.length - b.length);
    // Repeatedly drop the import whose removal leaves the fewest files tangled.
    const cuts = []; let left = inner;
    while (inner.length <= 150 && cuts.length < 6 && (!cuts.length || cuts[cuts.length - 1].remaining)) {
      let best = null;
      for (const e of left) {
        const rest = left.filter(x => x !== e), remaining = tangled(comp, rest).reduce((s, c) => s + c.length, 0);
        if (!best || remaining < best.remaining) best = { e, rest, remaining };
      }
      cuts.push({ from: best.e.from, to: best.e.to, lines: best.e.lines, remaining: best.remaining }); left = best.rest;
    }
    return { files: comp.sort(), runtime, edges: inner, loops, cuts };
  };
  const hardComps = tangled(nodes, hard), inHard = new Set(hardComps.flat());
  return [...hardComps.map(c => build(c, hard, true)),
    ...tangled(nodes, loose).filter(c => !c.some(x => inHard.has(x))).map(c => build(c, loose, false))]
    .sort((a, b) => b.runtime - a.runtime || b.files.length - a.files.length);
}

/* ---------- role guess, from the path only ---------- */
const ROLES = [
  ['Tests', /(^|\/)(tests?|__tests__|specs?|e2e|cypress)\/|[._-](test|spec)\.\w+$|(^|\/)test_[^/]*\.py$|_test\.(go|py|rb)$|(^|\/)conftest\.py$|Tests?\.(java|kt|cs)$/],
  ['Configuration', /(^|\/)(config|settings?|[\w-]+\.config|conf|setup|gulpfile|gruntfile)(\.\w+)+$|(^|\/)(configs?|settings)\//i],
  ['Interface', /(^|\/)(components?|views?|pages?|screens?|layouts?|templates?|widgets?|ui|frontend|styles?|css)\/|\.(tsx|jsx|vue|svelte|html?|css|scss|less|sass)$/i],
  ['Routes and API', /(^|\/)server\.\w+$|(^|\/)(routes?|routers?|controllers?|api|endpoints?|handlers?|resolvers?|graphql|middlewares?)(\/|\.\w+$)|(controller|router?|routes|handler|middleware|urls)\.\w+$/i],
  ['Data', /(^|\/)(models?|entities|entity|db|database|data|repositor(y|ies)|migrations?|schemas?|dao|stores?|prisma)(\/|\.\w+$)|(model|repository|schema|entity|dao)\.\w+$/i],
  ['Business logic', /(^|\/)(services?|core|domain|logic|usecases?|modules?|features?|lib|business|jobs?|workers?|tasks?)(\/|\.\w+$)|(service|manager|usecase)\.\w+$/i],
  ['Shared helpers', /(^|\/)(utils?|helpers?|common|shared|hooks|types?|interfaces?|constants?|pkg)(\/|\.\w+$)|(utils?|helpers?|types|constants)\.\w+$/i],
  ['Scripts', /(^|\/)(scripts?|bin|tools?|cmd|cli)\//i]
];
const roleOf = p => { for (const [n, re] of ROLES) if (re.test(p)) return n; return 'Other'; };
/* When the path says nothing, the packages a file uses often do. */
const ROLE_BY_PACKAGE = [
  ['Tests', /^(jest|vitest|mocha|chai|pytest|unittest|@testing-library|org\.junit|rspec)\b/],
  ['Interface', /^(react|react-dom|react-native|vue|svelte|solid-js|preact|@angular|lit|next|tkinter|PyQt\d|PySide\d|streamlit|SwiftUI|UIKit|androidx)\b/],
  ['Routes and API', /^(express|fastify|koa|@nestjs|hono|flask|fastapi|django|starlette|aiohttp|sinatra|github\.com\/gin-gonic|net\/http|actix_web|axum)\b/],
  ['Data', /^(mysql2?|pg|sqlite3|better-sqlite3|mongodb|mongoose|redis|ioredis|knex|sequelize|typeorm|@prisma|drizzle-orm|sqlalchemy|psycopg2?|pymongo|database\/sql|sqlx|diesel|java\.sql|pandas)\b/]
];
const ENTRY = /(^|\/)(index|main|app|server|cli|manage|wsgi|asgi|program|application|__main__)\.\w+$/i;

/* ---------- call graph ---------- */
const COMMON_METHODS = new Set(('get set add push pop map filter forEach find join split then catch log toString keys values items update remove delete has size length close open read write ' +
  'send next render format replace append extend index count sort copy clear insert equals hashCode iter unwrap clone len').split(' '));
const BY_NAME = new Set(['Java', 'Kotlin', 'C#', 'Go', 'Rust', 'PHP', 'Swift', 'C', 'C++', 'Ruby']);

function linkCalls(files, byPath) {
  const index = new Map(), all = [], goDirs = new Map();
  for (const f of files) {
    const idx = { fn: new Map(), cls: new Map(), method: new Map(), named: new Map() };
    for (const fn of [...f.functions, f.moduleFn]) {
      fn.file = f.path; fn.id = f.path + '#' + (fn.cls ? fn.cls + '.' : '') + fn.name + ':' + fn.line; fn.callers = new Map(); fn.callees = new Map();
      if (fn.kind === 'module') continue;
      all.push(fn);
      if (fn.cls) { const k = fn.cls + '.' + fn.name; if (!idx.method.has(k)) idx.method.set(k, fn); push(idx.named, fn.name, fn); }
      else if (!idx.fn.has(fn.name)) idx.fn.set(fn.name, fn);
    }
    for (const c of f.classes) idx.cls.set(c.name, c);
    index.set(f.path, idx); if (f.lang === 'Go') push(goDirs, dir(f.path), f.path);
  }
  const ctor = (idx, c) => ['constructor', '__init__', c, '__construct', 'init', 'initialize'].map(n => idx.method.get(c + '.' + n)).find(Boolean) || null;
  /* Finds what `name` means when imported from `path`, following re-exports. */
  function lookup(path, name, seen = new Set()) {
    const f = byPath.get(path), key = path + '|' + name;
    if (!f || seen.has(key) || seen.size > 200) return null;
    seen.add(key);
    const idx = index.get(path), local = own(f.exportsMap, name) ? f.exportsMap[name] : name;
    if (idx.fn.has(local)) return { fn: idx.fn.get(local) };
    if (idx.cls.has(local)) return { cls: local, path, fn: ctor(idx, local) };
    const b = own(f.bindings, local) ? f.bindings[local] : null;
    if (b && b.target) { const r = lookup(b.target, b.name, seen); if (r) return r; }
    for (const x of f.reexports) if (x.target && (x.star || x.name === name)) { const r = lookup(x.target, x.star ? name : x.from, seen); if (r) return r; }
    return null;
  }
  function inClass(path, cls, name, guard = 0) { // includes inherited methods
    const idx = index.get(path); if (!idx || guard > 10) return null;
    const hit = idx.method.get(cls + '.' + name); if (hit) return hit;
    const c = idx.cls.get(cls); if (!c || !c.parent) return null;
    const p = c.parent.split(/[.\\:]+/).pop(); if (p === cls) return null;
    if (idx.cls.has(p)) return inClass(path, p, name, guard + 1);
    for (const d of byPath.get(path).deps) if (index.get(d).cls.has(p)) return inClass(d, p, name, guard + 1);
    return null;
  }
  function target(f, c, idx, near) {
    const parts = c.n.split('.').filter(Boolean), last = parts[parts.length - 1], head = parts[0], byName = BY_NAME.has(f.lang);
    const bind = n => own(f.bindings, n) ? f.bindings[n] : null;
    if (parts.length === 1) {
      const b = bind(head);
      if (b) { const r = b.target && lookup(b.target, b.cjs ? 'default' : b.name); return r && r.fn; }
      if (byName && c.cls) { const m = inClass(f.path, c.cls, head); if (m) return m; }
      for (const d of byName ? [f.path, ...near] : [f.path]) { const r = lookup(d, head); if (r && r.fn) return r.fn; }
      return null;
    }
    if ((head === 'this' || head === 'super') && parts.length === 2) {
      if (!c.cls) return null;
      if (head === 'this') return inClass(f.path, c.cls, last);
      const k = idx.cls.get(c.cls), p = k && k.parent && k.parent.split(/[.\\:]+/).pop();
      if (!p) return null;
      for (const d of [f.path, ...near]) if (index.get(d).cls.has(p)) return inClass(d, p, last);
      return null;
    }
    const b = bind(parts.slice(0, -1).join('.')) || bind(head);
    if (b) {
      if (!b.target) return null; // a method of an external package
      if (b.name === '*' || b.module) { const r = lookup(b.target, last); if (r) return r.fn; }
      else { const r = lookup(b.target, b.name); if (r && r.cls) { const m = inClass(r.path, r.cls, last); if (m) return m; } }
    } else if (idx.cls.has(head)) { const m = inClass(f.path, head, last); if (m) return m; }
    else if (f.goAlias && f.goAlias[head]) { for (const d of f.goAlias[head]) { const m = index.get(d).fn.get(last); if (m) return m; } return null; }
    else if (byName) for (const d of near) if (index.get(d).cls.has(head)) { const m = inClass(d, head, last); if (m) return m; }
    if (COMMON_METHODS.has(last)) return null;
    // The object's type is unknown: link only when exactly one reachable method has this name.
    const found = [f.path, ...near].flatMap(d => index.get(d).named.get(last) || []);
    return found.length === 1 ? { guess: found[0] } : null;
  }
  let total = 0, linked = 0;
  for (const f of files) {
    const idx = index.get(f.path), near = [...new Set([...(goDirs.get(f.lang === 'Go' ? dir(f.path) : '\0') || []), ...f.deps])].filter(d => d !== f.path);
    for (const fn of [...f.functions, f.moduleFn]) for (const c of fn.calls) {
      total++;
      let to = target(f, c, idx, near); if (!to) continue;
      const guess = !!to.guess; if (guess) to = to.guess;
      linked++;
      const e = fn.callees.get(to.id) || { fn: to, line: c.line, count: 0, guess }; e.count++; e.guess = e.guess && guess; fn.callees.set(to.id, e);
      const r = to.callers.get(fn.id) || { fn, line: c.line, count: 0, guess }; r.count++; r.guess = r.guess && guess; to.callers.set(fn.id, r);
    }
  }
  return { all, total, linked };
}

/* ---------- entry point ---------- */
function analyzeFile(f, lang, Babel) {
  if (JS_LANGS.has(lang)) return analyzeJs(f, Babel);
  if (lang === 'Python') return analyzePython(f);
  if (lang === 'Ruby') return analyzeRuby(f);
  if (lang === 'HTML' || lang === 'CSS') return analyzeMarkup(f, lang);
  return analyzeBraces(f, lang);
}
/* Points each imported name at the file that provides it. */
function bindNames(f, im, targets) {
  const isModule = (t, n) => t.endsWith('/' + n + '.py') || t === n + '.py' || t.endsWith('/' + n + '/__init__.py') || t === n + '/__init__.py';
  for (const b of Object.values(f.bindings)) {
    if (b.spec !== im.spec) continue;
    if (f.lang !== 'Python' || b.name === '*') { b.target = targets[0]; continue; }
    const sub = targets.find(t => isModule(t, b.name));
    if (sub) { b.target = sub; b.module = true; }
    else b.target = targets.find(t => !(im.names || []).some(n => isModule(t, n))) || b.target;
  }
  for (const x of f.reexports) if (x.spec === im.spec) x.target = targets[0];
}
/* input: [{path, size, text?, note?}]. text is present only for files worth reading. */
async function analyze(input, opts = {}) {
  const Babel = opts.babel || BabelParser, progress = opts.onProgress || (() => {});
  const sorted = [...input].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const files = [], problems = [], other = [];
  let last = Date.now();
  for (let i = 0; i < sorted.length; i++) {
    const f = sorted[i], lang = langOf(f.path);
    if (Date.now() - last > 40) { progress(i, sorted.length, f.path); await pause(); last = Date.now(); }
    if (f.note) problems.push({ path: f.path, reason: f.note });
    if (!lang || f.text === undefined) { other.push({ path: f.path, size: f.size }); continue; }
    f.text = f.text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (f.text.length > 20000 && f.text.length / f.text.split('\n').length > 400) {
      problems.push({ path: f.path, reason: 'Looks minified or generated, so it was not analyzed.' }); other.push({ path: f.path, size: f.size }); continue;
    }
    let r;
    try {
      r = analyzeFile(f, lang, Babel);
      if (r.warning) problems.push({ path: f.path, reason: 'Analyzed, but the parser reported: ' + r.warning });
    } catch (e) {
      problems.push({ path: f.path, reason: 'Could not be parsed, so its imports and functions are missing. ' + e.message });
      r = Object.assign(newResult(), { failed: true, loc: countLines(f.text, f.text).loc, moduleFn: fnRec({ name: '(top level)', kind: 'module' }) });
    }
    files.push(Object.assign(r, { path: f.path, lang, text: f.text, size: f.size, lines: countLines(f.text, '').lines, role: roleOf(f.path), deps: new Set(), usedBy: new Set(), externals: new Set() }));
  }
  progress(sorted.length, sorted.length, 'Connecting files'); await pause();

  const byPath = new Map(files.map(f => [f.path, f])), edgeMap = new Map(), extMap = new Map(), unresolved = [];
  const RANK = { static: 3, lazy: 2, type: 1, implicit: 0 }, resolve = makeResolver(sorted, files);
  for (const f of files) resolve(f, (im, res) => {
    if (res.skip) return;
    if (res.ext) {
      f.externals.add(res.ext);
      if (!extMap.has(res.ext)) extMap.set(res.ext, { name: res.ext, std: !!res.std, files: new Set() });
      extMap.get(res.ext).files.add(f.path); return;
    }
    const targets = res.files || (res.file ? [res.file] : []);
    if (!targets.length) { if (!res.files && !isIgnored(join(dir(f.path), im.spec) || '')) unresolved.push({ file: f.path, spec: im.spec, line: im.line }); return; }
    bindNames(f, im, targets);
    for (const t of targets) {
      if (t === f.path || !byPath.has(t)) continue;
      const k = f.path + '\n' + t, e = edgeMap.get(k) || { from: f.path, to: t, kind: im.kind, lines: [] };
      if (RANK[im.kind] > RANK[e.kind]) e.kind = im.kind;
      if (!e.lines.includes(im.line)) e.lines.push(im.line);
      edgeMap.set(k, e); f.deps.add(t); byPath.get(t).usedBy.add(f.path);
    }
  });
  await pause();
  const edges = [...edgeMap.values()], calls = linkCalls(files, byPath), cycles = findCycles(files.map(f => f.path), edges);
  const inCycle = new Set(cycles.flatMap(c => c.files)), entries = new Set();
  const manifests = sorted.filter(f => base(f.path) === 'package.json' && f.text).map(f => ({ dir: dir(f.path), o: parseJsonc(f.text) })).filter(x => x.o);
  for (const { dir: d, o } of manifests)
    for (const v of [o.main, o.module, ...(o.bin && typeof o.bin === 'object' ? Object.values(o.bin) : [o.bin])])
      if (typeof v === 'string') for (const e of JS_EXT) if (byPath.has(join(d, v) + e)) entries.add(join(d, v) + e);
  for (const f of files) {
    if (f.role === 'Other') for (const [role, re] of ROLE_BY_PACKAGE) if ([...f.externals].some(e => re.test(e))) { f.role = role; break; }
    f.cx = f.functions.reduce((s, x) => s + x.cx, 0) + f.moduleFn.cx - 1;
    f.maxCx = f.functions.reduce((s, x) => Math.max(s, x.cx), f.moduleFn.cx);
    f.cyclic = inCycle.has(f.path);
    f.entry = entries.has(f.path) || (!f.usedBy.size && (ENTRY.test(f.path) || f.lang === 'HTML'));
    delete f.masked; delete f.bindings; delete f.goAlias; delete f.reexports;
    for (const x of [...f.functions, f.moduleFn]) delete x.calls;
  }
  const readme = sorted.filter(f => /^readme/i.test(base(f.path)) && f.text).sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];
  const rootPkg = manifests.find(m => !m.dir), sum = k => files.reduce((s, f) => s + f[k], 0);
  return {
    name: opts.name || (rootPkg && rootPkg.o.name) || 'Project',
    files, byPath, edges, cycles, unresolved, problems, other,
    externals: [...extMap.values()].sort((a, b) => b.files.size - a.files.size || (a.name < b.name ? -1 : 1)),
    functions: calls.all, callStats: { total: calls.total, linked: calls.linked },
    readme: readme ? readme.text : '', skipped: opts.skipped || {},
    orphans: files.filter(f => !f.usedBy.size && !f.entry && !f.failed && !['Tests', 'Configuration', 'Scripts'].includes(f.role) && !['HTML', 'CSS'].includes(f.lang)).map(f => f.path),
    totals: { files: files.length, lines: sum('lines'), loc: sum('loc'), functions: calls.all.length, classes: files.reduce((s, f) => s + f.classes.length, 0) }
  };
}
export { analyze, pause, scc, adjacency, findCycles, langOf, isIgnored, wantsText, MAX_BYTES, dir, base, ext };
