const db = require("../config/db.config");
const { FEATURES, FEATURE_MAP } = require("../config/features.config");

async function buildPrivilegesMap(userId, roleName) {
  const [rows] = await db.query(
    `SELECT feature_key, can_view, can_add, can_edit, can_delete
     FROM user_privileges
     WHERE user_id = ?`,
    [userId]
  );

  const isSuperAdmin = roleName === "SUPER_ADMIN";
  const hasAnyEnabledRow = rows.some(
    (r) =>
      Boolean(r.can_view) ||
      Boolean(r.can_add) ||
      Boolean(r.can_edit) ||
      Boolean(r.can_delete)
  );
  const isUnrestrictedAdmin = roleName === "ADMIN" && !hasAnyEnabledRow;
  const rowMap = new Map(rows.map((r) => [r.feature_key, r]));

  const privileges = {};
  for (const feature of FEATURES) {
    if (isSuperAdmin || isUnrestrictedAdmin) {
      privileges[feature.key] = {
        view: feature.actions.includes("view"),
        add: feature.actions.includes("add"),
        edit: feature.actions.includes("edit"),
        delete: feature.actions.includes("delete"),
      };
      continue;
    }

    const saved = rowMap.get(feature.key);
    const add = feature.actions.includes("add") && Boolean(saved?.can_add);
    const edit = feature.actions.includes("edit") && Boolean(saved?.can_edit);
    const del = feature.actions.includes("delete") && Boolean(saved?.can_delete);
    const view =
      feature.actions.includes("view") &&
      (Boolean(saved?.can_view) || add || edit || del);

    privileges[feature.key] = {
      view,
      add,
      edit,
      delete: del,
    };
  }

  return privileges;
}

exports.buildPrivilegesMap = buildPrivilegesMap;

function hasAnyPrivilegeEnabled(items) {
  if (!Array.isArray(items)) return false;
  return items.some(
    (item) =>
      item &&
      FEATURE_MAP[item.feature_key] &&
      (Boolean(item.can_view) ||
        Boolean(item.can_add) ||
        Boolean(item.can_edit) ||
        Boolean(item.can_delete))
  );
}

exports.hasAnyPrivilegeEnabled = hasAnyPrivilegeEnabled;

async function upsertPrivilegesForUser(conn, userId, items, updatedBy) {
  const incomingMap = new Map();
  for (const item of items || []) {
    if (item && FEATURE_MAP[item.feature_key]) {
      incomingMap.set(item.feature_key, item);
    }
  }

  await conn.query(`DELETE FROM user_privileges WHERE user_id = ?`, [userId]);

  for (const feature of FEATURES) {
    const entry = incomingMap.get(feature.key) || {};
    const canAdd = feature.actions.includes("add") && Boolean(entry.can_add) ? 1 : 0;
    const canEdit = feature.actions.includes("edit") && Boolean(entry.can_edit) ? 1 : 0;
    const canDelete = feature.actions.includes("delete") && Boolean(entry.can_delete) ? 1 : 0;
    const canView =
      feature.actions.includes("view") &&
      (Boolean(entry.can_view) || canAdd || canEdit || canDelete)
        ? 1
        : 0;

    await conn.query(
      `INSERT INTO user_privileges (
         user_id, feature_key, can_view, can_add, can_edit, can_delete, updated_by, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, GETDATE())`,
      [
        userId,
        feature.key,
        canView,
        canAdd,
        canEdit,
        canDelete,
        updatedBy || null,
      ]
    );
  }
}

exports.upsertPrivilegesForUser = upsertPrivilegesForUser;

// GET /api/privileges/features
exports.getFeatureCatalog = async (req, res) => {
  res.json({ features: FEATURES });
};

// GET /api/privileges/my
exports.getMyPrivileges = async (req, res) => {
  try {
    const privileges = await buildPrivilegesMap(req.user.id, req.user.role);
    res.json({
      role: req.user.role,
      privileges,
    });
  } catch (err) {
    console.error("GET MY PRIVILEGES ERROR:", err);
    res.status(500).json({ message: "Failed to fetch user privileges" });
  }
};

// GET /api/privileges/:userId
exports.getUserPrivileges = async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    const [userRows] = await db.query(
      `SELECT u.id, u.username, r.role_name
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.id = ?`,
      [userId]
    );

    if (!userRows.length) {
      return res.status(404).json({ message: "User not found" });
    }

    const targetUser = userRows[0];
    const privMap = await buildPrivilegesMap(targetUser.id, targetUser.role_name);

    const features = FEATURES.map((f) => ({
      key: f.key,
      label: f.label,
      group: f.group,
      actions: f.actions,
      can_view: privMap[f.key].view,
      can_add: privMap[f.key].add,
      can_edit: privMap[f.key].edit,
      can_delete: privMap[f.key].delete,
    }));

    res.json({
      user: targetUser,
      features,
    });
  } catch (err) {
    console.error("GET USER PRIVILEGES ERROR:", err);
    res.status(500).json({ message: "Failed to load user privileges" });
  }
};

// PUT /api/privileges/:userId
exports.saveUserPrivileges = async (req, res) => {
  const userId = Number(req.params.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ message: "Invalid user ID" });
  }

  const items = Array.isArray(req.body?.privileges) ? req.body.privileges : null;
  if (!items) {
    return res.status(400).json({ message: "privileges array is required" });
  }

  const conn = await db.getConnection();
  try {
    const [userRows] = await conn.query(
      `SELECT u.id, u.username, r.role_name
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.id = ?`,
      [userId]
    );

    if (!userRows.length) {
      return res.status(404).json({ message: "User not found" });
    }

    const targetRole = userRows[0].role_name;
    if (targetRole === "SUPER_ADMIN") {
      return res.status(403).json({
        message: "SUPER_ADMIN always retains full system privileges",
      });
    }

    const hasAnyEnabled = hasAnyPrivilegeEnabled(items);
    if (targetRole !== "ADMIN" && !hasAnyEnabled) {
      return res.status(400).json({
        message: "At least one privilege must be selected",
      });
    }

    await conn.beginTransaction();

    if (targetRole === "ADMIN" && !hasAnyEnabled) {
      await conn.query(`DELETE FROM user_privileges WHERE user_id = ?`, [userId]);
    } else {
      await upsertPrivilegesForUser(conn, userId, items, req.user?.id || null);
    }

    await conn.commit();

    const savedMap = await buildPrivilegesMap(userId, userRows[0].role_name);
    res.json({
      message: "User privileges updated successfully",
      user_id: userId,
      privileges: savedMap,
    });
  } catch (err) {
    await conn.rollback();
    console.error("SAVE USER PRIVILEGES ERROR:", err);
    res.status(500).json({ message: "Failed to save user privileges" });
  } finally {
    conn.release();
  }
};
