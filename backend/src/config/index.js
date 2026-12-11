require('dotenv').config({ quiet: true });

const env = process.env.NODE_ENV || 'development';

// How many proxies sit in front of the gateway. In the image, nginx is always one.
// On a Hugging Face Space (which sets SPACE_ID) the Space's own proxy is a second.
// Trusting more hops than exist would let a client spoof X-Forwarded-For and dodge
// the rate limit; trusting fewer would put every visitor in one rate-limit bucket.
const parseTrustProxy = (value) => {
  if (value === undefined || value === '') return process.env.SPACE_ID ? 2 : 1;
  if (value === 'true') return true;
  if (value === 'false') return false;
  const n = Number(value);
  return Number.isInteger(n) ? n : value; // a number of hops, or a subnet list
};

module.exports = {
  parseTrustProxy,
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
    // Looser cap for the read-only GET routes, which still call the model service.
    readMax: Number(process.env.READ_RATE_LIMIT_MAX) || 300,
  },
};
