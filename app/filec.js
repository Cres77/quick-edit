// File converter: documents, spreadsheets, PDFs. Libraries load only when a conversion needs them.
{
const $ = id => document.getElementById(id);
const toast = m => window.appToast && window.appToast(m);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmtBytes = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB';
const extOf = n => (n.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
const baseOf = n => n.replace(/\.[^.]+$/, '') || 'file';

const LIB = window.QE_LIBS;
const loaded = {};
const script = src => loaded[src] || (loaded[src] = new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = src; s.onload = res;
  s.onerror = () => { delete loaded[src]; rej(new Error('Could not load the converter. Check your connection and try again.')); };
  document.head.appendChild(s);
}));
const need = async (...ks) => { for (const k of ks) for (const s of [].concat(LIB[k])) await script(s); };

const KINDS = {csv: 'data', tsv: 'data', json: 'data', xlsx: 'data', xls: 'data', ods: 'data', docx: 'docx', md: 'md', markdown: 'md',
  html: 'html', htm: 'html', txt: 'txt', text: 'txt', pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image',
  bmp: 'image', avif: 'image', svg: 'image', heic: 'image', heif: 'image', tif: 'image', tiff: 'image'};
const TARGETS = {
  data: [['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV'], ['json', 'JSON'], ['html', 'HTML table'], ['md', 'Markdown table'], ['tsv', 'TSV (tab-separated)']],
  docx: [['pdf', 'PDF'], ['html', 'HTML'], ['md', 'Markdown'], ['txt', 'Plain text']],
  md: [['html', 'HTML'], ['docx', 'Word (.docx)'], ['pdf', 'PDF'], ['txt', 'Plain text']],
  html: [['md', 'Markdown'], ['docx', 'Word (.docx)'], ['pdf', 'PDF'], ['txt', 'Plain text']],
  txt: [['pdf', 'PDF'], ['docx', 'Word (.docx)'], ['html', 'HTML'], ['md', 'Markdown']],
  pdf: [['txt', 'Plain text'], ['docx', 'Word (.docx), text only'], ['png', 'PNG image per page'], ['jpg', 'JPEG image per page'], ['split', 'One PDF per page']],
  image: [['pdf', 'PDF']]
};
const COLORS = {data: '#1f7a4d', docx: '#2a5bd7', md: '#0b1f4b', html: '#c2410c', txt: '#56648a', pdf: '#c62828', image: '#7c4dcc'};
const LABEL = {data: 'Spreadsheets and data: CSV, TSV, JSON, Excel, ODS', docx: 'Word documents (.docx)', md: 'Markdown', html: 'Web pages (HTML)', txt: 'Plain text', pdf: 'PDF', image: 'Images'};
const ALLOWED = window.QE_DESKTOP ? {has: () => true} : new Set(['txt', 'json', 'md', 'docx', 'csv', 'html', 'pdf', 'xlsx', 'zip', 'png', 'jpg']);
const MIME = {txt: 'text/plain', json: 'application/json', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values', html: 'text/html', pdf: 'application/pdf', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', png: 'image/png', jpg: 'image/jpeg'};

$('fcTable').innerHTML = Object.entries(TARGETS).map(([k, t]) => `<tr><td>${LABEL[k].split(':')[0].replace(/ \(.+\)/, '')}</td><td>${t.map(x => x[1].replace(/ \(.+\)|, text only/, '')).join(', ')}</td></tr>`).join('');

let rows = [], nextId = 1, dl = null;

// ---------- documents: everything goes through HTML ----------
async function toHTML(r) {
  if (r.kind === 'docx') { await need('mammoth'); return (await mammoth.convertToHtml({arrayBuffer: await r.file.arrayBuffer()})).value; }
  if (r.kind === 'md') { await need('marked'); return marked.parse(await r.file.text()); }
  if (r.kind === 'html') { const t = await r.file.text(); const m = t.match(/<body[^>]*>([\s\S]*)<\/body>/i); return m ? m[1] : t; }
  if (r.kind === 'txt') return textToHTML(await r.file.text());
  if (r.kind === 'pdf') return textToHTML(await pdfText(r));
}
const textToHTML = t => t.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter(p => p.trim()).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');

