const express = require('express');
const router = express.Router();
const controller = require('../controllers/privilege.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { allowRoles } = require('../middlewares/role.middleware');

router.get('/features', verifyAccessToken, controller.getFeatureCatalog);
router.get('/my', verifyAccessToken, controller.getMyPrivileges);
router.get('/:userId', verifyAccessToken, allowRoles('ADMIN'), controller.getUserPrivileges);
router.put('/:userId', verifyAccessToken, allowRoles('ADMIN'), controller.saveUserPrivileges);

module.exports = router;
