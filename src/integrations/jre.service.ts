import path from "path";
import { minecraftJavaMetadata } from "./java-metadata";
import { acquireJava, javaMajor } from "./managed-java";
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
    const metadataMajor = minecraftVersion ? await minecraftJavaMetadata.major(minecraftVersion).catch((error: unknown) => {
      logger.warn("Could not read Minecraft Java metadata; using the local version rules:", error);
      return null;
    }) : null;
    const neededJava = metadataMajor ?? this.getRequiredJavaVersion(minecraftVersion);
    const override = process.env.JAVA_PATH;
    if (override && override !== "java") {
      const executable = path.resolve(override);
      if (await javaMajor(executable) !== neededJava) throw new Error(`JAVA_PATH must point to Java ${neededJava} for this Minecraft release.`);
      return executable;
    }
    const destination = path.resolve(this.projectRoot, "data", "jre", `java-${neededJava}`);
    const cached = path.join(destination, "bin", "java");
    if (await javaMajor(cached) === neededJava) return cached;
    if (await javaMajor("java") === neededJava) return "java";
    try { return await acquireJava(destination, neededJava); }
    catch (error) { throw new Error(`Java ${neededJava} is required; automatic provisioning failed. Set JAVA_PATH to a compatible executable. ${error instanceof Error ? error.message : ""}`, { cause: error }); }
  }
}

export const jreService = new JreService();
