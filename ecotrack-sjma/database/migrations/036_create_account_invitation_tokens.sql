-- 036_create_account_invitation_tokens.sql
-- Invitations des comptes créés par l'ADMIN (SCRUM-5).
--
-- L'ADMIN ne fixe plus de mot de passe : l'utilisateur reçoit un lien à usage
-- unique vers /activate, valable 72 h, et y choisit le sien.
--
-- Table distincte de password_reset_tokens, pour que « Mot de passe oublié »
-- ne puisse pas écraser une invitation en attente (une seule ligne par e-mail
-- dans cette table) et que les deux jetons ne soient pas interchangeables.
--
-- - id_utilisateur + ON DELETE CASCADE : supprimer le compte supprime son
--   invitation ; une invitation ne peut pas survivre à son compte.
-- - token_hash : SHA-256 du jeton. Le jeton lui-même n'existe que dans l'e-mail.
-- - TIMESTAMPTZ : l'expiration ne dépend pas du fuseau de Node ni de la session.

CREATE TABLE IF NOT EXISTS account_invitation_tokens (
    id SERIAL PRIMARY KEY,
    id_utilisateur INT NOT NULL UNIQUE
        REFERENCES utilisateur(id_utilisateur) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE account_invitation_tokens IS 'Invitations à usage unique des comptes créés par l''ADMIN (SHA-256 du jeton). Supprimées à l''activation.';
