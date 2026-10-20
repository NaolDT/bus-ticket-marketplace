require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../config/db');
const User = require('../models/User');

async function seed() {
  await connectDB();

  const existing = await User.findOne({ role: 'SUPER_ADMIN' }).setOptions({ skipTenantScope: true });
  if (existing) {
    console.log('A Super Admin already exists. Aborting to avoid duplicates.');
    process.exit(0);
  }

  const passwordHash = await bcrypt.hash('ChangeThisPassword123!', await bcrypt.genSalt(10));

  const superAdmin = await User.create({
    role: 'SUPER_ADMIN',
    fullName: 'Platform Super Admin',
    phone: '+251900000000',
    email: 'admin@bustickets.et',
    passwordHash,
  });

  console.log('Super Admin created:', superAdmin.phone);
  process.exit(0);
}

seed();