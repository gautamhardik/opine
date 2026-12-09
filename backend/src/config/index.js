require('dotenv').config({ quiet: true });

const env = process.env.NODE_ENV || 'development';

const parseTrustProxy = (value) => {
  if (value === undefined || value === '') return 1; // nginx in front
  if (value === 'true') return true;
  if (value === 'false') return false;
  const n = Number(value);
  return Number.isInteger(n) ? n : value; // a number of hops, or a subnet list
};

module.exports = {
  env,
  port: Number(process.env.PORT) || 4000,
  mlServiceUrl: process.env.ML_SERVICE_URL || 'http://localhost:8000',
  mlTimeoutMs: Number(process.env.ML_TIMEOUT_MS) || 30000,
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  serveFrontend: process.env.SERVE_FRONTEND ? process.env.SERVE_FRONTEND === 'true' : env !== 'production',
  maxTextChars: 5000,
  maxBodyBytes: '32kb',
  rateLimit: {
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX) || 60,
  },
};
