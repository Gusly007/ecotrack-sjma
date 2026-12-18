import express from 'express';
import * as authController from '../controllers/authController.js';
import * as authService from '../services/authService.js';
import * as mfaService from '../services/mfaService.js';
import { authenticateToken, authorizeRole } from '../middleware/auth.js';
import { requireMfaToken, MFA_PURPOSES } from '../utils/mfaToken.js';
import { publicLimiter, loginLimiter, passwordResetLimiter } from '../config/rateLimit.js';
import * as sessionController from '../controllers/sessionController.js';
import * as mfaController from '../controllers/mfaController.js';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';

const router = express.Router();

// Pas de .strict() pour l'instant : la page admin (CreateUser.jsx) envoie
// `zones`, que ce schéma ne connaît pas, et .strict() ferait échouer chaque
// création en 400. Les champs inconnus sont ignorés : le contrôleur ne lit
// que email, nom, prenom et role. Ajouter .strict() une fois les zones gérées
// (enregistrées ici, ou retirées du formulaire).
const registerSchema = {
	body: z.object({
		email: z.string().email(),
		nom: z.string().min(2).max(50),
		prenom: z.string().min(2).max(50),
		// Pas de mot de passe : l'utilisateur le choisit via le lien d'invitation.
		role: z.enum(['CITOYEN', 'AGENT', 'GESTIONNAIRE', 'ADMIN']).optional()
	})
};

const loginSchema = {
	body: z.object({
		email: z.string().email(),
		password: z.string().min(1)
	})
};

const mfaLoginSchema = {
	body: z.object({
		// le champ accepte soit un code TOTP à 6 chiffres, soit un code
		// de secours à 8 caractères (le parcours de récupération en produit).
		code: z.string().trim().regex(/^(\d{6}|[A-Za-z0-9]{8})$/, 'Code MFA invalide'),
		// Conservé optionnel le temps que les anciens clients soient déployés :
		// il n'est plus lu pour identifier l'utilisateur (le jeton pré-MFA prime).
		userId: z.union([z.number(), z.string()]).optional()
	}).passthrough()
};

const refreshSchema = {
	body: z.object({
		refreshToken: z.string().min(1)
	}).strict()
};

const logoutSchema = {
	body: z.object({
		refreshToken: z.string().min(1).optional()
	}).strict().optional()
};

/**
 * @swagger
 * tags:
 *   name: Authentication
 *   description: Endpoints pour authentification des utilisateurs
 */

