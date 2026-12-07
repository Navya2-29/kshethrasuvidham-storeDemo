const express = require('express');
const router = express.Router();
const controller = require('../controllers/salesreport.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege, checkAnyPrivilege } = require('../middlewares/role.middleware');

const canViewSalesReport = checkAnyPrivilege(['report_sales', 'report_sales_bill'], 'view');
const canViewItemSales = checkPrivilege('report_item_sales', 'view');
const canViewUserSales = checkAnyPrivilege(['report_user_sales', 'report_item_sales', 'report_sales'], 'view');

router.get('/', verifyAccessToken, canViewSalesReport, controller.getSalesReport);
router.post('/', verifyAccessToken, canViewSalesReport, controller.getSalesReport);
router.get('/salesreport', verifyAccessToken, canViewSalesReport, controller.getSalesReport);
router.post('/salesreport', verifyAccessToken, canViewSalesReport, controller.getSalesReport);
router.get('/sales-report', verifyAccessToken, canViewSalesReport, controller.getSalesReport);
router.post('/sales-report', verifyAccessToken, canViewSalesReport, controller.getSalesReport);
router.get('/item-wise', verifyAccessToken, canViewItemSales, controller.getItemWiseSalesReport);
router.post('/item-wise', verifyAccessToken, canViewItemSales, controller.getItemWiseSalesReport);
router.get('/itemwisesalesreport', verifyAccessToken, canViewItemSales, controller.getItemWiseSalesReport);
router.post('/itemwisesalesreport', verifyAccessToken, canViewItemSales, controller.getItemWiseSalesReport);
router.get('/user-wise', verifyAccessToken, canViewUserSales, controller.getUserWiseSalesReport);
router.post('/user-wise', verifyAccessToken, canViewUserSales, controller.getUserWiseSalesReport);
router.get('/userwisesalesreport', verifyAccessToken, canViewUserSales, controller.getUserWiseSalesReport);
router.post('/userwisesalesreport', verifyAccessToken, canViewUserSales, controller.getUserWiseSalesReport);

module.exports = router;
