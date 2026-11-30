import { AuthRepository } from '../../src/repositories/auth.repository.js';

jest.mock('../../src/config/database.js', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

import pool from '../../src/config/database.js';

describe('AuthRepository', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('findUserByEmailOrPrenom returns rows', async () => {
    pool.query.mockResolvedValue({ rows: [{ id_utilisateur: 1 }] });

    const rows = await AuthRepository.findUserByEmailOrPrenom('a@b.com', 'Alex');

    expect(rows).toEqual([{ id_utilisateur: 1 }]);
  });

  it('insertUser returns inserted row', async () => {
    pool.query.mockResolvedValue({ rows: [{ id_utilisateur: 1, email: 'a@b.com' }] });

    const row = await AuthRepository.insertUser('a@b.com', 'Nom', 'Prenom', 'hash', 'CITOYEN');

    expect(row).toEqual({ id_utilisateur: 1, email: 'a@b.com' });
  });

  it('findUserByEmail returns first row', async () => {
    pool.query.mockResolvedValue({ rows: [{ id_utilisateur: 1 }] });

    await expect(AuthRepository.findUserByEmail('a@b.com')).resolves.toEqual({ id_utilisateur: 1 });
  });

  it('findUserByEmail rethrows db error', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    pool.query.mockRejectedValue(new Error('db error'));

    await expect(AuthRepository.findUserByEmail('a@b.com')).rejects.toThrow('db error');

    spy.mockRestore();
  });

  it('findUserByEmail conserve la correspondance exacte pour la connexion', async () => {
    pool.query.mockResolvedValue({ rows: [{ id_utilisateur: 42, email: 'Camille.Dupont@example.org' }] });

    const row = await AuthRepository.findUserByEmail('Camille.Dupont@example.org');

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('WHERE email = $1 AND deleted_at IS NULL');
    expect(sql).not.toContain('LOWER');
    expect(params).toEqual(['Camille.Dupont@example.org']);
    expect(row).toEqual({ id_utilisateur: 42, email: 'Camille.Dupont@example.org' });
  });

  it('retrouve une unique adresse sans distinction de casse pour le reset', async () => {
    const account = { id_utilisateur: 42, email: 'Camille.Dupont@example.org' };
    pool.query.mockResolvedValue({ rows: [account] });

    await expect(AuthRepository.findUniqueUserByEmailIgnoreCase('camille.dupont@example.org'))
      .resolves.toEqual(account);

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('LOWER(email) = LOWER($1) AND deleted_at IS NULL');
    expect(sql).toContain('LIMIT 2');
    expect(params).toEqual(['camille.dupont@example.org']);
  });

  it.each([
    { rows: [] },
    { rows: [
      { id_utilisateur: 1, email: 'Camille.Dupont@example.org' },
      { id_utilisateur: 2, email: 'camille.dupont@example.org' },
    ] },
  ])('ne sélectionne aucun compte si la recherche est vide ou ambiguë (%j)', async ({ rows }) => {
    pool.query.mockResolvedValue({ rows });

    await expect(AuthRepository.findUniqueUserByEmailIgnoreCase('CAMILLE.DUPONT@EXAMPLE.ORG'))
      .resolves.toBeUndefined();
  });

  it('findUserById returns first row', async () => {
    pool.query.mockResolvedValue({ rows: [{ id_utilisateur: 9 }] });

    await expect(AuthRepository.findUserById(9)).resolves.toEqual({ id_utilisateur: 9 });
  });

  it('creates and finds password reset tokens', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ email: 'u@test.com' }] })
      .mockResolvedValueOnce({ rows: [{ email: 'u@test.com', expires_at: 'x' }] });

    await expect(AuthRepository.createPasswordResetToken('u@test.com', 'tok', 'date')).resolves.toEqual({ email: 'u@test.com' });
    await expect(AuthRepository.findPasswordResetToken('tok')).resolves.toEqual({ email: 'u@test.com', expires_at: 'x' });
  });

  it('updates password and deletes reset token', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id_utilisateur: 3 }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(AuthRepository.updatePassword('u@test.com', 'hash')).resolves.toEqual({ id_utilisateur: 3 });
    await expect(AuthRepository.deletePasswordResetToken('tok')).resolves.toBeUndefined();
  });

  it('updateMfaSettings n\'écrit que les colonnes fournies (backup_codes seul)', async () => {
    pool.query.mockResolvedValue({ rows: [{ id_utilisateur: 5 }] });

    await AuthRepository.updateMfaSettings(5, { backup_codes: '["AAAA1111"]' });

    const [sql, params] = pool.query.mock.calls[0];
    // Ne doit pas écraser mfa_enabled/totp_secret à NULL.
    expect(sql).toContain('backup_codes = $1');
    expect(sql).not.toContain('mfa_enabled');
    expect(sql).not.toContain('totp_secret');
    expect(params).toEqual(['["AAAA1111"]', 5]);
  });

  it('updateMfaSettings écrit les trois colonnes quand elles sont toutes fournies', async () => {
    pool.query.mockResolvedValue({ rows: [{ id_utilisateur: 5 }] });

    await AuthRepository.updateMfaSettings(5, { mfa_enabled: true, totp_secret: 'S', backup_codes: '[]' });

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('mfa_enabled = $1');
    expect(sql).toContain('totp_secret = $2');
    expect(sql).toContain('backup_codes = $3');
    expect(params).toEqual([true, 'S', '[]', 5]);
  });

  it('scinde les codes par usage pour permettre activation et récupération MFA simultanément', async () => {
    pool.query.mockResolvedValue({ rows: [{ email: 'u@test.com' }] });

    await AuthRepository.createActivationCode('u@test.com', '123456', new Date(), 'mfa_recovery');

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('(email, code, expires_at, purpose)');
    expect(sql).toContain('ON CONFLICT (email, purpose)');
    expect(params).toEqual(['u@test.com', '123456', expect.any(Date), 'mfa_recovery']);
  });

  it('consomme le code et réinitialise le MFA dans la même transaction', async () => {
    const client = { query: jest.fn(), release: jest.fn() };
    pool.connect.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ email: 'u@test.com' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id_utilisateur: 7 }] })
      .mockResolvedValueOnce({});

    await expect(AuthRepository.consumeMfaRecoveryCode(7, 'u@test.com', '123456'))
      .resolves.toBe(true);

    const [deleteSql, deleteParams] = client.query.mock.calls[1];
    expect(deleteSql).toContain("activation.purpose = 'mfa_recovery'");
    expect(deleteSql).toContain('activation.expires_at > NOW()');
    expect(deleteSql).toContain('user_account.id_utilisateur = $1');
    expect(deleteParams).toEqual([7, 'u@test.com', '123456']);
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      deleteSql,
      expect.stringContaining('SET mfa_enabled = FALSE'),
      'COMMIT',
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('ne réinitialise pas le MFA quand le DELETE atomique ne consomme aucun code', async () => {
    const client = { query: jest.fn(), release: jest.fn() };
    pool.connect.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({});

    await expect(AuthRepository.consumeMfaRecoveryCode(7, 'u@test.com', '123456'))
      .resolves.toBe(false);

    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', expect.any(String), 'ROLLBACK']);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('annule la consommation si la réinitialisation MFA échoue', async () => {
    const client = { query: jest.fn(), release: jest.fn() };
    pool.connect.mockResolvedValue(client);
    client.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ email: 'u@test.com' }] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({});

    await expect(AuthRepository.consumeMfaRecoveryCode(7, 'u@test.com', '123456'))
      .rejects.toThrow('Impossible de réinitialiser le MFA');

    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      expect.any(String),
      expect.stringContaining('SET mfa_enabled = FALSE'),
      'ROLLBACK',
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
