module.exports = {
  testEnvironment: 'node',
  testResultsProcessor: process.env.GITHUB_JOB === 'test-gamifications'
    ? '<rootDir>/../../scripts/write-ci-jest-report.cjs'
    : undefined,
  setupFiles: ['<rootDir>/__tests__/setupEnv.js'],
  testMatch: ['**/__tests__/**/*.test.js'],
  collectCoverageFrom: ['src/**/*.js', '!src/**/index.js'],
  testTimeout: 20000,
  maxWorkers: 1,
  workerIdleMemoryLimit: '512MB'
};
