const assert = require('node:assert/strict');
const {mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, statSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {test} = require('node:test');
const {libraryPaths, rejectNativeAddons, scratchDir, main} = require('./runtime-rootfs.cjs');
const fixture = ['libdl.so.2', 'libstdc++.so.6', 'libm.so.6', 'libgcc_s.so.1', 'libpthread.so.0', 'libc.so.6']
  .map(name => `  ${name} => /lib/x86_64-linux-gnu/${name} (0x00000001)`)
  .concat('  /lib64/ld-linux-x86-64.so.2 (0x00000002)', '  linux-vdso.so.1 (0x00000003)').join('\n');
test('accepts the actual Node shared-library closure including the loader', () => assert.equal(libraryPaths(fixture).length, 7));
test('refuses an unresolved library', () => assert.throws(() => libraryPaths(fixture + '\nlibz.so.1 => not found'), /missing/));
test('refuses an added system-zlib dependency', () => assert.throws(() => libraryPaths(fixture + '\nlibz.so.1 => /lib/libz.so.1 (0x1)'), /dependencies changed/));
test('refuses a missing loader', () => assert.throws(() => libraryPaths(fixture.replace(/.*ld-linux.*\n/, '')), /dependencies changed/));
test('new native addons require review, including nested packages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-closure-'));
  try {
    mkdirSync(join(dir, 'node_modules', 'nested'), {recursive: true});
    writeFileSync(join(dir, 'node_modules', 'nested', 'index.js'), 'module.exports = {};');
    assert.doesNotThrow(() => rejectNativeAddons(dir));
    writeFileSync(join(dir, 'node_modules', 'nested', 'addon.node'), 'synthetic');
    assert.throws(() => rejectNativeAddons(dir), /native addon/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('renaming native ELF code cannot bypass dependency review', () => {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-elf-'));
  try {
    writeFileSync(join(dir, 'renamed'), Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
    assert.throws(() => rejectNativeAddons(dir), /native ELF code/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
test('an external application symlink cannot add undeclared runtime dependencies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-link-'));
  try {
    mkdirSync(join(dir, 'app'));
    writeFileSync(join(dir, 'outside.js'), 'synthetic');
    symlinkSync('../outside.js', join(dir, 'app', 'alias'));
    assert.throws(() => rejectNativeAddons(join(dir, 'app')), /symlink leaves/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('the runtime root has a sticky, world-writable /tmp whatever the umask', () => {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-tmp-'));
  const umask = process.umask(0o077);
  try {
    assert.equal(statSync(scratchDir(dir)).mode & 0o7777, 0o1777);
  } finally { process.umask(umask); rmSync(dir, {recursive: true, force: true}); }
});

// The image's build stage runs `runtime-rootfs.cjs check /output`: the command must run the same check and refuse to check nothing.
test('the check command refuses native code in the application it is given', () => {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-check-'));
  try {
    writeFileSync(join(dir, 'index.js'), 'module.exports = {};');
    assert.doesNotThrow(() => main(['check', dir]));
    writeFileSync(join(dir, 'addon.node'), 'synthetic');
    assert.throws(() => main(['check', dir]), /native addon/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
test('the check command needs exactly one absolute directory', () => {
  assert.throws(() => main(['check']), /usage/);
  assert.throws(() => main(['check', 'output']), /usage/);
  assert.throws(() => main(['check', '/output', '/other']), /usage/);
});
test('the check command fails on a directory that does not exist', () => {
  assert.throws(() => main(['check', join(tmpdir(), 'runtime-check-missing-' + process.pid)]), /ENOENT/);
});

test('a dangling internal deployment-index alias carries no native payload', () => {
  const dir = mkdtempSync(join(tmpdir(), 'runtime-index-'));
  try {
    symlinkSync('missing-index-entry', join(dir, 'alias'));
    assert.doesNotThrow(() => rejectNativeAddons(dir));
    symlinkSync('../outside-missing', join(dir, 'outside'));
    assert.throws(() => rejectNativeAddons(dir), /symlink leaves/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
