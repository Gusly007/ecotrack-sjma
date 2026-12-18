const jwt = require('jsonwebtoken');
process.env.JWT_SECRET ??= require('node:crypto').randomBytes(32).toString('hex');
global.testAuthToken = jwt.sign({ id_utilisateur: 1, role: 'ADMIN' }, process.env.JWT_SECRET, { expiresIn: '1h' });
