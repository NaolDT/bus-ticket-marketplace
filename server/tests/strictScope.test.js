const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const tenantScopePlugin = require('../middleware/tenantScope');
const { tenantStorage } = require('../middleware/tenantContext');

const widgetSchema = new mongoose.Schema({
  tenantId: { type: mongoose.Schema.Types.ObjectId, required: true },
  label: String,
});
widgetSchema.plugin(tenantScopePlugin, { strict: true });
const Widget = mongoose.model('Widget', widgetSchema);

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

afterEach(async () => {
  await Widget.deleteMany({}).setOptions({ skipTenantScope: true });
});

describe('Strict tenant scope (fail-closed)', () => {
  it('rejects a find() that runs without any tenant context', async () => {
    await expect(Widget.find().exec()).rejects.toThrow('Tenant context missing');
  });

  it('rejects countDocuments, deleteMany, and updateMany without any tenant context', async () => {
    await expect(Widget.countDocuments().exec()).rejects.toThrow('Tenant context missing');
    await expect(Widget.deleteMany({}).exec()).rejects.toThrow('Tenant context missing');
    await expect(Widget.updateMany({}, { label: 'x' }).exec()).rejects.toThrow('Tenant context missing');
  });

  it('rejects creating a document without tenant context', async () => {
    await expect(Widget.create({ label: 'orphan' })).rejects.toThrow('Tenant context missing');
  });

  it('stamps tenantId on create and filters finds inside a tenant context', async () => {
    const tenantA = new mongoose.Types.ObjectId();
    const tenantB = new mongoose.Types.ObjectId();

    const widgetA = await tenantStorage.run({ tenantId: tenantA }, () =>
      Widget.create({ label: 'belongs to A' })
    );
    await tenantStorage.run({ tenantId: tenantB }, () => Widget.create({ label: 'belongs to B' }));

    expect(widgetA.tenantId.toString()).toBe(tenantA.toString());

    const seenByA = await tenantStorage.run({ tenantId: tenantA }, () => Widget.find().exec());

    expect(seenByA).toHaveLength(1);
    expect(seenByA[0].label).toBe('belongs to A');
  });

  it('still allows an explicit skipTenantScope query', async () => {
    const results = await Widget.find().setOptions({ skipTenantScope: true }).exec();
    expect(Array.isArray(results)).toBe(true);
  });
});
