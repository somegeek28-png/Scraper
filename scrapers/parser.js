const cheerio = require('cheerio');

// The nine sections the user wants extracted, mapped to portal tab names.
const SECTION_DEFS = [
  { key: 'details', title: 'Details', match: ['case details'] },
  { key: 'connected', title: 'Connected', match: ['connected matters', 'connected cases', 'connected case', 'connected'] },
  { key: 'listing', title: 'Listing', match: ['listing dates', 'next listing', 'listing'] },
  { key: 'ia', title: 'I.A.', match: ['i.a.', 'interim applications', 'interim application'] },
  { key: 'document', title: 'Document', match: ['documents', 'document'] },
  { key: 'notice', title: 'Notice', match: ['registry notice', 'ordinary notice', 'notice'] },
  { key: 'judgment_order', title: 'Judgment/Order', match: ['judgement/orders', 'judgment/orders', 'judgment/order', 'judgement', 'judgment'] },
  { key: 'adjustment', title: 'Adjustment', match: ['adjustments', 'adjustment'] },
  { key: 'mention_memo', title: 'Mention Memo', match: ['mention memo'] },
];

function normalize(s) {
  return (s || '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

function matchSection(tabName) {
  const n = normalize(tabName);
  for (const def of SECTION_DEFS) {
    for (const m of def.match) {
      if (n === m || n.startsWith(m) || m.startsWith(n)) return def.key;
    }
  }
  return null;
}

// Expand a table into columns + rows, handling rowspan/colspan reasonably.
function tableToData($table, $) {
  const rows = [];
  $table.find('tr').each((i, tr) => {
    const row = [];
    const cells = [];
    $(tr)
      .find('th, td')
      .each((j, td) => {
        const $td = $(td);
        cells.push({
          text: $td.text().replace(/\s+/g, ' ').trim(),
          html: $.html($td),
          colspan: parseInt($td.attr('colspan') || '1', 10) || 1,
          rowspan: parseInt($td.attr('rowspan') || '1', 10) || 1,
        });
      });
    for (const c of cells) {
      for (let k = 0; k < c.colspan; k++) row.push(c.text);
      c._rowspan = c.rowspan;
    }
    rows.push({ cells, values: row });
  });

  // Determine header = first row
  const header = rows[0] ? rows[0].values : [];
  const body = rows.slice(1).map((r) => r.values);

  const cleanHeader = header.map((h) => h.replace(/\s+/g, ' ').trim()).filter((h) => h !== '');
  const cleanBody = body.map((r) => r.map((v) => (v || '').replace(/\s+/g, ' ').trim()));

  // caption detection: single-cell full-width rows (td with colspan covering most cells)
  let caption = null;
  for (const r of rows) {
    const c = r.cells;
    if (c.length === 1 && (c[0].colspan >= 2 || c[0]._rowspan >= 2)) {
      caption = c[0].text;
      break;
    }
  }

  return {
    caption: caption ? caption : null,
    columns: cleanHeader.length ? cleanHeader : null,
    rows: cleanBody,
  };
}

// Extract all tables from a cheerio root into structured data.
function extractTables($root, $) {
  const tables = [];
  $root.find('table').each((i, el) => {
    const data = tableToData($root.find(el), $);
    if (data.rows.length || data.columns) tables.push(data);
  });
  return tables;
}

// Extract downloadable files (PDFs, links) from a cheerio root.
function extractFiles($root, $, baseUrl) {
  const files = [];
  $root.find('a[href], a[onclick]').each((i, el) => {
    const $a = $root.find(el);
    const label = $a.text().replace(/\s+/g, ' ').trim();
    let href = $a.attr('href') || '';
    const onclick = $a.attr('onclick') || '';
    if (href && !href.startsWith('#') && !href.startsWith('javascript:void')) {
      let url = href;
      try {
        url = new URL(href, baseUrl).href;
      } catch (e) {
        return;
      }
      files.push({ label: label || href, url, type: detectFileType(url) });
    } else if (onclick) {
      const m = onclick.match(/['"]([^'"]+\.(?:pdf|PDF)[^'"]*)['"]/) || onclick.match(/data\s*=\s*['"]([^'"]+)['"]/);
      if (m) {
        let url = m[1];
        try {
          url = new URL(url, baseUrl).href;
        } catch (e) {
          return;
        }
        files.push({ label: label || url, url, type: detectFileType(url) });
      }
    }
  });
  // Deduplicate
  const seen = new Set();
  return files.filter((f) => {
    if (seen.has(f.url)) return false;
    seen.add(f.url);
    return true;
  });
}

function detectFileType(url) {
  const lower = url.toLowerCase();
  if (lower.includes('.pdf')) return 'pdf';
  if (/\.(jpg|jpeg|png|gif)$/.test(lower)) return 'image';
  return 'link';
}

// Convert an html fragment string to section content.
function fragmentToContent(html, baseUrl) {
  const $ = cheerio.load(html || '');
  const $root = $.root();

  // Make links/images absolute so they render correctly on our own page.
  $root.find('a[href]').each((i, el) => {
    const href = $root.find(el).attr('href');
    if (href && !href.startsWith('#') && !/^javascript:/i.test(href)) {
      try {
        $root.find(el).attr('href', new URL(href, baseUrl).href);
      } catch (e) {
        /* leave as-is */
      }
    }
  });
  $root.find('img[src]').each((i, el) => {
    const src = $root.find(el).attr('src');
    if (src) {
      try {
        $root.find(el).attr('src', new URL(src, baseUrl).href);
      } catch (e) {
        /* leave as-is */
      }
    }
  });

  const outHtml = $.html($root).replace(/\n\s*\n+/g, '\n').trim();
  const text = $root.text().replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  return {
    html: outHtml,
    text,
    tables: extractTables($root, $),
    files: extractFiles($root, $, baseUrl),
  };
}

// Find tab names + content from an initTabs(...) call in the detail HTML.
function parseDetailTabs(html, baseUrl) {
  const $ = cheerio.load(html);
  const tabs = [];
  const initCalls = html.match(/initTabs\(\s*'([^']+)'\s*,\s*Array\(([^)]*)\)/g) || [];

  let tabViewId = null;
  let tabNames = [];
  for (const call of initCalls) {
    const m = call.match(/initTabs\(\s*'([^']+)'\s*,\s*Array\(([^)]*)\)/);
    if (m && m[2].includes('Case')) {
      tabViewId = m[1];
      tabNames = m[2]
        .split(',')
        .map((s) => s.replace(/['"]/g, '').trim())
        .filter(Boolean);
      break;
    }
  }

  if (!tabViewId) {
    // Fallback: look for a div whose id contains "tabView"
    const anyTab = $('[id*="tabView"]').first();
    if (anyTab.length) {
      tabViewId = anyTab.attr('id').replace(/^tabView/, '');
    }
  }

  if (tabViewId) {
    tabNames.forEach((name, i) => {
      const $content = $(`#tabView${tabViewId}_${i}`);
      const contentHtml = $content.length ? $.html($content) : '';
      tabs.push({
        name,
        index: i,
        content: contentHtml,
      });
    });
  }

  return { tabViewId, tabs };
}

// Build the final 9-section structure from parsed tabs.
function buildSections(tabs, baseUrl) {
  const sections = SECTION_DEFS.map((def) => ({
    key: def.key,
    title: def.title,
    tabNames: [],
    content: { html: '', text: '', tables: [], files: [] },
    present: false,
  }));

  const unmatched = [];

  for (const tab of tabs) {
    const key = matchSection(tab.name);
    if (!key) {
      unmatched.push(tab);
      continue;
    }
    const section = sections.find((s) => s.key === key);
    if (!section) continue;
    const content = fragmentToContent(tab.content || '<div></div>', baseUrl);
    section.present = section.present || Boolean(content.text.trim());
    section.tabNames.push(tab.name);
    if (content.text.trim()) {
      section.content.html += content.html + '\n';
      section.content.text += content.text + '\n';
      section.content.tables = section.content.tables.concat(content.tables);
      section.content.files = section.content.files.concat(content.files);
    }
  }

  for (const s of sections) {
    s.content.html = s.content.html.trim();
    s.content.text = s.content.text.trim();
  }

  // Extra tabs that don't map to the nine (e.g. Earlier Court Details, Defaults)
  const extras = unmatched.map((tab) => {
    const content = fragmentToContent(tab.content || '<div></div>', baseUrl);
    return { name: tab.name, present: Boolean(content.text.trim()), content };
  });

  return { sections, extras };
}

module.exports = {
  SECTION_DEFS,
  normalize,
  matchSection,
  tableToData,
  extractTables,
  extractFiles,
  fragmentToContent,
  parseDetailTabs,
  buildSections,
};
