const cheerio = require('cheerio');
const { HttpClient } = require('../lib/http');
const parser = require('./parser');
const config = require('../lib/config');

class ECourtsScraper {
  constructor(base) {
    this.cfg = config.ecourts;
    this.http = new HttpClient();
    this.info = null;
    this.base = (base || this.cfg.base).replace(/\/+$/, '');
  }

  _url(p) {
    return this.base + this.cfg.root + p;
  }

  async discover() {
    const url = this._url(
      `/cases/case_no.php?state_cd=${this.cfg.stateCode}&dist_cd=${this.cfg.distCode}&court_code=${this.cfg.courtCode}&stateNm=${encodeURIComponent(this.cfg.stateName)}`
    );
    const res = await this.http.get(url, { timeout: 60000 });
    if (!res.ok && res.status !== 200) {
      throw new Error(`Failed to load ${url} (HTTP ${res.status})`);
    }
    const html = res.text();

    // Fetch case types
    const typeRes = await this.http.post(
      this._url('/cases/case_no_qry.php'),
      {
        action_code: 'fillCaseType',
        state_code: this.cfg.stateCode,
        dist_code: this.cfg.distCode,
        court_code: this.cfg.courtCode,
      },
      { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
    );
    const caseTypes = this._parseCaseTypes(typeRes.text());

    this.info = {
      base: this.base,
      source: 'ecourts',
      isPortal: false,
      stateCode: this.cfg.stateCode,
      distCode: this.cfg.distCode,
      courtCode: this.cfg.courtCode,
      caseTypes,
      caseNoUrl: url,
    };
    return this.info;
  }

  _parseCaseTypes(body) {
    const out = [];
    const records = body.split('#').filter((r) => r.includes('~'));
    for (const rec of records) {
      const [code, label] = rec.split('~');
      if (code && label && !/select/i.test(label)) {
        out.push({ code: code.trim(), label: label.replace(/\s+/g, ' ').trim() });
      }
    }
    return out;
  }

  getCaseTypes() {
    return this.info ? this.info.caseTypes : [];
  }

  async getCaptcha() {
    if (!this.info) await this.discover();
    const res = await this.http.get(this._url('/securimage/securimage_show.php'), { timeout: 30000 });
    return { contentType: res.headers.get('content-type') || 'image/png', buffer: res.buffer() };
  }

  async search({ caseType, caseNo, year, captcha }) {
    if (!this.info) await this.discover();
    const info = this.info;
    const form = {
      action_code: 'showRecords',
      state_code: info.stateCode,
      dist_code: info.distCode,
      case_type: String(caseType),
      case_no: String(caseNo),
      rgyear: String(year),
      caseNoType: 'new',
      displayOldCaseNo: 'NO',
      captcha: captcha || '',
      court_code: info.courtCode,
    };
    const res = await this.http.post(this._url('/cases/case_no_qry.php'), form, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      timeout: 60000,
    });
    return this._parseSearchResponse(res.text());
  }

  _parseSearchResponse(body) {
    const trimmed = body.trim();
    const result = { ok: false, needCaptcha: false, message: '', results: [] };
    const lower = trimmed.toLowerCase();

    if (lower.startsWith('error1') || lower.includes('invalid captcha')) {
      result.needCaptcha = true;
      result.message = 'Captcha required';
      return result;
    }
    if (lower.startsWith('error')) {
      result.message = 'The search returned an error. A CAPTCHA may be required.';
      result.needCaptcha = /captcha/.test(lower);
      return result;
    }
    if (lower.includes('record not found')) {
      result.ok = true;
      result.message = 'No case found for the given details.';
      return result;
    }

    const records = trimmed.split('##').filter((r) => r.includes('~'));
    for (const rec of records) {
      const f = rec.split('~');
      if (f.length < 3) continue;
      result.results.push({
        caseId: f[0],
        caseNo: f[1],
        parties: f[2],
        cino: f[3] || '',
        courtCode: f[4] || this.cfg.courtCode,
        token: f[7] || '',
        srno: f[5] || '',
      });
    }
    result.ok = true;
    if (!result.results.length) result.message = 'No case found.';
    return result;
  }

