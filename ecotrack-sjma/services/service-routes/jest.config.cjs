module.exports = {
  testEnvironment: 'node',
  testMatch: [
    '**/__tests__/**/*.test.js'
  ],
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/**/index.js',
    '!src/**/*.config.js',
    '!src/db/**'
  ],
  coverageReporters: ['html', 'text', 'lcov', 'json'],
  testTimeout: 10000,
  reporters: [
    'default',
    ['jest-html-reporter', {
      pageTitle: 'EcoTrack - service-routes Test Report',
      outputPath: 'test-results/test-report.html',
      shortFilePaths: true
    }]
  ]
};
