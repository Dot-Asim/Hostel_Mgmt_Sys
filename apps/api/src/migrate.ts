import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './db.ts';

const path = fileURLToPath(new URL('../../../database/001_initial.sql', import.meta.url));
const sql = await readFile(path, 'utf8');
await pool.query(sql);
await pool.end();
console.log('Initial schema created');
