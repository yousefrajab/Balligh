import { createApp } from './app.ts';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { markInterrupted } from './services/experiments.ts';
import { startTelegram, stopTelegram } from './services/telegram.ts';
import { startHealthChecks, stopHealthChecks } from './services/healthRisk.ts';

const app = createApp();
// An experiment cannot still be running in a process that just started.
await markInterrupted();
const server = app.listen(config.PORT, () => {
  console.log(`بلّغ API listening on http://localhost:${config.PORT}/api/v1 (AI: ${config.AI_MODE})`);
});
// The Telegram bot listens in the background (it never blocks the API).
void startTelegram();
// Early warning: looks for public-health risks building up in each area every 30 minutes.
startHealthChecks();

async function shutdown() {
  stopTelegram();
  stopHealthChecks();
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
