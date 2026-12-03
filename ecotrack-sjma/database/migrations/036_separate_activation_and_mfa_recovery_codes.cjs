exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE IF NOT EXISTS account_activation_codes (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      code VARCHAR(8) NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);

  pgm.sql(`
    ALTER TABLE account_activation_codes
    ADD COLUMN IF NOT EXISTS purpose VARCHAR(32) NOT NULL DEFAULT 'activation'
  `);

  pgm.sql(`
    ALTER TABLE account_activation_codes
    DROP CONSTRAINT IF EXISTS account_activation_codes_email_key
  `);
  pgm.sql(`
    ALTER TABLE account_activation_codes
    ADD CONSTRAINT account_activation_codes_email_purpose_key UNIQUE (email, purpose)
  `);
  pgm.sql(`
    ALTER TABLE account_activation_codes
    ADD CONSTRAINT account_activation_codes_purpose_check
    CHECK (purpose IN ('activation', 'mfa_recovery'))
  `);
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_account_activation_code
    ON account_activation_codes(code)
  `);
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_account_activation_email
    ON account_activation_codes(email)
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DELETE FROM account_activation_codes WHERE purpose = 'mfa_recovery'`);
  pgm.sql(`
    ALTER TABLE account_activation_codes
    DROP CONSTRAINT IF EXISTS account_activation_codes_purpose_check
  `);
  pgm.sql(`
    ALTER TABLE account_activation_codes
    DROP CONSTRAINT IF EXISTS account_activation_codes_email_purpose_key
  `);
  pgm.sql(`ALTER TABLE account_activation_codes DROP COLUMN IF EXISTS purpose`);
  pgm.sql(`
    ALTER TABLE account_activation_codes
    ADD CONSTRAINT account_activation_codes_email_key UNIQUE (email)
  `);
};
