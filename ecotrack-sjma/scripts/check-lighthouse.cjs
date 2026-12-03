const { readFileSync } = require('node:fs');

const [file, category, target] = process.argv.slice(2);
const thresholds = { performance: 0.80, accessibility: 0.90 };
if (!Object.hasOwn(thresholds, category)) throw new Error('Catégorie Lighthouse inconnue');

const report = JSON.parse(readFileSync(file, 'utf8'));
if (report.runtimeError) throw new Error(report.runtimeError.message);
// Comparaison tolerante : Lighthouse peut renvoyer une URL avec/sans slash
// final ou avec un fragment. On compare le chemin normalise pour eviter un
// echec qui ne reflete pas la qualite de la page.
const normalize = (url) => {
  if (!url) return '';
  try {
    const { hostname, port, pathname } = new URL(url);
    return hostname + ':' + (port || '80') + pathname.replace(/\/+$/, '');
  } catch {
    return String(url).replace(/\/+$/, '');
  }
};
if (normalize(report.finalDisplayedUrl) !== normalize(target)) throw new Error('La page mesurée diffère du parcours de connexion');

const score = report.categories?.[category]?.score;
if (typeof score !== 'number' || !Number.isFinite(score)) throw new Error('Score Lighthouse manquant');
console.log(`${category} : ${Math.round(score * 100)}/100 (minimum ${thresholds[category] * 100})`);
if (score < thresholds[category]) process.exitCode = 1;

if (category === 'accessibility') {
  // Contrôles automatisés indispensables sur le formulaire de connexion.
  for (const id of ['document-title', 'html-has-lang', 'button-name']) {
    if (report.audits?.[id]?.score !== 1) {
      console.error(`Contrôle d’accessibilité à vérifier : ${id}`);
      process.exitCode = 1;
    }
  }
}
