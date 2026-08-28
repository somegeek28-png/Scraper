const archiver = require('archiver');

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildSummary(detail, query) {
  return {
    generatedAt: detail.scrapedAt,
    query,
    sourceUrl: detail.sourceUrl,
    header: detail.header,
    sections: detail.sections.map((s) => ({
      title: s.title,
      key: s.key,
      present: s.present,
      tabNames: s.tabNames,
      text: s.content.text,
      tableCount: s.content.tables.length,
      fileCount: s.content.files.length,
    })),
    extras: detail.extras ? detail.extras.map((e) => ({ name: e.name, present: e.present })) : [],
  };
}

function buildFullReportHtml(detail) {
  const title = `Case ${detail.query.caseType}/${detail.query.caseNo}/${detail.query.year}`;
  const headerRows = detail.header
    ? Object.entries(detail.header)
        .map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`)
        .join('')
    : '';
  const sectionHtml = detail.sections
    .map(
      (s, i) => `
<section>
  <h2>${i + 1}. ${escapeHtml(s.title)}</h2>
  ${s.present ? s.content.html : '<p class="empty">No data</p>'}
</section>`
    )
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(title)}</title>
<style>
body{font-family:Arial,sans-serif;margin:24px;color:#222;background:#fff}
h1{color:#0b3a63;border-bottom:2px solid #0b3a63;padding-bottom:6px}
h2{color:#0b3a63;background:#eef4fb;padding:6px 10px;margin-top:28px;border-left:4px solid #0b3a63}
table{border-collapse:collapse;width:100%;margin:8px 0;font-size:13px}
th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#0b3a63;color:#fff}
tr:nth-child(even){background:#f7f9fc}
.empty{color:#999;font-style:italic}
a{color:#0b6ab0}
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>Scraped from ${escapeHtml(detail.sourceUrl)}</p>
<p>Generated: ${escapeHtml(detail.scrapedAt)}</p>
${headerRows ? `<table>${headerRows}</table>` : ''}
${sectionHtml}
</body>
</html>`;
}

function buildFullReportText(detail) {
  const lines = [];
  lines.push(`CASE REPORT  ${detail.query.caseType}/${detail.query.caseNo}/${detail.query.year}`);
  lines.push(`Source: ${detail.sourceUrl}`);
  lines.push(`Generated: ${detail.scrapedAt}`);
  lines.push('');
  if (detail.header) {
    lines.push('=== HEADER ===');
    for (const [k, v] of Object.entries(detail.header)) lines.push(`${k}: ${v}`);
    lines.push('');
  }
  detail.sections.forEach((s, i) => {
    lines.push(`${i + 1}. ${s.title.toUpperCase()}${s.present ? '' : ' (no data)'}`);
    lines.push('-'.repeat(60));
    if (s.present) lines.push(s.content.text);
    lines.push('');
  });
  return lines.join('\n');
}

// Stream a ZIP containing everything scraped for a case.
function streamZip(res, detail, query) {
  const safe = (s) => String(s).replace(/[^\w.-]+/g, '_');
  const folder = `${safe(query.caseType)}_${safe(query.caseNo)}_${safe(query.year)}`;
  const zipName = `${folder}.zip`;

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('warning', (e) => console.warn(e));
  archive.on('error', (e) => {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ ok: false, error: e.message });
    else res.end();
  });
  archive.pipe(res);

  const summary = buildSummary(detail, query);
  archive.append(JSON.stringify(summary, null, 2), { name: `${folder}/case-summary.json` });
  archive.append(buildFullReportHtml(detail), { name: `${folder}/full-report.html` });
  archive.append(buildFullReportText(detail), { name: `${folder}/full-report.txt` });

  detail.sections.forEach((s, i) => {
    const n = String(i + 1).padStart(2, '0');
    const prefix = `${folder}/sections/${n}-${safe(s.title)}`;
    archive.append(
      JSON.stringify(
        { title: s.title, present: s.present, tables: s.content.tables, files: s.content.files, text: s.content.text },
        null,
        2
      ),
      { name: `${prefix}.json` }
    );
    archive.append(s.content.html || '<html><body><p>No data</p></body></html>', { name: `${prefix}.html` });
    archive.append(s.content.text || 'No data', { name: `${prefix}.txt` });
  });

  if (detail.extras && detail.extras.length) {
    const extrasJson = detail.extras.map((x) => ({ name: x.name, present: x.present, text: x.content.text, tables: x.content.tables }));
    archive.append(JSON.stringify(extrasJson, null, 2), { name: `${folder}/sections/99-extras.json` });
  }

  const allFiles = [];
  detail.sections.forEach((s) => {
    if (s.content.files && s.content.files.length) {
      s.content.files.forEach((f) => allFiles.push({ section: s.title, ...f }));
    }
  });
  archive.append(JSON.stringify(allFiles, null, 2), { name: `${folder}/linked-files.json` });

  return archive.finalize().catch((e) => {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ ok: false, error: e.message });
  });
}

module.exports = { buildSummary, buildFullReportHtml, buildFullReportText, streamZip, escapeHtml };
