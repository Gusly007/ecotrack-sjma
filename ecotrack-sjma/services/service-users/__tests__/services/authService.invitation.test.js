// SCRUM-5 : comptes créés par l'ADMIN.
//  - l'ADMIN ne fixe plus de mot de passe et aucun mot de passe ne part par e-mail ;
//  - l'utilisateur reçoit un jeton d'invitation à usage unique (72 h), dont seule
//    l'empreinte SHA-256 est stockée, dans une table distincte des réinitialisations ;
//  - POST /auth/activate n'agit que sur le compte du jeton, jamais sur un e-mail fourni.

import { createHash } from 'node:crypto';

const mockRepository = {
  findUserByEmailOrPrenom: jest.fn(),
  insertUser: jest.fn(),
  createInvitationToken: jest.fn(),
  consumeInvitationToken: jest.fn(),
  setPasswordForActiveUser: jest.fn(),
  createPasswordResetToken: jest.fn(),
  findPasswordResetToken: jest.fn(),
  updatePassword: jest.fn(),
  deletePasswordResetToken: jest.fn(),
  findUserByEmail: jest.fn(),
};

const mockEmailService = {
  sendPasswordResetEmail: jest.fn(),
  sendAdminCreatedUserEmail: jest.fn(),
  sendCitoyenActivationEmail: jest.fn(),
};

const mockHashPassword = jest.fn(async (plain) => `hash(${plain})`);

const loadService = () => {
  jest.resetModules();
  jest.doMock('../../src/repositories/auth.repository.js', () => ({
    __esModule: true,
    AuthRepository: mockRepository,
  }));
  jest.doMock('../../src/services/emailService.js', () => ({
    __esModule: true,
    ...mockEmailService,
  }));
  jest.doMock('../../src/utils/crypto.js', () => ({
    __esModule: true,
    hashPassword: mockHashPassword,
    comparePassword: jest.fn(),
  }));
  jest.doMock('../../src/services/auditService.js', () => ({
    __esModule: true,
    logLoginAttempt: jest.fn(),
    logAction: jest.fn(),
  }));
  jest.doMock('../../src/services/sessionService.js', () => ({
    __esModule: true,
    limitConcurrentSessions: jest.fn(),
  }));
  return require('../../src/services/authService.js');
};

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

describe('authService.registerUser — invitation sans mot de passe (SCRUM-5)', () => {
  const email = 'nora.dupont@example.com';
  const newUser = { id_utilisateur: 42, email, nom: 'Dupont', prenom: 'Nora', role_par_defaut: 'GESTIONNAIRE' };

  beforeEach(() => {
    jest.clearAllMocks();
    mockRepository.findUserByEmailOrPrenom.mockResolvedValue([]);
    mockRepository.insertUser.mockResolvedValue(newUser);
    mockRepository.createInvitationToken.mockResolvedValue({ id_utilisateur: 42 });
    mockEmailService.sendAdminCreatedUserEmail.mockResolvedValue({ success: true });
  });

  it('crée le compte avec un secret aléatoire inconnu de l\'ADMIN', async () => {
    const { registerUser } = loadService();

    await registerUser(email, 'Dupont', 'Nora', 'GESTIONNAIRE');
    await registerUser(email, 'Dupont', 'Nora', 'GESTIONNAIRE');

    const [first, second] = mockHashPassword.mock.calls.map(([plain]) => plain);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).not.toBe(first);
    expect(mockRepository.insertUser).toHaveBeenCalledWith(
      email, 'Dupont', 'Nora', `hash(${first})`, 'GESTIONNAIRE'
    );
  });

  it('stocke l\'empreinte du jeton (72 h) et envoie le jeton lui-même par e-mail', async () => {
    const { registerUser, INVITATION_TTL_HOURS } = loadService();

    const result = await registerUser(email, 'Dupont', 'Nora', 'GESTIONNAIRE');

    expect(INVITATION_TTL_HOURS).toBe(72);
    const [sentEmail, , , , sentToken, validity] = mockEmailService.sendAdminCreatedUserEmail.mock.calls[0];
    expect(sentEmail).toBe(email);
    expect(sentToken).toMatch(/^[0-9a-f]{64}$/);
    expect(validity).toBe(72);

    // Lié au compte (id), jamais le jeton en clair en base.
    expect(mockRepository.createInvitationToken).toHaveBeenCalledWith(42, sha256(sentToken), 72);
    expect(mockRepository.createInvitationToken.mock.calls[0]).not.toContain(sentToken);

    // Les invitations n'utilisent pas la table de « Mot de passe oublié ».
    expect(mockRepository.createPasswordResetToken).not.toHaveBeenCalled();

    // Le secret qui sert de mot de passe initial ne part jamais par e-mail.
    const secret = mockHashPassword.mock.calls[0][0];
    expect(mockEmailService.sendAdminCreatedUserEmail.mock.calls[0]).not.toContain(secret);

    expect(result).toEqual({ user: newUser, invitationSent: true });
  });

  it('renvoie invitationSent=false si l\'e-mail échoue, sans annuler la création', async () => {
    mockEmailService.sendAdminCreatedUserEmail.mockResolvedValue({ success: false, error: 'SMTP down' });
    const { registerUser } = loadService();

    const result = await registerUser(email, 'Dupont', 'Nora', 'AGENT');

    expect(result).toEqual({ user: newUser, invitationSent: false });
  });

  it('renvoie invitationSent=false si le jeton ne peut pas être enregistré, sans envoyer d\'e-mail', async () => {
    mockRepository.createInvitationToken.mockRejectedValue(new Error('relation does not exist'));
    const { registerUser } = loadService();

    const result = await registerUser(email, 'Dupont', 'Nora', 'AGENT');

    expect(result).toEqual({ user: newUser, invitationSent: false });
    expect(mockEmailService.sendAdminCreatedUserEmail).not.toHaveBeenCalled();
  });

  it('refuse un e-mail déjà utilisé (409) sans créer de compte ni de jeton', async () => {
    mockRepository.findUserByEmailOrPrenom.mockResolvedValue([{ id_utilisateur: 1 }]);
    const { registerUser } = loadService();

    await expect(registerUser(email, 'Dupont', 'Nora', 'AGENT')).rejects.toMatchObject({ status: 409 });
    expect(mockRepository.insertUser).not.toHaveBeenCalled();
    expect(mockRepository.createInvitationToken).not.toHaveBeenCalled();
  });
});