/**
 * @swagger
 * components:
 *   schemas:
 *     RegisterRequest:
 *       type: object
 *       required:
 *         - nom
 *         - prenom
 *         - email
 *       properties:
 *         nom:
 *           type: string
 *           description: "Nom de l'utilisateur"
 *           minLength: 2
 *           maxLength: 50
 *           example: "Dupont"
 *         prenom:
 *           type: string
 *           description: "Prénom de l'utilisateur"
 *           minLength: 2
 *           maxLength: 50
 *           example: "Jean"
 *         email:
 *           type: string
 *           format: email
 *           description: "Adresse email unique"
 *           example: "john.doe@example.com"
 *         role:
 *           type: string
 *           enum: [CITOYEN, AGENT, GESTIONNAIRE, ADMIN]
 *           default: CITOYEN
 *           description: "Rôle de l'utilisateur"
 *           example: "CITOYEN"
 *
 *     LoginRequest:
 *       type: object
 *       required:
 *         - email
 *         - password
 *       properties:
 *         email:
 *           type: string
 *           format: email
 *           description: "Adresse email"
 *           example: "john.doe@example.com"
 *         password:
 *           type: string
 *           format: password
 *           description: "Mot de passe"
 *           example: "password123"
 *
 *     RefreshRequest:
 *       type: object
 *       required:
 *         - refreshToken
 *       properties:
 *         refreshToken:
 *           type: string
 *           description: "Refresh token obtenu lors du login"
 *           example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *
 *     ForgotPasswordRequest:
 *       type: object
 *       required:
 *         - email
 *       properties:
 *         email:
 *           type: string
 *           format: email
 *           description: "Adresse email de l'utilisateur"
 *           example: "john.doe@example.com"
 *
 *     ResetPasswordRequest:
 *       type: object
 *       required:
 *         - token
 *         - newPassword
 *       properties:
 *         token:
 *           type: string
 *           description: "Token de réinitialisation reçu par email"
 *           example: "abc123xyz..."
 *         newPassword:
 *           type: string
 *           format: password
 *           description: "Nouveau mot de passe (min 6 caractères)"
 *           minLength: 6
 *           example: "newpassword123"
 *
 *     AuthResponse:
 *       type: object
 *       properties:
 *         message:
 *           type: string
 *           example: "Login successful"
 *         token:
 *           type: string
 *           description: "Access token JWT (24h)"
 *           example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *         refreshToken:
 *           type: string
 *           description: "Refresh token JWT (7 jours)"
 *           example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *         user:
 *           type: object
 *           properties:
 *             id_utilisateur:
 *               type: integer
 *               example: 1
 *             email:
 *               type: string
 *               example: "john.doe@example.com"
 *             nom:
 *               type: string
 *               example: "Dupont"
 *             prenom:
 *               type: string
 *               example: "John"
 *             role_par_defaut:
 *               type: string
 *               enum: [CITOYEN, AGENT, GESTIONNAIRE, ADMIN]
 *               example: "CITOYEN"
 *             points:
 *               type: integer
 *               example: 0
 *
 *     UserProfile:
 *       type: object
 *       properties:
 *         id_utilisateur:
 *           type: integer
 *           example: 1
 *         email:
 *           type: string
 *           example: "john.doe@example.com"
 *         nom:
 *           type: string
 *           example: "Dupont"
 *         prenom:
 *           type: string
 *           example: "John"
 *         role_par_defaut:
 *           type: string
 *           enum: [CITOYEN, AGENT, GESTIONNAIRE, ADMIN]
 *           example: "CITOYEN"
 *         points:
 *           type: integer
 *           example: 100
 *         est_active:
 *           type: boolean
 *           example: true
 *         date_creation:
 *           type: string
 *           format: date-time
 *           example: "2024-01-15T10:30:00Z"
 *
 *     ErrorResponse:
 *       type: object
 *       properties:
 *         error:
 *           type: string
 *           example: "Invalid credentials"
 *
 *     ValidationError:
 *       type: object
 *       properties:
 *         error:
 *           type: string
 *           example: "Missing required fields: email, password"
 *
 *   securitySchemes:
 *     bearerAuth:
 *       type: http
 *       scheme: bearer
 *       bearerFormat: JWT
 *       description: "Authorization header with Bearer token"
 */

/**
 * @swagger
 * /auth/register:
 *   post:
 *     summary: Créer un compte utilisateur (ADMIN uniquement)
 *     description: Crée un compte de n'importe quel rôle. Réservé à l'administrateur ; ne retourne pas de tokens. L'administrateur ne fixe pas de mot de passe ; l'utilisateur reçoit un e-mail d'invitation avec un lien à usage unique (72 h) vers /activate, où il choisit le sien. L'inscription publique des citoyens passe par /auth/citoyen/register.
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RegisterRequest'
 *     responses:
 *       201:
 *         description: Compte créé. `invitationSent` vaut false si l'e-mail d'invitation n'a pas pu partir ; l'utilisateur peut alors passer par « Mot de passe oublié ».
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                 user:
 *                   type: object
 *                 invitationSent:
 *                   type: boolean
 *       400:
 *         description: Données invalides
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ValidationError'
 *       401:
 *         description: Jeton manquant
 *       403:
 *         description: Jeton invalide ou appelant non ADMIN
 *       409:
 *         description: Email déjà utilisé
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             example:
 *               error: "Email already in use"
 */
// Réservé à l'ADMIN (SCRUM-5) : le gateway authentifie, ici on autorise.
//
// Pas de limiteur propre (décision SCRUM-5) : le limiteur global du gateway
// (100 req/min par IP, api-gateway/src/index.js) couvre la route, et
// publicLimiter avait les mêmes valeurs. Un appel direct au service sans passer
// par le gateway est refusé en 401 par authenticateToken avant tout traitement.
// Reste le cas d'un compte ADMIN compromis, qu'un limiteur ne bloquerait pas.
router.post('/register', authenticateToken, authorizeRole(['ADMIN']), validate(registerSchema), authController.register);

