import './runtime-rootfs.test.cjs';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
const text=readFileSync(new URL('api.Dockerfile',import.meta.url),'utf8');
const apiCompute=readFileSync(new URL('../terraform/api-compute.tf',import.meta.url),'utf8');
export function problems(source,compute=apiCompute){
  const lines=source.split('\n').filter(l=>!l.trim().startsWith('#')).join('\n');
  const rules=[
    ['base',()=>{const from=[...lines.matchAll(/^FROM (\S+) AS (\w+)$/gm)];return from.length===3 && from.slice(0,2).every(m=>/^node:22\.23\.5-bookworm-slim@sha256:[0-9a-f]{64}$/.test(m[1])) && from[2][1]==='scratch' && from[2][2]==='runtime';}],
    ['OS fixes',()=>['libcap2=1:2.66-4+deb12u3+b1','libgnutls30=3.7.9-2+deb12u7','libpcre2-8-0=10.42-1+deb12u2','perl-base=5.36.0-7+deb12u4','libc6=2.36-9+deb12u14','libc-bin=2.36-9+deb12u14','dpkg=1.21.23'].every(pin=>lines.includes(pin))],
    ['minimal runtime',()=>lines.includes('RUN node /tmp/runtime-rootfs.cjs /runtime-rootfs') && lines.includes('COPY --from=runtime_files /runtime-rootfs/ /') && !/^COPY --from=runtime_files \/(?:usr|lib|etc)\//m.test(lines)],
    ['pnpm',()=>lines.includes('pnpm@10.28.0')],
    ['frozen',()=>lines.includes('pnpm fetch --frozen-lockfile')&&lines.includes('pnpm install --frozen-lockfile --offline')],
    ['prod',()=>/pnpm --filter @telesphoros\/backend deploy --legacy --prod \/output/.test(lines)],
    ['worker bundle',()=>lines.includes('pnpm --filter @telesphoros/worker build')&&lines.includes('cp apps/worker/dist/main.js /output/worker/main.js')&&!/COPY .*worker.*\.map/.test(lines)],
    ['dependency graph',()=>lines.includes('dependency-graph.cjs record') && lines.includes('dependency-graph.cjs compare')],
    ['CA build check',()=>lines.includes('sha256sum --check global-bundle.sha256')],
    ['production',()=>/ENV PATH=\/usr\/local\/bin NODE_ENV=production NODE_EXTRA_CA_CERTS=\/opt\/telesphoros\/ca\/global-bundle.pem LANG=C LC_ALL=C LANGUAGE=C/.test(lines)],
    ['nonroot',()=>/^USER 10001:10001$/m.test(lines)],
    ['exec entrypoint',()=>/^ENTRYPOINT \["node"\]$/m.test(lines)&&/^CMD \["dist\/main.js"\]$/m.test(lines)],
    ['no credential ARG',()=>!/^ARG\s+/m.test(lines)],
    ['no healthcheck',()=>!/^HEALTHCHECK\b/m.test(lines)],
    ['no runtime installers',()=>!/^RUN.*(?:npm|pnpm|pip).*install/m.test(lines.split('FROM scratch AS runtime')[1] || '')],
    // Spec 032 S3 (3c-1): the one data set the image carries is the synthetic knowledge of the structured assessment, in the runtime stage, and nothing else from data/.
    ['synthetic knowledge',()=>(lines.split('FROM scratch AS runtime')[1] || '').includes('COPY data/fixtures/knowledge/synthetic-structured/ /app/synthetic-knowledge/') && [...lines.matchAll(/^COPY .*data\/.*$/gm)].length===1],
    // runtime_files reads nothing from the build stage (so it stays cached), so the application is checked for native code where it is built: the build
    // stage's last step, after everything that writes /output.
    ['native code check',()=>{const run=(lines.split(/^FROM .* AS runtime_files$/m)[0].match(/^RUN .*$/gm)||[]);return run.at(-1)==='RUN node infrastructure/docker/runtime-rootfs.cjs check /output';}],
    // The one writable path: the runtime stage declares /tmp a volume (so ECS copies its 1777 permissions onto the task's scratch volume) and the API task mounts its
    // scratch volume at that same path. Nothing else is a volume.
    ['writable tmp',()=>JSON.stringify([...lines.matchAll(/^VOLUME .*$/gm)].map(m=>m[0]))===JSON.stringify(['VOLUME ["/tmp"]']) && (lines.split('FROM scratch AS runtime')[1] || '').includes('VOLUME ["/tmp"]') && /sourceVolume = "scratch", containerPath = "\/tmp"/.test(compute)],
  ];
  return rules.filter(([,check])=>!check()).map(([name])=>name);
}
test('Dockerfile contract (control)',()=>assert.deepEqual(problems(text),[]));
const mutations=[
 ['OS fixes',s=>s.replace('libcap2=1:2.66-4+deb12u3+b1','libcap2')],
 ['OS fixes',s=>s.replace('libc6=2.36-9+deb12u14 ','')],
 ['OS fixes',s=>s.replace('dpkg=1.21.23','dpkg')],
 ['minimal runtime',s=>s.replace('COPY --from=runtime_files /runtime-rootfs/ /','COPY --from=runtime_files / /')],
 ['base',s=>s.replace(/@sha256:[0-9a-f]{64}/g,'')],
 ['pnpm',s=>s.replace('pnpm@10.28.0','pnpm@latest')],
 ['frozen',s=>s.replace('--frozen-lockfile','')],
 ['frozen',s=>s.replace('pnpm install --frozen-lockfile','pnpm install')],
 ['frozen',s=>s.replace(' --offline','')],
 ['prod',s=>s.replace('deploy --legacy --prod','deploy --legacy')],
 ['worker bundle',s=>s.replace('pnpm --filter @telesphoros/worker build','true')],
 ['worker bundle',s=>s.replace('cp apps/worker/dist/main.js /output/worker/main.js','true')],
 ['dependency graph',s=>s.replace('dependency-graph.cjs compare','dependency-graph.cjs ignored')],
 ['CA build check',s=>s.replace('sha256sum --check','true #')],
 ['production',s=>s.replace('NODE_ENV=production','NODE_ENV=development')],
 ['nonroot',s=>s.replace('USER 10001:10001','USER 0:0')],
 ['exec entrypoint',s=>s.replace('ENTRYPOINT ["node"]','ENTRYPOINT node')],
 ['no credential ARG',s=>s+'\nARG TOKEN\n'],
 ['no healthcheck',s=>s+'\nHEALTHCHECK CMD true\n'],
 ['no runtime installers',s=>s+'\nRUN npm install jest\n'],
 ['synthetic knowledge',s=>s.replace('COPY data/fixtures/knowledge/synthetic-structured/ /app/synthetic-knowledge/','true')],
 ['synthetic knowledge',s=>s.replace('COPY data/fixtures/knowledge/synthetic-structured/','COPY data/')],
 ['synthetic knowledge',s=>s.replace('/app/synthetic-knowledge/','/app/knowledge/')],
 ['synthetic knowledge',s=>s+'\nCOPY data/fixtures/lab-reports/ /app/lab/\n'],
 ['synthetic knowledge',s=>s.replace('COPY data/fixtures/knowledge/synthetic-structured/ /app/synthetic-knowledge/','').replace('FROM scratch AS runtime','COPY data/fixtures/knowledge/synthetic-structured/ /app/synthetic-knowledge/\nFROM scratch AS runtime')],
 ['native code check',s=>s.replace('RUN node infrastructure/docker/runtime-rootfs.cjs check /output\n','')],
 ['native code check',s=>s.replace('runtime-rootfs.cjs check /output','runtime-rootfs.cjs check /workspace')],
 ['native code check',s=>s.replace('RUN node infrastructure/docker/runtime-rootfs.cjs check /output\n','RUN node infrastructure/docker/runtime-rootfs.cjs check /output\nRUN cp apps/worker/dist/main.js.map /output/worker/\n')],
 ['native code check',s=>s.replace('RUN mkdir /output/worker','RUN node infrastructure/docker/runtime-rootfs.cjs check /output\nRUN mkdir /output/worker').replace(/^RUN node infrastructure\/docker\/runtime-rootfs\.cjs check \/output\n(?=\n)/m,'')],
 ['writable tmp',s=>s.replace('VOLUME ["/tmp"]','')],
 ['writable tmp',s=>s.replace('VOLUME ["/tmp"]','VOLUME ["/var/tmp"]')],
 ['writable tmp',s=>s+'\nVOLUME ["/app"]\n'],
 ['writable tmp',s=>s.replace('VOLUME ["/tmp"]','').replace('FROM scratch AS runtime','VOLUME ["/tmp"]\nFROM scratch AS runtime')],
];
for(const [rule,mutate] of mutations)test(`detects ${rule} defect`,()=>assert.ok(problems(mutate(text)).includes(rule)));
test('detects writable tmp defect: the API task mounts its scratch volume elsewhere',()=>assert.ok(problems(text,apiCompute.replace('containerPath = "/tmp"','containerPath = "/scratch"')).includes('writable tmp')));
// The build stage copies named inputs only (never the whole context; .github/ci/cache.test.mjs). So that a new runtime directory, as migrations/ is, cannot be
// left out of the image unnoticed, each top-level entry of the backend and the worker is either copied or listed here as not shipped. Every library their
// prebuilds name is copied and built before the marker that makes those prebuilds skip the rebuild.
const NOT_COPIED={'apps/backend':['test','scripts','README.md','eslint.config.mjs','jest.config.js'],'apps/worker':['test','README.md','eslint.config.mjs','vitest.config.mts']};
const UNTRACKED=new Set(['node_modules','dist','coverage']); // excluded by .dockerignore and never tracked
// A library's build inputs are its packages/ directory, except the AI service (spec 053 C3a): an app built as a library, whose build compiles Help's
// articles in, so their source must be in the image too.
const LIBRARY_INPUTS={'ai-service':['apps/ai-service/src','apps/ai-service/tsconfig.json','apps/ai-service/tsup.config.ts','packages/help-content/src']};
const repo=new URL('../../',import.meta.url);
const layout=()=>Object.fromEntries(Object.keys(NOT_COPIED).map(dir=>[dir,{
  entries:readdirSync(new URL(dir+'/',repo)).filter(name=>!UNTRACKED.has(name)&&!name.endsWith('.log')),
  prebuild:JSON.parse(readFileSync(new URL(dir+'/package.json',repo),'utf8')).scripts?.prebuild??'',
}]));
export function inputProblems(source,apps=layout()){
  const build=source.split(/^FROM .* AS runtime_files$/m)[0].split('\n').filter(l=>!l.trim().startsWith('#'));
  const sources=build.filter(l=>/^COPY /.test(l)&&!/--from=/.test(l)).flatMap(l=>l.trim().split(/\s+/).slice(1,-1)).map(s=>s.replace(/\/$/,''));
  const prepareAt=build.findIndex(l=>l.startsWith('RUN node scripts/workspace-build/workspace.cjs prepare '));
  const prepared=prepareAt<0?[]:build[prepareAt].split(' prepare ')[1].trim().split(/\s+/);
  const markerAt=build.indexOf('ENV TELESPHOROS_WORKSPACE_PREPARED=1');
  const problems=[];
  if(prepareAt<0||markerAt<prepareAt)problems.push('the libraries are built before the prebuild marker is set');
  for(const [dir,{entries,prebuild}] of Object.entries(apps)){
    for(const name of entries)if(!sources.includes(`${dir}/${name}`)&&!NOT_COPIED[dir].includes(name))problems.push(`${dir}/${name} is neither copied nor listed as not shipped`);
    const libs=prebuild===''?[]:prebuild.match(/workspace\.cjs prepare ([a-z0-9 -]+)$/)?.[1].trim().split(/\s+/);
    if(!libs){problems.push(`${dir}: unreadable prebuild`);continue;}
    for(const lib of libs)if(!prepared.includes(lib)||!(LIBRARY_INPUTS[lib]??[`packages/${lib}`]).every(input=>sources.includes(input)))problems.push(`${dir} needs the ${lib} library copied and built in the image`);
  }
  return problems;
}
test('build stage inputs (control)',()=>assert.deepEqual(inputProblems(text),[]));
const withBackend=change=>{const apps=layout();change(apps['apps/backend']);return apps;};
for(const [name,source,apps] of [
  ['a new backend directory nobody copies',text,withBackend(b=>b.entries.push('assets'))],
  ['the migrations are no longer copied',text.replace('COPY apps/backend/migrations apps/backend/migrations\n',''),undefined],
  ['the worker bundle configuration is no longer copied',text.replace('COPY apps/worker/tsconfig.json apps/worker/tsup.config.ts apps/worker/\n',''),undefined],
  ['the backend prebuild names a library the image does not build',text,withBackend(b=>{b.prebuild+=' example-unbuilt-lib';})],
  ['the image stops building a library',text.replace('prepare shared-types cpic-schema fhir-utils jobs','prepare shared-types fhir-utils jobs'),undefined],
  ['the image stops copying a library',text.replace('COPY packages/jobs packages/jobs\n',''),undefined],
  ['the image stops copying the AI service',text.replace('COPY apps/ai-service/src apps/ai-service/src\n',''),undefined],
  ['the image stops copying the articles the AI service compiles in',text.replace('COPY packages/help-content/src packages/help-content/src\n',''),undefined],
  ['the marker is set before the libraries are built',text.replace('ENV TELESPHOROS_WORKSPACE_PREPARED=1\n','').replace('COPY scripts/workspace-build/','ENV TELESPHOROS_WORKSPACE_PREPARED=1\nCOPY scripts/workspace-build/'),undefined],
  ['an unreadable prebuild',text,withBackend(b=>{b.prebuild='node build.mjs';})],
]){
  test(`detects a build input defect: ${name}`,()=>{
    assert.ok(source!==text||apps!==undefined,'the mutation must change something');
    assert.ok(inputProblems(source,apps).length>0);
  });
}

test('public CA bytes match owner-confirmed pin',()=>{
 const bytes=readFileSync(new URL('global-bundle.pem',import.meta.url));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'fe45bbebf92ad3e27a583bbb2ddd1553c521ed4d49af5514dc0a40372ea5395c');
 assert.equal(bytes.length,169984);assert.equal((bytes.toString().match(/BEGIN CERTIFICATE/g)||[]).length,111);
});

