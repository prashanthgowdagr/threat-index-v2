'use strict';

const SEVERITY_WEIGHT = { critical: 25, high: 15, medium: 8, low: 3, info: 0 };
const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const GRADE_THRESHOLDS = [[90, 'A'], [80, 'B'], [70, 'C'], [55, 'D']];

function grade(score) {
  for (const [min, letter] of GRADE_THRESHOLDS) if (score >= min) return letter;
  return 'F';
}

function score(findings) {
  const summary = { critical: 0, high: 0, medium: 0, low: 0, info: 0, pass: 0 };
  let value = 100;

  for (const finding of findings) {
    if (finding.status === 'pass') { summary.pass += 1; continue; }
    if (finding.status === 'fail') value -= SEVERITY_WEIGHT[finding.severity] || 0;
    else if (finding.status === 'warn') value -= Math.round((SEVERITY_WEIGHT[finding.severity] || 0) / 2);
    summary[finding.severity] += 1;
  }

  value = Math.max(0, Math.min(100, value));
  return { score: value, grade: grade(value), summary };
}

function sortFindings(findings) {
  return [...findings].sort((a, b) => {
    const passA = a.status === 'pass' ? 1 : 0;
    const passB = b.status === 'pass' ? 1 : 0;
    if (passA !== passB) return passA - passB;
    return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  });
}

module.exports = { score, sortFindings };
