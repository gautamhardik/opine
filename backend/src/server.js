const path = require('path');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');

const config = require('./config');
const v1Routes = require('./routes/v1.routes');
const { errorHandler, notFound } = require('./middleware/errorHandler');

const createApp = () => {
  const app = express();

  // Behind nginx (and the hosting proxy). Needed so rate limiting sees the
  // visitor's address instead of the proxy's; see config.trustProxy.
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(express.json({ limit: config.maxBodyBytes }));

  if (config.env !== 'test') {
    app.use(morgan(config.env === 'production' ? 'tiny' : 'dev'));
  }

  app.use('/api/v1', v1Routes);
  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'screening-room-gateway' }));

  // Local development without nginx: serve the frontend from the same origin.
  if (config.serveFrontend) {
    app.use(express.static(path.join(__dirname, '../../frontend')));
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
};

if (require.main === module) {
  createApp().listen(config.port, () => {
    console.log(`Gateway listening on port ${config.port} (${config.env}); ML service at ${config.mlServiceUrl}`);
  });
}

module.exports = { createApp };
