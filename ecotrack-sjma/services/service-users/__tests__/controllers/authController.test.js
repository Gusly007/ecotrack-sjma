import { register, login, getProfile, updateProfile, changePassword, getProfileWithStats, activateAccount } from '../../src/controllers/authController.js';
import * as authService from '../../src/services/authService.js';
import * as userService from '../../src/services/userService.js';

jest.mock('../../src/services/authService.js');
jest.mock('../../src/services/userService.js');
jest.mock('../../src/services/emailService.js', () => ({
  sendPasswordResetEmail: jest.fn(),
  sendWelcomeEmail: jest.fn(),
}));

const mockRequest = (body = {}, user = null) => ({
    body,
    user,
});

const mockResponse = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const mockNext = jest.fn();

describe('Auth Controller', () => {
    afterEach(() => {
        jest.clearAllMocks();
    });

    describe('register', () => {
        it('should register a user without issuing tokens', async () => {
            const req = mockRequest({ email: 'test@example.com', nom: 'Test', prenom: 'test' });
            const res = mockResponse();
            const serviceResult = { user: { id_utilisateur: 5 }, invitationSent: true };
            authService.registerUser.mockResolvedValue(serviceResult);

            await register(req, res, mockNext);

            expect(authService.registerUser).toHaveBeenCalledWith('test@example.com', 'Test', 'test', undefined);
            expect(res.status).toHaveBeenCalledWith(201);
            const body = res.json.mock.calls[0][0];
            expect(body.user).toEqual({ id_utilisateur: 5 });
            expect(body.invitationSent).toBe(true);
            expect(body.token).toBeUndefined();
            expect(body.refreshToken).toBeUndefined();
        });

        it('should ignore a password sent by the caller (invitation flow)', async () => {
            const req = mockRequest({ email: 'test@example.com', nom: 'Test', prenom: 'test', password: 'choisiParAdmin', role: 'AGENT' });
            const res = mockResponse();
            authService.registerUser.mockResolvedValue({ user: { id_utilisateur: 6 }, invitationSent: true });

            await register(req, res, mockNext);

            expect(authService.registerUser).toHaveBeenCalledWith('test@example.com', 'Test', 'test', 'AGENT');
            expect(authService.registerUser.mock.calls[0]).not.toContain('choisiParAdmin');
        });
    });

    describe('activateAccount', () => {
        it('requires a token and a new password (400)', async () => {
            const req = mockRequest({ email: 'victime@example.com', newPassword: 'nouveauMdp1' });
            const res = mockResponse();

            await activateAccount(req, res, mockNext);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(authService.activateAccount).not.toHaveBeenCalled();
        });

        it('passes only the token and the new password, never the body email', async () => {
            const req = mockRequest({ email: 'victime@example.com', token: 'jeton', newPassword: 'nouveauMdp1' });
            const res = mockResponse();
            authService.activateAccount.mockResolvedValue({ message: 'Compte activé avec succès' });

            await activateAccount(req, res, mockNext);

            expect(authService.activateAccount).toHaveBeenCalledWith('jeton', 'nouveauMdp1');
            expect(res.json).toHaveBeenCalledWith({ message: 'Compte activé avec succès' });
        });
    });

    describe('login', () => {
        it('should login a user and return tokens', async () => {
            const req = mockRequest({ email: 'test@example.com', password: 'password' });
            const res = mockResponse();
            const serviceResult = { accessToken: 'access', refreshToken: 'refresh', user: {} };
            authService.loginUser.mockResolvedValue(serviceResult);
            
            await login(req, res, mockNext);

            expect(authService.loginUser).toHaveBeenCalledWith('test@example.com', 'password', undefined);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                token: 'access',
            }));
        });
    });

    describe('getProfile', () => {
        it('should return user profile', async () => {
            const req = mockRequest({}, { id: 1 });
            const res = mockResponse();
            const user = { id: 1, email: 'test@example.com' };
            authService.getUserById.mockResolvedValue(user);

            await getProfile(req, res, mockNext);
            
            expect(authService.getUserById).toHaveBeenCalledWith(1);
            expect(res.json).toHaveBeenCalledWith({ data: user });
        });
    });

    describe('updateProfile', () => {
        it('should update user profile', async () => {
            const req = mockRequest({ prenom: 'new' }, { id: 1 });
            const res = mockResponse();
            const updatedUser = { id: 1, prenom: 'new' };
            userService.updateProfile.mockResolvedValue(updatedUser);

            await updateProfile(req, res, mockNext);

            expect(userService.updateProfile).toHaveBeenCalledWith(1, { prenom: 'new' });
            expect(res.json).toHaveBeenCalledWith({ message: 'Profile updated', data: updatedUser });
        });
    });

    describe('changePassword', () => {
        it('should change user password', async () => {
            const req = mockRequest({ oldPassword: 'old', newPassword: 'new' }, { id: 1 });
            const res = mockResponse();
            const result = { message: 'Password changed successfully' };
            userService.changePassword.mockResolvedValue(result);

            await changePassword(req, res, mockNext);

            expect(userService.changePassword).toHaveBeenCalledWith(1, 'old', 'new');
            expect(res.json).toHaveBeenCalledWith(result);
        });
    });
    
    describe('getProfileWithStats', () => {
        it('should return user profile with stats', async () => {
            const req = mockRequest({}, { id: 1 });
            const res = mockResponse();
            const user = { id: 1, email: 'test@example.com', badge_count: 3 };
            userService.getProfileWithStats.mockResolvedValue(user);

            await getProfileWithStats(req, res, mockNext);
            
            expect(userService.getProfileWithStats).toHaveBeenCalledWith(1);
            expect(res.json).toHaveBeenCalledWith({ data: user });
        });
    });
});