function blocks(html) {
  const d = new DOMParser().parseFromString(html, 'text/html'), out = [];
  d.querySelectorAll('script,style,noscript').forEach(n => n.remove());
  const runs = (node, b = false, i = false, acc = []) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' '); if (t) acc.push({t, b, i}); }
      else if (n.nodeType === 1) {
        const tg = n.tagName;
        if (tg === 'BR') acc.push({t: '\n', b, i});
        else runs(n, b || tg === 'B' || tg === 'STRONG' || /^H\d$/.test(tg) || tg === 'TH', i || tg === 'I' || tg === 'EM', acc);
      }
    }
    return acc;
  };
  const BLOCK = /^(P|H[1-6]|UL|OL|PRE|TABLE|DIV|BLOCKQUOTE|SECTION|ARTICLE|MAIN|HEADER|FOOTER|NAV|ASIDE|FIGURE|HR)$/;
  const walk = (kids, depth) => {
    for (const n of kids) {
      const tg = n.tagName;
      if (/^H[1-6]$/.test(tg)) out.push({type: 'h', level: +tg[1], runs: runs(n)});
      else if (tg === 'P') out.push({type: 'p', runs: runs(n)});
      else if (tg === 'UL' || tg === 'OL') {
        let k = 0;
        for (const li of n.children) {
          if (li.tagName !== 'LI') continue;
          k++;
          const c = li.cloneNode(true); c.querySelectorAll('ul,ol').forEach(x => x.remove());
          out.push({type: 'li', ordered: tg === 'OL', n: k, depth, runs: runs(c)});
          walk([...li.children].filter(x => x.tagName === 'UL' || x.tagName === 'OL'), depth + 1);
        }
      }
      else if (tg === 'PRE') out.push({type: 'pre', text: n.textContent.replace(/\n$/, '')});
      else if (tg === 'TABLE') out.push({type: 'table', rows: [...n.querySelectorAll('tr')].map(tr => [...tr.children].map(td => td.textContent.replace(/\s+/g, ' ').trim()))});
      else if (tg === 'BLOCKQUOTE') { if ([...n.children].some(c => BLOCK.test(c.tagName))) walk(n.children, depth); else out.push({type: 'p', quote: true, runs: runs(n)}); }
      else if (tg === 'HR') out.push({type: 'hr'});
      else if ([...n.children].some(c => BLOCK.test(c.tagName))) walk(n.children, depth);
      else { const r = runs(n); if (r.some(x => x.t.trim())) out.push({type: 'p', runs: r}); }
    }
  };
  if (![...d.body.children].length && d.body.textContent.trim()) out.push({type: 'p', runs: [{t: d.body.textContent.trim()}]});
  walk(d.body.children, 0);
  for (const b of out) if (b.runs) { while (b.runs.length && !b.runs[0].t.trim()) b.runs.shift(); if (b.runs[0]) b.runs[0].t = b.runs[0].t.replace(/^\s+/, ''); }
  return out;
}
const runText = rs => rs.map(r => r.t).join('').replace(/ +\n/g, '\n').trim();

function blocksToText(bs) {
  let s = '', prev = '';
  for (const b of bs) {
    const t = b.type === 'h' ? runText(b.runs).toUpperCase() : b.type === 'p' ? (b.quote ? '> ' : '') + runText(b.runs)
      : b.type === 'li' ? '  '.repeat(b.depth) + (b.ordered ? b.n + '. ' : '- ') + runText(b.runs)
      : b.type === 'pre' ? b.text : b.type === 'table' ? b.rows.map(r => r.join('\t')).join('\n') : '----------';
    s += (s ? (b.type === 'li' && prev === 'li' ? '\n' : '\n\n') : '') + t;
    prev = b.type;
  }
  return s + '\n';
}

