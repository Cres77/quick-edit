// Copies the browser libraries and fonts the app uses into app/vendor, so the desktop app works offline.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const nm = p => path.join(root, 'node_modules', p);
const out = path.join(root, 'app', 'vendor');

const LIBS = {
  'jszip.min.js': 'jszip/dist/jszip.min.js',
  'xlsx.full.min.js': 'xlsx/dist/xlsx.full.min.js',
  'pdf-lib.min.js': 'pdf-lib/dist/pdf-lib.min.js',
  'pdf.min.js': 'pdfjs-dist/build/pdf.min.js',
  'pdf.worker.min.js': 'pdfjs-dist/build/pdf.worker.min.js',
  'mammoth.browser.min.js': 'mammoth/mammoth.browser.min.js',
  'marked.min.js': 'marked/marked.min.js',
  'turndown.js': 'turndown/lib/turndown.browser.umd.js',
  'jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js',
  'heic2any.min.js': 'heic2any/dist/heic2any.min.js',
  'pako.min.js': 'pako/dist/pako.min.js',
  'UTIF.js': 'utif/UTIF.js'
};

const FONTS = {
  'red-hat-display': ['400', '700', '800'],
  'red-hat-text': ['400', '500', '700'],
  'anton': ['400'],
  'bebas-neue': ['400'],
  'caveat': ['400', '700'],
  'pacifico': ['400'],
  'permanent-marker': ['400'],
  'playfair-display': ['400', '700', '400-italic', '700-italic'],
  'roboto-mono': ['400', '700']
};

fs.rmSync(out, {recursive: true, force: true});
fs.mkdirSync(path.join(out, 'fonts', 'files'), {recursive: true});
fs.mkdirSync(path.join(out, 'licenses'), {recursive: true});

const licensed = new Set();
function copyLicense(pkg) {
  if (licensed.has(pkg)) return;
  licensed.add(pkg);
  const dir = nm(pkg);
  const file = fs.readdirSync(dir).find(f => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  if (file) fs.copyFileSync(path.join(dir, file), path.join(out, 'licenses', pkg.replace('/', '__') + '.txt'));
}
const pkgOf = p => p.startsWith('@') ? p.split('/').slice(0, 2).join('/') : p.split('/')[0];

for (const [name, src] of Object.entries(LIBS)) {
  const from = nm(src);
  if (!fs.existsSync(from)) throw new Error(`Missing ${src}. Run npm install first.`);
  fs.copyFileSync(from, path.join(out, name));
  copyLicense(pkgOf(src));
}

let css = '/* Fonts bundled from @fontsource packages (SIL Open Font License). */\n';
let fontFiles = 0;
for (const [family, weights] of Object.entries(FONTS)) {
  const pkg = '@fontsource/' + family;
  for (const w of weights) {
    let text = fs.readFileSync(nm(`${pkg}/${w}.css`), 'utf8');
    text = text.replace(/,\s*url\(\.\/files\/[^)]+\.woff\)\s*format\(['"]woff['"]\)/g, '');
    text = text.replace(/url\(\.\/files\/([^)]+\.woff2)\)/g, (m, file) => {
      fs.copyFileSync(nm(`${pkg}/files/${file}`), path.join(out, 'fonts', 'files', file));
      fontFiles++;
      return `url(files/${file})`;
    });
    css += text + '\n';
  }
  copyLicense(pkg);
}
fs.writeFileSync(path.join(out, 'fonts', 'fonts.css'), css);

console.log(`Vendor ready: ${Object.keys(LIBS).length} libraries, ${fontFiles} font files, ${licensed.size} licences.`);
