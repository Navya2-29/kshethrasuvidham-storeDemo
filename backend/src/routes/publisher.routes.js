const express = require('express');
const router = express.Router();
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege } = require('../middlewares/role.middleware');

const publisherController = require('../controllers/publisher.controller');

// GET
router.get('/',verifyAccessToken, publisherController.getAllPublishers);

// CREATE
router.post('/',verifyAccessToken, checkPrivilege('master_book', 'add'), publisherController.createPublisher);

// UPDATE
router.put('/:id',verifyAccessToken, checkPrivilege('master_book', 'edit'), publisherController.updatePublisher);

// DELETE
router.delete('/:id',verifyAccessToken, checkPrivilege('master_book', 'delete'), publisherController.deletePublisher);

module.exports = router;