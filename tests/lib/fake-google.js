'use strict';
// Google stand-ins: the sign-in script (GIS), the Picker loader, and an in-memory Drive (appDataFolder) and Docs. No real Google calls.
const { parseMultipart, CORS } = require('./fake-n8n');

const GIS = `
window.__gis = { requests: [], mode: 'ok', expiresIn: 3600, token: 'fake-drive-token', otherToken: 'fake-other-token', pending: [], revoked: [] };
// __gis.noneMode (when set) is the mode for requests with prompt 'none' (silent tries); interaction_required answers { error: 'interaction_required' }
// modes: ok | cancel (access_denied) | blocked (popup_failed_to_open) | closed (popup_closed) | otherAccount (a token of another account) | hold (answers when __gis.complete(mode) is called)
window.__gis.complete = (mode) => { const run = window.__gis.pending.shift(); if (run) run(mode || 'ok'); };
window.google = { accounts: { oauth2: {
  initTokenClient(cfg) {
    return { requestAccessToken(opts) {
      const g = window.__gis;
      g.requests.push({ scope: cfg.scope, at: Date.now(), prompt: opts && opts.prompt, login_hint: opts && opts.login_hint, hasOpts: !!opts });
      const answer = (mode) => {
        if (mode === 'interaction_required') { (cfg.callback || function(){})({ error: 'interaction_required' }); return; }
        if (mode === 'cancel') { (cfg.callback || function(){})({ error: 'access_denied' }); return; }
        if (mode === 'blocked') { (cfg.error_callback || function(){})({ type: 'popup_failed_to_open' }); return; }
        if (mode === 'closed') { (cfg.error_callback || function(){})({ type: 'popup_closed' }); return; }
        cfg.callback({ access_token: mode === 'otherAccount' ? g.otherToken : g.token, expires_in: g.expiresIn, scope: cfg.scope });
      };
      const m = (opts && opts.prompt === 'none' && g.noneMode) ? g.noneMode : g.mode;
      if (m === 'hold') { g.pending.push(answer); return; }
      setTimeout(() => answer(m), 0);
    } };
  },
  revoke(token, cb) { window.__gis.revoked.push(token); if (cb) cb({ successful: true }); },
} } };`;
const PICKER = 'window.gapi = { load(name, cb) { if (typeof cb === "function") cb(); else if (cb && cb.callback) cb.callback(); } };';

class FakeDrive {
  constructor() { this.files = new Map(); this.n = 0; this.log = []; this.userinfo = { name: 'Test User', email: 'tester@example.test', picture: '' }; this.failNext = 0; this.token = 'fake-drive-token'; this.others = { 'fake-other-token': { name: 'Other Person', email: 'other@example.test', picture: '' } }; }
  add(name, body, mime = 'application/json') { const id = `fid${String(++this.n).padStart(6, '0')}x`; this.files.set(id, { id, name, mime, version: 1, body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) }); return id; }
  version(id) { const f = this.files.get(id); return f ? f.version : null; } // every write (PATCH or a test's own change) raises it, as Drive's `version` does
  put(id, body) { const f = this.files.get(id); f.body = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body); f.version++; }
  byName(name) { return [...this.files.values()].filter(f => f.name === name); }
  json(id) { const f = this.files.get(id); return f ? JSON.parse(String(f.body)) : null; }
  count(method, re) { return this.log.filter(l => l.method === method && (!re || re.test(l.url))).length; }
  attach(context) {
    return context.route(/^https:\/\/(www|docs)\.googleapis\.com\//, (route) => this.handle(route).catch(() => { try { route.abort('failed'); } catch { /* gone */ } }));
  }
  async handle(route) {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    const out = (status, json, raw) => route.fulfill({ status, headers: { ...CORS, 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'content-type': raw ? 'application/octet-stream' : 'application/json' }, body: raw !== undefined ? raw : JSON.stringify(json === undefined ? {} : json) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS' } });
    this.log.push({ method, url: req.url() });
    const bearer = String(req.headers().authorization || '').replace(/^Bearer /, '');
    if (bearer !== this.token && !this.others[bearer]) return out(401, { error: { code: 401 } });
    if (this.unauth && this.unauth.n > 0 && this.unauth.re.test(req.url())) { this.unauth.n--; return out(401, { error: { code: 401 } }); } // a forged 401 for the next n matching requests
    if (this.failNext > 0) { this.failNext--; return out(500, { error: { code: 500 } }); }
    const p = url.pathname;
    if (url.hostname === 'docs.googleapis.com') {
      if (method === 'POST' && p === '/v1/documents') return out(200, { documentId: `doc${++this.n}` });
      return out(200, {});
    }
    if (p === '/oauth2/v3/userinfo') return out(200, this.others[bearer] || this.userinfo);
    if (p === '/drive/v3/files' && method === 'GET') {
      const q = url.searchParams.get('q') || '';
      const m = /name='([^']*)'/.exec(q);
      return out(200, { files: [...this.files.values()].filter(f => !m || f.name === m[1]).map(f => ({ id: f.id, size: String(Buffer.byteLength(f.body)), version: String(f.version) })) }); // size and version ride along (the app asks for them with `fields`)
    }
    const one = /^\/(?:upload\/)?drive\/v3\/files\/([^/]+)$/.exec(p);
    if (one) {
      const f = this.files.get(decodeURIComponent(one[1]));
      if (!f) return out(404, { error: { code: 404 } });
      if (method === 'GET' && url.searchParams.get('alt') !== 'media' && /version/.test(url.searchParams.get('fields') || '')) return out(200, { version: String(f.version) });
      if (method === 'GET') return out(200, null, f.body);
      if (method === 'PATCH') { f.body = req.postDataBuffer() || ''; f.version++; return out(200, { id: f.id, version: String(f.version) }); }
      if (method === 'DELETE') { this.files.delete(f.id); return out(204, null, ''); }
    }
    if (p === '/upload/drive/v3/files' && method === 'POST') {
      const ctype = req.headers()['content-type'] || '';
      const boundary = /boundary=([^;]+)/.exec(ctype);
      const parts = boundary ? parseMultipart(req.postDataBuffer(), boundary[1]) : [];
      const meta = parts.find(x => x.name === 'metadata');
      const file = parts.find(x => x.name === 'file');
      const name = meta ? JSON.parse(meta.data.toString()).name : 'unnamed';
      const nid = this.add(name, file ? file.data : ''); return out(200, { id: nid, version: String(this.files.get(nid).version) });
    }
    return out(404, { error: { code: 404 } });
  }
}

module.exports = { GIS, PICKER, FakeDrive };
