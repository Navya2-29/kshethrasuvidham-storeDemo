const db = require('../config/db.config');

const ACTION_COLUMNS = {
  view: 'can_view',
  add: 'can_add',
  edit: 'can_edit',
  delete: 'can_delete',
};

exports.allowRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !req.user.role) {
      return res.status(401).json({
        message: 'Unauthorized'
      });
    }

    // SUPER_ADMIN outranks every role check (see role-permissions.js)
    if (req.user.role !== 'SUPER_ADMIN' && !roles.includes(req.user.role)) {
      return res.status(403).json({
        message: 'Forbidden: Access denied'
      });
    }

    next();
  };
};

exports.checkAnyPrivilege = (featureKeys = [], action = 'view') => {
  const column = ACTION_COLUMNS[action];
  if (!column) {
    throw new Error(`Invalid privilege action: ${action}`);
  }
  const keys = Array.isArray(featureKeys) ? featureKeys.filter(Boolean) : [featureKeys];

  return async (req, res, next) => {
    try {
      if (!req.user || !req.user.id) {
        return res.status(401).json({ message: 'Unauthorized' });
      }

      if (req.user.role === 'SUPER_ADMIN') {
        return next();
      }

      // ADMIN retains full access by default when no enabled privileges exist
      if (req.user.role === 'ADMIN') {
        const [anyRows] = await db.query(
          `SELECT TOP 1 1 AS has_rows
           FROM user_privileges
           WHERE user_id = ?
             AND (can_view = 1 OR can_add = 1 OR can_edit = 1 OR can_delete = 1)`,
          [req.user.id]
        );
        if (!anyRows.length) {
          return next();
        }
      }

      if (!keys.length) {
        return res.status(403).json({
          message: `Forbidden: You do not have permission to ${action} this feature`,
        });
      }

      const [allowedRows] = await db.query(
        `SELECT TOP 1 1 AS allowed
         FROM user_privileges
         WHERE user_id = ? AND feature_key IN (?) AND ${column} = 1`,
        [req.user.id, keys]
      );

      if (!allowedRows.length) {
        return res.status(403).json({
          message: `Forbidden: You do not have permission to ${action} this feature`,
        });
      }

      next();
    } catch (err) {
      console.error('CHECK PRIVILEGE ERROR:', err);
      res.status(500).json({ message: 'Server error checking privileges' });
    }
  };
};

exports.checkPrivilege = (featureKey, action = 'view') => {
  return exports.checkAnyPrivilege([featureKey], action);
};