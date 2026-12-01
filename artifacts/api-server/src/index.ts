import app from "./app";
import { logger } from "./lib/logger";
import { ensureOpenDraws, expireOverdueHolds } from "./lib/lottery";
import { startTelegramBot } from "./lib/telegram-bot";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  void ensureOpenDraws()
    .then(() => {
      startTelegramBot();
      setInterval(() => {
        void expireOverdueHolds().catch(() => {
          logger.warn("Could not expire overdue lottery holds.");
        });
      }, 10_000);
    })
    .catch((startupError: unknown) => {
      logger.error({ err: startupError }, "Lottery bot initialization failed.");
    });
});
