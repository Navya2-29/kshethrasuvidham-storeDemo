const express = require('express');
const router = express.Router();
const controller = require('../controllers/directEntry.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege } = require('../middlewares/role.middleware');

router.post('/create', verifyAccessToken, checkPrivilege('txn_direct_entry', 'add'), controller.createDirectEntry);
router.get('/list', verifyAccessToken, checkPrivilege('txn_direct_entry', 'view'), controller.getDirectEntries);

router.put('/update/:id', verifyAccessToken, checkPrivilege('txn_direct_entry', 'edit'), controller.updateDirectEntry);
router.delete('/delete/:id', verifyAccessToken, checkPrivilege('txn_direct_entry', 'delete'), controller.deleteDirectEntry);
module.exports = router;