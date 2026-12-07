const express = require('express');
const router = express.Router();
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege, checkAnyPrivilege } = require('../middlewares/role.middleware');

const canViewPurchaseReport = checkAnyPrivilege(['report_purchase', 'report_purchase_bill'], 'view');
const canViewSalesReport = checkAnyPrivilege(['report_sales', 'report_sales_bill'], 'view');
const canViewPurchaseReturnReport = checkAnyPrivilege(['report_purchase_return', 'txn_purchase_return'], 'view');
const canViewItemSalesReport = checkPrivilege('report_item_sales', 'view');
const canViewUserSalesReport = checkAnyPrivilege(['report_user_sales', 'report_item_sales', 'report_sales'], 'view');

const purchaseReportController = require('../controllers/purchasereport.controller');
const salesReportController = require('../controllers/salesreport.controller');
const stockReportController = require('../controllers/reportAllstock.controller');
const stockTransferReportController = require('../controllers/stocktransferreport.controller');

// =========================================================================
// 1. Purchase Report: /api/report/purchasereport & /api/report/purchase-report
// =========================================================================
router.get('/purchasereport', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseReport);
router.post('/purchasereport', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseReport);
router.get('/purchase-report', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseReport);
router.post('/purchase-report', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseReport);

// Purchase Bill Report (New): /api/report/purchasebillreport & /api/report/purchase-bill-report
router.get('/purchasebillreport', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseBillReport || purchaseReportController.getPurchaseReport);
router.post('/purchasebillreport', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseBillReport || purchaseReportController.getPurchaseReport);
router.get('/purchase-bill-report', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseBillReport || purchaseReportController.getPurchaseReport);
router.post('/purchase-bill-report', verifyAccessToken, canViewPurchaseReport, purchaseReportController.getPurchaseBillReport || purchaseReportController.getPurchaseReport);

// =========================================================================
// 2. Sales Report: /api/report/salesreport & /api/report/sales-report
// =========================================================================
router.get('/salesreport', verifyAccessToken, canViewSalesReport, salesReportController.getSalesReport);
router.post('/salesreport', verifyAccessToken, canViewSalesReport, salesReportController.getSalesReport);
router.get('/sales-report', verifyAccessToken, canViewSalesReport, salesReportController.getSalesReport);
router.post('/sales-report', verifyAccessToken, canViewSalesReport, salesReportController.getSalesReport);

// Sales Bill Report (New): /api/report/salesbillreport & /api/report/sales-bill-report
router.get('/salesbillreport', verifyAccessToken, canViewSalesReport, salesReportController.getSalesBillReport || salesReportController.getSalesReport);
router.post('/salesbillreport', verifyAccessToken, canViewSalesReport, salesReportController.getSalesBillReport || salesReportController.getSalesReport);
router.get('/sales-bill-report', verifyAccessToken, canViewSalesReport, salesReportController.getSalesBillReport || salesReportController.getSalesReport);
router.post('/sales-bill-report', verifyAccessToken, canViewSalesReport, salesReportController.getSalesBillReport || salesReportController.getSalesReport);

// =========================================================================
// 3. Purchase Return Report: /api/report/purchasereturnreport & /api/report/purchase-return-report
// =========================================================================
router.get('/purchasereturnreport', verifyAccessToken, canViewPurchaseReturnReport, purchaseReportController.getPurchaseReturnReport);
router.post('/purchasereturnreport', verifyAccessToken, canViewPurchaseReturnReport, purchaseReportController.getPurchaseReturnReport);
router.get('/purchase-return-report', verifyAccessToken, canViewPurchaseReturnReport, purchaseReportController.getPurchaseReturnReport);
router.post('/purchase-return-report', verifyAccessToken, canViewPurchaseReturnReport, purchaseReportController.getPurchaseReturnReport);

// =========================================================================
// 4. Item-Wise Sales Report: /api/report/itemwisesalesreport & /api/report/item-wise-sales-report
// =========================================================================
router.get('/itemwisesalesreport', verifyAccessToken, canViewItemSalesReport, salesReportController.getItemWiseSalesReport);
router.post('/itemwisesalesreport', verifyAccessToken, canViewItemSalesReport, salesReportController.getItemWiseSalesReport);
router.get('/item-wise-sales-report', verifyAccessToken, canViewItemSalesReport, salesReportController.getItemWiseSalesReport);
router.post('/item-wise-sales-report', verifyAccessToken, canViewItemSalesReport, salesReportController.getItemWiseSalesReport);

// =========================================================================
// 4b. User-Wise Sales Report: /api/report/userwisesalesreport & /api/report/user-wise-sales-report
// =========================================================================
router.get('/userwisesalesreport', verifyAccessToken, canViewUserSalesReport, salesReportController.getUserWiseSalesReport);
router.post('/userwisesalesreport', verifyAccessToken, canViewUserSalesReport, salesReportController.getUserWiseSalesReport);
router.get('/user-wise-sales-report', verifyAccessToken, canViewUserSalesReport, salesReportController.getUserWiseSalesReport);
router.post('/user-wise-sales-report', verifyAccessToken, canViewUserSalesReport, salesReportController.getUserWiseSalesReport);

// =========================================================================
// 5. Product-Wise Purchase Report: /api/report/productwisepurchasereport
// =========================================================================
router.get('/productwisepurchasereport', verifyAccessToken, purchaseReportController.getProductWisePurchaseReport);
router.post('/productwisepurchasereport', verifyAccessToken, purchaseReportController.getProductWisePurchaseReport);
router.get('/product-wise-purchase-report', verifyAccessToken, purchaseReportController.getProductWisePurchaseReport);
router.post('/product-wise-purchase-report', verifyAccessToken, purchaseReportController.getProductWisePurchaseReport);

// =========================================================================
// 6. Stock Report: /api/report/stockreport & /api/report/stock-report
// =========================================================================
router.get('/stockreport', verifyAccessToken, stockReportController.getStockReport);
router.get('/stock-report', verifyAccessToken, stockReportController.getStockReport);

// =========================================================================
// 7. Stock Transfer Report by Product: /api/report/stocktransferreport/:id
// =========================================================================
router.get('/stocktransferreport/:id', verifyAccessToken, stockTransferReportController.getAvailableStockByProduct);
router.get('/stock-transfer-report/:id', verifyAccessToken, stockTransferReportController.getAvailableStockByProduct);

// Backward compatibility convenience aliases
router.post('/item-wise', verifyAccessToken, salesReportController.getItemWiseSalesReport);
router.get('/item-wise', verifyAccessToken, salesReportController.getItemWiseSalesReport);
router.post('/product-wise', verifyAccessToken, purchaseReportController.getProductWisePurchaseReport);
router.get('/product-wise', verifyAccessToken, purchaseReportController.getProductWisePurchaseReport);

module.exports = router;
