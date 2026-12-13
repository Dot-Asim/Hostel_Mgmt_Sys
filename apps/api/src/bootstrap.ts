import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from './db.ts';

const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
if (!email || !password || password.length < 12) throw new Error('Set BOOTSTRAP_ADMIN_EMAIL and a 12+ character BOOTSTRAP_ADMIN_PASSWORD');
const hash = await bcrypt.hash(password,12);
await pool.query(`INSERT INTO users(email,password_hash,full_name,role) VALUES($1,$2,'System Administrator','admin') ON CONFLICT(email) DO NOTHING`,[email.toLowerCase(),hash]);
await pool.end();
console.log('Admin account created if it did not already exist. Remove bootstrap credentials from environment.');
