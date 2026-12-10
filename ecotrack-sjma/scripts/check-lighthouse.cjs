const { readFileSync } = require('node:fs');

// Usage: node check-lighthouse.cjs <report.json> <categorie> <url> [--warn-only]
// --warn-only : le score/audits insuffisants sont REMONTÉS en warning (non
// bloquant) mais un rapport inexploitable (runtimeError, URL différente, score
// manquant) échoue toujours. Permet de ne pas bloquer la CI tant que la page
// n'est pas améliorée (cf. ticket Lighthouse /login), puis de repasser en
// strict en retirant le flag.
const [file, category, target, ...flags] = process.argv.slice(2);
const warnOnly = flags.includes('--warn-only');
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

const reportProblem = (message) => {
  if (warnOnly) {
    console.warn(`::warning::${message}`);
  } else {
    console.error(message);
    process.exitCode = 1;
  }
};

const score = report.categories?.[category]?.score;
if (typeof score !== 'number' || !Number.isFinite(score)) throw new Error('Score Lighthouse manquant');
const scoreLine = `${category} : ${Math.round(score * 100)}/100 (minimum ${thresholds[category] * 100})`;
console.log(scoreLine);
if (score < thresholds[category]) {
  reportProblem(`${scoreLine} — en dessous du seuil${warnOnly ? ' (non bloquant)' : ''}`);
}

if (category === 'accessibility') {
  // Contrôles automatisés indispensables sur le formulaire de connexion.
  for (const id of ['document-title', 'html-has-lang', 'button-name']) {
    if (report.audits?.[id]?.score !== 1) {
      reportProblem(`Contrôle d’accessibilité à vérifier : ${id}`);
    }
  }
}
