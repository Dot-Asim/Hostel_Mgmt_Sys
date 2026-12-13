import 'dotenv/config';
import pg from 'pg';

const raw=process.env.DATABASE_URL;
if(!raw) throw new Error('DATABASE_URL is required');
const url=new URL(raw);
const database=decodeURIComponent(url.pathname.slice(1));
if(!/^[a-z][a-z0-9_]{0,62}$/.test(database)) throw new Error('Database name must use lowercase letters, numbers, and underscores');
url.pathname='/postgres';
const client=new pg.Client({connectionString:url.toString()});
await client.connect();
try{
  const exists=await client.query('SELECT 1 FROM pg_database WHERE datname=$1',[database]);
  if(!exists.rowCount){await client.query(`CREATE DATABASE "${database}"`);console.log(`Created database ${database}`);}
  else console.log(`Database ${database} already exists`);
}finally{await client.end();}
