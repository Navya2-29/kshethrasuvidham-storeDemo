const express = require('express');
const router = express.Router();

const stockController = require('../controllers/stockTransfer.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege, checkAnyPrivilege } = require('../middlewares/role.middleware');

router.get('/:productId', verifyAccessToken, checkAnyPrivilege(['txn_stock_transfer', 'master_product'], 'view'), stockController.getProductStock);
router.post('/transfer', verifyAccessToken, checkPrivilege('txn_stock_transfer', 'add'), stockController.transferStock);
module.exports = router;