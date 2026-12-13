import 'dotenv/config';
import { pool } from './db.ts';

const client=await pool.connect();
try{
  await client.query('BEGIN');
  const {rows}=await client.query<{id:string;application_id:string}>(`UPDATE allocations SET state='expired' WHERE state='offered' AND offer_expires_at<=now() RETURNING id,application_id`);
  for(const row of rows){
    await client.query(`UPDATE applications SET status='waitlisted',reason='Offer expired' WHERE id=$1`,[row.application_id]);
    await client.query(`INSERT INTO audit_logs(action,resource_type,resource_id,details) VALUES('allocation.expired','allocation',$1,'{}')`,[row.id]);
  }
  await client.query('COMMIT');console.log(`Expired ${rows.length} offers`);
}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();await pool.end();}
