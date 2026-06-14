'use strict';

// Each check returns a finding: { category, title, severity, status, detail, recommendation }
// status: 'fail' | 'warn' | 'pass' | 'info'

function analyze({ headers, finalUrl, tls, httpsRedirect, hasSecurityTxt }) {
  const findings = [];
  const add = (f) => findings.push(f);
  const isHttps = finalUrl.startsWith('https:');
  const csp = headers['content-security-policy'];

  // Transport
  if (!isHttps) {
    add({ category: 'A04', title: 'Site served over HTTP', severity: 'high', status: 'fail',
      detail: 'Content was reachable over plain HTTP; traffic can be intercepted or modified in transit.',
      recommendation: 'Serve all traffic over HTTPS and redirect HTTP to HTTPS.' });
  }

  if (httpsRedirect) {
    if (httpsRedirect.redirectsToHttps) {
      add({ category: 'A04', title: 'HTTPS enforced', severity: 'info', status: 'pass',
        detail: httpsRedirect.httpUnreachable ? 'No plaintext HTTP listener.' : 'HTTP redirects to HTTPS.',
        recommendation: '' });
    } else {
      add({ category: 'A04', title: 'HTTP not redirected to HTTPS', severity: 'high', status: 'fail',
        detail: 'Plain HTTP serves content instead of redirecting to HTTPS.',
        recommendation: 'Add a permanent redirect from HTTP to HTTPS at the edge.' });
    }
  }

  if (isHttps && tls) {
    if (tls.error) {
      add({ category: 'A04', title: 'TLS handshake failed', severity: 'high', status: 'fail',
        detail: tls.error, recommendation: 'Review the TLS configuration and certificate chain.' });
    } else {
      const protocol = tls.protocol || 'unknown';
      if (/^TLSv1(\.[01])?$/.test(protocol)) {
        add({ category: 'A04', title: `Obsolete TLS version (${protocol})`, severity: 'high', status: 'fail',
          detail: 'Deprecated TLS versions are subject to known cryptographic attacks.',
          recommendation: 'Require TLS 1.2 as a minimum and prefer TLS 1.3.' });
      } else {
        add({ category: 'A04', title: `Modern TLS (${protocol})`, severity: 'info', status: 'pass', detail: '', recommendation: '' });
      }
      if (!tls.authorized) {
        add({ category: 'A04', title: 'Certificate not trusted', severity: 'high', status: 'fail',
          detail: tls.authorizationError || 'The certificate did not validate against a trusted CA.',
          recommendation: 'Use a certificate issued by a trusted CA that matches the hostname.' });
      } else if (tls.daysUntilExpiry !== null && tls.daysUntilExpiry < 0) {
        add({ category: 'A04', title: 'Certificate expired', severity: 'high', status: 'fail',
          detail: `Expired ${Math.abs(tls.daysUntilExpiry)} day(s) ago.`,
          recommendation: 'Renew the certificate and automate renewal.' });
      } else if (tls.daysUntilExpiry !== null && tls.daysUntilExpiry < 14) {
        add({ category: 'A04', title: 'Certificate expiring soon', severity: 'medium', status: 'warn',
          detail: `Expires in ${tls.daysUntilExpiry} day(s).`,
          recommendation: 'Renew now and automate renewal to avoid an outage.' });
      }
    }

    const hsts = headers['strict-transport-security'];
    if (!hsts) {
      add({ category: 'A04', title: 'Missing Strict-Transport-Security', severity: 'medium', status: 'fail',
        detail: 'Without HSTS, browsers may be downgraded to HTTP on the first request.',
        recommendation: 'Set Strict-Transport-Security: max-age=31536000; includeSubDomains.' });
    } else {
      const maxAge = Number((/max-age=(\d+)/.exec(hsts) || [])[1] || 0);
      if (maxAge < 15_768_000) {
        add({ category: 'A04', title: 'HSTS max-age below six months', severity: 'low', status: 'warn',
          detail: `max-age=${maxAge}.`, recommendation: 'Use a max-age of at least 31536000 (one year).' });
      } else {
        add({ category: 'A04', title: 'HSTS enabled', severity: 'info', status: 'pass', detail: '', recommendation: '' });
      }
    }
  }

  // Browser hardening headers
  if (!csp) {
    add({ category: 'A05', title: 'Missing Content-Security-Policy', severity: 'medium', status: 'fail',
      detail: 'A Content-Security-Policy is the primary browser control limiting the impact of cross-site scripting.',
      recommendation: "Define a Content-Security-Policy, beginning with default-src 'self'." });
  } else if (/unsafe-inline|unsafe-eval/.test(csp)) {
    add({ category: 'A05', title: "Content-Security-Policy allows unsafe directives", severity: 'low', status: 'warn',
      detail: "'unsafe-inline' or 'unsafe-eval' substantially weakens the policy.",
      recommendation: 'Replace unsafe directives with nonces or hashes.' });
  } else {
    add({ category: 'A05', title: 'Content-Security-Policy present', severity: 'info', status: 'pass', detail: '', recommendation: '' });
  }

  if ((headers['x-content-type-options'] || '').toLowerCase() !== 'nosniff') {
    add({ category: 'A02', title: 'Missing X-Content-Type-Options', severity: 'low', status: 'fail',
      detail: 'Responses may be MIME-sniffed by the browser.',
      recommendation: 'Set X-Content-Type-Options: nosniff.' });
  }

  if (!headers['x-frame-options'] && !/frame-ancestors/i.test(csp || '')) {
    add({ category: 'A02', title: 'No clickjacking protection', severity: 'medium', status: 'fail',
      detail: 'Neither X-Frame-Options nor a CSP frame-ancestors directive is set.',
      recommendation: "Set CSP frame-ancestors 'none' or X-Frame-Options: DENY." });
  }

  if (!headers['referrer-policy']) {
    add({ category: 'A02', title: 'Missing Referrer-Policy', severity: 'low', status: 'fail',
      detail: 'Full URLs may leak to third parties through the Referer header.',
      recommendation: 'Set Referrer-Policy: strict-origin-when-cross-origin.' });
  }

  if (!headers['permissions-policy']) {
    add({ category: 'A02', title: 'Missing Permissions-Policy', severity: 'low', status: 'warn',
      detail: 'Powerful browser features are not explicitly restricted.',
      recommendation: 'Add a Permissions-Policy disabling unused features.' });
  }

  // Information disclosure
  const disclosed = ['server', 'x-powered-by', 'x-aspnet-version']
    .filter((h) => headers[h])
    .map((h) => `${h}: ${headers[h]}`);
  if (disclosed.length) {
    add({ category: 'A02', title: 'Server or framework version disclosed', severity: 'low', status: 'fail',
      detail: disclosed.join('; '),
      recommendation: 'Remove or generalise version-revealing response headers.' });
  }

  // CORS
  if (headers['access-control-allow-origin'] === '*') {
    const withCredentials = (headers['access-control-allow-credentials'] || '').toLowerCase() === 'true';
    add({ category: 'A01', title: 'Permissive CORS policy', severity: withCredentials ? 'high' : 'medium', status: 'fail',
      detail: withCredentials
        ? 'A wildcard origin combined with credentials exposes authenticated responses to any site.'
        : 'Any origin can read responses from this endpoint.',
      recommendation: 'Restrict Access-Control-Allow-Origin to an explicit allowlist.' });
  }

  // Cookies
  let setCookie = headers['set-cookie'];
  if (setCookie) {
    if (!Array.isArray(setCookie)) setCookie = [setCookie];
    const lower = setCookie.map((c) => c.toLowerCase());
    const missingSecure = isHttps ? lower.filter((c) => !/;\s*secure/.test(c)).length : 0;
    const missingHttpOnly = lower.filter((c) => !/;\s*httponly/.test(c)).length;
    const missingSameSite = lower.filter((c) => !/;\s*samesite/.test(c)).length;
    if (missingSecure) add({ category: 'A04', title: `${missingSecure} cookie(s) without Secure`, severity: 'medium', status: 'fail',
      detail: 'Cookies without the Secure attribute may be transmitted over plaintext HTTP.',
      recommendation: 'Set the Secure attribute on all cookies.' });
    if (missingHttpOnly) add({ category: 'A07', title: `${missingHttpOnly} cookie(s) without HttpOnly`, severity: 'medium', status: 'fail',
      detail: 'Cookies readable by JavaScript can be exfiltrated through cross-site scripting.',
      recommendation: 'Set HttpOnly on session and authentication cookies.' });
    if (missingSameSite) add({ category: 'A01', title: `${missingSameSite} cookie(s) without SameSite`, severity: 'low', status: 'warn',
      detail: 'A missing SameSite attribute weakens cross-site request forgery defences.',
      recommendation: 'Set SameSite=Lax or Strict.' });
  }

  // Reporting hygiene
  if (hasSecurityTxt) {
    add({ category: 'A09', title: 'security.txt published', severity: 'info', status: 'pass', detail: '', recommendation: '' });
  } else {
    add({ category: 'A09', title: 'No security.txt', severity: 'info', status: 'info',
      detail: 'No /.well-known/security.txt to direct vulnerability reports.',
      recommendation: 'Publish a security.txt with a security contact.' });
  }

  return findings;
}

module.exports = { analyze };
