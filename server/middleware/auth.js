const jwt = require('jsonwebtoken');
const User = require('../models/User');

async function protect(req, res, next) {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Not authorized, no token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.userId).setOptions({ skipTenantScope: true });

    if (!user) {
      return res.status(401).json({ error: 'Not authorized, user no longer exists' });
    }

    if (user.isActive === false) {
      return res.status(403).json({ error: 'Your account has been deactivated' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Not authorized, invalid or expired token' });
  }
}

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden: insufficient role permissions' });
    }
    next();
  };
}

function requireTenantMember(req, res, next) {
  const userTenantId = req.user && req.user.tenantId ? req.user.tenantId.toString() : null;

  if (!userTenantId || !req.tenant || userTenantId !== req.tenant._id.toString()) {
    return res.status(403).json({ error: 'Forbidden: you do not belong to this operator' });
  }

  next();
}

module.exports = { protect, authorize, requireTenantMember };
