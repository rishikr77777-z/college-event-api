const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const { User } = require('../models');
const { jwtSecret, jwtExpiresIn, bcryptRounds } = require('../config');
const { ApiError, handler, validate } = require('../utils');
const { authenticate } = require('../middleware/auth');

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8).max(72)
    .regex(/[A-Za-z]/, 'must contain a letter').regex(/\d/, 'must contain a number'),
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });
const sign = (u) => jwt.sign({ sub: u.id, role: u.role }, jwtSecret, { expiresIn: jwtExpiresIn });

// Public sign-up always creates a STUDENT. Admins promote users to organizer/admin.
router.post('/register', handler(async (req, res) => {
  const { name, email, password } = validate(registerSchema, req.body);
  if (await User.findOne({ where: { email } })) throw new ApiError(409, 'Email is already registered');
  const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, bcryptRounds), role: 'student' });
  res.status(201).json({ user: publicUser(user), token: sign(user) });
}));

router.post('/login', handler(async (req, res) => {
  const { email, password } = validate(loginSchema, req.body);
  const user = await User.findOne({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new ApiError(401, 'Invalid email or password');
  res.json({ user: publicUser(user), token: sign(user) });
}));

router.get('/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

module.exports = router;
