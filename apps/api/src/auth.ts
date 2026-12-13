import type { Request, Response, NextFunction } from 'express';
import type {} from 'express-session';
import { pool } from './db.ts';

declare module 'express-session' {
  interface SessionData { userId?: string }
}
export type Identity = { id: string; email: string; full_name: string; role: 'student'|'warden'|'finance'|'maintenance'|'admin'; student_id: string|null };
declare global { namespace Express { interface Request { identity?: Identity } } }

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) { res.status(401).json({ code: 'UNAUTHENTICATED', message: 'Please sign in.' }); return; }
  try {
    const { rows } = await pool.query<Identity>(`SELECT u.id,u.email,u.full_name,u.role,s.id AS student_id FROM users u LEFT JOIN students s ON s.user_id=u.id WHERE u.id=$1 AND u.active=true`, [req.session.userId]);
    if (!rows[0]) { res.status(401).json({ code: 'UNAUTHENTICATED', message: 'Please sign in.' }); return; }
    req.identity = rows[0]; next();
  } catch (error) { next(error); }
}
export function roles(...allowed: Identity['role'][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.identity || !allowed.includes(req.identity.role)) { res.status(403).json({ code: 'FORBIDDEN', message: 'You cannot perform this action.' }); return; }
    next();
  };
}