// ====================================================================
// Routes self-registration citoyen — flow code-email isolé du register
// admin upstream. Préfixées /citoyen/* pour rester clairement scopées.
// ====================================================================
router.post('/citoyen/register', publicLimiter, authController.citoyenRegister);
router.post('/citoyen/verify-activation', publicLimiter, authController.citoyenVerifyActivation);
router.post('/citoyen/resend-activation', publicLimiter, authController.citoyenResendActivation);

/**
 * @swagger
 * /auth/login:
 *   post:
 *     summary: Connecter un utilisateur
 *     description: Authentifie un utilisateur et retourne les tokens JWT
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *     responses:
 *       200:
 *         description: Connexion réussie
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       400:
 *         description: Champs manquants
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ValidationError'
 *       401:
 *         description: Email ou password incorrect
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             example:
 *               error: "Invalid email or password"
 *       429:
 *         description: Trop de tentatives (rate limited)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             example:
 *               error: "Too many login attempts, please try again later"
 */
router.post('/login', loginLimiter, validate(loginSchema), authController.login);

/**
 * @swagger
 * /auth/profile:
 *   get:
 *     summary: Récupérer le profil connecté
 *     description: Retourne les informations du profil de l'utilisateur authentifié
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Profil récupéré avec succès
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   $ref: '#/components/schemas/UserProfile'
 *       401:
 *         description: Token manquant ou invalide
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             example:
 *               error: "Access token required"
 *       403:
 *         description: Token expiré ou invalide
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *             example:
 *               error: "Invalid or expired token"
 */
router.get('/profile', authenticateToken, authController.getProfile);

/**
 * @swagger
 * /auth/refresh:
 *   post:
 *     summary: Renouveler l'access token
 *     description: Utilise le refresh token pour obtenir un nouvel access token
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RefreshRequest'
 *     responses:
 *       200:
 *         description: Token renouvelé avec succès
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Token refreshed"
 *                 token:
 *                   type: string
 *                   example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
 *       400:
 *         description: Refresh token manquant
 *       403:
 *         description: Refresh token invalide ou expiré
 */
router.post('/refresh', validate(refreshSchema), sessionController.refreshAccessToken);

/**
 * @swagger
 * /auth/logout:
 *   post:
 *     summary: Déconnecter l'utilisateur
 *     description: Invalide le refresh token fourni
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RefreshRequest'
 *     responses:
 *       200:
 *         description: Déconnexion réussie
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Logged out successfully"
 *       401:
 *         description: Token manquant
 */
router.post('/logout', authenticateToken, validate(logoutSchema), sessionController.logout);

/**
 * @swagger
 * /auth/logout-all:
 *   post:
 *     summary: Déconnecter l'utilisateur de tous les appareils
 *     description: Invalide tous les refresh tokens de l'utilisateur
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Déconnexion complète réussie
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: "Logged out from all devices"
 */
router.post('/logout-all', authenticateToken, sessionController.logoutAll);

/**
 * @swagger
 * /auth/forgot-password:
 *   post:
 *     summary: Demander la réinitialisation du mot de passe
 *     description: Envoie un email avec un lien de réinitialisation si le compte existe
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 description: "Adresse email de l'utilisateur"
 *                 example: "john.doe@example.com"
 *     responses:
 *       200:
 *         description: Email envoyé si le compte existe
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *             example:
 *               message: "Si un compte existe avec cet email, vous recevrez un lien de réinitialisation"
 *       400:
 *         description: Email invalide
 *       500:
 *         description: Erreur serveur
 */
router.post('/forgot-password', passwordResetLimiter, authController.forgotPassword);

/**
 * @swagger
 * /auth/reset-password:
 *   post:
 *     summary: Réinitialiser le mot de passe
 *     description: Utilise le token reçu par email pour réinitialiser le mot de passe
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *               - newPassword
 *             properties:
 *               token:
 *                 type: string
 *                 description: "Token de réinitialisation reçu par email"
 *                 example: "abc123xyz..."
 *               newPassword:
 *                 type: string
 *                 format: password
 *                 description: "Nouveau mot de passe (min 6 caractères)"
 *                 minLength: 6
 *                 example: "newpassword123"
 *     responses:
 *       200:
 *         description: Mot de passe réinitialisé avec succès
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *             example:
 *               message: "Mot de passe réinitialisé avec succès"
 *       400:
 *         description: Token invalide ou expiré
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *             example:
 *               error: "Token invalide ou expiré"
 *       500:
 *         description: Erreur serveur
 */
