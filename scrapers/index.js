const { MPHCPortalScraper } = require('./mphc-portal');
const { ECourtsScraper } = require('./ecourts');
const { HttpClient } = require('../lib/http');
const config = require('../lib/config');

const _probeClient = new HttpClient();

// Decide which backend to use for a given base URL.
async function detectScraper(base) {
  const b = (base || config.mphcPortal.base).replace(/\/+$/, '');
  const host = new URL(b).hostname;

  // eCourts hosts are recognized directly, no need to probe.
  if (/ecourt|hcservices|hccourts/i.test(host)) {
    return new ECourtsScraper(b);
  }

  let res;
  try {
    res = await _probeClient.get(`${b}/case-status`, { timeout: 12000 });
  } catch (e) {
    res = null;
  }
  if (res && res.status >= 200 && res.status < 400) {
    const html = res.text().toLowerCase();
    if (html.includes('ecourtindiahc') || html.includes('ecourts')) {
      return new ECourtsScraper(b);
    }
    // Generic portal page (MPHC Drupal portal)
    return new MPHCPortalScraper(b);
  }

  // Try alternate portal host if the configured official base is unreachable
  if (b === config.mphcPortal.base) {
    try {
      res = await _probeClient.get(`${config.mphcPortalAlt.base}/case-status`, { timeout: 12000 });
      if (res && res.status >= 200 && res.status < 400) {
        return new MPHCPortalScraper(config.mphcPortalAlt.base);
      }
    } catch (e) {
      /* ignore */
    }
  }

  // Last resort: eCourts backend (reachable from most networks)
  return new ECourtsScraper();
}

async function createScraper(base) {
  const scraper = await detectScraper(base);
  await scraper.discover();
  return scraper;
}

module.exports = { detectScraper, createScraper, MPHCPortalScraper, ECourtsScraper };
