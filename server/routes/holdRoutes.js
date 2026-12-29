const express = require('express');
const { createHold, listMyHolds, releaseHold } = require('../controllers/holdController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.post('/', createHold);
router.get('/my', listMyHolds);
router.delete('/:holdGroupId', releaseHold);

module.exports = router;
