module.exports = {
  testEnvironment: 'node',
  testResultsProcessor: process.env.GITHUB_JOB === 'test-iot'
    ? '<rootDir>/../../scripts/write-ci-jest-report.cjs'
    : undefined,
  testMatch: [
    '<rootDir>/__tests__/**/*.test.js',
    '<rootDir>/__tests__/**/*.e2e.test.js',
  ],
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/**/index.js',
    '!src/**/*.config.js'
  ],
  coverageReporters: ['html', 'text', 'lcov', 'json'],
  testTimeout: 10000,
  passWithNoTests: true
};
