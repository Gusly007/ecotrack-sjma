module.exports = {
  testEnvironment: 'node',
  testResultsProcessor: process.env.GITHUB_JOB === 'test'
    ? '<rootDir>/../../scripts/write-ci-jest-report.cjs'
    : undefined,
  transform: {
    '^.+\.jsx?$': 'babel-jest',
  },
  testMatch: ['**/__tests__/**/*.test.js', '**/?(*.)+(spec|test).js'],
  collectCoverageFrom: ['src/**/*.js', '!src/**/index.js'],
  testTimeout: 10000,
  forceExit: true,
};