const pdfSafe = s => s.replace(/[‘’‚]/g, "'").replace(/[“”„]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
  .replace(/[•●▪]/g, '-').replace(/ /g, ' ').replace(/[^\n\x20-\x7E -ÿ€]/g, '?');
async function blocksToPDF(bs) {
  await need('jspdf');
  const pdf = new window.jspdf.jsPDF({unit: 'pt', format: 'a4'}), M = 56, PW = pdf.internal.pageSize.getWidth(), PH = pdf.internal.pageSize.getHeight(), TW = PW - 2 * M;
  let y = M;
  const room = h => { if (y + h > PH - M) { pdf.addPage(); y = M; } };
  const write = (str, size, style = 'normal', indent = 0, font = 'helvetica', lead = 1.38) => {
    pdf.setFont(font, style); pdf.setFontSize(size);
    for (const ln of pdf.splitTextToSize(pdfSafe(str), TW - indent)) { room(size * lead); pdf.text(ln, M + indent, y + size); y += size * lead; }
  };
  const SZ = {1: 22, 2: 18, 3: 15, 4: 13, 5: 12, 6: 11};
  pdf.setTextColor(20, 22, 26);
  for (const b of bs) {
    if (b.type === 'h') { if (y > M) y += SZ[b.level] * 0.6; room(SZ[b.level] * 3); write(runText(b.runs), SZ[b.level], 'bold'); y += 4; }
    else if (b.type === 'p') { const all = k => b.runs.filter(r => r.t.trim()).every(r => r[k]); write(runText(b.runs), 11, all('b') ? 'bold' : all('i') ? 'italic' : 'normal', b.quote ? 18 : 0); y += 8; }
    else if (b.type === 'li') { write((b.ordered ? b.n + '.  ' : '-  ') + runText(b.runs), 11, 'normal', 14 + b.depth * 16); y += 3; }
    else if (b.type === 'pre') { pdf.setFillColor(244, 245, 248); write(b.text, 9.5, 'normal', 0, 'courier', 1.3); y += 8; }
    else if (b.type === 'hr') { room(14); pdf.setDrawColor(180); pdf.line(M, y + 6, PW - M, y + 6); y += 16; }
    else if (b.type === 'table' && b.rows.length) {
      const cols = Math.max(...b.rows.map(r => r.length)), cw = TW / cols;
      pdf.setFontSize(9.5); pdf.setDrawColor(200);
      b.rows.forEach((r, ri) => {
        pdf.setFont('helvetica', ri === 0 ? 'bold' : 'normal');
        const cells = Array.from({length: cols}, (_, i) => pdf.splitTextToSize(pdfSafe(r[i] || ''), cw - 8));
        const h = Math.max(...cells.map(c => c.length)) * 12 + 8;
        room(h);
        cells.forEach((c, i) => { pdf.rect(M + i * cw, y, cw, h); c.forEach((ln, li) => pdf.text(ln, M + i * cw + 4, y + 14 + li * 12)); });
        y += h;
      });
      y += 10;
    }
  }
  return pdf.output('blob');
}

const xml = s => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
async function blocksToDOCX(bs) {
  const F = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>';
  const run = (r, extra = '') => r.t === '\n' ? '<w:r><w:br/></w:r>' : `<w:r><w:rPr>${extra.includes('rFonts') ? '' : F}${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}${extra}</w:rPr><w:t xml:space="preserve">${xml(r.t)}</w:t></w:r>`;
  const para = (rs, ppr = '', rpr = '') => `<w:p><w:pPr>${ppr}</w:pPr>${rs.map(r => run(r, rpr)).join('')}</w:p>`;
  const HS = {1: 40, 2: 32, 3: 28, 4: 26, 5: 24, 6: 22};
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + [1, 2, 3, 4, 5, 6].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${n < 3 ? 320 : 240}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="1F2A44"/><w:sz w:val="${HS[n]}"/></w:rPr></w:style>`).join('') + '</w:styles>';
  let body = '';
  for (const b of bs) {
    if (b.type === 'h') body += para(b.runs.map(r => ({...r, b: false})), `<w:pStyle w:val="Heading${b.level}"/>`);
    else if (b.type === 'p') body += para(b.runs, '<w:spacing w:after="160"/>' + (b.quote ? '<w:ind w:left="567"/>' : ''), '<w:sz w:val="22"/>');
    else if (b.type === 'li') body += para([{t: (b.ordered ? b.n + '.' : '•') + '\t'}, ...b.runs], `<w:tabs><w:tab w:val="left" w:pos="${720 + b.depth * 360}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${720 + b.depth * 360}" w:hanging="360"/>`, '<w:sz w:val="22"/>');
    else if (b.type === 'pre') body += `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F3F6"/></w:pPr>${b.text.split('\n').map((l, i) => (i ? '<w:r><w:br/></w:r>' : '') + run({t: l}, '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="19"/>')).join('')}</w:p>`;
    else if (b.type === 'hr') body += para([], '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>');
    else if (b.type === 'table' && b.rows.length) {
      const cols = Math.max(...b.rows.map(r => r.length)), gw = Math.floor(9638 / cols);
      body += `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BBBBBB"/>`).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${'<w:gridCol w:w="' + gw + '"/>'.repeat(cols)}</w:tblGrid>`
        + b.rows.map((r, ri) => `<w:tr>${Array.from({length: cols}, (_, i) => `<w:tc><w:tcPr><w:tcW w:w="${gw}" w:type="dxa"/></w:tcPr><w:p>${run({t: r[i] || '', b: ri === 0}, '<w:sz w:val="20"/>')}</w:p></w:tc>`).join('')}</w:tr>`).join('')
        + '</w:tbl><w:p/>';
    }
  }
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  z.file('word/styles.xml', styles);
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body || '<w:p/>'}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return z.generateAsync({type: 'blob', mimeType: MIME.docx});
}

async function htmlToMD(html) {
  await need('turndown');
  const td = new TurndownService({headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*'});
  td.addRule('table', {filter: 'table', replacement: (_, node) => '\n\n' + mdTable([...node.querySelectorAll('tr')].map(tr => [...tr.children].map(c => c.textContent.replace(/\s+/g, ' ').trim()))) + '\n\n'});
  return td.turndown(html).trim() + '\n';
}
function mdTable(rows) {
  if (!rows.length) return '';
  const cols = Math.max(...rows.map(r => r.length)), cell = v => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const line = r => '| ' + Array.from({length: cols}, (_, i) => cell(r[i])).join(' | ') + ' |';
  return [line(rows[0]), '| ' + Array(cols).fill('---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n');
}
const htmlDoc = (title, body) => `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(title)}</title>\n<style>body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;color:#1a1d23}table{border-collapse:collapse;margin:16px 0}td,th{border:1px solid #ccd;padding:6px 10px;text-align:left}pre{background:#f3f4f7;padding:12px;overflow:auto}img{max-width:100%}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

// ---------- spreadsheets and data ----------
async function workbook(r) {
  await need('xlsx');
  if (r.ext === 'json') {
    let j; try { j = JSON.parse(await r.file.text()); } catch (e) { throw new Error('This JSON file has a syntax error: ' + e.message); }
    const wb = XLSX.utils.book_new();
    const add = (list, name) => {
      const ws = list.every(Array.isArray) ? XLSX.utils.aoa_to_sheet(list)
        : XLSX.utils.json_to_sheet(list.map(o => o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v !== null && typeof v === 'object' ? JSON.stringify(v) : v])) : {value: o}));
      XLSX.utils.book_append_sheet(wb, ws, String(name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
    };
    if (Array.isArray(j)) add(j, 'Sheet1');
    else if (j && typeof j === 'object') { const arrs = Object.entries(j).filter(([, v]) => Array.isArray(v)); if (arrs.length) arrs.forEach(([k, v]) => add(v, k)); else add([j], 'Sheet1'); }
    else throw new Error('This JSON holds a single value, not a list of records.');
    return wb;
  }
  if (r.ext === 'csv' || r.ext === 'tsv') return XLSX.read(await r.file.text(), {type: 'string', raw: true});
  return XLSX.read(await r.file.arrayBuffer(), {type: 'array'});
}
async function fromData(r, t) {
  const wb = await workbook(r), sheets = wb.SheetNames.map(n => [n, wb.Sheets[n]]), multi = sheets.length > 1, base = baseOf(r.name);
  const safe = n => n.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'sheet';
  if (t === 'xlsx') return one(base + '.xlsx', new Blob([XLSX.write(wb, {type: 'array', bookType: 'xlsx'})], {type: MIME.xlsx}));
  if (t === 'csv' || t === 'tsv') {
    const files = sheets.map(([n, ws]) => [`${base}${multi ? '-' + safe(n) : ''}.${t}`, XLSX.utils.sheet_to_csv(ws, t === 'tsv' ? {FS: '\t'} : {})]);
    return files.length === 1 ? one(files[0][0], new Blob([files[0][1]], {type: MIME[t]}), files[0][1]) : many(base + '-' + t + '.zip', files, files.map(f => '# ' + f[0] + '\n' + f[1]).join('\n'));
  }
  if (t === 'json') {
    const data = multi ? Object.fromEntries(sheets.map(([n, ws]) => [n, XLSX.utils.sheet_to_json(ws, {defval: ''})])) : XLSX.utils.sheet_to_json(sheets[0][1], {defval: ''});
    const s = JSON.stringify(data, null, 2) + '\n';
    return one(base + '.json', new Blob([s], {type: MIME.json}), s);
  }
  if (t === 'html') {
    const body = sheets.map(([n, ws]) => (multi ? `<h2>${esc(n)}</h2>\n` : '') + (XLSX.utils.sheet_to_html(ws).match(/<table[\s\S]*<\/table>/i) || [''])[0]).join('\n');
    const s = htmlDoc(base, `<h1>${esc(base)}</h1>\n${body}`);
    return one(base + '.html', new Blob([s], {type: MIME.html}), s);
  }
  if (t === 'md') {
    const s = sheets.map(([n, ws]) => (multi ? `## ${n}\n\n` : '') + mdTable(XLSX.utils.sheet_to_json(ws, {header: 1, defval: ''}))).join('\n\n') + '\n';
    return one(base + '.md', new Blob([s], {type: MIME.md}), s);
  }
}

