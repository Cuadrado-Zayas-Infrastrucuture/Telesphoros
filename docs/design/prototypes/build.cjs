// Rebuild the historical sketches without reading the browser profile, Git history or a server.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const catalog = require('./catalog.cjs');
const repo = path.resolve(__dirname, '../../..');
const frontend = path.join(repo, 'apps/frontend');
const req = createRequire(path.join(frontend, 'package.json'));
const react = req('react'),
  render = req('react-dom/server').renderToStaticMarkup,
  l = req('lucide-react');
const tools = path.join(repo, 'node_modules/.pnpm/node_modules');
const esbuild = require(path.join(tools, 'esbuild'));
const read = (p) => fs.readFileSync(path.join(repo, p));
const text = (p) => fs.readFileSync(p, 'utf8');
const entry = (name, html) => fs.writeFileSync(path.join('dist', name), html);
process.chdir(__dirname);
for (const dir of ['dist/checks', '.work/src', '.work/checks']) fs.mkdirSync(dir, { recursive: true });
const asset = (p, t) => 'data:' + t + ';base64,' + read('apps/frontend/src/assets/' + p).toString('base64');
const tokens = read('apps/frontend/src/styles/tokens.css')
  .toString()
  .replace(/\.\.\/assets\/fonts\/([\w.-]+)/g, (_, f) => asset('fonts/' + f, 'font/' + f.split('.').pop()));
const icons = Object.fromEntries(
  'Focus PanelRightOpen NotebookText UsersRound ChartNoAxesCombined LayoutDashboard ShieldCheck Wallet Activity Database HeartPulse Settings2 FileClock UserPlus Pin Pencil Trash2 Plus MessagesSquare MessageCircleQuestion NotebookPen ArrowUpRight ArrowUp CalendarPlus CalendarCheck House LayoutList NotebookTabs ListChecks ClipboardList Pill Dna FlaskConical History Moon Sun UserRound ChevronDown ChevronRight ChevronLeft ChevronsUpDown Search SlidersHorizontal OctagonAlert TriangleAlert CirclePause CircleHelp BookOpen Check CircleCheck Clock3 X ArrowLeft ArrowRight LockKeyhole FileText Info ListFilter ClipboardCheck ShieldCheck RotateCcw Stethoscope TestTubeDiagonal CircleAlert CalendarDays'
    .split(' ')
    .map((n) => [n, render(react.createElement(l[n], { 'aria-hidden': true, size: 20, strokeWidth: 1.8 }))]),
);
const datasets = ['clopidogrel-cyp2c19-pci', 'clopidogrel-cyp2c19-stroke', 'simvastatin-slco1b1'].map((name, i) => {
  const g = JSON.parse(read('data/fixtures/knowledge/synthetic-pgx-ontology/guidelines/' + name + '.json')),
    r = g.recommendations.find((x) => x.verification.state === 'verified' && Object.values(x.when)[0] === (i === 2 ? 'Decreased Function' : 'Poor Metabolizer'));
  return { row: r.locator.row, table: r.locator.table, strength: r.strength, text: r.recommendationText, gene: g.genes[0], version: g.guidelineVersion, level: g.cpicLevel };
});
const mark = asset('telesphoros-shield-rx.png', 'image/png');
const licenses = ['Inter', 'Poppins'].map((f) => read('apps/frontend/src/assets/fonts/' + f + '-OFL.txt').toString());
for (const pkg of ['react', 'react-dom', 'lucide-react']) licenses.push(text(path.join(frontend, 'node_modules', pkg, 'LICENSE')));
licenses.push(text(path.join(tools, 'scheduler/LICENSE')), text('prompt-kit-LICENSE.md'));
for (const dep of Object.keys(require('./package-lock.json').packages).filter(Boolean)) {
  const filename = fs.readdirSync(dep).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f));
  if (filename) licenses.push(dep.slice(13) + '\n' + text(path.join(dep, filename)));
}
const notices = '<script type="text/plain" id="asset-licenses">' + licenses.join('\n') + '</script>';
function bundle(name) {
  const result = esbuild.buildSync({
    absWorkingDir: path.resolve('.work'),
    entryPoints: ['src/' + name + '.tsx'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    nodePaths: [path.join(frontend, 'node_modules')],
    write: false,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'inline',
    metafile: true,
  });
  if (name === 'standalone') fs.writeFileSync('.work/checks/standalone-bundle.json', JSON.stringify(result.metafile));
  return result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
}
const active = new Set();
const source = (file) => text(path.join('.work/src', file));
const styles = [
  'workspace',
  'assist',
  'chat',
  'size',
  'threads',
  'readability',
  'v16',
  'visit',
  'outcomes',
  'library',
  'analysis',
  'queue',
  'intake',
  'review',
  'decision',
  'care',
  'checkin',
];
const scripts = ['followups', 'patients', 'workspace', 'medications', 'recording', 'visit', 'admin', 'reports', 'threads', 'queue', 'assist'];
const renderStyles = (ids) =>
  ids
    .filter((id) => active.has(id + '.css'))
    .map((id) => {
      const lib = id === 'outcomes' ? text('node_modules/@bklit/ui/dist/styles.css') + '\n' : '';
      return lib + source(id + '.css');
    })
    .join('\n');
function page(style) {
  return source('template.html')
    .replace('/*TOKENS*/', () => tokens)
    .replace('/*STYLE*/', () => style)
    .replace('MARK_SRC', mark);
}
for (const { id } of catalog) {
  const dir = 'versions/v' + String(id).padStart(2, '0');
  // Revisions contain only files introduced or changed since the previous version.
  for (const file of fs.readdirSync(dir)) active.add(file);
  fs.cpSync(dir, '.work/src', { recursive: true });
  const js = scripts
    .filter((id) => active.has(id + '.js'))
    .map((id) =>
      source(id + '.js')
        .replace('/*PREFERENCES*/', () => source('preferences.js'))
        .replace('/*SIZE*/', () => source('size.js')),
    )
    .join('\n');
  const ui = active.has('chat.tsx') ? bundle(active.has('sketch.tsx') ? 'sketch' : 'chat') + ';\n' : '';
  const program = ui + 'const icons=' + JSON.stringify(icons) + ', evidence=' + JSON.stringify(datasets) + ';\n' + js;
  const html = page(renderStyles(styles))
    .replace('/*SCRIPT*/', () => program)
    .replace('</body>', () => notices + '</body>');
  if (/UNVERIFIED_|example.invalid/.test(html)) throw Error('Unexpected content in V' + id);
  entry('Telesphoros-V' + id + '.html', html);
}
const solo = page(renderStyles(['workspace', 'readability', 'checkin'])).split('<body>')[0];
entry('Patient-V26.html', solo + '<body><main id="checkin" data-mark="' + mark + '"></main><script>' + bundle('standalone') + '</script>' + notices + '</body></html>');
for (const name of ['index', 'Compare']) {
  entry(
    name + '.html',
    text(name + '.html')
      .replace('/*TOKENS*/', () => tokens)
      .replace('/*CATALOG*/', () => JSON.stringify(catalog))
      .replace('MARK_SRC', mark),
  );
}
console.log('Built ' + catalog.length + ' workspaces, the standalone patient demo, index and comparison.');
