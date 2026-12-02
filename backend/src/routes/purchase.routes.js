const router = require("express").Router();
const purchaseCtrl = require("../controllers/purchase.controller");
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege, checkAnyPrivilege } = require('../middlewares/role.middleware');

// router.get("/next-number", purchaseCtrl.getNextPurchaseNo);
router.post('/', verifyAccessToken, checkPrivilege('txn_purchase', 'add'), purchaseCtrl.createPurchase);
router.get("/allpurchase", verifyAccessToken, checkAnyPrivilege(['txn_purchase', 'txn_purchase_return'], 'view'), purchaseCtrl.getAllPurchases);
router.post('/update/:id', verifyAccessToken, checkPrivilege('txn_purchase', 'edit'), purchaseCtrl.updatePurchase);
router.post('/cancel/:id', verifyAccessToken, checkPrivilege('txn_purchase', 'delete'), purchaseCtrl.cancelPurchase);
router.get('/:id', verifyAccessToken, checkAnyPrivilege(['txn_purchase', 'txn_purchase_return'], 'view'), purchaseCtrl.getPurchaseById);
module.exports = router;
