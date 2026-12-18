module.exports = {
  testEnvironment: 'node',
  testResultsProcessor: process.env.GITHUB_JOB === 'test'
    ? '<rootDir>/../../scripts/write-ci-jest-report.cjs'
    : undefined,
  transform: {
    // Options Babel passées ici (et non via .babelrc) : un .babelrc ne s'applique
    // pas aux fichiers de node_modules, qu'on doit transformer ci-dessous.
    '^.+\.jsx?$': ['babel-jest', { presets: [['@babel/preset-env', { targets: { node: 'current' } }]] }],
  },
  // sanitize-html >= 2.18 dépend de htmlparser2 12, publié uniquement en ESM avec
  // ses dépendances : Jest (CommonJS) doit les transpiler pour pouvoir les charger.
  transformIgnorePatterns: [
    '/node_modules/(?!(htmlparser2|domhandler|domutils|dom-serializer|domelementtype|entities)/)',
  ],
  testMatch: ['**/__tests__/**/*.test.js', '**/?(*.)+(spec|test).js'],
  collectCoverageFrom: ['src/**/*.js', '!src/**/index.js'],
  testTimeout: 10000,
  forceExit: true,
};

