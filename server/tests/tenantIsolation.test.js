const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const User = require('../models/User');
const { tenantStorage } = require('../middleware/tenantContext');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

afterEach(async () => {
  await Tenant.deleteMany({});
  await User.deleteMany({});
});

function runAsTenant(tenantId, fn) {
  return tenantStorage.run({ tenantId }, fn);
}

describe('Tenant isolation', () => {
  it('never returns another tenant\'s users from a plain find() query', async () => {
    const tenantA = await Tenant.create({
      name: 'Selam Bus',
      slug: 'selam-bus',
      contactPhone: '+251911111111',
      contactEmail: 'selam@example.com',
      isActive: true,
    });

    const tenantB = await Tenant.create({
      name: 'Sky Bus',
      slug: 'sky-bus',
      contactPhone: '+251922222222',
      contactEmail: 'sky@example.com',
      isActive: true,
    });

    const userA = await User.create({
      tenantId: tenantA._id,
      role: 'STAFF',
      fullName: 'Abebe Kebede',
      phone: '+251933333333',
      passwordHash: 'irrelevant-for-this-test',
    });

    const userB = await User.create({
      tenantId: tenantB._id,
      role: 'STAFF',
      fullName: 'Selamawit Tesfaye',
      phone: '+251944444444',
      passwordHash: 'irrelevant-for-this-test',
    });

const resultsAsTenantA = await runAsTenant(tenantA._id, () => User.find().exec());

    expect(resultsAsTenantA).toHaveLength(1);
    expect(resultsAsTenantA[0]._id.toString()).toBe(userA._id.toString());
    expect(resultsAsTenantA.some((u) => u._id.toString() === userB._id.toString())).toBe(false);

const resultsAsTenantB = await runAsTenant(tenantB._id, () => User.find().exec());
    expect(resultsAsTenantB).toHaveLength(1);
    expect(resultsAsTenantB[0]._id.toString()).toBe(userB._id.toString());
  });

  it('allows an explicit skipTenantScope query to see across tenants (for Super Admin / search)', async () => {
    const tenantA = await Tenant.create({
      name: 'Selam Bus',
      slug: 'selam-bus-2',
      contactPhone: '+251911111112',
      contactEmail: 'selam2@example.com',
      isActive: true,
    });

    const tenantB = await Tenant.create({
      name: 'Sky Bus',
      slug: 'sky-bus-2',
      contactPhone: '+251922222223',
      contactEmail: 'sky2@example.com',
      isActive: true,
    });

    await User.create({
      tenantId: tenantA._id,
      role: 'STAFF',
      fullName: 'Abebe Kebede',
      phone: '+251933333334',
      passwordHash: 'irrelevant',
    });

    await User.create({
      tenantId: tenantB._id,
      role: 'STAFF',
      fullName: 'Selamawit Tesfaye',
      phone: '+251944444445',
      passwordHash: 'irrelevant',
    });

    const allUsers = await runAsTenant(tenantA._id, () =>
  User.find().setOptions({ skipTenantScope: true }).exec()
);

    expect(allUsers).toHaveLength(2);
  });
});