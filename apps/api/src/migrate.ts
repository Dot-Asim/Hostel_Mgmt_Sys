import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './db.ts';

const path = fileURLToPath(new URL('../../../database/001_initial.sql', import.meta.url));
const sql = await readFile(path, 'utf8');
const client=await pool.connect();
try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(48292026)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const existing=await client.query('SELECT 1 FROM schema_migrations WHERE version=1');
  if(!existing.rowCount){await client.query(sql);await client.query('INSERT INTO schema_migrations(version) VALUES(1)');console.log('Applied migration 001');}
  else console.log('Migration 001 already applied');
  await client.query('COMMIT');
}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();await pool.end();}
