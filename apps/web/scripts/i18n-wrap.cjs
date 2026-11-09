/**
 * Codemod: wraps Arabic UI text in tr('…') so it can be translated (see src/i18n/index.ts).
 * Run it on new pages; already wrapped text is left alone, so it is safe to run again.
 *
 * Parses each file with the TypeScript compiler API (TypeScript 5.x; the project's TypeScript 7 has no
 * JS API: set TS_PATH to a typescript 5 package), so only real text is touched:
 *   JSX text            <p>نص</p>            → <p>{tr('نص')}</p>
 *   JSX attribute       label="نص"           → label={tr('نص')}
 *   string literal      'نص'                 → tr('نص')
 *   template            `${n} بلاغ`          → tr('{0} بلاغ', n)
 * Skipped: imports, object keys, type positions, switch cases and ===/!== comparisons (data, not text),
 * console calls, and text already inside tr()/t().
 *
 * Usage: TS_PATH=/path/to/typescript node scripts/i18n-wrap.cjs [--apply] [--json strings.json] [path-prefix…]
 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require(process.env.TS_PATH || 'typescript');

if (typeof ts.createSourceFile !== 'function') {
  console.error('This needs the TypeScript 5 compiler API. Set TS_PATH to a typescript@5 package folder.');
  process.exit(1);
}

const SRC = path.resolve(__dirname, '..', 'src');
const AR = /[؀-ۿ]/;
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--json');

const strings = new Map(); // text → Set(files)
const q = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(f)) out.push(p);
  }
  return out;
}

const isCallTo = (node, names) => node && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && names.includes(node.expression.text);

function skipLiteral(node) {
  const p = node.parent;
  if (!p) return true;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p)) return true;
  if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isEnumMember(p)) && p.name === node) return true;
  if (ts.isLiteralTypeNode(p)) return true;
  if (ts.isCaseClause(p)) return true;
  if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.InKeyword].includes(p.operatorToken.kind)) return true;
  if (ts.isElementAccessExpression(p) && p.argumentExpression === node) return true;
  if (isCallTo(p, ['tr', 't'])) return true;
  if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && ts.isIdentifier(p.expression.expression) && p.expression.expression.text === 'console') return true;
  return false;
}

function processFile(file) {
  const rel = path.relative(SRC, file).split(path.sep).join('/');
  if (rel.startsWith('i18n/') || (only.length && !only.some((o) => rel.startsWith(o)))) return;
  const text = fs.readFileSync(file, 'utf8');
  if (!AR.test(text)) return;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const add = (s) => { if (!strings.has(s)) strings.set(s, new Set()); strings.get(s).add(rel); };

  function collect(node, edits) {
    if (ts.isJsxText(node) && AR.test(node.text)) {
      const raw = node.getFullText(sf);
      const core = raw.trim().replace(/\s+/g, ' ');
      const lead = raw.slice(0, raw.length - raw.trimStart().length);
      const trail = raw.slice(raw.trimEnd().length);
      add(core);
      // Keep a single space where JSX would have kept one (text next to an element or expression).
      const keepLead = /^[ \t]+$/.test(lead) ? ' ' : lead.includes('\n') ? lead : '';
      const keepTrail = /^[ \t]+$/.test(trail) ? ' ' : trail.includes('\n') ? trail : '';
      const L = keepLead === ' ' ? "{' '}" : keepLead;
      const T = keepTrail === ' ' ? "{' '}" : keepTrail;
      edits.push({ start: node.getFullStart(), end: node.getEnd(), text: `${L}{tr(${q(core)})}${T}` });
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && AR.test(node.initializer.text)) {
      add(node.initializer.text);
      edits.push({ start: node.initializer.getStart(sf), end: node.initializer.getEnd(), text: `{tr(${q(node.initializer.text)})}` });
      return;
    }
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && AR.test(node.text)) {
      if (ts.isJsxAttribute(node.parent) || skipLiteral(node)) return;
      add(node.text);
      edits.push({ start: node.getStart(sf), end: node.getEnd(), text: `tr(${q(node.text)})` });
      return;
    }
    if (ts.isTemplateExpression(node)) {
      const parts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
      if (parts.some((p) => AR.test(p)) && !isCallTo(node.parent, ['tr'])) {
        let pattern = node.head.text;
        const argsText = [];
        node.templateSpans.forEach((s, i) => {
          pattern += `{${i}}` + s.literal.text;
          argsText.push(render(s.expression));
        });
        add(pattern);
        edits.push({ start: node.getStart(sf), end: node.getEnd(), text: `tr(${q(pattern)}, ${argsText.join(', ')})` });
        return;
      }
    }
    ts.forEachChild(node, (c) => collect(c, edits));
  }

  function render(node) {
    const edits = [];
    collect(node, edits);
    const base = node.getStart(sf);
    let out = text.slice(base, node.getEnd());
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, Math.max(0, e.start - base)) + e.text + out.slice(e.end - base);
    return out;
  }

  const edits = [];
  collect(sf, edits);
  if (!edits.length || !apply) return;
  let out = text;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);

  // import { tr } from '…/i18n' (merged into an existing i18n import when there is one)
  if (!/import \{[^}]*\btr\b[^}]*\} from '[./]*i18n'/.test(out)) {
    const depth = rel.split('/').length - 1;
    const from = depth ? '../'.repeat(depth) + 'i18n' : './i18n';
    const existing = out.match(new RegExp(`import \\{([^}]*)\\} from '${from.replace(/[./]/g, (c) => '\\' + c)}';`));
    if (existing) out = out.replace(existing[0], `import {${existing[1].replace(/\s*$/, '')}, tr } from '${from}';`);
    else {
      const imports = [...out.matchAll(/^import [\s\S]*?;\r?\n/gm)];
      const at = imports.length ? imports[imports.length - 1].index + imports[imports.length - 1][0].length : 0;
      out = out.slice(0, at) + `import { tr } from '${from}';\n` + out.slice(at);
    }
  }
  fs.writeFileSync(file, out);
}

for (const f of walk(SRC)) processFile(f);
console.log(`texts: ${strings.size}`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(Object.fromEntries([...strings].map(([k, v]) => [k, [...v]])), null, 1));
