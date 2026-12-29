const AuditLog = require('../models/AuditLog');

async function recordAudit({
  actor,
  action,
  targetType,
  targetId,
  tenantId = null,
  before = null,
  after = null,
  reason = null,
}) {
  if (!actor || !actor._id) return null;

  return AuditLog.create({
    actorId: actor._id,
    actorRole: actor.role || 'UNKNOWN',
    action,
    targetType,
    targetId: String(targetId),
    tenantId,
    before,
    after,
    reason,
  });
}

module.exports = { recordAudit };
