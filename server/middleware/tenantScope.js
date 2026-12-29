const { getCurrentTenantId } = require('./tenantContext');

function tenantScopePlugin(schema, options = {}) {
  const strict = options.strict === true;

  // Query middleware: find, findOne, findOneAndUpdate, findOneAndDelete, findOneAndReplace
  schema.pre(/^find/, async function () {
    if (this.getOptions().skipTenantScope) {
      return;
    }

    const tenantId = getCurrentTenantId();

    if (tenantId) {
      this.where({ tenantId });
    } else if (strict) {
      throw new Error('Tenant context missing: query blocked on a tenant-owned model');
    }
  });

  // Query middleware: countDocuments, delete, update
  schema.pre(['countDocuments', 'deleteMany', 'deleteOne', 'updateMany', 'updateOne'], async function () {
    if (this.getOptions().skipTenantScope) {
      return;
    }

    const tenantId = getCurrentTenantId();

    if (tenantId) {
      this.where({ tenantId });
    } else if (strict) {
      throw new Error('Tenant context missing: query blocked on a tenant-owned model');
    }
  });

  // Prevent client from mutating tenantId in update queries (MT-06)
  schema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], function () {
    const update = this.getUpdate();
    if (update) {
      delete update.tenantId;
      if (update.$set) {
        delete update.$set.tenantId;
      }
    }
  });

  // 'validate' (not 'save') because Mongoose validates BEFORE user-defined save hooks run,
  // so a required tenantId must be stamped before validation happens.
  schema.pre('validate', async function () {
    if (this.isNew && !this.tenantId) {
      const tenantId = getCurrentTenantId();

      if (tenantId) {
        this.tenantId = tenantId;
      } else if (strict) {
        throw new Error('Tenant context missing: document cannot be saved without a tenant');
      }
    }
  });
}

module.exports = tenantScopePlugin;
