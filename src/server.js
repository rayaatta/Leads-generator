import { createApp } from './app.js';
import { env, getConfigStatus } from './config/environment.js';
import { getDefaultStore } from './database/json-store.js';
import { startAgentScheduler, stopAgentScheduler } from './services/agentRunner.js';

const app = createApp();

const server = app.listen(env.port, () => {
  const status = getConfigStatus();
  console.log(`Rayaatta Leads server listening on http://localhost:${env.port}`);
  console.log(`  JSON data file: ${env.dataFile}`);
  console.log(`  Google Places:  ${status.googlePlaces.configured ? 'configured' : 'NOT configured (discovery disabled)'}`);
  console.log(`  AI outreach:    ${status.aiOutreach.configured ? `configured (${status.aiOutreach.provider})` : 'NOT configured (template fallback)'}`);
  // Lightweight in-process daily agent scheduler (no cron/Redis).
  startAgentScheduler({ store: getDefaultStore() });
});

function shutdown() {
  stopAgentScheduler();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
