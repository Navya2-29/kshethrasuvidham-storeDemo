const express = require("express");
const router = express.Router();
const damageCtrl = require("../controllers/damage.controller");
const { verifyAccessToken } = require("../middlewares/auth.middleware");
const { checkPrivilege } = require("../middlewares/role.middleware");

router.get("/", verifyAccessToken, checkPrivilege("txn_damage", "view"), damageCtrl.getAllDamageRecords);
router.post("/", verifyAccessToken, checkPrivilege("txn_damage", "add"), damageCtrl.createDamageRecord);
router.delete("/:id", verifyAccessToken, checkPrivilege("txn_damage", "delete"), damageCtrl.deleteDamageRecord);

module.exports = router;