// ---------- PDF ----------
async function pdfDoc(r) {
  await need('pdfjs');
  return pdfjsLib.getDocument({data: new Uint8Array(await r.file.arrayBuffer()), isEvalSupported: false, disableFontFace: false}).promise;
}
async function pdfText(r) {
  const doc = await pdfDoc(r), parts = [];
  for (let p = 1; p <= doc.numPages; p++) {
    status(r, `Reading page ${p} of ${doc.numPages}…`);
    const tc = await (await doc.getPage(p)).getTextContent();
    let s = '';
    for (const it of tc.items) s += it.str + (it.hasEOL ? '\n' : '');
    parts.push(s.replace(/[ \t]+\n/g, '\n').trim());
  }
  const out = parts.join('\n\n');
  if (!out.trim()) throw new Error('This PDF has no text to extract. It may be a scan; try PNG or JPEG pages instead.');
  return out;
}
async function pdfImages(r, t) {
  const doc = await pdfDoc(r), files = [], base = baseOf(r.name), pad = String(doc.numPages).length;
  for (let p = 1; p <= doc.numPages; p++) {
    status(r, `Drawing page ${p} of ${doc.numPages}…`);
    const page = await doc.getPage(p), v1 = page.getViewport({scale: 1}), vp = page.getViewport({scale: Math.min(2.5, 2200 / v1.width)});
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    await page.render({canvasContext: x, viewport: vp}).promise;
    files.push([`${base}-page-${String(p).padStart(pad, '0')}.${t}`, await new Promise(res => c.toBlob(res, t === 'png' ? 'image/png' : 'image/jpeg', 0.9))]);
  }
  return files.length === 1 ? one(files[0][0], files[0][1]) : many(`${base}-${t}-pages.zip`, files);
}
async function pdfSplit(r) {
  await need('pdflib');
  const src = await PDFLib.PDFDocument.load(await r.file.arrayBuffer(), {ignoreEncryption: true}), n = src.getPageCount(), files = [], base = baseOf(r.name), pad = String(n).length;
  for (let i = 0; i < n; i++) {
    status(r, `Splitting page ${i + 1} of ${n}…`);
    const d = await PDFLib.PDFDocument.create(), [pg] = await d.copyPages(src, [i]); d.addPage(pg);
    files.push([`${base}-page-${String(i + 1).padStart(pad, '0')}.pdf`, new Blob([await d.save()], {type: MIME.pdf})]);
  }
  return many(`${base}-pages.zip`, files);
}
async function imagesToPDF(list) {
  await need('pdflib');
  const out = await PDFLib.PDFDocument.create();
  for (const r of list) {
    const {img} = window.convDecode ? await window.convDecode(r.file, r.name) : {img: await createImageBitmap(r.file)};
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d'), png = /^(png|gif|webp|svg)$/.test(r.ext);
    if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
    x.drawImage(img, 0, 0, w, h);
    const bytes = new Uint8Array(await (await new Promise(res => c.toBlob(res, png ? 'image/png' : 'image/jpeg', 0.92))).arrayBuffer());
    const em = png ? await out.embedPng(bytes) : await out.embedJpg(bytes), pw = w * 0.75, ph = h * 0.75;
    out.addPage([pw, ph]).drawImage(em, {x: 0, y: 0, width: pw, height: ph});
  }
  return new Blob([await out.save()], {type: MIME.pdf});
}

