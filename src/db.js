const { Pool } = require('pg');
const config = require('./config');

if (!config.databaseUrl) {
  console.error('FATAL: не задан DATABASE_URL');
  process.exit(1);
}

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  max: config.databasePoolMax,
  idleTimeoutMillis: 5000,
  connectionTimeoutMillis: 10000,
});

// Release idle connections before a Fluid Compute instance is suspended.
if (process.env.VERCEL === '1') {
  require('@vercel/functions').attachDatabasePool(pool);
}

pool.on('error', (err) => console.error('[pg] неожиданная ошибка пула:', err.message));

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  transaction,
  query: (text, params) => pool.query(text, params),
};
