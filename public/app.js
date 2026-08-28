(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const els = {
    sourceBadge: $('#sourceBadge'),
    caseType: $('#caseType'),
    caseNo: $('#caseNo'),
    year: $('#year'),
    captcha: $('#captcha'),
    captchaImg: $('#captchaImg'),
    captchaRefresh: $('#captchaRefresh'),
    searchBtn: $('#searchBtn'),
    reconnectBtn: $('#reconnectBtn'),
    baseUrl: $('#baseUrl'),
    customBase: $('#customBase'),
    statusMsg: $('#statusMsg'),
    resultsCard: $('#resultsCard'),
    results: $('#results'),
    detailCard: $('#detailCard'),
    detailMeta: $('#detailMeta'),
    headerInfo: $('#headerInfo'),
    tabs: $('#tabs'),
    tabPanels: $('#tabPanels'),
    downloadAllBtn: $('#downloadAllBtn'),
  };

  let session = null;
  let currentDetail = null;

  function setStatus(msg, type) {
    els.statusMsg.textContent = msg || '';
    els.statusMsg.className = 'status' + (type ? ' ' + type : '');
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    if (!res.ok) {
      let text;
      try {
        text = (await res.json()).error || 'HTTP ' + res.status;
      } catch (e) {
        text = 'HTTP ' + res.status;
      }
      throw new Error(text);
    }
    return res.json();
  }

  function getBase() {
    if (els.baseUrl.value === 'custom') return (els.customBase.value || '').trim();
    return els.baseUrl.value;
  }

  async function loadSession() {
    setStatus('Connecting to court server\u2026', 'loading');
    els.searchBtn.disabled = true;
    try {
      session = await api('/api/session?base=' + encodeURIComponent(getBase()));
      populateCaseTypes(session.caseTypes);
      els.sourceBadge.textContent =
        session.source === 'ecourts' ? 'Source: eCourts HC Services' : 'Source: MPHC Portal';
      if (session.benchId) els.sourceBadge.textContent += ' \u00b7 ' + session.benchId;
      refreshCaptcha();
      setStatus(session.note || 'Ready. Enter case details and search.', 'ok');
    } catch (e) {
      setStatus('Connection failed: ' + e.message + '. Try another data source below.', 'error');
    } finally {
      els.searchBtn.disabled = false;
    }
  }

  function populateCaseTypes(types) {
    els.caseType.innerHTML = '';
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Select case type';
    els.caseType.appendChild(opt);
    (types || []).forEach((t) => {
      const o = document.createElement('option');
      o.value = t.code;
      o.textContent = t.label;
      els.caseType.appendChild(o);
    });
  }

  function refreshCaptcha() {
    const base = '?base=' + encodeURIComponent(getBase()) + '&t=' + Date.now();
    els.captchaImg.src = '/api/captcha' + base;
    els.captcha.value = '';
  }

  function renderResults(results) {
    els.resultsCard.hidden = false;
    els.results.innerHTML = '';
    if (!results || !results.length) {
      els.results.innerHTML = '<p class="muted">No matching cases.</p>';
      return;
    }
    results.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'result-row';
      const text = document.createElement('span');
      text.className = 'res-text';
      const label =
        r.text ||
        [r.caseNo, r.parties].filter(Boolean).join(' - ') ||
        `${r.caseType}/${r.caseNo}/${r.year}`;
      text.textContent = label;
      const btn = document.createElement('button');
      btn.className = 'btn primary';
      btn.textContent = 'View Details';
      btn.addEventListener('click', () => loadDetails(r));
      row.appendChild(text);
      row.appendChild(btn);
      els.results.appendChild(row);
    });
  }

  async function search() {
    const caseType = els.caseType.value;
    const caseNo = els.caseNo.value.trim();
    const year = els.year.value.trim();

    if (!caseType) return setStatus('Please select a case type.', 'error');
    if (!/^\d{1,7}$/.test(caseNo)) return setStatus('Please enter a valid case number.', 'error');
    if (!/^\d{4}$/.test(year)) return setStatus('Please enter a 4-digit year.', 'error');

    els.detailCard.hidden = true;
    currentDetail = null;
    els.downloadAllBtn.disabled = true;
    setStatus('Searching\u2026', 'loading');
    els.searchBtn.disabled = true;

    try {
      const result = await api('/api/search', {
        method: 'POST',
        body: JSON.stringify({ base: getBase(), caseType, caseNo, year, captcha: els.captcha.value.trim() }),
      });
      if (result.needCaptcha) {
        setStatus('Captcha required. Please enter the text shown and search again.', 'warn');
        refreshCaptcha();
        return;
      }
      setStatus(result.message || (result.results.length + ' case(s) found.'), result.results.length ? 'ok' : 'warn');
      renderResults(result.results);
      if (result.results.length === 1) loadDetails(result.results[0]);
    } catch (e) {
      setStatus('Search failed: ' + e.message, 'error');
    } finally {
      els.searchBtn.disabled = false;
    }
  }

  async function loadDetails(r) {
    setStatus('Loading case details\u2026', 'loading');
    els.detailCard.hidden = false;
    els.tabs.innerHTML = '';
    els.tabPanels.innerHTML = '';
    els.downloadAllBtn.disabled = true;
    try {
      const res = await api('/api/details', {
        method: 'POST',
        body: JSON.stringify({
          base: getBase(),
          caseType: r.caseType || els.caseType.value,
          caseNo: r.caseNo || els.caseNo.value.trim(),
          year: r.year || els.year.value.trim(),
          caseId: r.caseId,
          cino: r.cino,
          courtCode: r.courtCode,
          token: r.token,
        }),
      });
      currentDetail = res.detail;
      renderDetail(res.detail);
      setStatus('Case details loaded.', 'ok');
    } catch (e) {
      setStatus('Failed to load details: ' + e.message, 'error');
    }
  }

  function renderDetail(detail) {
    const q = detail.query;
    els.detailMeta.textContent = `Case ${q.caseType}/${q.caseNo}/${q.year}`;
    els.downloadAllBtn.disabled = false;

    // header info
    els.headerInfo.innerHTML = '';
    if (detail.header && Object.keys(detail.header).length) {
      for (const [k, v] of Object.entries(detail.header)) {
        const div = document.createElement('div');
        div.innerHTML = `<b>${escapeHtml(k)}:</b> ${escapeHtml(v)}`;
        els.headerInfo.appendChild(div);
      }
    } else {
      els.headerInfo.style.display = 'none';
    }

    // tabs
    const sections = detail.sections || [];
    sections.forEach((s, i) => {
      const tab = document.createElement('button');
      tab.className = 'tab' + (i === 0 ? ' active' : '');
      tab.setAttribute('role', 'tab');
      tab.textContent = `${i + 1}. ${s.title}`;
      tab.addEventListener('click', () => activateTab(i));
      els.tabs.appendChild(tab);

      const panel = document.createElement('div');
      panel.className = 'tab-panel' + (i === 0 ? ' active' : '');
      panel.setAttribute('role', 'tabpanel');
      if (s.present && s.content.html) {
        const div = document.createElement('div');
        div.innerHTML = s.content.html;
        panel.appendChild(div);
        if (s.content.files && s.content.files.length) {
          const filesDiv = document.createElement('div');
          filesDiv.className = 'section-files';
          s.content.files.forEach((f) => {
            const a = document.createElement('a');
            a.href = f.url;
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = (f.label || f.url) + (f.type === 'pdf' ? ' \u{1F4C4}' : '');
            filesDiv.appendChild(a);
          });
          panel.appendChild(filesDiv);
        }
      } else {
        panel.innerHTML = '<p class="empty">No data available for this section.</p>';
      }
      els.tabPanels.appendChild(panel);
    });
  }

  function activateTab(i) {
    $$('.tab').forEach((t, idx) => t.classList.toggle('active', idx === i));
    $$('.tab-panel').forEach((p, idx) => p.classList.toggle('active', idx === i));
  }

  async function downloadAll() {
    if (!currentDetail) return;
    const q = currentDetail.query;
    setStatus('Preparing download\u2026', 'loading');
    els.downloadAllBtn.disabled = true;
    try {
      const res = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base: getBase(),
          caseType: q.caseType,
          caseNo: q.caseNo,
          year: q.year,
          caseId: q.caseId,
          cino: q.cino,
          courtCode: q.courtCode,
          token: q.token,
        }),
      });
      if (!res.ok) {
        let msg = 'HTTP ' + res.status;
        try {
          msg = (await res.json()).error || msg;
        } catch (e) {}
        throw new Error(msg);
      }
      const blob = await res.blob();
      const name = `Case_${q.caseType}_${q.caseNo}_${q.year}.zip`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setStatus('Download started: ' + name, 'ok');
    } catch (e) {
      setStatus('Download failed: ' + e.message, 'error');
    } finally {
      els.downloadAllBtn.disabled = false;
    }
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Wire events
  els.searchBtn.addEventListener('click', search);
  els.caseNo.addEventListener('keydown', (e) => e.key === 'Enter' && search());
  els.year.addEventListener('keydown', (e) => e.key === 'Enter' && search());
  els.captcha.addEventListener('keydown', (e) => e.key === 'Enter' && search());
  els.captchaRefresh.addEventListener('click', refreshCaptcha);
  els.downloadAllBtn.addEventListener('click', downloadAll);
  els.reconnectBtn.addEventListener('click', loadSession);
  els.baseUrl.addEventListener('change', () => {
    els.customBase.style.display = els.baseUrl.value === 'custom' ? 'block' : 'none';
    loadSession();
  });

  loadSession();
})();
