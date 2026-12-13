import 'dotenv/config';
import assert from 'node:assert/strict';
import { pool } from './db.ts';

const client=await pool.connect();
try{
  await client.query('BEGIN');
  const migration=await client.query('SELECT version FROM schema_migrations WHERE version=1');
  assert.equal(migration.rowCount,1,'initial migration must be applied');
  const inventory=await client.query<{count:string}>('SELECT count(*) FROM beds');
  assert.ok(Number(inventory.rows[0].count)>=20,'seeded inventory must contain at least 20 beds');

  const users=[];
  const students=[];
  const applications=[];
  for(let index=0;index<2;index++){
    const user=await client.query<{id:string}>(`INSERT INTO users(email,password_hash,full_name,role) VALUES($1,'smoke-only','Smoke Test','student') RETURNING id`,[`smoke-${crypto.randomUUID()}@example.invalid`]);
    users.push(user.rows[0].id);
    const student=await client.query<{id:string}>(`INSERT INTO students(user_id,student_number) VALUES($1,$2) RETURNING id`,[user.rows[0].id,`SMOKE-${crypto.randomUUID()}`]);
    students.push(student.rows[0].id);
    const application=await client.query<{id:string}>(`INSERT INTO applications(student_id,cycle_key,status) VALUES($1,'smoke','approved') RETURNING id`,[student.rows[0].id]);
    applications.push(application.rows[0].id);
  }
  const beds=await client.query<{id:string}>('SELECT id FROM beds ORDER BY id LIMIT 2');
  await client.query(`INSERT INTO allocations(application_id,student_id,bed_id,state,offer_expires_at) VALUES($1,$2,$3,'offered',now()+interval '1 day')`,[applications[0],students[0],beds.rows[0].id]);
  await client.query('SAVEPOINT bed_conflict');
  try{
    await client.query(`INSERT INTO allocations(application_id,student_id,bed_id,state,offer_expires_at) VALUES($1,$2,$3,'offered',now()+interval '1 day')`,[applications[1],students[1],beds.rows[0].id]);
    throw new Error('Duplicate active bed allocation was accepted');
  }catch(error){assert.equal((error as {code?:string}).code,'23505','active bed uniqueness');await client.query('ROLLBACK TO SAVEPOINT bed_conflict');}
  await client.query('SAVEPOINT student_conflict');
  try{
    await client.query(`INSERT INTO allocations(application_id,student_id,bed_id,state,offer_expires_at) VALUES($1,$2,$3,'offered',now()+interval '1 day')`,[applications[0],students[0],beds.rows[1].id]);
    throw new Error('Duplicate active student allocation was accepted');
  }catch(error){assert.equal((error as {code?:string}).code,'23505','active student uniqueness');await client.query('ROLLBACK TO SAVEPOINT student_conflict');}
  console.log('DB smoke passed: migration, inventory and allocation uniqueness');
}finally{await client.query('ROLLBACK');client.release();await pool.end();}
