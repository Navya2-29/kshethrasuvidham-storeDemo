const express = require('express');
const router = express.Router();

const categoryController = require('../controllers/category.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege, checkAnyPrivilege } = require('../middlewares/role.middleware');

// GET all categories
router.get(
  '/',
  verifyAccessToken,
  checkAnyPrivilege(['master_category', 'master_product', 'report_sales', 'report_item_sales', 'report_purchase'], 'view'),
  categoryController.getAllCategories
);

router.get('/next-code', verifyAccessToken, categoryController.getNextCategoryCode);

// CREATE category
router.post(
  '/',
  verifyAccessToken,
  checkPrivilege('master_category', 'add'),
  categoryController.createCategory
);

// UPDATE category
router.put(
  '/:id',
  verifyAccessToken,
  checkPrivilege('master_category', 'edit'),
  categoryController.updateCategory
);

// DELETE category (soft delete)
router.delete(
  '/:id',
  verifyAccessToken,
  checkPrivilege('master_category', 'delete'),
  categoryController.deleteCategory
);

module.exports = router;
