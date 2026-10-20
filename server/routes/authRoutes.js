const express = require('express');
const { registerPassenger, login } = require('../controllers/authController');

const router = express.Router();

router.post('/register', registerPassenger);
router.post('/login', login);

module.exports = router;