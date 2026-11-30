// V2-002 — cycle de vie des codes de secours :
//  - un code fonctionne une fois, puis est refusé au second usage ;
//  - la consommation n'altère ni mfa_enabled ni totp_secret (le TOTP marche
//    toujours après utilisation d'un code de secours).

const mockRepository = {
  consumeMfaBackupCode: jest.fn(),
  updateMfaSettings: jest.fn(),
  updateMfaBackupCodes: jest.fn(),
  createActivationCode: jest.fn(),
  findActivationByEmailAndCode: jest.fn(),
  findActiveActivationByEmail: jest.fn(),
  consumeMfaRecoveryCode: jest.fn(),
};
jest.mock('../../src/repositories/auth.repository.js', () => ({
  __esModule: true,
  get AuthRepository() {
    return mockRepository;
  },
}));

import speakeasy from 'speakeasy';
import {
  verifyMfaCode,
  generateBackupCodes,
  persistBackupCodes,
  createRecoveryCode,
  verifyRecoveryCode,
} from '../../src/services/mfaService.js';

const secret = 'JBSWY3DPEHPK3PXP';
const totp = () => speakeasy.totp({ secret, encoding: 'base32' });

describe('verifyMfaCode / codes de secours', () => {
  beforeEach(() => {
    mockRepository.consumeMfaBackupCode.mockReset();
  });

  it('accepte un code de secours puis le refuse au second usage', async () => {
    const user = {
      id_utilisateur: 7,
      mfa_enabled: true,
      totp_secret: secret,
      backup_codes: JSON.stringify(['AAAA1111', 'BBBB2222']),
    };

    mockRepository.consumeMfaBackupCode.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const first = await verifyMfaCode('aaaa1111', user);
    expect(first).toEqual({ valid: true, usedBackupCode: true });
    expect(mockRepository.consumeMfaBackupCode).toHaveBeenCalledWith(7, 'AAAA1111');
    const second = await verifyMfaCode('AAAA1111', user);
    expect(second).toEqual({ valid: false, usedBackupCode: false });
  });

  it('conserve la connexion TOTP après consommation d\'un code de secours', async () => {
    const user = {
      id_utilisateur: 7,
      mfa_enabled: true,
      totp_secret: secret,
      backup_codes: JSON.stringify(['CCCC3333']),
    };

    mockRepository.consumeMfaBackupCode.mockResolvedValueOnce(true);
    expect(await verifyMfaCode('CCCC3333', user)).toEqual({ valid: true, usedBackupCode: true });
    const totpResult = await verifyMfaCode(totp(), user);
    expect(totpResult).toEqual({ valid: true, usedBackupCode: false });
    expect(mockRepository.consumeMfaBackupCode).toHaveBeenCalledTimes(1);
  });
});

describe('codes de secours', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRepository.updateMfaBackupCodes.mockResolvedValue(true);
  });

  it('génère 10 codes à 8 caractères sans les persister avant envoi', () => {
    const codes = generateBackupCodes();

    expect(codes).toHaveLength(10);
    codes.forEach((c) => expect(c).toMatch(/^[0-9A-F]{8}$/));
    expect(mockRepository.updateMfaBackupCodes).not.toHaveBeenCalled();
  });

  it('ne persiste le nouveau jeu qu’après acceptation de l’email', async () => {
    const codes = generateBackupCodes();
    await persistBackupCodes(7, codes);

    expect(mockRepository.updateMfaBackupCodes).toHaveBeenCalledTimes(1);
    const [userId, savedCodes] = mockRepository.updateMfaBackupCodes.mock.calls[0];
    expect(userId).toBe(7);
    expect(savedCodes).toEqual(codes);
  });
});

describe('récupération MFA par code email', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRepository.createActivationCode.mockResolvedValue({ email: 'u@test.com' });
    mockRepository.findActiveActivationByEmail.mockResolvedValue(undefined);
    mockRepository.consumeMfaRecoveryCode.mockResolvedValue(false);
  });

  it('crée un code à 6 chiffres avec expiration', async () => {
    const { code, reused } = await createRecoveryCode('u@test.com');

    expect(reused).toBe(false);
    expect(code).toMatch(/^\d{6}$/);
    expect(mockRepository.createActivationCode).toHaveBeenCalledTimes(1);
    const [email, storedCode, expiresAt, purpose] = mockRepository.createActivationCode.mock.calls[0];
    expect(email).toBe('u@test.com');
    expect(storedCode).toBe(code);
    expect(expiresAt instanceof Date).toBe(true);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(purpose).toBe('mfa_recovery');
    expect(mockRepository.findActiveActivationByEmail).toHaveBeenCalledWith('u@test.com', 'mfa_recovery');
  });

  it("réutilise un code valide existant sans en générer un nouveau", async () => {
    mockRepository.findActiveActivationByEmail.mockResolvedValue({
      email: 'u@test.com',
      code: '654321',
      expires_at: new Date(Date.now() + 60000),
    });

    const { code, reused } = await createRecoveryCode('u@test.com');

    expect(reused).toBe(true);
    expect(code).toBe('654321');
    expect(mockRepository.createActivationCode).not.toHaveBeenCalled();
    expect(mockRepository.findActiveActivationByEmail).toHaveBeenCalledWith('u@test.com', 'mfa_recovery');
  });

  it('rejette un code inconnu sans réinitialiser le MFA', async () => {
    const ok = await verifyRecoveryCode(7, 'u@test.com', '000000');

    expect(ok).toBe(false);
    expect(mockRepository.consumeMfaRecoveryCode).toHaveBeenCalledWith(7, 'u@test.com', '000000');
  });

  it('accepte un code valide, le consomme et réinitialise le MFA', async () => {
    mockRepository.consumeMfaRecoveryCode.mockResolvedValue(true);

    const ok = await verifyRecoveryCode(7, 'u@test.com', '123456');

    expect(ok).toBe(true);
    expect(mockRepository.consumeMfaRecoveryCode).toHaveBeenCalledWith(7, 'u@test.com', '123456');
  });
});
