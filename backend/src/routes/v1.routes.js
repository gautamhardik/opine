const express = require('express');
const { predict, getModels, getHealth, getMetrics } = require('../controllers/predict.controller');
const { validate, predictSchema } = require('../middleware/validation');
const { apiLimiter, readLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.get('/health', readLimiter, getHealth);
router.get('/models', readLimiter, getModels);
router.get('/metrics', readLimiter, getMetrics);
router.post('/predict', validate(predictSchema), apiLimiter, predict);

module.exports = router;
