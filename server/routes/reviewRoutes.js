const express = require('express');
const { createReview, listOperatorReviews } = require('../controllers/reviewController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/operator/:tenantSlug', listOperatorReviews);
router.post('/', protect, authorize('PASSENGER'), createReview);

module.exports = router;
