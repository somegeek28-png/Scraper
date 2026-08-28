// Smoke test: runs the full scrape flow against the local mock portal.
// Usage: node test/smoke.js
const { spawn } = require('child_process');
const { createScraper } = require('../scrapers');
const path = require('path');

const MOCK_URL = 'http://localhost:4100';

async function main() {
  const mock = spawn('node', [path.join(__dirname, 'mock-portal.js')], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));

  const failures = [];
  const check = (name, cond, extra = '') => {
    console.log((cond ? 'PASS' : 'FAIL') + ' - ' + name + (cond ? '' : ' ' + extra));
    if (!cond) failures.push(name);
  };

  try {
    const scraper = await createScraper(MOCK_URL);
    check('session source is mphc-portal', scraper.info.source === 'mphc-portal', scraper.info.source);

    const types = scraper.getCaseTypes();
    const wp = types.find((t) => /WP/.test(t.label) && /WRIT/i.test(t.label));
    check('case type WP present', !!wp, 'WP not found in case types');

    const search = await scraper.search({ caseType: '11', caseNo: '1234', year: '2026', captcha: '' });
    check('search returns 1 result', search.ok && search.results.length === 1, JSON.stringify(search));
    check('search parses caseId', search.results[0] && search.results[0].caseId === '987654', search.results[0] && search.results[0].caseId);

    const detail = await scraper.getDetails({ caseType: '11', caseNo: '1234', year: '2026', caseId: '987654' });
    const byKey = Object.fromEntries(detail.sections.map((s) => [s.key, s]));
    check('all nine sections present', detail.sections.length === 9, detail.sections.length);
    check(
      'nine section keys',
      ['details', 'connected', 'listing', 'ia', 'document', 'notice', 'judgment_order', 'adjustment', 'mention_memo'].every((k) => byKey[k]),
      Object.keys(byKey).join(',')
    );
    check('Details populated', byKey.details.present && byKey.details.content.text.includes('WP/1234/2026'));
    check('Notice merges 3 sub-tabs', byKey.notice.content.tables.length === 3, byKey.notice.content.tables.length);
    check('Document has linked file', byKey.document.content.files.length === 1, byKey.document.content.files.length);
    check('Extras captured', detail.extras.some((e) => e.name === 'Earlier Court Details'), JSON.stringify(detail.extras.map((e) => e.name)));

    // Download bundle
    const { buildSummary } = require('../lib/bundle');
    const s = buildSummary(detail, { caseType: '11', caseNo: '1234', year: '2026', caseId: '987654' });
    check('summary has 9 sections', s.sections.length === 9, s.sections.length);
  } catch (e) {
    check('flow completes without error', false, e.message);
    console.error(e);
  } finally {
    mock.kill();
  }

  if (failures.length) {
    console.log('\n' + failures.length + ' failure(s)');
    process.exit(1);
  }
  console.log('\nAll smoke tests passed.');
}

main();
