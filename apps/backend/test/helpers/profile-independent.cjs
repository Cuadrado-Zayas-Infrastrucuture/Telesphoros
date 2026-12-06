/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads jest.config.js and this file as plain CommonJS; they are not transformed. */
/* global require, module, __dirname */
// Which database and S3 specs run the same way in every storage profile, so that CI's memory profile can leave them to the PostgreSQL
// profiles (docs/ops/ci-cd.md "Isolated service profiles"). Every service profile sets TEST_DATABASE_URL and TEST_S3_ENDPOINT, so each one
// used to run every test/db and test/object-storage spec; most of them never look at the profile and ran identically two or three times.
//
// A spec depends on the profile when it, or any file it loads, reads TEST_STORAGE or TEST_OBJECT_STORAGE, or loads test/helpers/app.ts
// (which picks the store from them). The walk follows relative imports only. Every doubt counts as "depends", so the spec keeps running in
// every profile: an import that cannot be resolved, or a require()/import() whose argument is not a plain string. Subprocesses do not
// load through imports; profile-independent.spec.ts pins the files that read the switches, so a new reader is reviewed here first.
const { existsSync, readFileSync, readdirSync, statSync } = require('node:fs');
const { dirname, join, relative, resolve } = require('node:path');

const BACKEND = resolve(__dirname, '../..');
const SPEC_DIRS = [
  ['test/db', /\.pg-spec\.ts$/],
  ['test/object-storage', /\.s3-spec\.ts$/],
];
const PROFILE_SWITCH = /\bTEST_(?:OBJECT_)?STORAGE\b/;
const STORE_HELPER = 'test/helpers/app.ts';
const EXTENSIONS = ['', '.ts', '.js', '.cjs', '.mjs', '.json', '/index.ts', '/index.js'];
// Static specifiers: `from '…'`, `import '…'`, `require('…')`, `import('…')`, `jest.mock('…')`, `jest.requireActual('…')`.
const STATIC = /(?:\bfrom\s+|\bimport\s+|\b(?:require|import|jest\.mock|jest\.requireActual)\s*\(\s*)(['"])([^'"\n]+)\1/g;
// require( or import( followed by anything but a quote: a computed path the walk cannot follow.
const DYNAMIC = /\b(?:require|import)\s*\(\s*(?!['"`)])/;

/** The text with // and /* comments blanked out; strings are kept whole, so a glob such as '**' + '/*.ts' is not read as a comment.
 *  Imports and require() are looked for in this text (prose such as "import (it is…" in a comment is not a dynamic import); the
 *  switch names are looked for in the raw text, so a comment that names one still counts. */
function code(text) {
  let out = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === quote) quote = null;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
      out += ' ';
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      out += c;
    }
  }
  return out;
}

/** `exists(path)` and `read(path)` on absolute paths; the defaults read the file system. Returns the predicate for one root. */
function walker({ root = BACKEND, exists = (p) => existsSync(p) && statSync(p).isFile(), read = (p) => readFileSync(p, 'utf8') } = {}) {
  const facts = new Map(); // path -> { direct, edges }: what one file says on its own, read once
  const factsOf = (path) => {
    if (facts.has(path)) return facts.get(path);
    let fact;
    if (relative(root, path) === STORE_HELPER) fact = { direct: true, edges: [] };
    else {
      const text = read(path);
      const source = code(text);
      fact = { direct: PROFILE_SWITCH.test(text) || DYNAMIC.test(source), edges: [] };
      for (const [, , specifier] of source.matchAll(STATIC)) {
        if (!specifier.startsWith('.')) continue; // a package: none of them reads the switches (pinned in profile-independent.spec.ts)
        const base = resolve(dirname(path), specifier);
        const target = EXTENSIONS.map((ext) => base + ext).find(exists);
        if (target === undefined)
          fact.direct = true; // cannot follow it: assume it depends
        else fact.edges.push(target);
      }
    }
    facts.set(path, fact);
    return fact;
  };
  /** True when the file at `path` (absolute), or any file it loads directly or not, depends on the storage profile. Each call walks the
   *  whole closure afresh (only the per-file facts are shared), so a cycle can never leave a wrong answer behind for a later spec. */
  return (path) => {
    const seen = new Set([path]);
    const queue = [path];
    while (queue.length > 0) {
      const fact = factsOf(queue.pop());
      if (fact.direct) return true;
      for (const edge of fact.edges)
        if (!seen.has(edge)) {
          seen.add(edge);
          queue.push(edge);
        }
    }
    return false;
  };
}

/** The database and S3 specs (paths relative to apps/backend) that run the same way in every storage profile. */
function profileIndependentSpecs({ root = BACKEND, list = (dir) => (existsSync(dir) ? readdirSync(dir) : []), ...io } = {}) {
  const dependsOnProfile = walker({ root, ...io });
  const specs = [];
  for (const [dir, pattern] of SPEC_DIRS)
    for (const name of list(join(root, dir))
      .filter((n) => pattern.test(n))
      .sort()) {
      const path = join(root, dir, name);
      if (!dependsOnProfile(path)) specs.push(relative(root, path));
    }
  return specs;
}

module.exports = { profileIndependentSpecs, walker, code, PROFILE_SWITCH, STORE_HELPER };
