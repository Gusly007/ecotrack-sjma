import {
  getPasswordResetHtml,
  getWelcomeHtml,
  getAdminCreatedUserHtml,
  getAccountStatusHtml,
  getRoleChangeHtml,
  getAccountDeletedHtml,
  getMfaBackupCodesHtml,
} from '../../src/services/emailTemplates.js';

describe('emailTemplates', () => {
  const appUrl = 'https://app.ecotrack.test';

  it('builds password reset template with reset url', () => {
    const html = getPasswordResetHtml('https://reset/link', appUrl);
    expect(html).toContain('https://reset/link');
    expect(html).toContain('Réinitialisation de votre mot de passe');
    expect(html).toContain(`${appUrl}/privacy`);
  });

  it('builds welcome template with first name', () => {
    const html = getWelcomeHtml('Nora', appUrl);
    expect(html).toContain('Bienvenue sur EcoTrack, Nora');
    expect(html).toContain(`${appUrl}/login`);
  });

  it('builds admin-created template with mapped role labels', () => {
    const activationUrl = `${appUrl}/activate?token=abc123`;
    const htmlAdmin = getAdminCreatedUserHtml('Nora', 'Dupont', 'ADMIN', activationUrl, 72);
    const htmlCustom = getAdminCreatedUserHtml('Nora', 'Dupont', 'CUSTOM', activationUrl, 72);

    expect(htmlAdmin).toContain('Administrateur');
    expect(htmlCustom).toContain('CUSTOM');
  });

  // SCRUM-5 : l'e-mail invite à choisir un mot de passe, il n'en contient aucun.
  it('builds admin-created template as an invitation link without any password', () => {
    const activationUrl = `${appUrl}/activate?token=abc123`;
    const html = getAdminCreatedUserHtml('Nora', 'Dupont', 'GESTIONNAIRE', activationUrl, 72);

    expect(html).toContain(`href="${activationUrl}"`);
    expect(html).toContain('Définir mon mot de passe');
    expect(html).toContain('72 heures');
    expect(html).not.toMatch(/mot de passe temporaire/i);
    // L'ancienne version affichait une adresse inventée (prenom.nom@ecotrack.local).
    expect(html).not.toContain('@ecotrack.local');
  });

  it('escapes user-controlled values in admin-created template', () => {
    const html = getAdminCreatedUserHtml('<script>x</script>', 'Dupont', 'AGENT', `${appUrl}/activate?token="><img>`, 72);

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('"><img>');
  });

  it('builds account status template for activated and deactivated states', () => {
    const active = getAccountStatusHtml('Nora', true, appUrl);
    const inactive = getAccountStatusHtml('Nora', false, appUrl);

    expect(active).toContain('Compte activé');
    expect(active).toContain(`${appUrl}/login`);
    expect(inactive).toContain('Compte désactivé');
    expect(inactive).not.toContain(`${appUrl}/login`);
  });

  it('builds role change template with both branch messages', () => {
    const elevated = getRoleChangeHtml('Nora', 'CITOYEN', 'ADMIN', appUrl);
    const basic = getRoleChangeHtml('Nora', 'ADMIN', 'CITOYEN', appUrl);

    expect(elevated).toContain('Vous avez désormais accès à de nouvelles fonctionnalités administratives');
    expect(basic).toContain('veuillez contacter l\'administrateur');
    expect(elevated).toContain('Citoyen');
    expect(elevated).toContain('Administrateur');
  });

  it('builds account deleted template', () => {
    const html = getAccountDeletedHtml('Nora', appUrl);

    expect(html).toContain('Compte supprimé');
    expect(html).toContain('Bonjour Nora');
    expect(html).toContain('irréversible');
  });

  it('builds MFA backup codes template with every code', () => {
    const html = getMfaBackupCodesHtml(['AAAA1111', 'BBBB2222'], appUrl);

    expect(html).toContain('codes de secours');
    expect(html).toContain('AAAA1111');
    expect(html).toContain('BBBB2222');
    expect(html).toContain(`${appUrl}/login`);
  });

  it('émet un template de codes vide sans planter si aucun code', () => {
    const html = getMfaBackupCodesHtml(undefined, appUrl);
    expect(html).toContain('codes de secours');
  });
});