router.post('/reset-password', passwordResetLimiter, authController.resetPassword);

/**
 * @swagger
 * /auth/activate:
 *   post:
 *     summary: Activer un compte créé par l'administrateur
 *     description: L'utilisateur choisit son mot de passe avec le jeton reçu dans l'e-mail d'invitation. Le jeton est à usage unique et expire après 72 h. Le compte modifié est celui du jeton ; un champ `email` éventuellement envoyé est ignoré.
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *               - newPassword
 *             properties:
 *               token:
 *                 type: string
 *                 description: "Jeton du lien d'invitation"
 *               newPassword:
 *                 type: string
 *                 format: password
 *                 minLength: 6
 *     responses:
 *       200:
 *         description: Mot de passe défini, compte utilisable
 *       400:
 *         description: Jeton manquant, invalide ou expiré, ou mot de passe trop court
 */
router.post('/activate', publicLimiter, authController.activateAccount);

/**
 * @swagger
 * /auth/mfa/setup:
 *   post:
 *     summary: Générer la configuration MFA (QR code)
 *     description: Génère un secret TOTP et le QR code pour l'utilisateur
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Configuration MFA générée
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 secret:
 *                   type: string
 *                 qrCodeUrl:
 *                   type: string
 *       401:
 *         description: Non authentifié
 *       500:
 *         description: Erreur serveur
 */
router.post('/mfa/setup', authenticateToken, mfaController.setup);

/**
 * @swagger
 * /auth/mfa/verify:
 *   post:
 *     summary: Vérifier et activer le MFA
 *     description: Vérifie le premier code TOTP et active le MFA
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - secret
 *               - token
 *             properties:
 *               secret:
 *                 type: string
 *                 description: Secret TOTP reçu de /mfa/setup
 *               token:
 *                 type: string
 *                 description: Code à 6 chiffres de l'app d'authentification
 *     responses:
 *       200:
 *         description: MFA activé avec succès
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                 backupCodes:
 *                   type: array
 *                   items:
 *                     type: string
 *       400:
 *         description: Code invalide
 *       401:
 *         description: Non authentifié
 */
router.post('/mfa/verify', authenticateToken, mfaController.verify);

/**
 * @swagger
 * /auth/mfa/complete-setup:
 *   post:
 *     summary: Compléter le setup MFA et se connecter
 *     description: >
 *       Active le MFA et génère les tokens JWT. L'identité vient du jeton pré-MFA
 *       (`X-MFA-Token`, purpose `mfa_setup`) délivré par /auth/login ; aucun
 *       `userId` n'est accepté.
 *     tags: [Authentication]
 *     parameters:
 *       - in: header
 *         name: X-MFA-Token
 *         required: true
 *         schema:
 *           type: string
 *         description: Jeton pré-MFA de purpose `mfa_setup`
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - code
 *             properties:
 *               code:
 *                 type: string
 *                 description: Code TOTP à 6 chiffres
 *     responses:
 *       200:
 *         description: MFA activé et connexion réussie
 *       401:
 *         description: Jeton MFA manquant/invalide ou code MFA invalide
 */
router.post('/mfa/complete-setup', loginLimiter, requireMfaToken(MFA_PURPOSES.SETUP), mfaController.completeSetupAndLogin);

/**
 * @swagger
 * /auth/mfa/disable:
 *   post:
 *     summary: Désactiver le MFA
 *     description: Désactive le MFA pour l'utilisateur connecté
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: MFA désactivé
 *       401:
 *         description: Non authentifié
 */
router.post('/mfa/disable', authenticateToken, mfaController.disable);

/**
 * @swagger
 * /auth/mfa/backup-codes/resend:
 *   post:
 *     summary: Renvoyer les codes de secours MFA par email
 *     description: >
 *       Régénère un jeu de 10 codes de secours et l'envoie par email à
 *       l'utilisateur authentifié. Les anciens codes sont invalidés.
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Nouveaux codes envoyés par email
 *       400:
 *         description: MFA non activé
 *       401:
 *         description: Non authentifié
 */
router.post('/mfa/backup-codes/resend', authenticateToken, mfaController.resendBackupCodes);