  async getDetails({ caseId, cino, courtCode, token, caseType, caseNo, year }) {
    if (!this.info) await this.discover();
    const form = {
      court_code: courtCode || this.cfg.courtCode,
      state_code: this.info.stateCode,
      dist_code: this.info.distCode,
      case_no: String(caseId),
      cino: cino || '',
      token: token || '',
      appFlag: '',
    };
    const res = await this.http.post(this._url('/cases/o_civil_case_history.php'), form, {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      timeout: 90000,
    });
    const html = res.text();
    return this._parseDetail(html, res.url || this.base, { caseId, cino, courtCode, token, caseType, caseNo, year });
  }

  // Generic section extraction: split by heading rows, map to the nine sections.
  _parseDetail(html, baseUrl, query) {
    const $ = cheerio.load(html);
    const blocks = [];
    let current = null;

    const flush = () => {
      if (current) {
        const $frag = cheerio.load(current.html);
        blocks.push({
          heading: current.heading,
          fragment: $frag,
          html: current.html,
        });
        current = null;
      }
    };

    // Section headings are typically full-width, bold, centered table rows.
    $('tr').each((i, tr) => {
      const $tr = $(tr);
      const cells = $tr.find('th, td');
      const text = $tr.text().replace(/\s+/g, ' ').trim();
      const isHeading =
        cells.length >= 1 &&
        text.length < 80 &&
        /^(case details|connected cases|acts|lower court|petitioner|respondent|advocate|case history|filing history|judgment|notice|order|adjustment|mention|document|i\.?a\.?|listing)/i.test(text) &&
        /[A-Z]/.test(text);

      if (isHeading) {
        flush();
        current = { heading: text, html: '' };
      } else if (current) {
        current.html += $.html($tr) + '\n';
      }
    });
    flush();

    if (!blocks.length) {
      // Fallback: treat whole document as one "Details" block
      const $frag = cheerio.load(html);
      blocks.push({ heading: 'Case Details', fragment: $frag, html });
    }

    const sections = parser.SECTION_DEFS.map((def) => ({
      key: def.key,
      title: def.title,
      tabNames: [],
      present: false,
      content: { html: '', text: '', tables: [], files: [] },
    }));

    for (const b of blocks) {
      const key = parser.matchSection(b.heading);
      const target = sections.find((s) => s.key === key) || sections[0]; // unmapped -> Details
      const content = parser.fragmentToContent(b.html || b.fragment, baseUrl);
      if (content.text.trim()) {
        target.present = true;
        target.tabNames.push(b.heading);
        target.content.html += content.html + '\n';
        target.content.text += content.text + '\n';
        target.content.tables = target.content.tables.concat(content.tables);
        target.content.files = target.content.files.concat(content.files);
      }
    }

    for (const s of sections) {
      s.content.html = s.content.html.trim();
      s.content.text = s.content.text.trim();
    }

    return {
      query,
      sourceUrl: baseUrl,
      header: this._extractHeader($),
      sections,
      extras: [],
      rawHtml: html,
      scrapedAt: new Date().toISOString(),
    };
  }

  _extractHeader($) {
    const header = {};
    const nameCells = $('td, th')
      .filter((i, el) => {
        const t = $(el).text().replace(/\s+/g, ' ').trim();
        return t.length > 5 && t.length < 120 && /petitioner|respondent|versus|counsel/i.test(t);
      })
      .slice(0, 10);
    nameCells.each((i, el) => {
      const t = $(el).text().replace(/\s+/g, ' ').trim();
      if (/^petitioner/i.test(t)) header['Petitioner'] = t;
      if (/^respondent/i.test(t)) header['Respondent'] = t;
    });
    return header;
  }
}

module.exports = { ECourtsScraper };
