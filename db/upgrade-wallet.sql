ALTER TABLE bookings ADD COLUMN IF NOT EXISTS commission_minor INTEGER NOT NULL DEFAULT 0
  CHECK (commission_minor >= 0);

CREATE TABLE IF NOT EXISTS cleaner_wallets (
  master_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (balance_minor >= 0)
);

CREATE TABLE IF NOT EXISTS wallet_topups (
  id UUID PRIMARY KEY,
  master_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor BETWEEN 100 AND 100000000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  provider_payment_id TEXT UNIQUE,
  checkout_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wallet_topups_master ON wallet_topups(master_id, created_at DESC);

CREATE TABLE IF NOT EXISTS wallet_entries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  master_id INTEGER NOT NULL REFERENCES cleaner_wallets(master_id),
  booking_id INTEGER REFERENCES bookings(id) ON DELETE RESTRICT,
  topup_id UUID UNIQUE REFERENCES wallet_topups(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (booking_id, kind),
  CHECK (
    (kind = 'topup' AND amount_minor > 0 AND topup_id IS NOT NULL AND booking_id IS NULL) OR
    (kind = 'commission' AND amount_minor < 0 AND booking_id IS NOT NULL AND topup_id IS NULL) OR
    (kind = 'commission_refund' AND amount_minor > 0 AND booking_id IS NOT NULL AND topup_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_wallet_entries_master ON wallet_entries(master_id, id DESC);
