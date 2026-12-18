const { mkdirSync, writeFileSync } = require('node:fs');
const { relative, join } = require('node:path');

// Les jobs de couverture exécutent Jest à la racine du service.
module.exports = function writeCiReport(results) {
  const folder = 'coverage';
  mkdirSync(folder, { recursive: true });
  const report = {
    numTotalTests: results.numTotalTests,
    numPassedTests: results.numPassedTests,
    numFailedTests: results.numFailedTests,
    numPendingTests: results.numPendingTests,
    suites: results.testResults.map(suite => ({
      file: relative(process.cwd(), suite.testFilePath),
      failed: suite.numFailingTests,
      failedTests: suite.testResults.filter(test => test.status === 'failed').map(test => test.fullName),
    })),
  };
  writeFileSync(join(folder, 'test-report.json'), JSON.stringify(report));
  if (results.coverageMap) {
    writeFileSync(join(folder, 'coverage-final.json'), JSON.stringify(results.coverageMap));
  }
  return results;
};