// ---------- results ----------
const one = (name, blob, text = null) => ({name, blob, text});
async function many(name, files, text = null) {
  const z = new JSZip(); files.forEach(([n, d]) => z.file(n, d));
  return {name, blob: await z.generateAsync({type: 'blob'}), text, count: files.length};
}

async function convert(r) {
  const t = r.target, base = baseOf(r.name);
  if (r.kind === 'data') return fromData(r, t);
  if (r.kind === 'image') return one(base + '.pdf', await imagesToPDF([r]));
  if (r.kind === 'pdf' && (t === 'png' || t === 'jpg')) return pdfImages(r, t);
  if (r.kind === 'pdf' && t === 'split') return pdfSplit(r);
  if (t === 'txt' && r.kind === 'txt') return one(base + '.txt', r.file);
  if (t === 'txt' && r.kind === 'pdf') { const s = await pdfText(r); return one(base + '.txt', new Blob([s + '\n'], {type: MIME.txt}), s); }
  const html = await toHTML(r);
  status(r, 'Converting…');
  if (t === 'html') { const s = r.kind === 'html' ? await r.file.text() : htmlDoc(base, html); return one(base + '.html', new Blob([s], {type: MIME.html}), s); }
  if (t === 'md') { const s = await htmlToMD(html); return one(base + '.md', new Blob([s], {type: MIME.md}), s); }
  const bs = blocks(html);
  if (t === 'txt') { const s = blocksToText(bs); return one(base + '.txt', new Blob([s], {type: MIME.txt}), s); }
  if (t === 'pdf') return one(base + '.pdf', await blocksToPDF(bs));
  if (t === 'docx') return one(base + '.docx', await blocksToDOCX(bs));
  throw new Error('This conversion is not available.');
}

