const express = require('express');
const router = express.Router();
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkAnyPrivilege } = require('../middlewares/role.middleware');
const controller = require('../controllers/sales.controller');

router.get('/all', verifyAccessToken, checkAnyPrivilege(['txn_sales_list', 'txn_cancelled_sales', 'txn_sales', 'txn_quick_sales'], 'view'), controller.getAllSales);
router.post('/', verifyAccessToken, checkAnyPrivilege(['txn_sales', 'txn_quick_sales'], 'add'), controller.createSale);
router.get('/products/:deptId', verifyAccessToken, checkAnyPrivilege(['txn_sales', 'txn_quick_sales', 'txn_sales_list'], 'view'), controller.getProductsByDepartment);
router.get('/saleproduct', verifyAccessToken, checkAnyPrivilege(['txn_sales', 'txn_quick_sales', 'txn_sales_list'], 'view'), controller.getSalesProducts);
router.get('/next-invoice', verifyAccessToken, checkAnyPrivilege(['txn_sales', 'txn_quick_sales'], 'view'), controller.getNextInvoiceNo);
router.get('/stock/department/:deptId', verifyAccessToken, checkAnyPrivilege(['txn_sales', 'txn_quick_sales', 'txn_sales_list'], 'view'), controller.getDepartmentStock);
router.get('/:id', verifyAccessToken, checkAnyPrivilege(['txn_sales_list', 'txn_cancelled_sales', 'txn_sales', 'txn_quick_sales'], 'view'), controller.getSaleById);
router.put('/cancel/:id', verifyAccessToken, checkAnyPrivilege(['txn_sales_list', 'txn_sales'], 'delete'), controller.cancelSale);

module.exports = router;