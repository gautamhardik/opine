const { z } = require('zod');
const config = require('../config');

const predictSchema = z.object({
  text: z
    .string({ error: 'Review text is required' })
    .trim()
    .min(10, 'Review must be at least 10 characters long')
    .max(config.maxTextChars, `Review must be at most ${config.maxTextChars} characters`),
});

// Validates req.body and replaces it with the parsed (trimmed, unknown keys dropped) value.
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    return res.status(400).json({
      error: 'Validation failed',
      details: result.error.issues.map((e) => ({ path: e.path.join('.'), message: e.message })),
    });
  }
  req.body = result.data;
  return next();
};

module.exports = { predictSchema, validate };
