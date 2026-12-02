const express = require('express');
const router = express.Router();
const supplierController = require('../controllers/supplier.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege } = require('../middlewares/role.middleware');
// List all suppliers - any logged-in user
router.get('/', verifyAccessToken, supplierController.getAllSuppliers);

// Add new supplier
router.post(
  '/',
  verifyAccessToken,
  checkPrivilege('master_supplier', 'add'),
  supplierController.createSupplier
);

// Update supplier
router.put(
  '/:id',
  verifyAccessToken,
  checkPrivilege('master_supplier', 'edit'),
  supplierController.updateSupplier
);

// Delete supplier
router.delete(
  '/:id',
  verifyAccessToken,
  checkPrivilege('master_supplier', 'delete'),
  supplierController.deleteSupplier
);

module.exports = router;
