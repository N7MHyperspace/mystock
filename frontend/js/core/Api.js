import { EventBus } from './EventBus.js';

export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === 'string' ? detail : JSON.stringify(detail));
    this.status = status;
    this.detail = detail;
  }
}

/** HTTP client for the FastAPI server. Emits 'unauthorized' on any 401. */
export class Api extends EventBus {
  constructor(base) {
    super();
    this.base = base.replace(/\/$/, '');
  }

  /** Wraps every call: emits 'busy' true/false when requests start / all finish. */
  async request(method, path, options = {}) {
    this.pending = (this.pending ?? 0) + 1;
    if (this.pending === 1) this.emit('busy', true);
    try {
      return await this._request(method, path, options);
    } finally {
      this.pending -= 1;
      if (this.pending === 0) this.emit('busy', false);
    }
  }

  async _request(method, path, { json, form } = {}) {
    const headers = { 'X-MyStock': '1' };
    let body;
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) {
      body = form;
    }
    let res;
    try {
      res = await fetch(this.base + path, { method, headers, body, credentials: 'include' });
    } catch (err) {
      throw new ApiError(0, 'network_error');
    }
    if (res.status === 401 && !path.startsWith('/auth/login')) this.emit('unauthorized');
    if (res.status === 403 && !path.startsWith('/persons')) {
      const copy = res.clone();
      copy.json().then((b) => { if (b?.detail === 'person_required') this.emit('personRequired'); }).catch(() => {});
    }
    if (!res.ok) {
      let detail = res.statusText;
      try { detail = (await res.json()).detail ?? detail; } catch { /* not json */ }
      throw new ApiError(res.status, detail);
    }
    return res.status === 204 ? null : res.json();
  }

  get(path) { return this.request('GET', path); }
  post(path, json) { return this.request('POST', path, { json }); }
  patch(path, json) { return this.request('PATCH', path, { json }); }
  put(path, json) { return this.request('PUT', path, { json }); }
  del(path) { return this.request('DELETE', path); }

  upload(method, path, field, files) {
    const form = new FormData();
    for (const f of [].concat(files)) form.append(field, f);
    return this.request(method, path, { form });
  }

  fileUrl(name) {
    return name ? `${this.base}/files/${encodeURIComponent(name)}` : null;
  }
}
