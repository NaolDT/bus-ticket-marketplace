const { getCurrentTenantId } = require('./tenantContext');

function tenantScopePlugin(schema) {
  schema.pre(/^find/, async function () {
    if (this.getOptions().skipTenantScope) {
      return;
    }

    const tenantId = getCurrentTenantId();
    if (tenantId) {
      this.where({ tenantId });
    }
  });

  schema.pre('save', async function () {
    if (this.isNew && !this.tenantId) {
      const tenantId = getCurrentTenantId();
      if (tenantId) {
        this.tenantId = tenantId;
      }
    }
  });
}

module.exports = tenantScopePlugin;