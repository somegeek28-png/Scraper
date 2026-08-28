const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const { HttpClient } = require('../lib/http');
const parser = require('./parser');

const FALLBACK_CASE_TYPES = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'case-types.json'), 'utf-8')
);

class MPHCPortalScraper {
  constructor(base) {
    this.base = base.replace(/\/+$/, '');
    this.http = new HttpClient();
    this.info = null;
  }

  // Fetch the case-status page once and extract everything needed.
  async discover() {
    const url = `${this.base}/case-status`;
    const res = await this.http.get(url, { timeout: 60000 });
    if (!res.ok && res.status !== 200) {
      throw new Error(`Failed to load ${url} (HTTP ${res.status})`);
    }
    const html = res.text();
    const $ = cheerio.load(html);

    const info = {
      base: this.base,
      csrfToken: $('input[name="csrf_token"]').first().val() || '',
      benchId: $('input[name="id"]').first().val() || 'JBP',
      apiBase: this._discoverApiBase(html),
      apiPrefix: this._discoverApiPrefix(html),
      captchaUrl: this._discoverCaptchaUrl(html),
      searchPageUrl: res.url,
      caseTypes: this._discoverCaseTypes($, html),
      title: $('title').text().trim() || 'MPHC Case Status',
      source: 'mphc-portal',
      isPortal: true,
    };
    this.info = info;
    return info;
  }

