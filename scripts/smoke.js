// Self-test: opens the app in a hidden window, checks every bundled library, font and the save path, then exits.
// Run with: npm run smoke
const {app, BrowserWindow} = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const {registerIpc} = require('../main-ipc');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-edit-smoke-'));
const fakeDialog = {showSaveDialog: async (win, opts) => ({canceled: false, filePath: path.join(tmp, path.basename(opts.defaultPath))})};

const CHECK = `(async () => {
  const out = {desktop: window.QE_DESKTOP, errors: []};
  const load = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('failed ' + src)); document.head.appendChild(s); });
  const globals = {xlsx: 'XLSX', pdflib: 'PDFLib', pdfjs: 'pdfjsLib', mammoth: 'mammoth', marked: 'marked', turndown: 'TurndownService', jspdf: 'jspdf', heic2any: 'heic2any', pako: 'pako', utif: 'UTIF'};
  out.libs = {jszip: !!window.JSZip};
  for (const [k, g] of Object.entries(globals)) {
    try { for (const s of [].concat(QE_LIBS[k])) await load(s); out.libs[k] = !!window[g]; } catch (e) { out.libs[k] = e.message; }
  }
  // PDF round trip: build with jsPDF, read back with pdf.js (bundled worker, no network)
  const pdf = new jspdf.jsPDF(); pdf.text('Quick Edit smoke test', 20, 20);
  const doc = await pdfjsLib.getDocument({data: new Uint8Array(pdf.output('arraybuffer')), isEvalSupported: false}).promise;
  const tc = await (await doc.getPage(1)).getTextContent();
  out.pdfText = tc.items.map(i => i.str).join('');
  // Fonts load from the bundled files
  const fams = ['Red Hat Display', 'Anton', 'Bebas Neue', 'Playfair Display', 'Pacifico', 'Permanent Marker', 'Caveat', 'Roboto Mono'];
  await Promise.all(fams.map(f => document.fonts.load('400 32px "' + f + '"')));
  out.fonts = Object.fromEntries(fams.map(f => [f, document.fonts.check('400 32px "' + f + '"')]));
  // Saving goes through the native bridge
  const dl = await window.claude.use('downloads');
  out.save = await dl.save({filename: 'smoke.txt', data: new Blob(['hello from quick edit'])});
  // Editor opens an image
  const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(0, 0, 10, 10);
  window.editorOpen(await new Promise(r => c.toBlob(r, 'image/png')), 'test.png');
  await new Promise(r => setTimeout(r, 500));
  out.editor = {hash: location.hash, canvasShown: !document.getElementById('cv').hidden, info: document.getElementById('edInfo').textContent};
  // File converter: CSV to JSON
  location.hash = '#files';
  const dt = new DataTransfer(); dt.items.add(new File(['a,b\\n1,2\\n'], 't.csv', {type: 'text/csv'}));
  const inp = document.getElementById('fcFile'); inp.files = dt.files; inp.dispatchEvent(new Event('change'));
  const sel = document.querySelector('#fcQ select'); sel.value = 'json'; sel.dispatchEvent(new Event('change', {bubbles: true}));
  for (let i = 0; i < 40 && !document.querySelector('#fcQ pre'); i++) await new Promise(r => setTimeout(r, 100));
  out.csvToJson = document.querySelector('#fcQ pre')?.textContent.replace(/\\s+/g, ' ');
  return out;
})()`;

app.whenReady().then(async () => {
  registerIpc({dialog: fakeDialog, downloadsDir: () => tmp});
  const win = new BrowserWindow({show: false, webPreferences: {preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true}});
  const problems = [];
  win.webContents.on('console-message', (e, ...args) => {
    const level = e.level ?? args[0], msg = e.message ?? args[1];
    if (level === 'error' || level === 3) problems.push(msg);
  });
  let code = 0;
  try {
    await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
    const r = await win.webContents.executeJavaScript(CHECK);
    r.savedFile = fs.readFileSync(path.join(tmp, 'smoke.txt'), 'utf8');
    r.consoleErrors = problems;
    console.log(JSON.stringify(r, null, 2));
    const ok = r.desktop && Object.values(r.libs).every(v => v === true) && /smoke test/.test(r.pdfText) && Object.values(r.fonts).every(Boolean)
      && r.save.status === 'saved' && r.savedFile === 'hello from quick edit' && r.editor.canvasShown && /"a": "1"/.test(r.csvToJson || '') && !problems.length;
    console.log(ok ? 'SMOKE TEST PASSED' : 'SMOKE TEST FAILED');
    code = ok ? 0 : 1;
  } catch (e) {
    console.error('SMOKE TEST CRASHED', e);
    code = 1;
  }
  fs.rmSync(tmp, {recursive: true, force: true});
  app.exit(code);
});
