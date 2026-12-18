import { randomBytes, randomUUID } from 'node:crypto';
import pool from '../../src/config/database.js';
import { AuthRepository } from '../../src/repositories/auth.repository.js';
import { hashPassword } from '../../src/utils/crypto.js';
import { generateToken } from '../../src/utils/jwt.js';

export async function createTestUser(role) {
  process.env.JWT_SECRET ||= randomBytes(32).toString('hex');
  process.env.JWT_REFRESH_SECRET ||= randomBytes(32).toString('hex');
  const email = `ci-${randomUUID()}@example.test`;
  const password = randomBytes(20).toString('hex');
  const user = await AuthRepository.insertUser(email, 'Test', 'Compte', await hashPassword(password), role);
  return {
    id: user.id_utilisateur,
    email,
    password,
    authorization: `Bearer ${generateToken(user.id_utilisateur, role)}`,
    remove: () => pool.query('DELETE FROM utilisateur WHERE id_utilisateur = $1', [user.id_utilisateur]),
  };
}
