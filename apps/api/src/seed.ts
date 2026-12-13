import 'dotenv/config';
import { pool } from './db.ts';

const client = await pool.connect();
try {
  await client.query('BEGIN');
  const hostel = await client.query<{id:string}>(`INSERT INTO hostels(name,address) VALUES('Habitat North','Campus North') ON CONFLICT(name) DO UPDATE SET address=excluded.address RETURNING id`);
  for (let floorNumber=1; floorNumber<=2; floorNumber++) {
    const floor = await client.query<{id:string}>(`INSERT INTO floors(hostel_id,label) VALUES($1,$2) ON CONFLICT(hostel_id,label) DO UPDATE SET label=excluded.label RETURNING id`,[hostel.rows[0].id,`Floor ${floorNumber}`]);
    for (let roomNumber=1; roomNumber<=5; roomNumber++) {
      const room = await client.query<{id:string}>(`INSERT INTO rooms(floor_id,number) VALUES($1,$2) ON CONFLICT(floor_id,number) DO UPDATE SET number=excluded.number RETURNING id`,[floor.rows[0].id,`${floorNumber}0${roomNumber}`]);
      for (const label of ['A','B']) await client.query(`INSERT INTO beds(room_id,label) VALUES($1,$2) ON CONFLICT(room_id,label) DO NOTHING`,[room.rows[0].id,label]);
    }
  }
  await client.query('COMMIT');
  console.log('Seeded 1 hostel, 2 floors, 10 rooms, 20 beds.');
} catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); await pool.end(); }
