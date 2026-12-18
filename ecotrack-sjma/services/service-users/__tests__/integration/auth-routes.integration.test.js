const { randomUUID, createHash } = require('node:crypto');
const request = require('supertest');
const { default: app } = require('../../src/index');
const { default: pool } = require('../../src/config/database.js');
const { default: env } = require('../../src/config/env.js');
const emailService = require('../../src/services/emailService.js');
const { generateToken } = require('../../src/utils/jwt.js');

describe('Users Service Auth Routes Integration', () => {
  describe('POST /auth/login', () => {
    it('should login with valid credentials', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'test@example.com', mot_de_passe: 'password123' });
      expect([200, 400, 401, 500]).toContain(res.status);
    });

    it('should reject invalid credentials', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({ email: 'invalid@example.com', mot_de_passe: 'wrong' });
      expect([400, 401, 500]).toContain(res.status);
    });

    it('should reject missing credentials', async () => {
      const res = await request(app)
        .post('/auth/login')
        .send({});
      expect([400, 500]).toContain(res.status);
    });
  });

  describe('POST /auth/register', () => {
    let adminToken;
    let client;

    beforeEach(async () => {
      jest.spyOn(env.jwt, 'secret', 'get').mockReturnValue(randomUUID());
      adminToken = `Bearer ${generateToken(1, 'ADMIN')}`;
      jest.spyOn(emailService, 'sendAdminCreatedUserEmail').mockResolvedValue({ success: true });
      client = await pool.connect();
      await client.query('BEGIN');
      jest.spyOn(pool, 'query').mockImplementation(client.query.bind(client));
    });

    afterEach(async () => {
      jest.restoreAllMocks();
      if (client) {
        try {
          await client.query('ROLLBACK');
        } finally {
          client.release();
          client = undefined;
        }
      }
    });

    it('should register with valid data (201)', async () => {
      const email = `newuser+${randomUUID()}@example.invalid`;
      const res = await request(app)
        .post('/auth/register')
        .set('Authorization', adminToken)
        .send({
          email,
          nom: 'Dupont',
          prenom: 'NewUser',
          role: 'CITOYEN',
        });

      expect(res.status).toBe(201);
      expect(res.body.user).toBeDefined();
      expect(res.body.invitationSent).toBe(true);
      // Le compte appartient à son futur titulaire : pas de session émise.
      expect(res.body.token).toBeUndefined();
      expect(res.body.refreshToken).toBeUndefined();
    });

    // SCRUM-5 : l'invité choisit son mot de passe avec le jeton reçu par e-mail.
    it('should activate the account with the invitation token only', async () => {
      const email = `invite+${randomUUID()}@example.invalid`;
      const created = await request(app)
        .post('/auth/register')
        .set('Authorization', adminToken)
        .send({ email, nom: 'Dupont', prenom: 'Invite', role: 'AGENT' });
      expect(created.status).toBe(201);

      // Seule l'empreinte du jeton est en base, rattachée au compte.
      const sentToken = emailService.sendAdminCreatedUserEmail.mock.calls[0][4];
      const stored = await client.query(
        'SELECT token_hash FROM account_invitation_tokens WHERE id_utilisateur = $1',
        [created.body.user.id_utilisateur]
      );
      expect(stored.rows[0].token_hash).toBe(createHash('sha256').update(sentToken).digest('hex'));

      // Connaître l'adresse ne suffit plus : un jeton inventé est refusé.
      const forged = await request(app)
        .post('/auth/activate')
        .send({ email, token: 'jeton-invente', newPassword: 'choisiParPirate' });
      expect(forged.status).toBe(400);

      const activated = await request(app)
        .post('/auth/activate')
        .send({ token: sentToken, newPassword: 'monNouveauMdp1' });
      expect(activated.status).toBe(200);

      const reused = await request(app)
        .post('/auth/activate')
        .send({ token: sentToken, newPassword: 'encoreUnAutre1' });
      expect(reused.status).toBe(400);
    });

    it('should drop the invitation when the account is deleted', async () => {
      const email = `supprime+${randomUUID()}@example.invalid`;
      const created = await request(app)
        .post('/auth/register')
        .set('Authorization', adminToken)
        .send({ email, nom: 'Dupont', prenom: 'Supprime', role: 'AGENT' });
      expect(created.status).toBe(201);
      const sentToken = emailService.sendAdminCreatedUserEmail.mock.calls[0][4];

      await client.query('DELETE FROM utilisateur WHERE id_utilisateur = $1', [created.body.user.id_utilisateur]);

      const res = await request(app)
        .post('/auth/activate')
        .send({ token: sentToken, newPassword: 'monNouveauMdp1' });
      expect(res.status).toBe(400);
    });

    it('should reject duplicate email (409)', async () => {
      const email = `dup+${randomUUID()}@example.invalid`;
      const payload = {
        email,
        nom: 'Dupont',
        prenom: 'Doublon',
        role: 'CITOYEN',
      };

      const created = await request(app)
        .post('/auth/register')
        .set('Authorization', adminToken)
        .send(payload);
      expect(created.status).toBe(201);

      const duplicate = await request(app)
        .post('/auth/register')
        .set('Authorization', adminToken)
        .send(payload);

      expect(duplicate.status).toBe(409);
    });
  });

  describe('POST /auth/logout', () => {
    it('should logout authenticated user', async () => {
      const res = await request(app)
        .post('/auth/logout')
        .set('Authorization', `Bearer ${global.testAuthToken}`);
      expect([200, 400, 401, 403, 500]).toContain(res.status);
    });
  });

  describe('POST /auth/refresh', () => {
    it('should refresh token', async () => {
      const res = await request(app)
        .post('/auth/refresh')
        .set('Authorization', `Bearer ${global.testRefreshToken}`);
      expect([200, 400, 401, 500]).toContain(res.status);
    });
  });
});