  // Find the full API base (origin + directory) used by the page's own AJAX calls.
  _discoverApiBase(html) {
    const m = html.match(/https?:\/\/[^"'\s]+?\/php\/hc\/casestatus\//) || html.match(/https?:\/\/[^"'\s]+casestatus_pro(?:_cap)?\.php/);
    if (m) {
      const full = m[0];
      const idx = full.lastIndexOf('/php/');
      if (idx !== -1) return full.slice(0, idx + 1);
      const idx2 = full.lastIndexOf('casestatus_pro');
      if (idx2 !== -1) return full.slice(0, idx2);
      return full;
    }
    return this.base + '/';
  }

  _discoverApiPrefix(html) {
    const m = html.match(/casestatus\/(casestatus_pro(?:_cap)?\.php)/);
    if (!m) return '/php/hc/casestatus/';
    const idx = html.indexOf(m[1]);
    const before = html.slice(0, idx);
    const pathMatch = before.match(/https?:\/\/[^/]+([^"' ]*\/)/g);
    if (pathMatch && pathMatch.length) {
      const last = pathMatch[pathMatch.length - 1];
      const p = new URL(last).pathname;
      if (p) return p;
    }
    return '/php/hc/casestatus/';
  }

  _discoverCaptchaUrl(html) {
    const m = html.match(/src=["']([^"']*captcha[^"']*)["']/) || html.match(/([^"']*captcha[^"']*\.php)/);
    if (m) return m[1];
    return '/captcha_new/captcha.php';
  }

  _discoverCaseTypes($, html) {
    const options = [];
    $('select[id="lst_caseS"] option, select[name="lst_case"] option').each((i, el) => {
      const val = $(el).attr('value') || '';
      const label = $(el).text().replace(/\s+/g, ' ').trim();
      if (val && label && label !== 'Case Type' && label !== 'Select') {
        options.push({ code: val, label });
      }
    });
    if (options.length) return options;
    return FALLBACK_CASE_TYPES;
  }

  getCaseTypes() {
    return this.info ? this.info.caseTypes : FALLBACK_CASE_TYPES;
  }

  // Resolve a possibly-relative captcha url to absolute.
  resolveUrl(u) {
    return new URL(u, this.base + '/').href;
  }

  // Build the API endpoint for a script file, preferring the discovered absolute
  // base only when it belongs to the same host as the configured base.
  _apiUrl(script) {
    const info = this.info || {};
    let baseUrl;
    try {
      const discovered = new URL(info.apiBase || '');
      const configured = new URL(this.base);
      if (discovered.hostname === configured.hostname) {
        baseUrl = discovered.href;
      }
    } catch (e) {
      /* ignore */
    }
    if (!baseUrl) baseUrl = this.base + (info.apiPrefix || '/php/hc/casestatus/');
    return baseUrl + script;
  }

  async getCaptcha() {
    if (!this.info) await this.discover();
    const url = this.resolveUrl(this.info.captchaUrl);
    const res = await this.http.get(url, { timeout: 30000 });
    return { contentType: res.headers.get('content-type') || 'image/png', buffer: res.buffer() };
  }

  // Search for cases. Returns { ok, needCaptcha, message, results }
  async search({ caseType, caseNo, year, captcha }) {
    if (!this.info) await this.discover();
    const info = this.info;
    const form = {
      page: '1',
      id: info.benchId,
      opt: '1',
      lst_case: String(caseType),
      txtno: String(caseNo),
      txtyear: String(year),
      code: captcha || '',
      flag: '1',
      s_ram: '',
      alpha: '',
      csrf_token: info.csrfToken,
    };
    const url = `${info.apiBase}casestatus_pro.php`;
    const res = await this.http.post(url, form, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      timeout: 60000,
    });
    const body = res.text();
    return this._parseSearchResponse(body, url);
  }

  _parseSearchResponse(body, baseUrl) {
    const $ = cheerio.load(body);
    const text = $.root().text().replace(/\s+/g, ' ').trim().toLowerCase();
    const result = { ok: false, needCaptcha: false, message: '', results: [] };

    if (body.includes('Invalid Captcha') || body.includes('invalid captcha') || body.trim().toLowerCase().startsWith('error1')) {
      result.needCaptcha = true;
      result.message = 'Captcha required';
      return result;
    }
    if (body.trim().toLowerCase().startsWith('error')) {
      result.message = 'The search returned an error. A CAPTCHA may be required.';
      result.needCaptcha = /captcha|error1/.test(text);
      return result;
    }
    if (text.includes('record not found')) {
      result.ok = true;
      result.message = 'No case found for the given details.';
      return result;
    }

    // Extract rows carrying the casedclass links: id="CT_NO_YEAR_CASEID"
    $('[class*="casedclass"], a[id*="_"]').each((i, el) => {
      const idAttr = $(el).attr('id') || '';
      const parts = idAttr.split('_');
      if (parts.length >= 4) {
        const rowText = $(el).closest('tr').text().replace(/\s+/g, ' ').trim();
        result.results.push({
          caseType: parts[0],
          caseNo: parts[1],
          year: parts[2],
          caseId: parts.slice(3).join('_'),
          text: rowText,
        });
      }
    });

    // De-duplicate by caseId
    const seen = new Set();
    result.results = result.results.filter((r) => {
      if (seen.has(r.caseId)) return false;
      seen.add(r.caseId);
      return true;
    });

    // Fallback: any table with a link
    if (!result.results.length) {
      $('table a[href]').each((i, el) => {
        const href = $(el).attr('href');
        const rowText = $(el).closest('tr').text().replace(/\s+/g, ' ').trim();
        result.results.push({ caseId: href, text: rowText, link: new URL(href, baseUrl).href });
      });
    }

    result.ok = true;
    if (!result.results.length) result.message = 'No case found.';
    return result;
  }

  // Fetch and parse the full case detail page.
  async getDetails({ caseType, caseNo, year, caseId }) {
    if (!this.info) await this.discover();
    const info = this.info;
    const qs = new URLSearchParams({
      id: String(caseId || ''),
      lst_case: String(caseType),
      txtno: String(caseNo),
      txtyear: String(year),
      opt: '1',
    });
    const url = `${info.apiBase}casestatus_pro.php?${qs.toString()}`;
    const res = await this.http.get(url, { timeout: 90000 });
    const html = res.text();
    return this._parseDetail(html, res.url || url, { caseType, caseNo, year, caseId });
  }

  _parseDetail(html, baseUrl, query) {
    const { tabViewId, tabs } = parser.parseDetailTabs(html, baseUrl);
    const { sections, extras } = parser.buildSections(tabs, baseUrl);

    // Also capture a generic "case header" summary if present
    const header = this._extractHeader(html);

    return {
      query,
      sourceUrl: baseUrl,
      tabViewId,
      header,
      sections,
      extras,
      rawHtml: html,
      scrapedAt: new Date().toISOString(),
    };
  }

  _extractHeader(html) {
    const $ = cheerio.load(html);
    const header = {};
    const candidates = $('table tr')
      .filter((i, tr) => {
        const t = $(tr).text().replace(/\s+/g, ' ').trim();
        return /case\s*no|petitioner|respondent|case\s*type/i.test(t) && t.length < 300;
      })
      .slice(0, 12);
    candidates.each((i, tr) => {
      const cells = $(tr)
        .find('th, td')
        .map((j, td) => $(td).text().replace(/\s+/g, ' ').trim())
        .get()
        .filter(Boolean);
      if (cells.length >= 2 && !header[cells[0]]) header[cells[0]] = cells.slice(1).join(' | ');
    });
    return header;
  }
}

module.exports = { MPHCPortalScraper };
