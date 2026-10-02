import dotenv from "dotenv";
import { app } from "./app";
import { logger } from "./core/logger";

dotenv.config();

const handleShutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);
  try {
    await app.stop();
    process.exit(0);
  } catch (err) {
    logger.error("Error during graceful shutdown:", err);
    process.exit(1);
  }
};

process.on("SIGINT", () => void handleShutdown("SIGINT"));
process.on("SIGTERM", () => void handleShutdown("SIGTERM"));

if (require.main === module) {
  app.start().catch((err) => {
    logger.error("Fatal startup error:", err);
    process.exit(1);
  });
}
