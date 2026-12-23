import base from './stryker.config.mjs';

/** Pull request run: only the changed files, whose mutation score must be 80% or more. */
export default { ...base, thresholds: { ...base.thresholds, break: 80 } };
