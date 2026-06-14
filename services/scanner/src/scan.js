'use strict';

const { URL } = require('url');
const { assertPublicHost, BlockedTargetError } = require('./ssrf');
const { fetchFollowingRedirects, inspectTls, checkHttpsRedirect, request } = require('./probe');
const { analyze, } = require('./checks');
const { score, sortFindings } = require('./scoring');

class InvalidTargetError extends Error {
  constructor(message) { super(message); this.name = 'InvalidTargetError'; }
}

function parseTarget(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new InvalidTargetError('A valid absolute URL is required (including http:// or https://).');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InvalidTargetError('Only http and https targets are supported.');
  }
  return url;
}

async function scan(rawUrl) {
  const url = parseTarget(rawUrl);
  await assertPublicHost(url.hostname);

  const response = await fetchFollowingRedirects(url.toString());
  const finalUrl = new URL(response.finalUrl);
  const isHttps = finalUrl.protocol === 'https:';
  const port = Number(finalUrl.port) || (isHttps ? 443 : 80);
  const hostname = finalUrl.hostname;

  const [tls, httpsRedirect, hasSecurityTxt] = await Promise.all([
    isHttps ? inspectTls(hostname, port) : Promise.resolve(null),
    checkHttpsRedirect(hostname).catch(() => null),
    request(new URL(`${finalUrl.protocol}//${hostname}/.well-known/security.txt`), 'HEAD')
      .then((r) => r.status === 200)
      .catch(() => false),
  ]);

  const findings = sortFindings(analyze({
    headers: response.headers,
    finalUrl: response.finalUrl,
    tls,
    httpsRedirect,
    hasSecurityTxt,
  }));

  const { score: value, grade, summary } = score(findings);

  return {
    target: rawUrl,
    finalUrl: response.finalUrl,
    scannedAt: new Date().toISOString(),
    grade,
    score: value,
    summary,
    findings,
    meta: {
      httpStatus: response.status,
      redirects: response.redirects,
      tlsProtocol: tls && tls.protocol,
      certDaysUntilExpiry: tls && tls.daysUntilExpiry,
      server: response.headers.server || null,
    },
  };
}

module.exports = { scan, InvalidTargetError, BlockedTargetError };
