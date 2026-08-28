const { URL } = require('url');

class HttpClient {
  constructor() {
    this.cookies = new Map();
    this.lastResponse = null;
  }

  _storeCookies(setCookieHeaders, requestUrl) {
    if (!setCookieHeaders) return;
    const base = new URL(requestUrl);
    for (const raw of setCookieHeaders) {
      if (!raw) continue;
      const [pair, ...attrs] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const attrsLower = attrs.map((a) => a.trim().toLowerCase());
      const hasExpired = attrsLower.some((a) => a.startsWith('max-age=0') || a.startsWith('expires='));
      const secure = attrsLower.some((a) => a === 'secure');
      const domain = (attrsLower.find((a) => a.startsWith('domain=')) || '').replace('domain=', '').replace(/^\./, '') || base.hostname;
      const path = (attrsLower.find((a) => a.startsWith('path=')) || 'path=/').replace('path=', '');
      if (hasExpired) {
        this.cookies.delete(name);
        continue;
      }
      if (secure && base.protocol !== 'https:') continue;
      this.cookies.set(name, { value, domain, path });
    }
  }

  _cookieHeader(requestUrl) {
    const u = new URL(requestUrl);
    const parts = [];
    for (const [name, c] of this.cookies.entries()) {
      const hostMatch = u.hostname === c.domain || u.hostname.endsWith('.' + c.domain);
      const pathMatch = u.pathname.startsWith(c.path);
      if (hostMatch && pathMatch) parts.push(`${name}=${c.value}`);
    }
    return parts.join('; ');
  }

  async request(url, options = {}) {
    const { headers = {}, method = 'GET', body, form } = options;

    let payload;
    let contentType = headers['Content-Type'] || headers['content-type'];
    if (form) {
      payload = new URLSearchParams(form).toString();
      contentType = 'application/x-www-form-urlencoded';
    } else if (body) {
      payload = body;
    }

    const requestHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: url,
      ...headers,
    };
    const cookie = this._cookieHeader(url);
    if (cookie) requestHeaders.Cookie = cookie;
    if (contentType) requestHeaders['Content-Type'] = contentType;

    const res = await fetch(url, {
      method,
      headers: requestHeaders,
      body: payload,
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeout || 60000),
    });

    this._storeCookies(res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')], res.url || url);
    this.lastResponse = res;

    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      url: res.url || url,
      status: res.status,
      ok: res.ok,
      headers: res.headers,
      text: () => buffer.toString('utf-8'),
      buffer: () => buffer,
    };
  }

  async get(url, options = {}) {
    return this.request(url, { ...options, method: 'GET' });
  }

  async post(url, form, options = {}) {
    return this.request(url, { ...options, method: 'POST', form });
  }

  getCookie(name) {
    const c = this.cookies.get(name);
    return c ? c.value : null;
  }
}

module.exports = { HttpClient };
