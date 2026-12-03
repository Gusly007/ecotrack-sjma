import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { preview } from 'vite';

const [category] = process.argv.slice(2);
if (!['performance', 'accessibility'].includes(category)) throw new Error('Catégorie Lighthouse inconnue');
const target = 'http://127.0.0.1:4173/ecotrack-sjma/login';
const directory = join('reports', category);
const stem = category === 'performance' ? 'lighthouse' : 'lighthouse-accessibility';
await mkdir(directory, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 4173, strictPort: true } });
try {
  const chrome = await launch({ chromeFlags: ['--headless', '--disable-dev-shm-usage'] });
  try {
    const result = await lighthouse(target, {
      port: chrome.port, onlyCategories: [category], output: ['json', 'html'],
    });
    const [json, html] = result.report;
    await writeFile(join(directory, stem + '.report.json'), json);
    await writeFile(join(directory, stem + '.report.html'), html);
  } finally {
    await chrome.kill();
  }
} finally {
  await server.close();
}