/**
 * @swagger
 * /auth/mfa/regenerate:
 *   post:
 *     summary: Régénérer le QR code MFA
 *     description: >
 *       Génère un nouveau secret MFA pour le porteur du jeton pré-MFA (récupération
 *       après perte de l'appareil). Le jeton est obtenu à l'étape /auth/login et
 *       transmis dans l'en-tête `X-MFA-Token`. Aucun `userId` n'est accepté.
 *     tags: [Authentication]
 *     parameters:
 *       - in: header
 *         name: X-MFA-Token
 *         required: true
 *         schema:
 *           type: string
 *         description: Jeton pré-MFA de purpose `mfa_setup`
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Nouveau QR code généré
 *       401:
 *         description: Jeton MFA manquant ou invalide
 */
router.post('/mfa/regenerate', loginLimiter, requireMfaToken(MFA_PURPOSES.SETUP), async (req, res, next) => {
  try {
    // V2-002 : l'identité vient du jeton pré-MFA, plus de `req.body.userId`.
    // L'ancienne version régénérait le secret de n'importe quel compte à partir
    // d'un ID séquentiel, sans mot de passe : c'était le parcours d'attaque.
    const userId = req.mfaUser.id;

    const user = await authService.getUserById(userId);
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });

    const newSetup = await mfaService.generateMfaSetup(userId, user.email);
    await mfaService.saveSetupSecret(userId, newSetup.secret);
    res.json({ secret: newSetup.secret, qrCodeUrl: newSetup.qrCodeUrl });
  } catch (err) { next(err); }
});

/**
 * @swagger
 * /auth/login/mfa:
 *   post:
 *     summary: Connexion avec MFA
 *     description: >
 *       Valide le code MFA et génère les tokens JWT. L'identité vient du jeton
 *       pré-MFA (`X-MFA-Token`, purpose `mfa_login`) délivré par /auth/login ;
 *       le corps ne doit pas fournir de `userId`.
 *     tags: [Authentication]
 *     parameters:
 *       - in: header
 *         name: X-MFA-Token
 *         required: true
 *         schema:
 *           type: string
 *         description: Jeton pré-MFA de purpose `mfa_login`
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - code
 *             properties:
 *               code:
 *                 type: string
 *                 description: Code TOTP à 6 chiffres ou code de secours à 8 caractères
 *     responses:
 *       200:
 *         description: Connexion réussie
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthResponse'
 *       401:
 *         description: Jeton MFA manquant/invalide ou code MFA invalide
 */
router.post('/login/mfa', loginLimiter, requireMfaToken(MFA_PURPOSES.LOGIN), validate(mfaLoginSchema), mfaController.loginWithMfa);

/**
 * @swagger
 * /auth/mfa/recover/request:
 *   post:
 *     summary: Demander un code de récupération MFA (appareil perdu)
 *     description: >
 *       Après le mot de passe (jeton pré-MFA), envoie un code à 6 chiffres par
 *       email pour réinitialiser la double authentification.
 *     tags: [Authentication]
 *     parameters:
 *       - in: header
 *         name: X-MFA-Token
 *         required: true
 *         schema:
 *           type: string
 *         description: Jeton pré-MFA de purpose `mfa_login`
 *     responses:
 *       200:
 *         description: Code envoyé (réponse neutre)
 *       401:
 *         description: Jeton MFA manquant ou invalide
 */
router.post('/mfa/recover/request', loginLimiter, requireMfaToken(MFA_PURPOSES.LOGIN), mfaController.requestRecovery);

/**
 * @swagger
 * /auth/mfa/recover/verify:
 *   post:
 *     summary: Valider le code de récupération et réinitialiser le MFA
 *     description: >
 *       Valide le code reçu par email, réinitialise le MFA et renvoie un jeton
 *       de setup pour afficher un nouveau QR code.
 *     tags: [Authentication]
 *     parameters:
 *       - in: header
 *         name: X-MFA-Token
 *         required: true
 *         schema:
 *           type: string
 *         description: Jeton pré-MFA de purpose `mfa_login`
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - code
 *             properties:
 *               code:
 *                 type: string
 *                 description: Code à 6 chiffres reçu par email
 *     responses:
 *       200:
 *         description: MFA réinitialisé, nouveau jeton de setup
 *       401:
 *         description: Code invalide ou expiré
 */
router.post('/mfa/recover/verify', loginLimiter, requireMfaToken(MFA_PURPOSES.LOGIN), mfaController.verifyRecovery);

export default router;