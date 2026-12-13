CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('student','warden','finance','maintenance','admin')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  student_number text NOT NULL UNIQUE,
  phone text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hostels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  address text NOT NULL DEFAULT ''
);
CREATE TABLE floors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hostel_id uuid NOT NULL REFERENCES hostels(id),
  label text NOT NULL,
  UNIQUE(hostel_id,label)
);
CREATE TABLE rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  floor_id uuid NOT NULL REFERENCES floors(id),
  number text NOT NULL,
  category text NOT NULL DEFAULT 'standard',
  UNIQUE(floor_id,number)
);
CREATE TABLE beds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms(id),
  label text NOT NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','blocked')),
  UNIQUE(room_id,label)
);
CREATE TABLE applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id),
  cycle_key text NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','rejected','waitlisted','offered','accepted','checked_in','checked_out')),
  preferred_hostel_id uuid REFERENCES hostels(id),
  priority integer NOT NULL DEFAULT 100 CHECK (priority > 0),
  reason text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  UNIQUE(student_id,cycle_key)
);
CREATE TABLE allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications(id),
  student_id uuid NOT NULL REFERENCES students(id),
  bed_id uuid NOT NULL REFERENCES beds(id),
  state text NOT NULL CHECK (state IN ('offered','accepted','checked_in','declined','expired','checked_out')),
  offered_at timestamptz NOT NULL DEFAULT now(),
  offer_expires_at timestamptz NOT NULL,
  checked_in_at timestamptz,
  checked_out_at timestamptz
);
CREATE UNIQUE INDEX one_active_allocation_per_bed ON allocations(bed_id) WHERE state IN ('offered','accepted','checked_in');
CREATE UNIQUE INDEX one_active_allocation_per_student ON allocations(student_id) WHERE state IN ('offered','accepted','checked_in');
CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES users(id),
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX applications_queue_idx ON applications(status,priority,submitted_at,id);
CREATE INDEX allocations_student_idx ON allocations(student_id,state);
CREATE INDEX beds_room_idx ON beds(room_id);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id),
  period_key text NOT NULL,
  due_date date NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  description text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(student_id,period_key)
);
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id),
  reference text NOT NULL UNIQUE,
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','verified','rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  verified_by uuid REFERENCES users(id),
  verified_at timestamptz
);
CREATE TABLE payment_allocations (
  payment_id uuid NOT NULL REFERENCES payments(id),
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  amount_minor bigint NOT NULL CHECK(amount_minor > 0),
  PRIMARY KEY(payment_id,invoice_id)
);
CREATE TABLE receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  payment_id uuid NOT NULL UNIQUE REFERENCES payments(id),
  issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_student_idx ON invoices(student_id,due_date);
CREATE INDEX payments_student_idx ON payments(student_id,status);

CREATE TABLE complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  student_id uuid NOT NULL REFERENCES students(id),
  category text NOT NULL,
  urgency text NOT NULL CHECK(urgency IN ('critical','high','normal','low')),
  location text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','triaged','assigned','in_progress','resolved','closed','rejected')),
  assignee_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE complaint_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES complaints(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  from_status text,
  to_status text NOT NULL,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX complaints_status_idx ON complaints(status,urgency,created_at);
CREATE INDEX complaints_assignee_idx ON complaints(assignee_id,status);

CREATE TABLE session (
  sid varchar NOT NULL PRIMARY KEY,
  sess json NOT NULL,
  expire timestamptz NOT NULL
);
CREATE INDEX session_expire_idx ON session(expire);
