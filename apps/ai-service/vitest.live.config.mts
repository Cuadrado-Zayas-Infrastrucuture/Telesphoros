import { defineConfig } from 'vitest/config';

// Spec 053 C4a: the founder's live run of the help evaluation set against the real model. Never in CI; the file itself refuses to run there.
export default defineConfig({ test: { include: ['evals/help/live.run.ts'], fileParallelism: false, maxWorkers: 1, testTimeout: 3_600_000 } });
