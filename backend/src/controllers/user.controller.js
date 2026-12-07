const db = require("../config/db.config");
const userService = require("../services/user.service");
const { upsertPrivilegesForUser, buildPrivilegesMap, hasAnyPrivilegeEnabled } = require("./privilege.controller");

function isAdminUser(user) {
  return user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
}

exports.getAllUsers = async (req, res, next) => {
  try {
    const users = await userService.getAllUsers(req.user);

    res.json(users);

  } catch (error) {
    next(error);
  }
};

exports.getUserById = async (req, res, next) => {
  try {
    const user = await userService.getUserById(
      req.user,
      req.params.id
    );

    res.json(user);

  } catch (error) {
    next(error);
  }
};

exports.createUser = async (req, res, next) => {
  try {
    if (isAdminUser(req.user) && req.body?.role_id) {
      const [roleRows] = await db.query(
        `SELECT role_name FROM roles WHERE id = ?`,
        [req.body.role_id]
      );
      const targetRole = String(roleRows[0]?.role_name || "").toUpperCase();
      if (
        targetRole &&
        targetRole !== "SUPER_ADMIN" &&
        targetRole !== "ADMIN" &&
        !hasAnyPrivilegeEnabled(req.body?.privileges)
      ) {
        return res.status(400).json({
          message: "At least one privilege must be selected",
        });
      }
    }

    const created = await userService.createUser(
      req.user,
      req.body
    );

    const newUserId = created?.id;
    const createdRole = String(created?.role_name || "").toUpperCase();
    if (
      newUserId &&
      Array.isArray(req.body?.privileges) &&
      isAdminUser(req.user) &&
      createdRole !== "SUPER_ADMIN" &&
      (createdRole !== "ADMIN" || hasAnyPrivilegeEnabled(req.body.privileges))
    ) {
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        await upsertPrivilegesForUser(conn, newUserId, req.body.privileges, req.user.id);
        await conn.commit();
      } catch (privErr) {
        await conn.rollback();
        throw privErr;
      } finally {
        conn.release();
      }
    }

    res.status(201).json({
      message: "User created successfully",
      id: newUserId
    });

  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      let message = "Duplicate entry found";
      if (error.message.includes("uq_users_email")) {
        message = "Email already exists";
      }
      if (error.message.includes("username")) {
        message = "Username already exists";
      }
      if (error.message.includes("uq_users_mobile")) {
        message = "Mobile number already exists";
      }
      return res.status(400).json({ message });
    }

    if (error.statusCode || error.message) {
      return res.status(error.statusCode || 400).json({ message: error.message });
    }

    next(error);
  }
};

exports.updateUser = async (req, res, next) => {
  try {
    if (isAdminUser(req.user) && req.body?.role_id) {
      const [roleRows] = await db.query(
        `SELECT role_name FROM roles WHERE id = ?`,
        [req.body.role_id]
      );
      const targetRole = String(roleRows[0]?.role_name || "").toUpperCase();
      if (
        targetRole &&
        targetRole !== "SUPER_ADMIN" &&
        targetRole !== "ADMIN" &&
        Array.isArray(req.body?.privileges) &&
        !hasAnyPrivilegeEnabled(req.body.privileges)
      ) {
        return res.status(400).json({
          message: "At least one privilege must be selected",
        });
      }
    }

    await userService.updateUser(
      req.user,
      req.params.id,
      req.body
    );

    let updatedPrivileges;
    if (Array.isArray(req.body?.privileges) && isAdminUser(req.user)) {
      const [roleRows] = await db.query(
        `SELECT r.role_name FROM users u JOIN roles r ON u.role_id = r.id WHERE u.id = ?`,
        [req.params.id]
      );
      const targetRole = String(roleRows[0]?.role_name || "").toUpperCase();
      if (targetRole && targetRole !== "SUPER_ADMIN") {
        const conn = await db.getConnection();
        try {
          await conn.beginTransaction();
          if (targetRole === "ADMIN" && !hasAnyPrivilegeEnabled(req.body.privileges)) {
            await conn.query(`DELETE FROM user_privileges WHERE user_id = ?`, [Number(req.params.id)]);
          } else {
            await upsertPrivilegesForUser(conn, Number(req.params.id), req.body.privileges, req.user.id);
          }
          await conn.commit();
          updatedPrivileges = await buildPrivilegesMap(Number(req.params.id), targetRole);
        } catch (privErr) {
          await conn.rollback();
          throw privErr;
        } finally {
          conn.release();
        }
      }
    }

    res.json({
      message: "User updated successfully",
      privileges: updatedPrivileges
    });

  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      let message = "Duplicate entry found";
      if (error.message.includes("uq_users_email")) {
        message = "Email already exists";
      }
      if (error.message.includes("uq_users_mobile")) {
        message = "Mobile number already exists";
      }
      if (error.message.includes("username")) {
        message = "Username already exists";
      }
      return res.status(400).json({ message });
    }

    if (error.statusCode || error.message) {
      return res.status(error.statusCode || 400).json({ message: error.message });
    }

    next(error);
  }
};

exports.deleteUser = async (req, res, next) => {
  try {
    await userService.deleteUser(
      req.user,
      req.params.id
    );

    res.json({
      message: "User deleted successfully"
    });

  } catch (error) {
    if (error.statusCode || error.message) {
      return res.status(error.statusCode || 400).json({ message: error.message });
    }
    next(error);
  }
};

exports.changePassword = async (req, res, next) => {
  try {

    const result =
      await userService.changePassword(
        req.user,
        req.params.id,
        req.body.password
      );

    res.status(200).json({
      success: true,
      message: "Password changed successfully",
      data: result
    });

  } catch (error) {
    next(error);
  }
};