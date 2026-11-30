const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { run, libraries, prepared } = require('./workspace.cjs');

function validSyntheticPackage(pkg, workspace) {
  const expected = { build: 'tsup', typecheck: 'tsc --noEmit', lint: 'eslint .', test: 'vitest run' };
  return pkg.name === '@telesphoros/ai-service' && pkg.private === true && workspace.includes('"apps/*"') &&
    Object.entries(expected).every(([key,value]) => pkg.scripts?.[key] === value);
}
test('P1-28 refuses workspace omission', () => {
  const pkg=JSON.parse(readFileSync(resolve(__dirname,'../../apps/ai-service/package.json'),'utf8'));
  delete pkg.scripts.test;
  assert.equal(validSyntheticPackage(pkg,readFileSync(resolve(__dirname,'../../pnpm-workspace.yaml'),'utf8')),false);
});
test('P1-28 permits workspace omission control', () => {
  assert.equal(validSyntheticPackage(JSON.parse(readFileSync(resolve(__dirname,'../../apps/ai-service/package.json'),'utf8')),readFileSync(resolve(__dirname,'../../pnpm-workspace.yaml'),'utf8')),true);
});

for (const command of ['typecheck', 'test']) {
  test(`${command}: one library producer finishes before consumer hooks and checks`, () => {
    const events = [];
    const execute = (_bin, args, options) => {
      if (args[0] === '--filter') {
        // The batch is the one producer: its builds run marked, so a library's own prepare hook (ai-service's) cannot rebuild another.
        assert.equal(options.env[prepared], '1');
        events.push('libraries ready');
      } else {
        assert.deepEqual(args, ['-r', '--if-present', command]);
        assert.deepEqual(events, ['libraries ready']);
        for (const consumer of ['backend', 'smart-pilot']) {
          const status = run(['prepare', 'shared-types'], options.env, () => {
            // A second producer here would clean files while the other consumer is reading them.
            events.push('unsafe rebuild');
            return { status: 0 };
          });
          assert.equal(status, 0);
          events.push(`${consumer} checked`);
        }
      }
      return { status: 0 };
    };
    assert.equal(run(['run', command], {}, execute), 0);
    assert.deepEqual(events, ['libraries ready', 'backend checked', 'smart-pilot checked']);
  });
}

test('recursive build delegates the dependency graph once without nested rebuilds', () => {
  const calls = [];
  assert.equal(run(['run', 'build'], {}, (bin, args, options) => {
    calls.push([bin, args]);
    assert.equal(run(['prepare', ...libraries], options.env, () => { throw new Error('nested writer'); }), 0);
    return { status: 0 };
  }), 0);
  assert.deepEqual(calls, [['pnpm', ['-r', '--if-present', 'build']]]);
});

test('standalone hooks still build every declared prerequisite', () => {
  for (const [file, required] of [['apps/backend/package.json', 'shared-types'], ['packages/smart-pilot/package.json', 'shared-types'], ['apps/worker/package.json', 'jobs']]) {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../..', file), 'utf8'));
    for (const name of ['pretypecheck', 'prebuild', 'pretest']) {
      const script = pkg.scripts[name];
      if (!script) continue;
      const args = script.split(' ').slice(2);
      assert.equal(args[0], 'prepare');
      const expected = args.slice(1);
      assert.ok(expected.includes(required));
      const calls = [];
      assert.equal(run(args, {}, (_bin, argv) => { calls.push(argv); return { status: 0 }; }), 0);
      assert.deepEqual(calls, [expected.flatMap(n => ['--filter', `@telesphoros/${n}`]).concat('build')]);
      for (const dependency of expected) assert.ok(libraries.includes(dependency));
    }
  }
});

test('a failed prerequisite stops consumers and preserves the exit code', () => {
  let calls = 0;
  assert.equal(run(['run', 'typecheck'], {}, () => { calls++; return { status: 17 }; }), 17);
  assert.equal(calls, 1);
  assert.equal(run(['prepare', 'shared-types'], {}, () => ({ status: 9 })), 9);
});

test('a failed or interrupted check cannot report success', () => {
  for (const result of [{ status: 23 }, { status: null, signal: 'SIGTERM' }, { error: new Error('spawn failed') }]) {
    assert.notEqual(run(['run', 'build'], {}, () => result), 0);
  }
});

test('an inherited prepared marker cannot bypass the root prerequisite phase', () => {
  let calls = 0;
  assert.equal(run(['run', 'typecheck'], { [prepared]: '1' }, (_bin, args) => {
    if (++calls === 1) assert.deepEqual(args.slice(-1), ['build']); // the libraries are still built: the inherited marker skipped nothing
    return { status: 0 };
  }), 0);
  assert.equal(calls, 2);
});

test('invalid modes, commands and prerequisite names run nothing', () => {
  for (const args of [[], ['run', 'lint'], ['run', 'build', 'extra'], ['prepare'], ['prepare', 'unknown']]) {
    assert.equal(run(args, {}, () => { throw new Error('must not run'); }), 1);
  }
});

test('--except leaves the named packages out of a recursive typecheck or test, after the libraries are built', () => {
  for (const command of ['typecheck', 'test']) {
    const calls = [];
    assert.equal(run(['run', command, '--except', 'backend,worker'], {}, (_bin, args) => { calls.push(args); return { status: 0 }; }), 0);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].slice(-1), ['build']); // the libraries first, as without the option
    assert.deepEqual(calls[1], ['-r', '--filter', '!@telesphoros/backend', '--filter', '!@telesphoros/worker', '--if-present', command]);
  }
});

test('--except is refused for builds, for libraries and when malformed, and then runs nothing', () => {
  for (const args of [['run', 'build', '--except', 'backend'], ['run', 'test', '--except', 'shared-types'], ['run', 'test', '--except'],
    ['run', 'test', '--except', ''], ['run', 'test', '--except', 'Backend'], ['run', 'test', '--except', 'backend,'], ['run', 'test', '--only', 'backend'],
    ['run', 'test', '--except', 'backend', 'extra']]) {
    assert.equal(run(args, {}, () => { throw new Error('must not run'); }), 1, args.join(' '));
  }
});

test('a prepare builds the named libraries as one marked batch, so ai-service\'s own prepare hook rebuilds nothing (spec 053 C3a)', () => {
  assert.ok(libraries.includes('ai-service'));
  const calls = [];
  assert.equal(run(['prepare', 'shared-types', 'jobs', 'ai-service'], {}, (_bin, argv, options) => {
    calls.push(argv);
    assert.equal(options.env[prepared], '1');
    // What ai-service's prebuild does inside the batch: nothing, because the batch is already building its dependencies.
    assert.equal(run(['prepare', 'jobs', 'shared-types'], options.env, () => { throw new Error('nested writer'); }), 0);
    return { status: 0 };
  }), 0);
  assert.deepEqual(calls, [['--filter', '@telesphoros/shared-types', '--filter', '@telesphoros/jobs', '--filter', '@telesphoros/ai-service', 'build']]);
});
