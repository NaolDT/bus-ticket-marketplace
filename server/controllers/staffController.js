const bcrypt = require('bcryptjs');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const httpError = require('../utils/httpError');
const { requireStrings } = require('../utils/validate');

function serializeStaff(s) {
  return {
    id: s._id,
    fullName: s.fullName,
    phone: s.phone,
    email: s.email,
    role: s.role,
    isActive: s.isActive,
    createdAt: s.createdAt,
  };
}

async function createStaff(req, res) {
  requireStrings(req.body, ['fullName', 'phone', 'password']);
  const { fullName, phone, email, password } = req.body;

  if (password.length < 8) {
    throw httpError(400, 'Password must be at least 8 characters');
  }

  const existingPhone = await User.findOne({ phone }).setOptions({ skipTenantScope: true });
  if (existingPhone) {
    throw httpError(409, 'A user with this phone number already exists');
  }

  const passwordHash = await bcrypt.hash(password, await bcrypt.genSalt(10));

  const staff = await User.create({
    tenantId: req.tenant._id,
    role: 'STAFF',
    fullName: fullName.trim(),
    phone: phone.trim(),
    email: email ? email.trim().toLowerCase() : undefined,
    passwordHash,
  });

  res.status(201).json({
    message: 'Staff member created successfully',
    staff: serializeStaff(staff),
  });
}

async function listStaff(req, res) {
  const staff = await User.find({ role: 'STAFF' }).sort({ createdAt: -1 });
  res.json({
    count: staff.length,
    staff: staff.map(serializeStaff),
  });
}

async function deactivateStaff(req, res) {
  const staff = await User.findOne({ _id: req.params.id, role: 'STAFF' });
  if (!staff) {
    throw httpError(404, 'Staff member not found');
  }

  staff.isActive = false;
  await staff.save();

  await RefreshToken.updateMany(
    { userId: staff._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  res.json({ message: 'Staff member deactivated', staff: serializeStaff(staff) });
}

async function reactivateStaff(req, res) {
  const staff = await User.findOne({ _id: req.params.id, role: 'STAFF' });
  if (!staff) {
    throw httpError(404, 'Staff member not found');
  }

  staff.isActive = true;
  await staff.save();

  res.json({ message: 'Staff member reactivated', staff: serializeStaff(staff) });
}

module.exports = { createStaff, listStaff, deactivateStaff, reactivateStaff };
