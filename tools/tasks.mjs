import { spawnSync } from 'node:child_process';

// Use the same Node runtime for every step and propagate failures to CI.
const groups = {
  build: [['tools/prepare-privacy.mjs'], ['tools/prepare-packs.mjs'], ['tools/check.mjs']],
  portable: [['tools/prepare-privacy.mjs'], ['tools/prepare-packs.mjs'], ['tools/check.mjs'], ['tools/build-portable.mjs']],
  validate: [['--test', 'test/*.test.mjs'], ['tools/check.mjs']],
};
const steps = groups[process.argv[2]];
if (!steps) throw new Error('Usage: node tools/tasks.mjs build|portable|validate');
for (const args of steps) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
