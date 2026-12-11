const { STATUS_CODES } = require('node:http');

const notFound = (req, res) => {
  res.status(404).json({ error: 'Not Found', message: 'The requested resource was not found.' });
};

// Only messages marked safe (expose) reach the client; everything else is logged.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500 && !err.expose) console.error(err);

  let message = 'An unexpected error occurred.';
  if (err.type === 'entity.too.large') message = 'The request body is too large.';
  else if (err.type === 'entity.parse.failed') message = 'The request body is not valid JSON.';
  else if (err.expose) message = err.message;

  if (status === 503) res.set('Retry-After', '10');
  res.status(status).json({ error: STATUS_CODES[status] || 'Error', message });
};

module.exports = { errorHandler, notFound };
