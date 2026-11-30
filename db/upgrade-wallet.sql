ALTER TABLE bookings ADD COLUMN IF NOT EXISTS commission_minor INTEGER NOT NULL DEFAULT 0
  CHECK (commission_minor >= 0);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS commission_is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS cleaner_wallets (
  master_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (balance_minor >= 0),
  PRIMARY KEY (master_id, is_demo)
);

CREATE TABLE IF NOT EXISTS wallet_topups (
  id UUID PRIMARY KEY,
  master_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 100 AND 100000000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  provider_payment_id TEXT UNIQUE,
  checkout_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, master_id, is_demo),
  CHECK (NOT is_demo OR (provider_payment_id IS NULL AND checkout_url IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_wallet_topups_master ON wallet_topups(master_id, is_demo, created_at DESC);

CREATE TABLE IF NOT EXISTS wallet_entries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  master_id INTEGER NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE RESTRICT,
  topup_id UUID UNIQUE,
  kind TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (master_id, is_demo) REFERENCES cleaner_wallets(master_id, is_demo),
  FOREIGN KEY (topup_id, master_id, is_demo) REFERENCES wallet_topups(id, master_id, is_demo) ON DELETE RESTRICT,
  UNIQUE (booking_id, kind),
  CHECK (
    (kind = 'topup' AND amount_minor > 0 AND topup_id IS NOT NULL AND booking_id IS NULL) OR
    (kind = 'commission' AND amount_minor < 0 AND booking_id IS NOT NULL AND topup_id IS NULL) OR
    (kind = 'commission_refund' AND amount_minor > 0 AND booking_id IS NOT NULL AND topup_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_wallet_entries_master ON wallet_entries(master_id, is_demo, id DESC);
