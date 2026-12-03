export default {
  testEnvironment: 'node',
  testResultsProcessor: process.env.GITHUB_JOB === 'test-api-gateway'
    ? '<rootDir>/../../scripts/write-ci-jest-report.cjs'
    : undefined,
  testMatch: ['**/__tests__/**/*.test.js'],
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/**/index.js',
    '!src/swagger-config.js'
  ],
  testTimeout: 10000,
  maxWorkers: 1
};
