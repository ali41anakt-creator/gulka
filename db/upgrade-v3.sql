-- Short-lived registration records. They are deleted after verification.
CREATE TABLE IF NOT EXISTS email_verifications (
  email VARCHAR(160) PRIMARY KEY,
  code_hash TEXT NOT NULL,
  name VARCHAR(80) NOT NULL,
  password_hash TEXT NOT NULL,
  phone VARCHAR(30),
  city VARCHAR(60) NOT NULL DEFAULT 'Алматы',
  role VARCHAR(10) NOT NULL CHECK (role IN ('user','master')),
  expires_at TIMESTAMPTZ NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5)
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_expiry ON email_verifications(expires_at);
