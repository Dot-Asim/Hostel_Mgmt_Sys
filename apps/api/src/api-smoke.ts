import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool } from './db.ts';

const email=`smoke-${randomUUID()}@example.invalid`;
const password=randomUUID()+randomUUID();
const hash=await bcrypt.hash(password,12);
const user=await pool.query<{id:string}>(`INSERT INTO users(email,password_hash,full_name,role) VALUES($1,$2,'API Smoke Student','student') RETURNING id`,[email,hash]);
const userId=user.rows[0].id;
let failure:unknown;
try{
  await pool.query(`INSERT INTO students(user_id,student_number) VALUES($1,$2)`,[userId,`SMOKE-${randomUUID()}`]);
  await import('./index.ts');
  const base=`http://127.0.0.1:${process.env.PORT||4000}/api/v1`;
  const origin=process.env.WEB_ORIGIN||'http://localhost:5173';
  const login=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({email,password})});
  assert.equal(login.status,200,'student login succeeds');
  const cookie=login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie,'session cookie issued');
  const headers={cookie};
  const me=await fetch(base+'/me',{headers});
  assert.equal(me.status,200,'session authenticates');
  const profile=await me.json() as {role:string;email:string};
  assert.equal(profile.role,'student');assert.equal(profile.email,email);
  const inventory=await fetch(base+'/inventory',{headers});
  assert.equal(inventory.status,200,'inventory can be read');
  assert.equal((await inventory.json() as unknown[]).length,20,'seeded inventory is visible');
  const forbidden=await fetch(base+'/allocation-runs/preview',{method:'POST',headers:{...headers,origin,'content-type':'application/json'},body:JSON.stringify({cycleKey:'smoke'})});
  assert.equal(forbidden.status,403,'student cannot run staff allocation');
  console.log('API smoke passed: login, session, inventory, and role enforcement');
}catch(error){failure=error;console.error(error);}finally{
  await pool.query(`DELETE FROM session WHERE sess->>'userId'=$1`,[userId]);
  await pool.query('DELETE FROM students WHERE user_id=$1',[userId]);
  await pool.query('DELETE FROM users WHERE id=$1',[userId]);
  await pool.end();
  process.exit(failure?1:0);
}
