const express = require('express');
const { predict, getModels, getHealth, getMetrics } = require('../controllers/predict.controller');
const { validate, predictSchema } = require('../middleware/validation');
const { apiLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.get('/health', getHealth);
router.get('/models', getModels);
router.get('/metrics', getMetrics);
router.post('/predict', validate(predictSchema), apiLimiter, predict);

module.exports = router;
