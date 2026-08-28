const express = require('express');
const path = require('path');
const { createScraper } = require('./scrapers');
const config = require('./lib/config');
const { streamZip } = require('./lib/bundle');

const app = express();
app.use(express.json({ limit: '1mb' }));

// Cache scrapers per base URL so session/cookies/captcha state persists.
const scraperCache = new Map();

async function getScraper(base) {
  const key = (base || '').trim() || config.mphcPortal.base;
  if (!scraperCache.has(key)) {
    const p = createScraper(key);
    scraperCache.set(
      key,
      p.catch((err) => {
        scraperCache.delete(key);
        throw err;
      })
    );
  }
  return scraperCache.get(key);
}

app.use(express.static(path.join(__dirname, 'public')));

// Session bootstrap: return source info + case type list.
app.get('/api/session', async (req, res) => {
  try {
    const scraper = await getScraper(req.query.base);
    const info = scraper.info || (await scraper.discover());
    res.json({
      ok: true,
      source: info.source,
      isPortal: info.isPortal,
      caseTypes: scraper.getCaseTypes(),
      benchId: info.benchId,
      base: info.base || info.baseUrl,
      sourceUrl: info.caseNoUrl || info.searchPageUrl,
      title: info.title,
      captcha: { required: true },
      note: 'Captcha entry is shown when the court server requires it.',
    });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});

// Captcha image for the current session.
app.get('/api/captcha', async (req, res) => {
  try {
    const scraper = await getScraper(req.query.base);
    const cap = await scraper.getCaptcha();
    res.setHeader('Content-Type', cap.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(cap.buffer);
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});

// Search for a case.
app.post('/api/search', async (req, res) => {
  const { base, caseType, caseNo, year, captcha } = req.body || {};
  if (!caseType || !caseNo || !year) {
    return res.status(400).json({ ok: false, error: 'caseType, caseNo and year are required.' });
  }
  try {
    const scraper = await getScraper(base);
    const result = await scraper.search({ caseType, caseNo, year, captcha });
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});

// Fetch full case details (nine sections).
app.post('/api/details', async (req, res) => {
  const { base, caseType, caseNo, year, caseId, cino, courtCode, token } = req.body || {};
  if (!caseType || !caseNo || !year || !caseId) {
    return res.status(400).json({ ok: false, error: 'caseType, caseNo, year and caseId are required.' });
  }
  try {
    const scraper = await getScraper(base);
    const detail = await scraper.getDetails({ caseType, caseNo, year, caseId, cino, courtCode, token });
    res.json({ ok: true, detail });
  } catch (e) {
    res.status(502).json({ ok: false, error: e.message });
  }
});

// Download everything (ZIP bundle).
app.post('/api/download', async (req, res) => {
  const { base, caseType, caseNo, year, caseId, cino, courtCode, token } = req.body || {};
  if (!caseType || !caseNo || !year || !caseId) {
    return res.status(400).json({ ok: false, error: 'caseType, caseNo, year and caseId are required.' });
  }
  try {
    const scraper = await getScraper(base);
    const detail = await scraper.getDetails({ caseType, caseNo, year, caseId, cino, courtCode, token });
    await streamZip(res, detail, { caseType, caseNo, year, caseId });
  } catch (e) {
    if (!res.headersSent) res.status(502).json({ ok: false, error: e.message });
    else res.end();
  }
});

app.listen(config.server.port, config.server.host, () => {
  console.log(`MPHC Case Scraper running at http://${config.server.host}:${config.server.port}`);
});
