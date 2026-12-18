module.exports = {
  testEnvironment: 'node',
  testResultsProcessor: process.env.GITHUB_JOB === 'test-containers'
    ? '<rootDir>/../../scripts/write-ci-jest-report.cjs'
    : undefined,
  setupFiles: ['<rootDir>/__tests__/setup.js'],
  testMatch: [
    '<rootDir>/__tests__/unit/**/*.test.js',
    '<rootDir>/__tests__/integration/**/*.test.js',
    '<rootDir>/__tests__/e2e/**/*.test.js'
  ],
  testPathIgnorePatterns: [
    '<rootDir>/src/test/'
  ],
  transformIgnorePatterns: [
    'node_modules/(?!uuid)'
  ],
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/index.js'
  ],
  coveragePathIgnorePatterns: ['/node_modules/'],
  verbose: true,
  reporters: [
    'default',
    [
      'jest-junit',
      {
        outputDirectory: '<rootDir>/coverage/junit',
        outputName: 'junit.xml',
        classNameTemplate: '{classname}',
        titleTemplate: '{title}',
        ancestorSeparator: ' › ',
        usePathAsClassName: true
      }
    ]
  ]
};
