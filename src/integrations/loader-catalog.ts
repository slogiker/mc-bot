export type ForgePlatform = "forge" | "neoforge";
export interface LoaderRelease {
  platform: ForgePlatform;
  minecraftVersion: string;
  loaderVersion: string;
  url: string;
  argfile: string;
}
const endpoints = {
  forge: "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json",
  neoforge: "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge"
};
const numbers = /^\d{1,3}(?:\.\d{1,5}){1,3}$/;
const game = /^\d{1,3}\.\d{1,3}(?:\.\d{1,3})?$/;
const compare = (a: string, b: string) => b.localeCompare(a, "en", { numeric: true });

export function loaderRelease(platform: ForgePlatform, minecraftVersion: string, loaderVersion: string): LoaderRelease {
  if (!game.test(minecraftVersion)) throw new Error("Invalid Minecraft release ID");
  const forge = platform === "forge";
  if (forge ? !loaderVersion.startsWith(minecraftVersion + "-") || !numbers.test(loaderVersion.slice(minecraftVersion.length + 1))
    : platform !== "neoforge" || neoGame(loaderVersion) !== minecraftVersion) throw new Error("Invalid loader release ID");
  const artifact = forge ? "forge" : "neoforge";
  const group = forge ? "net/minecraftforge" : "net/neoforged";
  const base = forge ? "https://maven.minecraftforge.net" : "https://maven.neoforged.net/releases";
  const coordinates = `${group}/${artifact}/${loaderVersion}`;
  return { platform, minecraftVersion, loaderVersion, url: `${base}/${coordinates}/${artifact}-${loaderVersion}-installer.jar`, argfile: `libraries/${coordinates}/unix_args.txt` };
}

function neoGame(version: string): string | undefined {
  if (!numbers.test(version)) return;
  const parts = version.split(".");
  const [major, minor, patch] = parts;
  if (parts.length === 4 && Number(major) >= 26) return `${major}.${minor}${patch === "0" ? "" : `.${patch}`}`;
  if (parts.length === 3 && Number(major) >= 20 && Number(major) <= 21 && !(major === "20" && Number(minor) < 2)) {
    return `1.${major}${minor === "0" ? "" : `.${minor}`}`;
  }
  return undefined;
}

export class LoaderCatalog {
  private readonly cache = new Map<ForgePlatform, { until: number; values: Map<string, string> }>();
  constructor(private readonly request: typeof fetch = (...args) => fetch(...args)) {}

  private async get(platform: ForgePlatform): Promise<Map<string, string>> {
    const cached = this.cache.get(platform);
    if (cached && Date.now() < cached.until) return cached.values;
    const response = await this.request(endpoints[platform], { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) throw new Error(`${platform} catalog returned HTTP ${response.status}`);
    const data = await response.json() as { promos?: Record<string, unknown>; versions?: unknown[] };
    const values = new Map<string, string>();
    if (platform === "forge" && data?.promos && typeof data.promos === "object" && !Array.isArray(data.promos)) {
      for (const [key, build] of Object.entries(data.promos)) {
        const [version, channel] = key.split("-");
        if (!version || !game.test(version) || (channel !== "latest" && channel !== "recommended") || key !== `${version}-${channel}` || typeof build !== "string" || !numbers.test(build)) continue;
        // Pre-1.17 Forge uses a separate legacy launch path.
        if (/^1\./.test(version) && Number(version.split(".")[1]) < 17) continue;
        if (channel === "recommended" || !values.has(version)) values.set(version, `${version}-${build}`);
      }
    } else if (platform === "neoforge" && Array.isArray(data?.versions)) {
      for (const build of data.versions.filter((v): v is string => typeof v === "string").sort(compare)) {
        const version = neoGame(build);
        if (version && game.test(version) && !values.has(version)) values.set(version, build);
      }
    } else throw new Error(`Invalid ${platform} catalog response`);
    if (!values.size) throw new Error(`No usable releases in the ${platform} catalog`);
    this.cache.set(platform, { until: Date.now() + 15 * 60_000, values });
    return values;
  }

  async versions(platform: ForgePlatform): Promise<string[]> { return [...(await this.get(platform)).keys()].sort(compare); }
  async resolve(platform: ForgePlatform, minecraftVersion: string): Promise<LoaderRelease | null> {
    if (!game.test(minecraftVersion)) return null;
    const build = (await this.get(platform)).get(minecraftVersion);
    return build ? loaderRelease(platform, minecraftVersion, build) : null;
  }
}

export const loaderCatalog = new LoaderCatalog();
