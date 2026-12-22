/** Files Stryker does not mutate: tests, type declarations, and the entry scripts that only wire modules to git and child processes. */
export const unmutated = ['src/**/*.test.ts', 'src/**/*.d.ts', 'scripts/**/*.test.mjs', 'scripts/mutate-changed.mjs', 'scripts/scan-secrets.mjs'];

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  ignoreStatic: false,
  vitest: { configFile: 'vite.config.js' },
  mutate: ['src/**/*.ts', 'src/**/*.js', 'scripts/**/*.mjs', ...unmutated.map(pattern => `!${pattern}`)],
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  thresholds: { high: 100, low: 100, break: 100 },
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always'
};
