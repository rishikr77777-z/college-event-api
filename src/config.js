require('dotenv').config();
const env = process.env;
const isProd = env.NODE_ENV === 'production';
if (isProd && (!env.JWT_SECRET || env.JWT_SECRET === 'change-me-in-production')) {
  throw new Error('JWT_SECRET must be set to a strong random value in production');
}
module.exports = {
  isProd,
  isTest: env.NODE_ENV === 'test',
  port: Number(env.PORT) || 3000,
  jwtSecret: env.JWT_SECRET || 'dev-only-secret',
  jwtExpiresIn: env.JWT_EXPIRES_IN || '1d',
  bcryptRounds: Number(env.BCRYPT_ROUNDS) || 12,
  corsOrigin: (env.CORS_ORIGIN || '*').split(',').map((s) => s.trim()),
};
