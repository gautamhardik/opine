const { rateLimit } = require('express-rate-limit');
const config = require('../config');

const apiLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.max,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: {
    error: 'Too many requests',
    message: `You can run ${config.rateLimit.max} analyses every 15 minutes. Please wait a little.`,
  },
});

const readLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.readMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many requests', message: 'Too many requests. Please wait a little.' },
});

module.exports = { apiLimiter, readLimiter };
