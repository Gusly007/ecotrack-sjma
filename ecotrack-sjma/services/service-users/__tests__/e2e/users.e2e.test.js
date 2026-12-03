import request from 'supertest';
import app from '../../src/index.js';
import { createTestUser } from './userFixture.js';

describe('Parcours du compte administrateur', () => {
  let admin;
  beforeAll(async () => { admin = await createTestUser('ADMIN'); });
  afterAll(async () => { if (admin) await admin.remove(); });

  it('demande le second facteur après un mot de passe valide', async () => {
    const response = await request(app).post('/auth/login')
      .send({ email: admin.email, password: admin.password }).expect(200);
    expect(response.body.requiresMFA).toBe(true);
    expect(response.body.mfaToken).toEqual(expect.any(String));
  });

  it('refuse un mot de passe incorrect', async () => {
    await request(app).post('/auth/login').send({ email: admin.email, password: 'incorrect' }).expect(401);
  });

  it('retrouve le profil du compte connecté', async () => {
    const response = await request(app).get('/users/profile').set('Authorization', admin.authorization).expect(200);
    expect(response.body.data.email).toBe(admin.email);
  });

  it.each([
    ['pagination', { limit: 10 }], ['rôle', { role: 'ADMIN' }],
    ['statut', { est_active: true }], ['recherche', { search: 'ci-' }],
  ])('accepte le filtre de liste %s', async (_label, query) => {
    await request(app).get('/users').set('Authorization', admin.authorization).query(query).expect(200);
  });

  it('retourne les statistiques du compte', async () => {
    await request(app).get(`/users/${admin.id}/stats`).set('Authorization', admin.authorization).expect(200);
  });

  it('retourne les rôles du compte à un administrateur', async () => {
    await request(app).get(`/admin/roles/users/${admin.id}`).set('Authorization', admin.authorization).expect(200);
  });

  it('exige une session pour accéder à la liste', async () => {
    await request(app).get('/users').expect(401);
  });
});
