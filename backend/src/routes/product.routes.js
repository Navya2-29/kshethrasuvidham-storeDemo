const express = require('express');
const router = express.Router();

const productController = require('../controllers/product.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege } = require('../middlewares/role.middleware');

// List products
router.get(
  '/',
  verifyAccessToken,
  productController.getAllProducts
);

router.get('/next-code', verifyAccessToken, productController.getNextProductCode);

// productbycode
router.get('/by-code/:code',verifyAccessToken,productController.productByCode);

// Full report (active + inactive) for PDF/Excel bulk export
router.get('/report', verifyAccessToken, productController.getProductsReport);

// Add product
router.post(
  '/',
  verifyAccessToken,
  checkPrivilege('master_product', 'add'),
  productController.createProduct
);

// Update product
router.put(
  '/:id',
  verifyAccessToken,
  checkPrivilege('master_product', 'edit'),
  productController.updateProduct
);

// Delete product
router.delete(
  '/:id',
  verifyAccessToken,
  checkPrivilege('master_product', 'delete'),
  productController.deleteProduct
);

module.exports = router;
