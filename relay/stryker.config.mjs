/** Source files Stryker does not mutate: tests and type declarations. */
export const unmutated = ['src/**/*.test.ts', 'src/**/*.d.ts'];

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  ignoreStatic: true,
  vitest: { configFile: 'vite.config.js' },
  mutate: ['src/**/*.ts', ...unmutated.map(pattern => `!${pattern}`)],
  reporters: ['clear-text', 'progress', 'html'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  thresholds: { high: 100, low: 100, break: 100 },
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always'
};
