import { ConfigService } from "./config.service";

export * from "./types";
export * from "./schemas";
export { ConfigService } from "./config.service";

export const configService = new ConfigService();
