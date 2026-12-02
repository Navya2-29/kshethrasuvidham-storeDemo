const router = require("express").Router();
const controller = require("../controllers/user.controller");
const {
  verifyAccessToken
} = require("../middlewares/auth.middleware");
const { checkPrivilege } = require("../middlewares/role.middleware");

router.get(
  "/",
  verifyAccessToken,
  controller.getAllUsers
);

router.get(
  "/:id",
  verifyAccessToken,
  checkPrivilege("master_user", "view"),
  controller.getUserById
);

router.post(
  "/",
  verifyAccessToken,
  checkPrivilege("master_user", "add"),
  controller.createUser
);

router.put(
  "/:id",
  verifyAccessToken,
  checkPrivilege("master_user", "edit"),
  controller.updateUser
);

router.delete(
  "/status/:id",
  verifyAccessToken,
  checkPrivilege("master_user", "delete"),
  controller.deleteUser
);
router.post(
  "/change-password/:id",
  verifyAccessToken,
  controller.changePassword
);

module.exports = router;