// Local pilot credentials must stay out of the root API build context too.
const rootIgnore = readFileSync(new URL('../../.dockerignore', import.meta.url), 'utf8');
export function pilotContextProblems(source) {
  const lines = source.split('\n').map(line => line.trim());
  return ['packages/smart-pilot/openemr/.runtime', 'packages/smart-pilot/dist-ui']
    .filter(pattern => !lines.includes(pattern));
}
test('root build context excludes synthetic pilot runtime and viewer output', () => {
  assert.deepEqual(pilotContextProblems(rootIgnore), []);
});
for (const pattern of ['packages/smart-pilot/openemr/.runtime', 'packages/smart-pilot/dist-ui']) {
  test(`detects missing pilot context exclusion: ${pattern}`, () => {
    const valid = `${rootIgnore}\npackages/smart-pilot/openemr/.runtime\npackages/smart-pilot/dist-ui\n`;
    assert.ok(pilotContextProblems(valid.split('\n').filter(line => line !== pattern).join('\n')).includes(pattern));
  });
}

// The root build context excludes data/, with exactly one exception: the synthetic knowledge the image carries (spec 032 S3, 3c-1). Docker re-includes a path under an
// excluded directory when a later `!` line names it, so any other `!data` line would put other fixtures into the production image; this fails on it.
export function dataContextProblems(source) {
  const lines = source.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const problems = [];
  if (!lines.includes('data')) problems.push('data is not excluded');
  if (JSON.stringify(lines.filter(line => line.startsWith('!data'))) !== JSON.stringify(['!data/fixtures/knowledge/synthetic-structured'])) problems.push('data exceptions');
  if (lines.indexOf('data') > lines.indexOf('!data/fixtures/knowledge/synthetic-structured')) problems.push('exception before exclusion');
  return problems;
}
test('root build context excludes data/ except the synthetic knowledge (control)', () => {
  assert.deepEqual(dataContextProblems(rootIgnore), []);
});
for (const [name, mutate, expected] of [
  ['the exclusion is removed', s => s.replace(/^data$/m, ''), 'data is not excluded'],
  ['the exception is removed', s => s.replace('!data/fixtures/knowledge/synthetic-structured\n', ''), 'data exceptions'],
  ['the exception is widened', s => s.replace('!data/fixtures/knowledge/synthetic-structured', '!data/fixtures'), 'data exceptions'],
  ['a second exception is added', s => `${s}\n!data/fixtures/lab-reports\n`, 'data exceptions'],
  ['the exception comes before the exclusion', s => s.replace(/^data$/m, '').replace('!data/fixtures/knowledge/synthetic-structured', 'data\n!data/fixtures/knowledge/synthetic-structured').replace(/^data\n(?=!)/m, '!x\n') + '\ndata\n', 'exception before exclusion'],
]) {
  test(`detects a data context defect: ${name}`, () => {
    assert.ok(dataContextProblems(mutate(rootIgnore)).includes(expected));
  });
}
