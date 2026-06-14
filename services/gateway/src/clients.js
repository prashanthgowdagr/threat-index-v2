'use strict';

const DEFAULT_TIMEOUT_MS = 12000;

class UpstreamError extends Error {
  constructor(status, body) {
    super((body && body.message) || 'upstream error');
    this.name = 'UpstreamError';
    this.status = status;
    this.body = body;
  }
}

async function callJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout || DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: options.body ? { 'content-type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (!res.ok) throw new UpstreamError(res.status, body);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function createClients({ scannerUrl, catalogUrl, historyUrl }) {
  return {
    scan: (url) => callJson(`${scannerUrl}/scan`, { method: 'POST', body: { url } }),
    coverage: () => callJson(`${catalogUrl}/coverage`),
    categories: () => callJson(`${catalogUrl}/categories`),
    saveReport: (report) => callJson(`${historyUrl}/reports`, { method: 'POST', body: report }),
    listReports: (limit) => callJson(`${historyUrl}/reports?limit=${encodeURIComponent(limit)}`),
    getReport: (id) => callJson(`${historyUrl}/reports/${encodeURIComponent(id)}`),
  };
}

module.exports = { createClients, UpstreamError };
