const axios = require('axios');
const config = require('../config');

const mlClient = axios.create({ baseURL: config.mlServiceUrl, timeout: config.mlTimeoutMs });

class UpstreamError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
    this.expose = true;
  }
}

// Turn an axios failure into a status and message that are safe to show.
const toUpstreamError = (error, action) => {
  const status = error.response?.status;
  console.error(`ML service ${action} failed:`, status || error.code || error.message);
  if (status === 422 && error.response?.data?.detail === 'no_known_words') {
    return new UpstreamError(400, 'None of the words in this review are known to the models. They read English only.');
  }
  if (status === 422) return new UpstreamError(400, 'The review could not be processed.');
  if (status === 503 || ['ECONNREFUSED', 'ECONNRESET'].includes(error.code)) {
    return new UpstreamError(503, 'The models are still loading. Try again in a moment.');
  }
  if (error.code === 'ECONNABORTED') return new UpstreamError(504, 'The models took too long to respond.');
  return new UpstreamError(502, 'The analysis service is unavailable.');
};

const call = async (action, request) => {
  try {
    return (await request()).data;
  } catch (error) {
    throw toUpstreamError(error, action);
  }
};

const getHealth = async () => {
  try {
    return (await mlClient.get('/api/v1/health', { timeout: 5000 })).data;
  } catch {
    return null;
  }
};

const getModels = () => call('models', () => mlClient.get('/api/v1/models'));
const getMetrics = () => call('metrics', () => mlClient.get('/api/v1/metrics'));
const predict = (text, models = ['lr', 'lstm', 'bert']) =>
  call('predict', () => mlClient.post('/api/v1/predict', { text, models }));

module.exports = { getHealth, getModels, getMetrics, predict, UpstreamError, toUpstreamError };
