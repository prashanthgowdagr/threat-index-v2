'use strict';

const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required');
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX) || 10,
  connectionTimeoutMillis: 5000,
});

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS scans (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    target       text NOT NULL,
    final_url    text,
    grade        text NOT NULL,
    score        integer NOT NULL,
    summary      jsonb NOT NULL,
    findings     jsonb NOT NULL,
    not_observed jsonb NOT NULL DEFAULT '[]',
    meta         jsonb NOT NULL DEFAULT '{}',
    created_at   timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS scans_created_at_idx ON scans (created_at DESC);
`;

async function migrate() {
  await pool.query(MIGRATION);
}

async function ping() {
  await pool.query('SELECT 1');
}

async function insertReport(report) {
  const { rows } = await pool.query(
    `INSERT INTO scans (target, final_url, grade, score, summary, findings, not_observed, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, created_at`,
    [
      report.target,
      report.finalUrl || null,
      report.grade,
      report.score,
      JSON.stringify(report.summary || {}),
      JSON.stringify(report.findings || []),
      JSON.stringify(report.notObserved || []),
      JSON.stringify(report.meta || {}),
    ],
  );
  return rows[0];
}

async function listReports(limit) {
  const { rows } = await pool.query(
    `SELECT id, target, final_url, grade, score, created_at
     FROM scans ORDER BY created_at DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 100)],
  );
  return rows;
}

async function getReport(id) {
  const { rows } = await pool.query('SELECT * FROM scans WHERE id = $1', [id]);
  return rows[0] || null;
}

async function close() {
  await pool.end();
}

module.exports = { migrate, ping, insertReport, listReports, getReport, close };