describe('authService.activateAccount — jeton d\'invitation obligatoire (SCRUM-5)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRepository.setPasswordForActiveUser.mockResolvedValue({ id_utilisateur: 42 });
  });

  it('refuse un jeton inconnu, expiré ou déjà utilisé (400) sans toucher aux mots de passe', async () => {
    mockRepository.consumeInvitationToken.mockResolvedValue(undefined);
    const { activateAccount } = loadService();

    await expect(activateAccount('jeton-invente', 'nouveauMdp1')).rejects.toMatchObject({
      status: 400,
      message: "Lien d'activation invalide ou expiré",
    });
    expect(mockRepository.consumeInvitationToken).toHaveBeenCalledWith(sha256('jeton-invente'));
    expect(mockRepository.setPasswordForActiveUser).not.toHaveBeenCalled();
  });

  it.each([
    ['absent', undefined],
    ['vide', ''],
    ['non textuel', { $ne: null }],
  ])('refuse un jeton %s (400) sans interroger la base', async (_label, token) => {
    const { activateAccount } = loadService();

    await expect(activateAccount(token, 'nouveauMdp1')).rejects.toMatchObject({ status: 400 });
    expect(mockRepository.consumeInvitationToken).not.toHaveBeenCalled();
    expect(mockRepository.setPasswordForActiveUser).not.toHaveBeenCalled();
  });

  it('refuse un mot de passe trop court (400) sans consommer le jeton', async () => {
    const { activateAccount } = loadService();

    await expect(activateAccount('jeton', '12345')).rejects.toMatchObject({ status: 400 });
    expect(mockRepository.consumeInvitationToken).not.toHaveBeenCalled();
  });

  it('change le mot de passe du compte du jeton', async () => {
    mockRepository.consumeInvitationToken.mockResolvedValue({ id_utilisateur: 42 });
    const { activateAccount } = loadService();

    const result = await activateAccount('jeton-valide', 'nouveauMdp1');

    expect(mockRepository.consumeInvitationToken).toHaveBeenCalledWith(sha256('jeton-valide'));
    expect(mockRepository.setPasswordForActiveUser).toHaveBeenCalledWith(42, 'hash(nouveauMdp1)');
    expect(mockRepository.findUserByEmail).not.toHaveBeenCalled();
    expect(result).toEqual({ message: 'Compte activé avec succès' });
  });

  it('n\'accepte pas les jetons de « Mot de passe oublié »', async () => {
    mockRepository.consumeInvitationToken.mockResolvedValue(undefined);
    mockRepository.findPasswordResetToken.mockResolvedValue({ email: 'nora@example.com' });
    const { activateAccount } = loadService();

    await expect(activateAccount('jeton-de-reset', 'nouveauMdp1')).rejects.toMatchObject({ status: 400 });
    expect(mockRepository.findPasswordResetToken).not.toHaveBeenCalled();
    expect(mockRepository.updatePassword).not.toHaveBeenCalled();
  });

  it('n\'annonce pas de succès si le compte a été supprimé entre-temps', async () => {
    mockRepository.consumeInvitationToken.mockResolvedValue({ id_utilisateur: 42 });
    mockRepository.setPasswordForActiveUser.mockResolvedValue(undefined);
    const { activateAccount } = loadService();

    await expect(activateAccount('jeton-valide', 'nouveauMdp1')).rejects.toMatchObject({
      status: 400,
      message: "Lien d'activation invalide ou expiré",
    });
  });
});
