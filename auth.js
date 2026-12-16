const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config');
const { User } = require('../models');
const { ApiError, handler } = require('../utils');

const authenticate = handler(async (req, res, next) => {
  const [type, token] = (req.headers.authorization || '').split(' ');
  if (type !== 'Bearer' || !token) throw new ApiError(401, 'Authentication required');
  let payload;
  try { payload = jwt.verify(token, jwtSecret); } catch { throw new ApiError(401, 'Invalid or expired token'); }
  const user = await User.findByPk(payload.sub);
  if (!user) throw new ApiError(401, 'User no longer exists');
  req.user = user;
  next();
});

const authorize = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : next(new ApiError(403, `Requires role: ${roles.join(' or ')}`));

module.exports = { authenticate, authorize };
