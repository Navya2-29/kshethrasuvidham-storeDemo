const express = require('express');
const router = express.Router();

const authorController = require('../controllers/author.controller');
const { verifyAccessToken } = require('../middlewares/auth.middleware');
const { checkPrivilege } = require('../middlewares/role.middleware');



// Routes
router.get('/', verifyAccessToken, authorController.getAllAuthors);
router.post('/', verifyAccessToken, checkPrivilege('master_book', 'add'), authorController.createAuthor);
router.put('/:id', verifyAccessToken, checkPrivilege('master_book', 'edit'), authorController.updateAuthor);
router.delete('/:id', verifyAccessToken, checkPrivilege('master_book', 'delete'), authorController.deleteAuthor);

module.exports = router;