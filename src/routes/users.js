const router = require('express').Router();
const { z } = require('zod');
const { User } = require('../models');
const { ApiError, handler, validate, validIdParam } = require('../utils');
const { authenticate, authorize } = require('../middleware/auth');

router.param('id', validIdParam);
router.use(authenticate, authorize('admin'));

router.get('/', handler(async (req, res) => {
  const users = await User.findAll({ attributes: ['id', 'name', 'email', 'role', 'createdAt'], order: [['createdAt', 'DESC']] });
  res.json({ data: users });
}));

router.patch('/:id/role', handler(async (req, res) => {
  const { role } = validate(z.object({ role: z.enum(['student', 'organizer', 'admin']) }), req.body);
  const user = await User.findByPk(req.params.id);
  if (!user) throw new ApiError(404, 'User not found');
  if (user.id === req.user.id) throw new ApiError(400, 'You cannot change your own role');
  await user.update({ role });
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}));

module.exports = router;
