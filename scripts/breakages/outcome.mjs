// What one breakage run means (docs/verification/breakages.md, "What each outcome means"). Kept apart from run.mjs so that it can be tested:
// importing run.mjs would start breaking files.
import { stripVTControlCharacters } from 'node:util';

// How each runner starts a line that names a failed test, once colours are stripped. A title anywhere else proves nothing: run on one file, all
// three also print the title of every test that passed, and their code frames quote the titles near the failure.
const FAILED_TEST_LINE = [
  /^\s*[✕●] /, // Jest: the list, then the heading of each failure
  /^\s*(×|FAIL) /, // Vitest: the same two
  /^\s*(✘ |\d+\) .* › )/, // Playwright's list reporter: the same two
];

/** `status` is the command's exit code (null when it was killed), `output` its stdout and stderr, `expectRed` the title of the guarding test. */
export function outcomeOf({ status, output }, expectRed) {
  if (status === 0) return 'SURVIVED';
  const failures = stripVTControlCharacters(output)
    .split('\n')
    .filter((line) => FAILED_TEST_LINE.some((mark) => mark.test(line)));
  return failures.some((line) => line.includes(expectRed)) ? 'caught' : 'red-elsewhere';
}
