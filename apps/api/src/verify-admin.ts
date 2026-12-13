import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from './db.ts';

const email=process.env.BOOTSTRAP_ADMIN_EMAIL;
const password=process.env.BOOTSTRAP_ADMIN_PASSWORD;
if(!email||!password) throw new Error('Bootstrap admin credentials are required for verification');
try{
  const {rows}=await pool.query<{role:string;password_hash:string}>(`SELECT role,password_hash FROM users WHERE email=$1 AND active=true`,[email.toLowerCase()]);
  const valid=rows[0]?.role==='admin' && await bcrypt.compare(password,rows[0].password_hash);
  if(!valid) throw new Error('Admin account does not match the configured login credentials');
  console.log('Admin login credentials verified');
}finally{await pool.end();}
