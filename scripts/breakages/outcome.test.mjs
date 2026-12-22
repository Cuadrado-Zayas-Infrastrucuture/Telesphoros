// Run with: node --test scripts/breakages/outcome.test.mjs   (part of pnpm test:scripts)
// Every catalogue command runs one test file, and Jest, Vitest and Playwright's list reporter then print the title of every test, passed or failed.
// So a title in the output proves nothing by itself. The samples are lines of real coloured output, captured in a sealed job on 2026-12-22.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { outcomeOf } from './outcome.mjs';

const samples = {
  // B2-1 applied. The last line is the code frame, which quotes a title too.
  Vitest: {
    output: [
      ' \x1b[31m❯\x1b[39m src/glossary.test.ts \x1b[2m(\x1b[22m\x1b[2m10 tests\x1b[22m\x1b[2m | \x1b[22m\x1b[31m1 failed\x1b[39m\x1b[2m)\x1b[22m\x1b[32m 14\x1b[2mms\x1b[22m\x1b[39m',
      '   \x1b[31m❯\x1b[39m the rules \x1b[2m(4)\x1b[22m',
      '\x1b[31m     \x1b[31m×\x1b[31m refuses a signed entry with no pharmacist, and a draft that names any\x1b[39m\x1b[32m 4\x1b[2mms\x1b[22m\x1b[39m',
      '     \x1b[32m✓\x1b[39m refuses a signature without a real date\x1b[32m 1\x1b[2mms\x1b[22m\x1b[39m',
      '\x1b[41m\x1b[1m FAIL \x1b[22m\x1b[49m src/glossary.test.ts\x1b[2m > \x1b[22mthe rules\x1b[2m > \x1b[22mrefuses a signed entry with no pharmacist, and a draft that names any',
      '\x1b[31m\x1b[1mAssertionError\x1b[22m: expected [Function] to throw an error\x1b[39m',
      "    \x1b[90m 66|\x1b[39m   it('refuses a signed entry with no pharmacist, and a draft that name…",
    ],
    failed: 'refuses a signed entry with no pharmacist',
    passed: 'refuses a signature without a real date',
    failureLines: 2,
  },
  // N2-3 applied, with the code frame of one failure.
  Jest: {
    output: [
      '\x1b[0m\x1b[7m\x1b[1m\x1b[31m FAIL \x1b[39m\x1b[22m\x1b[27m\x1b[0m \x1b[2msrc/genomic-profile/\x1b[22m\x1b[1mgenomic-profile.builder.spec.ts\x1b[22m',
      '  spec 045 N2: a notice when a current medication is listed against a gene (phenoconversion, notice only)',
      '    \x1b[31m✕\x1b[39m \x1b[2msays nothing on a row with no matching result, whatever the patient takes (rule 3) (2 ms)\x1b[22m',
      "    \x1b[32m✓\x1b[39m \x1b[2mputs a notice on a gene's card whether or not a result used the gene (rule 4) (1 ms)\x1b[22m",
      '\x1b[1m\x1b[31m  \x1b[1m● \x1b[22m\x1b[1mspec 045 N2: a notice when a current medication is listed against a gene (phenoconversion, notice only) › says nothing on a row with no matching result, whatever the patient takes (rule 3)\x1b[39m\x1b[22m',
      "\x1b[2m    \x1b[0m \x1b[90m 346 |\x1b[39m   it(\x1b[32m'says nothing on a row with no matching result, whatever the patient takes (rule 3)'\x1b[39m\x1b[33m,\x1b[39m () \x1b[33m=>\x1b[39m {\x1b[22m",
    ],
    failed: 'says nothing on a row with no matching result, whatever the patient takes (rule 3)',
    passed: "puts a notice on a gene's card whether or not a result used the gene (rule 4)",
    failureLines: 2,
  },
  // A two-test file written for this sample: no catalogue entry of the browser tier runs in a sealed job. The code frame quotes the passing title.
  Playwright: {
    output: [
      '  \x1b[32m✓\x1b[39m  \x1b[2m1 \x1b[22m[chromium] › e2e/zz-sample.spec.ts:3:3 › the worklist › every control on the worklist is a 44 px target\x1b[2m (4ms)\x1b[22m',
      '  \x1b[31m✘\x1b[39m  \x1b[2m2 \x1b[22m\x1b[31m[chromium] › e2e/zz-sample.spec.ts:4:3 › the worklist › another check on the worklist\x1b[39m\x1b[2m (3ms)\x1b[22m',
      '\x1b[31m  1) [chromium] › e2e/zz-sample.spec.ts:4:3 › the worklist › another check on the worklist \x1b[2m─────────\x1b[22m\x1b[39m',
      "     \x1b[90m 3 |\x1b[39m   test(\x1b[32m'every control on the worklist is a 44 px target'\x1b[39m\x1b[33m,\x1b[39m () \x1b[33m=>\x1b[39m { expect(\x1b[35m1\x1b[39m)",
    ],
    failed: 'another check on the worklist',
    passed: 'every control on the worklist is a 44 px target',
    failureLines: 2,
  },
};

for (const [runner, { output, failed, passed, failureLines }] of Object.entries(samples)) {
  const red = (lines) => ({ status: 1, output: lines.join('\n') });
  const plain = output.map((line) => stripVTControlCharacters(line));

  test(`${runner}: the expected test failed, so the breakage is caught, with colours or without`, () => {
    assert.equal(outcomeOf(red(output), failed), 'caught');
    assert.equal(outcomeOf(red(plain), failed), 'caught');
  });

  test(`${runner}: the expected test is printed as passed and another one failed, so it is red elsewhere`, () => {
    assert.ok(
      plain.some((line) => line.includes(passed)),
      'the sample must print the passing title, or this proves nothing',
    );
    assert.equal(outcomeOf(red(output), passed), 'red-elsewhere');
    assert.equal(outcomeOf(red(plain), passed), 'red-elsewhere');
  });

  test(`${runner}: each kind of failure line is enough alone, and the title without one is not`, () => {
    const marked = plain.filter((line) => line.includes(failed) && !/\b(it|test)\(/.test(line));
    assert.equal(marked.length, failureLines);
    for (const line of marked) assert.equal(outcomeOf(red([line]), failed), 'caught', line);
    assert.equal(outcomeOf(red(plain.filter((line) => !marked.includes(line))), failed), 'red-elsewhere');
  });
}

test('a title quoted in a code frame is not a failure of that test: the file may not even have loaded', () => {
  const output = [' FAIL  src/glossary.test.ts [ src/glossary.test.ts ]', "      66|   it('refuses a signature without a real date', () => {"].join('\n');
  assert.equal(outcomeOf({ status: 1, output }, 'refuses a signature without a real date'), 'red-elsewhere');
});

test('a command that passed is a survivor, whatever it printed', () => {
  assert.equal(outcomeOf({ status: 0, output: samples.Vitest.output.join('\n') }, samples.Vitest.failed), 'SURVIVED');
});
