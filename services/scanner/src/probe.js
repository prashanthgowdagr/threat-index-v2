'use strict';

const https = require('https');
const http = require('http');
const tls = require('tls');
const { URL } = require('url');
const { assertPublicHost } = require('./ssrf');

const USER_AGENT = 'PostureScanner/1.0';
const REQUEST_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 4;
const MAX_BODY_BYTES = 256 * 1024;

function request(target, method) {
  const url = typeof target === 'string' ? new URL(target) : target;
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(url, {
      method,
      headers: { 'user-agent': USER_AGENT, accept: '*/*' },
      rejectUnauthorized: false,
      timeout: REQUEST_TIMEOUT_MS,
    }, (res) => {
      let size = 0;
      const chunks = [];
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size <= MAX_BODY_BYTES) chunks.push(chunk);
        else res.destroy();
      });
      const done = () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      res.on('end', done);
      res.on('close', done);
    });
    req.on('timeout', () => req.destroy(new Error('request timed out')));
    req.on('error', reject);
    req.end();
  });
}

async function fetchFollowingRedirects(startUrl) {
  let url = new URL(startUrl);
  let redirects = 0;
  for (;;) {
    await assertPublicHost(url.hostname);
    const res = await request(url, 'GET');
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location && redirects < MAX_REDIRECTS) {
      redirects += 1;
      url = new URL(location, url);
      continue;
    }
    return { ...res, finalUrl: url.toString(), finalHostname: url.hostname, redirects };
  }
}

function inspectTls(hostname, port) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port, servername: hostname, rejectUnauthorized: false, timeout: REQUEST_TIMEOUT_MS },
      () => {
        const cert = socket.getPeerCertificate();
        const result = {
          protocol: socket.getProtocol(),
          authorized: socket.authorized,
          authorizationError: socket.authorizationError ? String(socket.authorizationError) : null,
          daysUntilExpiry: cert && cert.valid_to
            ? Math.round((new Date(cert.valid_to).getTime() - Date.now()) / 86_400_000)
            : null,
          issuer: cert && cert.issuer ? cert.issuer.O : null,
        };
        socket.end();
        resolve(result);
      },
    );
    socket.on('error', (err) => resolve({ error: err.message }));
    socket.on('timeout', () => { socket.destroy(); resolve({ error: 'TLS handshake timed out' }); });
  });
}

async function checkHttpsRedirect(hostname) {
  try {
    const res = await request(new URL(`http://${hostname}/`), 'HEAD');
    if (res.status >= 300 && res.status < 400) {
      return { redirectsToHttps: /^https:/i.test(res.headers.location || '') };
    }
    return { redirectsToHttps: false, servesPlainHttp: true };
  } catch {
    return { redirectsToHttps: true, httpUnreachable: true };
  }
}

module.exports = { request, fetchFollowingRedirects, inspectTls, checkHttpsRedirect };
