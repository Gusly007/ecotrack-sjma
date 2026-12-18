import { randomUUID } from 'node:crypto';
import request from 'supertest';
import app from '../../src/index.js';
import { createTestUser } from './userFixture.js';

describe('Profil et permissions', () => {
  let user;
  beforeAll(async () => { user = await createTestUser('GESTIONNAIRE'); });
  afterAll(async () => { if (user) await user.remove(); });

  it('lit le profil personnel', async () => {
    const res = await request(app).get('/users/profile').set('Authorization', user.authorization).expect(200);
    expect(res.body.data.email).toBe(user.email);
  });

  it('retrouve la modification du profil à la lecture suivante', async () => {
    await request(app).put('/users/profile').set('Authorization', user.authorization)
      .send({ prenom: 'Camille' }).expect(200);
    const res = await request(app).get('/users/profile').set('Authorization', user.authorization).expect(200);
    expect(res.body.data.prenom).toBe('Camille');
  });

  it('change le mot de passe du compte de test', async () => {
    const newPassword = randomUUID();
    await request(app).post('/users/change-password').set('Authorization', user.authorization)
      .send({ oldPassword: user.password, newPassword }).expect(200);
    await request(app).post('/auth/login').send({ email: user.email, password: newPassword }).expect(200);
  });

  it('réserve la gestion des rôles aux administrateurs', async () => {
    await request(app).get(`/admin/roles/users/${user.id}`).set('Authorization', user.authorization).expect(403);
  });
});
