'use strict';

(function () {
  var GRADE_HEX = { A: '#16a34a', B: '#65a30d', C: '#ca8a04', D: '#ea580c', F: '#dc2626' };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m];
    });
  }
  function api(path, options) {
    return fetch('/api' + path, options).then(function (res) {
      return res.text().then(function (t) {
        var body = t ? JSON.parse(t) : null;
        if (!res.ok) { var e = new Error((body && body.message) || 'Request failed'); e.body = body; throw e; }
        return body;
      });
    });
  }

  // ---- view switching ----
  var navLinks = document.querySelectorAll('.nav-link');
  navLinks.forEach(function (link) {
    link.addEventListener('click', function () {
      var view = link.getAttribute('data-view');
      navLinks.forEach(function (l) { l.classList.toggle('is-active', l === link); });
      $('view-scan').hidden = view !== 'scan';
      $('view-reference').hidden = view !== 'reference';
      if (view === 'reference') loadCatalog();
    });
  });

  // ---- scan ----
  var btn = $('scan');
  var message = $('message');
  function setMessage(text, kind) {
    if (!text) { message.hidden = true; return; }
    message.textContent = text;
    message.className = 'message ' + (kind || 'info');
    message.hidden = false;
  }

  function runScan() {
    var url = ($('url').value || '').trim();
    if (!url) { setMessage('Enter a URL to scan.', 'error'); return; }
    if (!/^https?:\/\//i.test(url)) { url = 'https://' + url; $('url').value = url; }
    if (!$('ack').checked) { setMessage('Confirm you are authorized to test this site.', 'error'); return; }
    btn.disabled = true;
    setMessage('Scanning ' + url + '…', 'info');
    $('report').hidden = true;
    api('/scans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: url }) })
      .then(function (report) { setMessage(null); renderReport(report); loadRecent(); })
      .catch(function (err) { setMessage(err.message || 'Scan failed.', 'error'); })
      .then(function () { btn.disabled = false; });
  }
  btn.addEventListener('click', runScan);
  $('url').addEventListener('keydown', function (e) { if (e.key === 'Enter') runScan(); });

  // ---- report rendering ----
  function gauge(score, grade) {
    var r = 36, c = 2 * Math.PI * r, offset = c * (1 - score / 100), color = GRADE_HEX[grade] || '#6b7280';
    return '<svg class="gauge" viewBox="0 0 84 84">' +
      '<circle cx="42" cy="42" r="36" fill="none" stroke="#e3e6eb" stroke-width="8"/>' +
      '<circle cx="42" cy="42" r="36" fill="none" stroke="' + color + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '" transform="rotate(-90 42 42)"/>' +
      '<text x="42" y="40" text-anchor="middle" font-size="22" fill="' + color + '">' + grade + '</text>' +
      '<text x="42" y="57" text-anchor="middle" font-size="11" fill="#5b6473" font-family="IBM Plex Mono, monospace">' + score + '</text>' +
      '</svg>';
  }

  function findingHTML(f) {
    var sev = f.status === 'pass' ? 'pass' : f.severity;
    return '<div class="finding ' + (f.status === 'pass' ? 'pass' : 's-' + f.severity) + '">' +
      '<div class="f-head">' +
        '<span class="chip ' + (f.status === 'pass' ? 'pass' : 's-' + f.severity) + '">' + esc(f.status) + '</span>' +
        '<span class="chip cat">' + esc(f.category) + '</span>' +
        (f.status === 'pass' ? '' : '<span class="chip">' + esc(f.severity) + '</span>') +
        '<span class="f-title">' + esc(f.title) + '</span>' +
      '</div>' +
      (f.detail ? '<p class="f-detail">' + esc(f.detail) + '</p>' : '') +
      (f.recommendation ? '<p class="f-fix"><b>Fix:</b> ' + esc(f.recommendation) + '</p>' : '') +
      '</div>';
  }

  function renderReport(report) {
    var issues = report.findings.filter(function (f) { return f.status !== 'pass'; });
    var passed = report.findings.filter(function (f) { return f.status === 'pass'; });
    var m = report.meta || {};
    var metaBits = [];
    if (m.tlsProtocol) metaBits.push(m.tlsProtocol);
    if (m.certDaysUntilExpiry != null) metaBits.push('cert ' + m.certDaysUntilExpiry + 'd');
    if (m.server) metaBits.push(m.server);

    var html = '<div class="report-head">' +
      gauge(report.score, report.grade) +
      '<div class="info">' +
        '<div class="target">' + esc(report.finalUrl || report.target) + '</div>' +
        '<div class="sub">Score ' + report.score + '/100 · ' + issues.length + ' issue(s) · ' + passed.length + ' passed' + (metaBits.length ? ' · ' + esc(metaBits.join(' · ')) : '') + '</div>' +
        '<div class="report-actions">' +
          '<button class="btn secondary" id="dl-md">Download Markdown</button>' +
          '<button class="btn secondary" id="dl-json">Download JSON</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    if (issues.length) { html += '<div class="group-label">Findings · ' + issues.length + '</div>' + issues.map(findingHTML).join(''); }
    if (passed.length) { html += '<div class="group-label">Passed · ' + passed.length + '</div>' + passed.map(findingHTML).join(''); }
    if (report.notObserved && report.notObserved.length) {
      html += '<div class="group-label">Not assessed by passive scan</div>';
      html += report.notObserved.map(function (n) {
        return '<div class="not-observed"><span class="chip cat">' + esc(n.id) + '</span> <span class="no-title">' + esc(n.title) + '</span><p>' + esc(n.reason) + '</p></div>';
      }).join('');
    }

    var el = $('report');
    el.innerHTML = html;
    el.hidden = false;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('dl-md').addEventListener('click', function () { download(toMarkdown(report), filename(report, 'md'), 'text/markdown'); });
    $('dl-json').addEventListener('click', function () { download(JSON.stringify(report, null, 2), filename(report, 'json'), 'application/json'); });
  }

  function filename(report, ext) {
    var host = report.target;
    try { host = new URL(report.finalUrl || report.target).host; } catch (e) {}
    return 'posture-' + host.replace(/[^a-z0-9.-]/gi, '_') + '.' + ext;
  }

  function toMarkdown(r) {
    var lines = [];
    lines.push('# Security posture report', '');
    lines.push('- Target: ' + r.target);
    if (r.finalUrl) lines.push('- Final URL: ' + r.finalUrl);
    lines.push('- Grade: ' + r.grade + ' (score ' + r.score + '/100)');
    lines.push('- Scanned: ' + (r.scannedAt || r.createdAt || ''));
    lines.push('', '## Findings', '');
    r.findings.filter(function (f) { return f.status !== 'pass'; }).forEach(function (f) {
      lines.push('### ' + f.title + ' [' + f.status + ' · ' + f.severity + ' · ' + f.category + ']');
      if (f.detail) lines.push(f.detail);
      if (f.recommendation) lines.push('Fix: ' + f.recommendation);
      lines.push('');
    });
    var passed = r.findings.filter(function (f) { return f.status === 'pass'; });
    if (passed.length) { lines.push('## Passed', ''); passed.forEach(function (f) { lines.push('- ' + f.title + ' (' + f.category + ')'); }); lines.push(''); }
    if (r.notObserved && r.notObserved.length) {
      lines.push('## Not assessed by passive scan', '');
      r.notObserved.forEach(function (n) { lines.push('- ' + n.id + ' ' + n.title + ' — ' + n.reason); });
    }
    return lines.join('\n');
  }

  function download(text, name, mime) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ---- recent scans ----
  function loadRecent() {
    api('/scans?limit=10').then(function (data) {
      var rows = data.reports || [];
      var el = $('recent');
      if (!rows.length) { el.innerHTML = '<p class="muted">No scans yet.</p>'; return; }
      el.innerHTML = rows.map(function (r) {
        var when = new Date(r.createdAt).toLocaleString();
        return '<div class="recent-row" data-id="' + esc(r.id) + '">' +
          '<span class="r-target">' + esc(r.target) + '</span>' +
          '<span class="grade-badge g-' + esc(r.grade) + '">' + esc(r.grade) + '</span>' +
          '<span class="r-time">' + esc(when) + '</span>' +
        '</div>';
      }).join('');
      el.querySelectorAll('.recent-row').forEach(function (row) {
        row.addEventListener('click', function () { loadReport(row.getAttribute('data-id')); });
      });
    }).catch(function () { /* history optional */ });
  }

  function loadReport(id) {
    api('/scans/' + id).then(function (report) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      renderReport(report);
    }).catch(function () {});
  }

  // ---- reference catalog ----
  var catalogLoaded = false;
  function loadCatalog() {
    if (catalogLoaded) return;
    catalogLoaded = true;
    api('/catalog').then(function (data) {
      var groups = {};
      (data.categories || []).forEach(function (c) { (groups[c.domain] = groups[c.domain] || []).push(c); });
      var order = ['application', 'cloud', 'infrastructure'];
      var html = order.filter(function (g) { return groups[g]; }).map(function (g) {
        return '<div class="cat-group-label">' + esc(g) + '</div>' + groups[g].map(catItemHTML).join('');
      }).join('');
      var el = $('catalog');
      el.innerHTML = html;
      el.querySelectorAll('.cat-summary').forEach(function (s) {
        s.addEventListener('click', function () { s.parentNode.classList.toggle('open'); });
      });
    }).catch(function () { $('catalog').innerHTML = '<p class="muted">Reference data is unavailable.</p>'; });
  }

  function listHTML(title, items) {
    return '<h4>' + title + '</h4><ul>' + items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>';
  }

  function catItemHTML(c) {
    return '<div class="cat-item">' +
      '<button class="cat-summary">' +
        '<span class="c-rank">' + (c.rank != null ? esc(c.rank) : '·') + '</span>' +
        '<span class="c-title">' + esc(c.title) + '</span>' +
        '<span class="chip s-' + esc(c.severity) + '">' + esc(c.severity) + '</span>' +
        '<svg class="c-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>' +
      '</button>' +
      '<div class="cat-body">' +
        '<p>' + esc(c.summary) + '</p>' +
        listHTML('Remediation', c.fixes) +
        listHTML('Hardening', c.hardening) +
        (c.cwe && c.cwe.length ? '<div class="cwe-row">' + c.cwe.map(function (w) { return '<span class="chip">' + esc(w) + '</span>'; }).join('') + '</div>' : '') +
      '</div>' +
    '</div>';
  }

  loadRecent();
})();
