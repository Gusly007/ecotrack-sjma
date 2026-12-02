import env from '../config/env.js';
import nodemailer from 'nodemailer';
import sanitizeHtmlLib from 'sanitize-html';
import { getPasswordResetHtml, getWelcomeHtml, getAdminCreatedUserHtml, getAccountStatusHtml, getRoleChangeHtml, getAccountDeletedHtml, getCitoyenActivationCodeHtml, getMfaBackupCodesHtml, getMfaRecoveryCodeHtml } from './emailTemplates.js';

// Logger simple (remplacez par winston ou pino si besoin)
const logger = {
  info: (...args) => console.log('[INFO]', ...args),
  error: (...args) => console.error('[ERROR]', ...args)
};


let transporter = null;
let transporterPromise = null;

const initTransporter = async () => {
  logger.info('[Email] Configuration SMTP:', {
    host: env.smtp.host,
    port: env.smtp.port,
    user: env.smtp.user ? 'configured' : 'not configured',
    hasPass: !!env.smtp.pass
  });
  
  if (env.smtp.host && env.smtp.user && env.smtp.pass) {
    logger.info('[Email] Utilisation du SMTP configuré');
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.pass
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000
    });
  } else {
    if (!['development', 'test'].includes(env.nodeEnv)) {
      throw new Error('Configuration SMTP incomplète.');
    }
    logger.info('[Email] Utilisation de Ethereal (SMTP de test)');
    const testAccount = await nodemailer.createTestAccount();
    transporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass
      }
    });
  }
};

const ensureTransporter = async () => {
  if (transporter) {
    return transporter;
  }

  if (!transporterPromise) {
    transporterPromise = initTransporter()
      .then(() => transporter)
      .catch((err) => {
        transporterPromise = null;
        throw err;
      });
  }

  return transporterPromise;
};

export const sanitizeHtml = (unsafeHtml) => {
  if (typeof unsafeHtml !== 'string') return '';
  return unsafeHtml
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
};

const sendEmail = async (to, subject, templateHtml) => {
  try {
    await ensureTransporter();
    logger.info(`[Email] Envoi vers ${to}...`);
    if (typeof templateHtml !== 'string' || templateHtml.length === 0) {
      throw new TypeError('Email HTML template must be a non-empty string');
    }
    const safeHtml = sanitizeHtmlLib(templateHtml, {
      allowedTags: sanitizeHtmlLib.defaults.allowedTags.concat([
        'html', 'head', 'body', 'meta', 'style',
        'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
        'img', 'span', 'div', 'center', 'font',
      ]),
      allowedAttributes: {
        '*': ['style', 'class', 'align', 'width', 'height', 'bgcolor', 'border', 'cellpadding', 'cellspacing'],
        'a': ['href', 'target', 'rel'],
        'img': ['src', 'alt', 'width', 'height'],
        'meta': ['charset', 'name', 'content', 'http-equiv'],
        'td': ['colspan', 'rowspan', 'valign'],
        'th': ['colspan', 'rowspan', 'valign'],
        'font': ['color', 'face', 'size'],
      },
      allowedSchemes: ['http', 'https', 'mailto'],
      allowedSchemesByTag: { img: ['data', 'http', 'https'] },
    });
    const info = await transporter.sendMail({
      from: env.smtp.from || '"EcoTrack" <noreply@ecotrack.fr>',
      to,
      subject,
      html: safeHtml,
    });

    logger.info(`[Email] SUCCES! Envoyé à ${to}`);
    
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) {
      logger.info(`[Email] VOIR L'EMAIL: ${previewUrl}`);
    }
    
    return { success: true, previewUrl };
  } catch (error) {
    logger.error(`[Email] ECHEC pour ${to}:`, error.code, error.message);
    return { success: false, error: error.message };
  }
};


// `from` ('citoyen' | undefined) — quand la requête vient du flow mobile
// citoyen, on pointe le lien email vers /citoyen/reset-password (page isolée
// qui redirige vers /citoyen/login après succès). Sinon on garde le chemin
// /reset-password partagé (admin / gestionnaire / agent).
export const sendPasswordResetEmail = async (email, resetToken, { from } = {}) => {
  const path = from === 'citoyen' ? '/citoyen/reset-password' : '/reset-password';
  const resetUrl = `${env.appUrl}${path}?token=${resetToken}`;
  const resetHtml = getPasswordResetHtml(resetUrl, env.appUrl);
  return sendEmail(email, 'Réinitialisation de votre mot de passe - EcoTrack', resetHtml);
};

export const sendWelcomeEmail = async (email, prenom) => {
  const welcomeHtml = getWelcomeHtml(prenom, env.appUrl);
  return sendEmail(email, 'Bienvenue sur EcoTrack !', welcomeHtml);
};

// Envoie le code d'activation 6 chiffres pour le self-registration citoyen.
// Distinct de sendAdminCreatedUserEmail (lien d'invitation pour les comptes
// créés par un admin).
export const sendCitoyenActivationEmail = async (email, prenom, code) => {
  const html = getCitoyenActivationCodeHtml(prenom, code, env.appUrl);
  return sendEmail(email, "Activez votre compte EcoTrack", html);
};

// Invitation d'un compte créé par l'ADMIN : lien à usage unique vers /activate,
// où l'utilisateur choisit son mot de passe. L'e-mail ne contient aucun mot de passe.
export const sendAdminCreatedUserEmail = async (email, prenom, nom, role, invitationToken, validityHours) => {
  const activationUrl = `${env.appUrl}/activate?token=${encodeURIComponent(invitationToken)}`;
  const html = getAdminCreatedUserHtml(prenom, nom, role, activationUrl, validityHours);
  return sendEmail(email, 'Votre compte EcoTrack a été créé', html);
};

export const sendAccountStatusEmail = async (email, prenom, isActivated) => {
  const html = getAccountStatusHtml(prenom, isActivated, env.appUrl);
  const subject = isActivated ? 'Votre compte EcoTrack a été activé' : 'Votre compte EcoTrack a été désactivé';
  return sendEmail(email, subject, html);
};

export const sendRoleChangeEmail = async (email, prenom, oldRole, newRole) => {
  const html = getRoleChangeHtml(prenom, oldRole, newRole, env.appUrl);
  return sendEmail(email, 'Votre rôle EcoTrack a été modifié', html);
};

export const sendAccountDeletedEmail = async (email, prenom) => {
  const html = getAccountDeletedHtml(prenom, env.appUrl);
  return sendEmail(email, 'Votre compte EcoTrack a été supprimé', html);
};

// Envoie les codes de secours MFA par email à l'utilisateur. Appelé à la
// création des codes (activation / régénération) et par l'endpoint de renvoi.
export const sendMfaBackupCodesEmail = async (email, backupCodes) => {
  const html = getMfaBackupCodesHtml(backupCodes, env.appUrl);
  return sendEmail(email, 'Vos codes de secours EcoTrack', html);
};

// Envoie le code de récupération (6 chiffres) pour réinitialiser le MFA quand
// l'appareil d'authentification a été perdu ou supprimé.
export const sendMfaRecoveryCodeEmail = async (email, code) => {
  const html = getMfaRecoveryCodeHtml(code, env.appUrl);
  return sendEmail(email, 'Code de récupération de la double authentification EcoTrack', html);
};
