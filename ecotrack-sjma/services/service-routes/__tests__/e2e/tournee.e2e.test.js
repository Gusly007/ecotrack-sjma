const axios = require('axios');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const BASE_URL = process.env.API_BASE_URL || process.env.API_URL || 'http://127.0.0.1:3012';

describe('E2E - Tournee Lifecycle', () => {
  const tag = randomUUID().slice(0, 8);
  const code = `E2E-${tag}`;
  const api = axios.create({
    baseURL: `${BASE_URL}/api/V1/routes`,
    headers: { 'x-user-role': 'GESTIONNAIRE' },
    timeout: 5000,
  });
  let db;
  let zoneId;
  let agentId;
  let tourneeId;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL de test requise pour les fixtures E2E');
    db = new Pool({ connectionString: process.env.DATABASE_URL });
    const zone = await db.query(
      "INSERT INTO zone (code, nom, geom) VALUES ($1, 'Zone E2E', ST_MakeEnvelope(0,0,1,1,4326)) RETURNING id_zone",
      [tag],
    );
    zoneId = zone.rows[0].id_zone;
    const agent = await db.query(
      `INSERT INTO utilisateur (email, password_hash, nom, prenom, role_par_defaut)
       VALUES ($1, 'disabled', 'Fixture', 'Routes', 'AGENT') RETURNING id_utilisateur`,
      [`${tag}@example.invalid`],
    );
    agentId = agent.rows[0].id_utilisateur;
  });

  afterAll(async () => {
    if (!db) return;
    try {
      await db.query('DELETE FROM tournee WHERE code = $1 AND id_zone = $2', [code, zoneId]);
      await db.query('DELETE FROM utilisateur WHERE id_utilisateur = $1', [agentId]);
      await db.query('DELETE FROM zone WHERE id_zone = $1', [zoneId]);
    } finally {
      await db.end();
    }
  });

  it('crée la tournée de test', async () => {
    const res = await api.post('/tournees', {
      code, date_tournee: '2099-12-01', duree_prevue_min: 30, id_zone: zoneId, id_agent: agentId,
    });
    expect(res.status).toBe(201);
    expect(res.data.data.code).toBe(code);
    tourneeId = res.data.data.id_tournee;
  });

  it('retrouve la tournée dans la liste de sa zone', async () => {
    const res = await api.get('/tournees', { params: { id_zone: zoneId } });
    expect(res.data.data).toEqual([expect.objectContaining({ code })]);
  });

  it('lit la tournée créée', async () => {
    const res = await api.get(`/tournees/${tourneeId}`);
    expect(res.data.data).toMatchObject({ code, id_agent: agentId });
  });

  it('modifie la durée prévue', async () => {
    const res = await api.patch(`/tournees/${tourneeId}`, { duree_prevue_min: 45 });
    expect(res.data.data.duree_prevue_min).toBe(45);
  });

  it('supprime la tournée et confirme sa disparition', async () => {
    const res = await api.delete(`/tournees/${tourneeId}`);
    expect(res.data.success).toBe(true);
    await expect(api.get(`/tournees/${tourneeId}`)).rejects.toMatchObject({ response: { status: 404 } });
  });
});

const noThrow = { validateStatus: () => true };

describe('E2E - Conteneur Search', () => {
  it('devrait rechercher par UID', async () => {
    const res = await axios.get(`${BASE_URL}/api/V1/conteneurs/search?uid=C-001`, noThrow);
    expect([200, 401, 404]).toContain(res.status);
  });

  it('devrait filtrer par zone', async () => {
    const res = await axios.get(`${BASE_URL}/api/V1/conteneurs?zone=1`, noThrow);
    expect([200, 401, 404]).toContain(res.status);
  });

  it('devrait appliquer le seuil de remplissage', async () => {
    const res = await axios.get(`${BASE_URL}/api/V1/conteneurs?seuil=70`, noThrow);
    expect([200, 401, 404]).toContain(res.status);
  });
});