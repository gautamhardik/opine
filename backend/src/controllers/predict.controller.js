const mlService = require('../services/mlService');

const predict = async (req, res, next) => {
  try {
    res.json(await mlService.predict(req.body.text));
  } catch (error) {
    next(error);
  }
};

const getModels = async (req, res, next) => {
  try {
    res.json(await mlService.getModels());
  } catch (error) {
    next(error);
  }
};

const getMetrics = async (req, res, next) => {
  try {
    res.json(await mlService.getMetrics());
  } catch (error) {
    next(error);
  }
};

const getHealth = async (req, res) => {
  const ml = await mlService.getHealth();
  const healthy = ml?.status === 'healthy';
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'healthy' : 'degraded',
    gateway: true,
    ml_service: Boolean(ml),
    models_loaded: ml?.models_loaded || { logistic_regression: false, lstm: false, bert: false },
    version: '2.0.0',
  });
};

module.exports = { predict, getModels, getMetrics, getHealth };
