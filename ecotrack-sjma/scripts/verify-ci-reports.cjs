const { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const services = [
  'api-gateway', 'service-analytics', 'service-containers', 'service-gamifications',
  'service-iot', 'service-routes', 'service-users', 'frontend',
];
const nonempty = (path) => existsSync(path) && statSync(path).isFile() && statSync(path).size > 0;
const summary = [];
for (const service of services) {
  const dir = join('reports', 'coverage', 'coverage-' + service);
  const target = join('reports', 'tests', service);
  mkdirSync(target, { recursive: true });
  const errors = [];
  if (!['coverage-final.json', 'index.html', 'lcov-report/index.html'].some(file => nonempty(join(dir, file)))) {
    errors.push('couverture manquante');
  }
  const file = service === 'service-routes' ? 'test-report.html' : 'test-report.json';
  let counts = '';
  try {
    if (!nonempty(join(dir, file))) throw new Error('rapport de tests manquant');
    copyFileSync(join(dir, file), join(target, file));
    if (file.endsWith('.json')) {
      const result = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      if (!Number.isInteger(result.numTotalTests) || result.numTotalTests < 1 ||
          !Number.isInteger(result.numFailedTests)) throw new Error('rapport de tests vide ou invalide');
      counts = ` (${result.numTotalTests} tests, ${result.numFailedTests} en échec)`;
    } else if (!/<html[\s>]/i.test(readFileSync(join(dir, file), 'utf8'))) {
      throw new Error('rapport Jest HTML invalide');
    }
  } catch (error) {
    errors.push(error.message);
  }
  if (errors.length) process.exitCode = 1;
  summary.push(`${service} — ${errors.length ? errors.join(', ') : 'rapports disponibles'}${counts}`);
}
const text = summary.join('\n') + '\n';
writeFileSync('reports/artifact-summary.txt', text);
console.log(text.trimEnd());
