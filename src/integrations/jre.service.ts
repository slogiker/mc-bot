import fs from "fs/promises";
import path from "path";
import { logger } from "../core/logger";

export class JreService {
  constructor(private readonly projectRoot: string = process.cwd()) {}

  getRequiredJavaVersion(minecraftVersion?: string | null): number {
    if (!minecraftVersion || typeof minecraftVersion !== "string") {
      return 21;
    }

    const cleaned = minecraftVersion.trim().replace(/^v/i, "");
    const parts = cleaned.split(".").map((p) => parseInt(p, 10));
    const major = parts[0] || 1;
    const minor = parts[1] || 20;
    const patch = parts[2] || 0;

    if (major >= 26) return 25;
    if (major > 1) return 21;

    if (minor > 20 || (minor === 20 && patch >= 5)) {
      return 21;
    }

    if (minor >= 18) {
      return 17;
    }

    if (minor === 17) {
      return 16;
    }

    return 8;
  }

  async getJavaExecutable(minecraftVersion?: string | null): Promise<string> {
    if (process.env.JAVA_PATH && process.env.JAVA_PATH !== "java") {
      return process.env.JAVA_PATH;
    }

    const neededJava = this.getRequiredJavaVersion(minecraftVersion);
    const customJrePath = path.join(
      this.projectRoot,
      "data",
      "jre",
      `java-${neededJava}`,
      "bin",
      "java"
    );

    const exists = await fs
      .access(customJrePath)
      .then(() => true)
      .catch(() => false);

    if (exists) {
      logger.info(`JreService: Found dedicated JRE for Java ${neededJava} at ${customJrePath}`);
      return customJrePath;
    }

    // Default to system PATH java
    return "java";
  }
}

export const jreService = new JreService();
