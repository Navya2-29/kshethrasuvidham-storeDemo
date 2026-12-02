const express = require('express');
const router = express.Router();

const dashboardController = require('../controllers/dashboard.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege } = require('../middlewares/role.middleware');

// Dashboard API
router.get('/', verifyAccessToken, checkPrivilege('dashboard', 'view'), dashboardController.getDashboard);

module.exports = router;