-- Create users table
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  lastSeen TEXT NOT NULL
);

-- Insert dummy users
INSERT INTO users (name, email, status, lastSeen) VALUES
  ('Alice Johnson', 'alice@company.com', 'active', '2025-10-12T10:30:00Z'),
  ('Bob Smith', 'bob@company.com', 'active', '2025-10-12T10:25:00Z'),
  ('Carol Williams', 'carol@company.com', 'active', '2025-10-12T10:20:00Z'),
  ('David Brown', 'david@company.com', 'active', '2025-10-12T10:15:00Z'),
  ('Eve Davis', 'eve@company.com', 'active', '2025-10-12T10:10:00Z'),
  ('Frank Miller', 'frank@company.com', 'active', '2025-10-12T10:05:00Z'),
  ('Grace Wilson', 'grace@company.com', 'active', '2025-10-12T10:00:00Z'),
  ('Henry Moore', 'henry@company.com', 'active', '2025-10-12T09:55:00Z'),
  ('Ivy Taylor', 'ivy@company.com', 'active', '2025-10-12T09:50:00Z'),
  ('Jack Anderson', 'jack@company.com', 'active', '2025-10-12T09:45:00Z'),
  ('Karen Thomas', 'karen@company.com', 'active', '2025-10-12T09:40:00Z'),
  ('Leo Martinez', 'leo@company.com', 'active', '2025-10-12T09:35:00Z');