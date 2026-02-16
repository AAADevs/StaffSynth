import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const exts = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];
const importRe = /(?:import\s+[^'"`]*?from\s*|export\s+[^'"`]*?from\s*|import\s*\(|require\s*\()\s*['"`]([^'"`]+)['"`]/g;

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (['node_modules', '.git', 'dist', 'build', '.next', '.vite'].includes(name)) continue;
      walk(p, acc);
    } else if (exts.includes(path.extname(name))) {
      acc.push(path.normalize(p));
    }
  }
  return acc;
}

function resolveImport(fromFile, spec) {
  if (!spec) return null;

  const specNoRuntimeExt = spec.replace(/\.js$/i, '');

  if (specNoRuntimeExt.startsWith('@/')) {
    const base = path.join(root, 'client', 'src', specNoRuntimeExt.slice(2));
    const cands = [base, ...exts.map((e) => base + e), ...exts.map((e) => path.join(base, 'index' + e))];
    for (const c of cands) if (fs.existsSync(c)) return path.normalize(c);
    return null;
  }

  if (specNoRuntimeExt.startsWith('.')) {
    const base = path.resolve(path.dirname(fromFile), specNoRuntimeExt);
    const cands = [base, ...exts.map((e) => base + e), ...exts.map((e) => path.join(base, 'index' + e))];
    for (const c of cands) if (fs.existsSync(c)) return path.normalize(c);
    return null;
  }

  if (specNoRuntimeExt.startsWith('server/')) {
    const base = path.join(root, specNoRuntimeExt);
    const cands = [base, ...exts.map((e) => base + e), ...exts.map((e) => path.join(base, 'index' + e))];
    for (const c of cands) if (fs.existsSync(c)) return path.normalize(c);
    return null;
  }

  return null;
}

function rel(p) {
  return path.relative(root, p).replace(/\\/g, '/');
}

const files = [
  ...walk(path.join(root, 'server')),
  ...walk(path.join(root, 'client', 'src')),
];

const fileSet = new Set(files);
const incoming = new Map(files.map((f) => [f, 0]));
const outgoing = new Map(files.map((f) => [f, 0]));
const edges = [];

for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8');
  importRe.lastIndex = 0;
  let m;
  while ((m = importRe.exec(txt))) {
    const resolved = resolveImport(f, m[1]);
    if (resolved && fileSet.has(resolved)) {
      incoming.set(resolved, (incoming.get(resolved) || 0) + 1);
      outgoing.set(f, (outgoing.get(f) || 0) + 1);
      edges.push([f, resolved]);
    }
  }
}

const roots = new Set([
  path.normalize(path.join(root, 'server', 'index.ts')),
  path.normalize(path.join(root, 'server', 'routes.ts')),
  path.normalize(path.join(root, 'client', 'src', 'main.tsx')),
  path.normalize(path.join(root, 'client', 'src', 'App.tsx')),
]);

const zeroIncoming = files
  .filter((f) => (incoming.get(f) || 0) === 0)
  .filter((f) => !roots.has(f))
  .filter((f) => !rel(f).includes('/tests/'))
  .filter((f) => !rel(f).includes('/scripts/'))
  .filter((f) => !rel(f).endsWith('.d.ts'))
  .map(rel)
  .sort();

const wrappers = [];
for (const f of files) {
  const r = rel(f);
  if (!r.startsWith('server/services/') && !r.startsWith('client/src/hooks/')) continue;
  const txt = fs.readFileSync(f, 'utf8');
  const lines = txt.split(/\r?\n/).length;
  const funcCount = (txt.match(/export\s+(async\s+)?function|export\s+const\s+\w+\s*=\s*(async\s*)?\(/g) || []).length;
  const importCount = (txt.match(/\bimport\b/g) || []).length;
  if (lines <= 120 && funcCount <= 4 && importCount > 0) {
    const passThroughSignals = (txt.match(/return\s+[a-zA-Z_$][\w$]*\(/g) || []).length;
    if (passThroughSignals > 0) wrappers.push({ file: r, lines, imports: importCount, funcs: funcCount });
  }
}

const graph = {
  summary: {
    nodes: files.length,
    edges: edges.length,
    zeroIncomingCount: zeroIncoming.length,
    wrapperCandidateCount: wrappers.length,
  },
  zeroIncoming,
  wrapperCandidates: wrappers.sort((a, b) => a.file.localeCompare(b.file)),
};

const outPath = path.join(root, 'AUDIT_DEP_GRAPH.json');
fs.writeFileSync(outPath, JSON.stringify(graph, null, 2));
console.log(`Wrote ${outPath}`);
console.log(JSON.stringify(graph.summary, null, 2));