function status(r, s) { r.status = s; const el = document.querySelector(`[data-st="${r.id}"]`); if (el) el.textContent = s; }

async function run(r) {
  if (!r.kind) return;
  const my = (r.job = (r.job || 0) + 1);
  r.out = null; r.err = null; status(r, 'Converting…'); render();
  try {
    const out = await convert(r);
    if (my !== r.job) return;
    r.out = out;
  } catch (e) { if (my === r.job) r.err = e && e.message || String(e); }
  if (my === r.job) { r.status = ''; render(); }
}

function render() {
  const q = $('fcQ');
  q.innerHTML = rows.length ? rows.map(r => {
    const ext = (r.ext || '?').toUpperCase().slice(0, 4), col = COLORS[r.kind] || '#8a93ad';
    const opts = r.kind ? TARGETS[r.kind].filter(([k]) => k !== r.ext && !(k === 'md' && r.ext === 'markdown') && !(k === 'html' && r.ext === 'htm')).map(([k, l]) => `<option value="${k}" ${k === r.target ? 'selected' : ''}>${l}</option>`).join('') : '';
    const res = r.out ? `<b style="color:var(--mag)">${esc(r.out.name)}</b> · ${fmtBytes(r.out.blob.size)}${r.out.count ? ` · ${r.out.count} files in a zip` : ''}` : r.err ? `<b style="color:var(--mag)">${esc(r.err)}</b>` : r.kind ? `<span data-st="${r.id}">${esc(r.status || 'Converting…')}</span>` : '';
    return `<li class="item">
      <div class="ftype" style="background:${col}" aria-hidden="true">${esc(ext)}</div>
      <div>
        <div class="nm">${esc(r.name)}</div>
        <div class="meta">${fmtBytes(r.file.size)}${r.kind ? '' : ` · <b style="color:var(--mag)">.${esc(r.ext)} files can't be converted here</b>`}</div>
        ${r.kind ? `<div class="row" style="flex-wrap:wrap;gap:8px;margin:4px 0"><label for="fct-${r.id}" style="font-size:14px;font-weight:700">Convert to</label><select id="fct-${r.id}" data-t="${r.id}">${opts}</select></div>` : ''}
        <div class="meta" style="margin:0">${res}</div>
        ${r.out && r.out.text ? `<details><summary>Preview</summary><pre class="pv">${esc(r.out.text.slice(0, 4000))}${r.out.text.length > 4000 ? '\n…' : ''}</pre></details>` : ''}
      </div>
      <div class="acts">
        ${r.kind ? `<button type="button" class="btn pri" data-sv="${r.id}" ${r.out && dl ? '' : 'disabled'}>Save${r.out ? ' .' + esc(dlName(r.out).split('.').pop()) : ''}</button>` : ''}
        <button type="button" class="x" data-rmf="${r.id}">Remove</button>
      </div>
    </li>`;
  }).join('') : '<li class="empty">No files yet. Add some above to start converting.</li>';
  const pdfs = rows.filter(r => r.kind === 'pdf').length, imgs = rows.filter(r => r.kind === 'image').length;
  $('fcMerge').hidden = pdfs < 2; $('fcMerge').textContent = `Merge ${pdfs} PDFs`;
  $('fcImgPdf').hidden = imgs < 2; $('fcImgPdf').textContent = `${imgs} images to one PDF`;
  $('fcAll').disabled = !dl || !rows.some(r => r.out);
  $('fcClear').disabled = !rows.length;
  $('fcTitle').textContent = rows.length ? `Files (${rows.length})` : 'Files';
}
const dlName = o => ALLOWED.has(extOf(o.name)) ? o.name : baseOf(o.name) + '-' + extOf(o.name) + '.zip';

function add(file, name) {
  const ext = extOf(name), kind = KINDS[ext] || null;
  const r = {id: nextId++, file, name, ext, kind, target: null};
  if (kind) r.target = TARGETS[kind].map(t => t[0]).find(k => k !== ext);
  rows.push(r);
  render(); run(r);
}
function addFiles(list) { for (const f of list) add(f, f.name); }

async function save(r) {
  if (!dl || !r.out) return;
  const n = dlName(r.out);
  let data = r.out.blob;
  if (n !== r.out.name) { const z = new JSZip(); z.file(r.out.name, r.out.blob); data = await z.generateAsync({type: 'blob'}); }
  try { await dl.save({filename: n, data}); toast('Saved ' + n); }
  catch (e) { if (e && e.code !== 'declined') toast('Could not save: ' + (e.message || e.code)); }
}
async function saveDirect(name, blob) {
  if (!dl) { toast('Saving works when this page is opened in Claude.'); return; }
  try { await dl.save({filename: name, data: blob}); toast('Saved ' + name); }
  catch (e) { if (e && e.code !== 'declined') toast('Could not save: ' + (e.message || e.code)); }
}

// ---------- events ----------
const drop = $('fcDrop'), input = $('fcFile');
drop.addEventListener('click', () => input.click());
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
const onFiles = () => document.body.dataset.view === 'files';
document.addEventListener('drop', e => { if (onFiles() && e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
document.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (onFiles() && f.length) addFiles(f); });
$('fcQ').addEventListener('change', e => { const id = e.target.dataset.t; if (!id) return; const r = rows.find(x => x.id == id); r.target = e.target.value; run(r); });
$('fcQ').addEventListener('click', e => {
  const s = e.target.closest('[data-sv]'), rm = e.target.closest('[data-rmf]');
  if (s) save(rows.find(x => x.id == s.dataset.sv));
  if (rm) { rows = rows.filter(x => x.id != rm.dataset.rmf); render(); }
});
$('fcClear').addEventListener('click', () => { rows = []; render(); });
$('fcAll').addEventListener('click', async () => {
  const done = rows.filter(r => r.out); if (!dl || !done.length) return;
  const z = new JSZip(), used = {};
  for (const r of done) { let n = r.out.name; if (used[n]) n = n.replace(/(\.[^.]+)$/, `-${++used[n]}$1`); else used[n] = 1; z.file(n, r.out.blob); }
  await saveDirect('converted-files.zip', await z.generateAsync({type: 'blob'}));
});
$('fcMerge').addEventListener('click', async () => {
  const b = $('fcMerge'); b.disabled = true; b.textContent = 'Merging…';
  try {
    await need('pdflib');
    const out = await PDFLib.PDFDocument.create();
    for (const r of rows.filter(x => x.kind === 'pdf')) { const src = await PDFLib.PDFDocument.load(await r.file.arrayBuffer(), {ignoreEncryption: true}); (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p)); }
    await saveDirect('merged.pdf', new Blob([await out.save()], {type: MIME.pdf}));
  } catch (e) { toast('Could not merge: ' + e.message); }
  b.disabled = false; render();
});
$('fcImgPdf').addEventListener('click', async () => {
  const b = $('fcImgPdf'); b.disabled = true; b.textContent = 'Building PDF…';
  try { await saveDirect('images.pdf', await imagesToPDF(rows.filter(x => x.kind === 'image'))); }
  catch (e) { toast('Could not build the PDF: ' + e.message); }
  b.disabled = false; render();
});

render();
if (window.claude && window.claude.use) window.claude.use('downloads').then(d => { dl = d; render(); }).catch(() => {});
}
