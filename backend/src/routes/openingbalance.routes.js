const express = require('express');
const router = express.Router();
const controller = require('../controllers/openingbalance.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege } = require('../middlewares/role.middleware');

router.post('/create', verifyAccessToken, checkPrivilege('txn_opening', 'add'), controller.createOpening);
router.get('/list', verifyAccessToken, checkPrivilege('txn_opening', 'view'), controller.getOpenings);

// Update Opening
router.put(
  "/update/:id",
  verifyAccessToken,
  checkPrivilege('txn_opening', 'edit'),
  controller.updateOpening
);

// Delete Opening (Soft Delete)
router.delete(
  "/delete/:id",
  verifyAccessToken,
  checkPrivilege('txn_opening', 'delete'),
  controller.deleteOpening
);

module.exports = router;
