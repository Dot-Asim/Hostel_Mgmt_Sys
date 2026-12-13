import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { z, ZodError } from 'zod';
import { randomUUID } from 'node:crypto';
import { pool } from './db.ts';
import { requireAuth, roles } from './auth.ts';
import { previewAllocations } from './allocation.ts';

const app = express();
const origin = process.env.WEB_ORIGIN || 'http://localhost:5173';
const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
app.disable('x-powered-by');
app.use(cors({ origin, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(session({
  store: new (connectPgSimple(session))({ pool, tableName: 'session' }),
  secret, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }
}));
app.use((req,res,next) => {
  if (['POST','PUT','PATCH','DELETE'].includes(req.method) && req.headers.origin !== origin) {
    res.status(403).json({ code:'INVALID_ORIGIN', message:'Request origin is not allowed.' }); return;
  }
  next();
});

const asyncRoute = (fn: (req:Request,res:Response,next:NextFunction)=>Promise<void>) =>
  (req:Request,res:Response,next:NextFunction) => { Promise.resolve(fn(req,res,next)).catch(next); };
const audit = (client: { query: (sql:string, values?:unknown[])=>Promise<unknown> }, actorId:string, action:string, resourceType:string, resourceId:string, details:object={}) =>
  client.query('INSERT INTO audit_logs(actor_id,action,resource_type,resource_id,details) VALUES($1,$2,$3,$4,$5)', [actorId,action,resourceType,resourceId,JSON.stringify(details)]);

app.get('/api/v1/health', asyncRoute(async (_req,res) => {
  await pool.query('SELECT 1'); res.json({ status:'ok' });
}));
app.post('/api/v1/auth/login', asyncRoute(async (req,res) => {
  const input = z.object({ email:z.string().email(), password:z.string().min(1) }).parse(req.body);
  const { rows } = await pool.query<{id:string;password_hash:string}>(`SELECT id,password_hash FROM users WHERE email=$1 AND active=true`,[input.email.toLowerCase()]);
  if (!rows[0] || !(await bcrypt.compare(input.password,rows[0].password_hash))) {
    res.status(401).json({ code:'INVALID_CREDENTIALS', message:'Invalid email or password.' }); return;
  }
  req.session.regenerate(error => {
    if (error) { res.status(500).json({ code:'SESSION_ERROR',message:'Unable to sign in.' }); return; }
    req.session.userId = rows[0].id;
    req.session.save(saveError => saveError ? res.status(500).json({ code:'SESSION_ERROR',message:'Unable to sign in.' }) : res.json({ ok:true }));
  });
}));
app.post('/api/v1/auth/logout', requireAuth, (req,res) => req.session.destroy(() => res.clearCookie('connect.sid').json({ ok:true })));
app.get('/api/v1/me', requireAuth, (req,res) => res.json(req.identity));

app.post('/api/v1/students', requireAuth, roles('admin'), asyncRoute(async (req,res) => {
  const input = z.object({ email:z.string().email(), fullName:z.string().min(2), studentNumber:z.string().min(2), password:z.string().min(12) }).parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const hash = await bcrypt.hash(input.password,12);
    const user = await client.query<{id:string}>(`INSERT INTO users(email,password_hash,full_name,role) VALUES($1,$2,$3,'student') RETURNING id`,[input.email.toLowerCase(),hash,input.fullName]);
    const student = await client.query<{id:string}>(`INSERT INTO students(user_id,student_number) VALUES($1,$2) RETURNING id`,[user.rows[0].id,input.studentNumber]);
    await audit(client,req.identity!.id,'student.created','student',student.rows[0].id);
    await client.query('COMMIT'); res.status(201).json({ id:student.rows[0].id });
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));
app.post('/api/v1/staff', requireAuth, roles('admin'), asyncRoute(async (req,res) => {
  const input = z.object({email:z.email(),fullName:z.string().min(2),password:z.string().min(12),role:z.enum(['warden','finance','maintenance'])}).parse(req.body);
  const hash = await bcrypt.hash(input.password,12);
  const {rows} = await pool.query<{id:string}>(`INSERT INTO users(email,password_hash,full_name,role) VALUES($1,$2,$3,$4) RETURNING id`,[input.email.toLowerCase(),hash,input.fullName,input.role]);
  await audit(pool,req.identity!.id,'staff.created','user',rows[0].id,{role:input.role});
  res.status(201).json({id:rows[0].id});
}));

app.get('/api/v1/inventory', requireAuth, asyncRoute(async (_req,res) => {
  const { rows } = await pool.query(`SELECT b.id,b.label,b.status,r.number AS room,f.label AS floor,h.name AS hostel,h.id AS hostel_id,
    CASE WHEN a.id IS NULL THEN 'available' ELSE a.state END AS occupancy
    FROM beds b JOIN rooms r ON r.id=b.room_id JOIN floors f ON f.id=r.floor_id JOIN hostels h ON h.id=f.hostel_id
    LEFT JOIN allocations a ON a.bed_id=b.id AND a.state IN ('offered','accepted','checked_in') ORDER BY h.name,f.label,r.number,b.label LIMIT 500`);
  res.json(rows);
}));
app.post('/api/v1/inventory/beds/:id/status', requireAuth, roles('admin','warden'), asyncRoute(async (req,res) => {
  const {status} = z.object({status:z.enum(['available','blocked'])}).parse(req.body);
  const {rows} = await pool.query<{id:string}>(`UPDATE beds SET status=$1 WHERE id=$2 AND NOT EXISTS(SELECT 1 FROM allocations a WHERE a.bed_id=beds.id AND a.state IN ('offered','accepted','checked_in')) RETURNING id`,[status,req.params.id]);
  if (!rows[0]) { res.status(409).json({code:'BED_IN_USE',message:'Bed cannot be changed while allocated.'});return; }
  await audit(pool,req.identity!.id,'bed.status_changed','bed',rows[0].id,{status});res.json({status});
}));
app.post('/api/v1/applications', requireAuth, roles('student'), asyncRoute(async (req,res) => {
  const input = z.object({ cycleKey:z.string().min(2).max(40), preferredHostelId:z.string().uuid().nullable().optional() }).parse(req.body);
  const result = await pool.query<{id:string}>(`INSERT INTO applications(student_id,cycle_key,preferred_hostel_id) VALUES($1,$2,$3) RETURNING id`,[req.identity!.student_id,input.cycleKey,input.preferredHostelId ?? null]);
  await audit(pool,req.identity!.id,'application.submitted','application',result.rows[0].id);
  res.status(201).json(result.rows[0]);
}));
app.get('/api/v1/applications', requireAuth, asyncRoute(async (req,res) => {
  const staff = req.identity!.role === 'admin' || req.identity!.role === 'warden';
  if (!staff && req.identity!.role !== 'student') { res.status(403).json({ code:'FORBIDDEN',message:'Not allowed.' }); return; }
  const { rows } = await pool.query(`SELECT a.id,a.cycle_key,a.status,a.priority,a.reason,a.submitted_at,u.full_name,h.name AS preferred_hostel
    FROM applications a JOIN students s ON s.id=a.student_id JOIN users u ON u.id=s.user_id LEFT JOIN hostels h ON h.id=a.preferred_hostel_id
    WHERE ($1::boolean OR a.student_id=$2) ORDER BY a.submitted_at DESC LIMIT 100`,[staff,req.identity!.student_id]);
  res.json(rows);
}));
app.post('/api/v1/applications/:id/review', requireAuth, roles('warden','admin'), asyncRoute(async (req,res) => {
  const input = z.object({ decision:z.enum(['approved','rejected']), reason:z.string().min(3), priority:z.number().int().positive().default(100) }).parse(req.body);
  const { rows } = await pool.query<{id:string}>(`UPDATE applications SET status=$1,reason=$2,priority=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$5 AND status='submitted' RETURNING id`,[input.decision,input.reason,input.priority,req.identity!.id,req.params.id]);
  if (!rows[0]) { res.status(409).json({ code:'INVALID_STATE',message:'Application is no longer awaiting review.' }); return; }
  await audit(pool,req.identity!.id,'application.reviewed','application',rows[0].id,{ decision:input.decision }); res.json({ ok:true });
}));
app.post('/api/v1/allocation-runs/preview', requireAuth, roles('warden','admin'), asyncRoute(async (req,res) => {
  const { cycleKey } = z.object({ cycleKey:z.string().min(2) }).parse(req.body);
  const applications = await pool.query(`SELECT id,priority,submitted_at,preferred_hostel_id FROM applications WHERE cycle_key=$1 AND status IN ('approved','waitlisted')`,[cycleKey]);
  const beds = await pool.query(`SELECT b.id,h.id AS hostel_id FROM beds b JOIN rooms r ON r.id=b.room_id JOIN floors f ON f.id=r.floor_id JOIN hostels h ON h.id=f.hostel_id WHERE b.status='available' AND NOT EXISTS(SELECT 1 FROM allocations a WHERE a.bed_id=b.id AND a.state IN ('offered','accepted','checked_in'))`);
  res.json(previewAllocations(applications.rows,beds.rows));
}));
app.post('/api/v1/allocation-runs', requireAuth, roles('warden','admin'), asyncRoute(async (req,res) => {
  const { cycleKey } = z.object({ cycleKey:z.string().min(2) }).parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[cycleKey]);
    const applications = await client.query(`SELECT id,student_id,priority,submitted_at,preferred_hostel_id FROM applications WHERE cycle_key=$1 AND status IN ('approved','waitlisted') ORDER BY priority,submitted_at,id FOR UPDATE`,[cycleKey]);
    const beds = await client.query(`SELECT b.id,h.id AS hostel_id FROM beds b JOIN rooms r ON r.id=b.room_id JOIN floors f ON f.id=r.floor_id JOIN hostels h ON h.id=f.hostel_id WHERE b.status='available' AND NOT EXISTS(SELECT 1 FROM allocations a WHERE a.bed_id=b.id AND a.state IN ('offered','accepted','checked_in')) ORDER BY b.id FOR UPDATE OF b`);
    const decisions = previewAllocations(applications.rows,beds.rows);
    for (const decision of decisions) {
      const application = applications.rows.find(a => a.id === decision.application_id)!;
      if (decision.bed_id) {
        await client.query(`INSERT INTO allocations(application_id,student_id,bed_id,state,offer_expires_at) VALUES($1,$2,$3,'offered',now()+interval '48 hours')`,[application.id,application.student_id,decision.bed_id]);
        await client.query(`UPDATE applications SET status='offered',reason=$1 WHERE id=$2`,[decision.reason,application.id]);
      } else await client.query(`UPDATE applications SET status='waitlisted',reason=$1 WHERE id=$2`,[decision.reason,application.id]);
      await audit(client,req.identity!.id,'allocation.decision','application',application.id,decision);
    }
    await client.query('COMMIT'); res.json(decisions);
  } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.get('/api/v1/allocations/me', requireAuth, roles('student'), asyncRoute(async (req,res) => {
  const { rows } = await pool.query(`SELECT a.id,a.state,a.offer_expires_at,h.name AS hostel,f.label AS floor,r.number AS room,b.label AS bed
    FROM allocations a JOIN beds b ON b.id=a.bed_id JOIN rooms r ON r.id=b.room_id JOIN floors f ON f.id=r.floor_id JOIN hostels h ON h.id=f.hostel_id
    WHERE a.student_id=$1 ORDER BY a.offered_at DESC LIMIT 20`,[req.identity!.student_id]);
  res.json(rows);
}));
app.post('/api/v1/allocations/:id/respond', requireAuth, roles('student'), asyncRoute(async (req,res) => {
  const input = z.object({ response:z.enum(['accept','decline']) }).parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{application_id:string;state:string;offer_expires_at:Date}>(`SELECT application_id,state,offer_expires_at FROM allocations WHERE id=$1 AND student_id=$2 FOR UPDATE`,[req.params.id,req.identity!.student_id]);
    if (!rows[0]) { await client.query('ROLLBACK'); res.status(404).json({code:'NOT_FOUND',message:'Offer not found.'});return; }
    const target = input.response==='accept'?'accepted':'declined';
    if (rows[0].state===target) { await client.query('ROLLBACK');res.json({state:target});return; }
    if (rows[0].state!=='offered' || new Date(rows[0].offer_expires_at)<=new Date()) { await client.query('ROLLBACK');res.status(409).json({code:'OFFER_UNAVAILABLE',message:'This offer is no longer active.'});return; }
    await client.query('UPDATE allocations SET state=$1 WHERE id=$2',[target,req.params.id]);
    await client.query('UPDATE applications SET status=$1 WHERE id=$2',[target==='declined'?'waitlisted':target,rows[0].application_id]);
    await audit(client,req.identity!.id,`allocation.${target}`,'allocation',req.params.id);
    await client.query('COMMIT');res.json({state:target});
  } catch(error) { await client.query('ROLLBACK');throw error; } finally { client.release(); }
}));
app.post('/api/v1/allocations/:id/check-in', requireAuth, roles('warden','admin'), asyncRoute(async (req,res) => {
  const client=await pool.connect();
  try{await client.query('BEGIN');const {rows}=await client.query<{application_id:string}>(`UPDATE allocations SET state='checked_in',checked_in_at=now() WHERE id=$1 AND state='accepted' RETURNING application_id`,[req.params.id]);
    if(!rows[0]){await client.query('ROLLBACK');res.status(409).json({code:'INVALID_STATE',message:'An accepted offer is required.'});return;}
    await client.query(`UPDATE applications SET status='checked_in' WHERE id=$1`,[rows[0].application_id]);await audit(client,req.identity!.id,'allocation.checked_in','allocation',req.params.id);await client.query('COMMIT');res.json({state:'checked_in'});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));
app.post('/api/v1/allocations/:id/checkout', requireAuth, roles('warden','admin'), asyncRoute(async (req,res) => {
  const client=await pool.connect();
  try{await client.query('BEGIN');const {rows}=await client.query<{application_id:string}>(`UPDATE allocations SET state='checked_out',checked_out_at=now() WHERE id=$1 AND state='checked_in' RETURNING application_id`,[req.params.id]);
    if(!rows[0]){await client.query('ROLLBACK');res.status(409).json({code:'INVALID_STATE',message:'An occupied bed is required.'});return;}
    await client.query(`UPDATE applications SET status='checked_out' WHERE id=$1`,[rows[0].application_id]);await audit(client,req.identity!.id,'allocation.checked_out','allocation',req.params.id);await client.query('COMMIT');res.json({state:'checked_out'});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));

app.get('/api/v1/invoices', requireAuth, roles('student','finance','admin'), asyncRoute(async (req,res) => {
  const studentId = req.identity!.role==='student' ? req.identity!.student_id : z.uuid().parse(req.query.studentId);
  const {rows} = await pool.query(`SELECT i.id,i.period_key,i.description,i.due_date,i.amount_minor,COALESCE(SUM(pa.amount_minor),0)::bigint AS paid_minor
    FROM invoices i LEFT JOIN payment_allocations pa ON pa.invoice_id=i.id WHERE i.student_id=$1 GROUP BY i.id ORDER BY i.due_date DESC LIMIT 100`,[studentId]);
  res.json(rows);
}));
app.post('/api/v1/invoices', requireAuth, roles('finance','admin'), asyncRoute(async (req,res) => {
  const input = z.object({studentId:z.uuid(),periodKey:z.string().min(2),description:z.string().min(2),dueDate:z.iso.date(),amountMinor:z.number().int().positive()}).parse(req.body);
  const {rows} = await pool.query<{id:string}>(`INSERT INTO invoices(student_id,period_key,description,due_date,amount_minor,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[input.studentId,input.periodKey,input.description,input.dueDate,input.amountMinor,req.identity!.id]);
  await audit(pool,req.identity!.id,'invoice.issued','invoice',rows[0].id,{amountMinor:input.amountMinor});res.status(201).json(rows[0]);
}));
app.post('/api/v1/payments', requireAuth, roles('student'), asyncRoute(async (req,res) => {
  const input = z.object({reference:z.string().min(3).max(100),amountMinor:z.number().int().positive()}).parse(req.body);
  const {rows} = await pool.query<{id:string}>(`INSERT INTO payments(student_id,reference,amount_minor) VALUES($1,$2,$3) RETURNING id`,[req.identity!.student_id,input.reference,input.amountMinor]);
  await audit(pool,req.identity!.id,'payment.submitted','payment',rows[0].id);res.status(201).json(rows[0]);
}));
app.get('/api/v1/payments', requireAuth, roles('student','finance','admin'), asyncRoute(async (req,res) => {
  const staff=req.identity!.role!=='student';
  const {rows}=await pool.query(`SELECT p.id,p.reference,p.amount_minor,p.status,p.submitted_at,u.full_name FROM payments p JOIN students s ON s.id=p.student_id JOIN users u ON u.id=s.user_id WHERE ($1::boolean OR p.student_id=$2) ORDER BY p.submitted_at DESC LIMIT 100`,[staff,req.identity!.student_id]);res.json(rows);
}));
app.post('/api/v1/payments/:id/verify', requireAuth, roles('finance','admin'), asyncRoute(async (req,res) => {
  const input=z.object({decision:z.enum(['verified','rejected']),invoiceId:z.uuid().optional()}).parse(req.body);
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const {rows}=await client.query<{id:string;student_id:string;amount_minor:string;status:string}>(`SELECT * FROM payments WHERE id=$1 FOR UPDATE`,[req.params.id]);
    const payment=rows[0];
    if(!payment){await client.query('ROLLBACK');res.status(404).json({code:'NOT_FOUND',message:'Payment not found.'});return;}
    if(payment.status!=='pending'){await client.query('ROLLBACK');res.status(409).json({code:'ALREADY_REVIEWED',message:'Payment has already been reviewed.'});return;}
    if(input.decision==='verified'&&input.invoiceId){
      const invoice=await client.query<{id:string;amount_minor:string;paid_minor:string}>(`SELECT i.id,i.amount_minor,COALESCE((SELECT SUM(amount_minor) FROM payment_allocations WHERE invoice_id=i.id),0)::bigint AS paid_minor FROM invoices i WHERE i.id=$1 AND i.student_id=$2 FOR UPDATE`,[input.invoiceId,payment.student_id]);
      if(!invoice.rows[0]){await client.query('ROLLBACK');res.status(409).json({code:'ALLOCATION_CONFLICT',message:'Invoice does not belong to this resident.'});return;}
      const remaining=BigInt(invoice.rows[0].amount_minor)-BigInt(invoice.rows[0].paid_minor);
      if(remaining<=0n){await client.query('ROLLBACK');res.status(409).json({code:'INVOICE_PAID',message:'Invoice is already paid.'});return;}
      const applied=remaining<BigInt(payment.amount_minor)?remaining:BigInt(payment.amount_minor);
      await client.query(`INSERT INTO payment_allocations(payment_id,invoice_id,amount_minor) VALUES($1,$2,$3)`,[payment.id,input.invoiceId,applied.toString()]);
    }
    await client.query(`UPDATE payments SET status=$1,verified_by=$2,verified_at=now() WHERE id=$3`,[input.decision,req.identity!.id,payment.id]);
    if(input.decision==='verified') await client.query(`INSERT INTO receipts(payment_id) VALUES($1)`,[payment.id]);
    await audit(client,req.identity!.id,'payment.reviewed','payment',payment.id,{decision:input.decision,invoiceId:input.invoiceId});
    await client.query('COMMIT');res.json({status:input.decision});
  } catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));

app.post('/api/v1/complaints', requireAuth, roles('student'), asyncRoute(async (req,res) => {
  const input=z.object({category:z.string().min(2).max(60),urgency:z.enum(['critical','high','normal','low']),location:z.string().min(2).max(120),description:z.string().min(10).max(3000)}).parse(req.body);
  const client=await pool.connect();
  try{await client.query('BEGIN');const {rows}=await client.query<{id:string;ticket_number:string}>(`INSERT INTO complaints(student_id,category,urgency,location,description) VALUES($1,$2,$3,$4,$5) RETURNING id,ticket_number`,[req.identity!.student_id,input.category,input.urgency,input.location,input.description]);await client.query(`INSERT INTO complaint_events(complaint_id,actor_id,from_status,to_status,note) VALUES($1,$2,NULL,'submitted','Resident submitted complaint')`,[rows[0].id,req.identity!.id]);await audit(client,req.identity!.id,'complaint.submitted','complaint',rows[0].id);await client.query('COMMIT');res.status(201).json(rows[0]);}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));
app.get('/api/v1/complaints', requireAuth, roles('student','warden','maintenance','admin'), asyncRoute(async (req,res) => {
  const role=req.identity!.role;
  const {rows}=await pool.query(`SELECT c.id,c.ticket_number,c.category,c.urgency,c.location,c.description,c.status,c.created_at,c.assignee_id,u.full_name AS resident FROM complaints c JOIN students s ON s.id=c.student_id JOIN users u ON u.id=s.user_id WHERE ($1::boolean OR ($2='student' AND c.student_id=$3) OR ($2='maintenance' AND c.assignee_id=$4)) ORDER BY c.created_at DESC LIMIT 100`,[role==='warden'||role==='admin',role,req.identity!.student_id,req.identity!.id]);res.json(rows);
}));
app.post('/api/v1/complaints/:id/transitions', requireAuth, roles('student','warden','maintenance','admin'), asyncRoute(async (req,res) => {
  const input=z.object({status:z.enum(['triaged','assigned','in_progress','resolved','closed','rejected']),note:z.string().min(3),assigneeId:z.uuid().optional()}).parse(req.body);
  const client=await pool.connect();
  try{await client.query('BEGIN');const {rows}=await client.query<{id:string;student_id:string;assignee_id:string|null;status:string}>(`SELECT * FROM complaints WHERE id=$1 FOR UPDATE`,[req.params.id]);const complaint=rows[0];if(!complaint){await client.query('ROLLBACK');res.status(404).json({code:'NOT_FOUND',message:'Ticket not found.'});return;}
    const role=req.identity!.role;const allowed=(role==='student'&&complaint.student_id===req.identity!.student_id&&complaint.status==='resolved'&&input.status==='closed')||((role==='warden'||role==='admin')&&({submitted:['triaged','rejected'],triaged:['assigned','rejected'],assigned:['in_progress'],in_progress:['resolved'],resolved:['closed']} as Record<string,string[]>)[complaint.status]?.includes(input.status))||(role==='maintenance'&&complaint.assignee_id===req.identity!.id&&({assigned:['in_progress'],in_progress:['resolved']} as Record<string,string[]>)[complaint.status]?.includes(input.status));
    if(!allowed){await client.query('ROLLBACK');res.status(403).json({code:'INVALID_TRANSITION',message:'This transition is not allowed.'});return;}
    if(input.status==='assigned'&&!input.assigneeId){await client.query('ROLLBACK');res.status(400).json({code:'ASSIGNEE_REQUIRED',message:'Choose maintenance staff.'});return;}
    if(input.assigneeId){const assignee=await client.query(`SELECT id FROM users WHERE id=$1 AND role='maintenance' AND active=true`,[input.assigneeId]);if(!assignee.rowCount){await client.query('ROLLBACK');res.status(400).json({code:'INVALID_ASSIGNEE',message:'Choose active maintenance staff.'});return;}}
    await client.query(`UPDATE complaints SET status=$1,assignee_id=COALESCE($2,assignee_id),updated_at=now() WHERE id=$3`,[input.status,input.assigneeId||null,complaint.id]);await client.query(`INSERT INTO complaint_events(complaint_id,actor_id,from_status,to_status,note) VALUES($1,$2,$3,$4,$5)`,[complaint.id,req.identity!.id,complaint.status,input.status,input.note]);await audit(client,req.identity!.id,'complaint.transition','complaint',complaint.id,{from:complaint.status,to:input.status});await client.query('COMMIT');res.json({status:input.status});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));

app.use((error:unknown, req:Request, res:Response, _next:NextFunction) => {
  const requestId = randomUUID();
  if (error instanceof ZodError) { res.status(400).json({ code:'VALIDATION_ERROR',message:'Check the submitted fields.',requestId,fields:error.flatten().fieldErrors }); return; }
  if (typeof error === 'object' && error && 'code' in error && error.code === '23505') { res.status(409).json({ code:'CONFLICT',message:'This record already exists or is no longer available.',requestId }); return; }
  console.error(requestId,error,req.path); res.status(500).json({ code:'INTERNAL_ERROR',message:'Something went wrong.',requestId });
});
app.listen(Number(process.env.PORT || 4000), () => console.log('Habitat API listening'));
