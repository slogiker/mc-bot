import { describe, expect, it, vi } from "vitest";
import { LoaderCatalog } from "../../src/integrations/loader-catalog";

const forge = { promos: { "1.12.2-recommended": "14.23.5.2860", "1.20.1-recommended": "47.4.28", "1.20.1-latest": "47.4.29", "26.4-latest": "67.0.2" } };
const neo = { versions: ["21.1.9", "21.1.10", "21.1.99-beta", "21.0.2", "20.4.1", "26.3.0.2", "26.3.0.10", "26.4.0.16-beta"] };

describe("upstream loader catalog", () => {
  it("prefers recommended Forge, uses latest if needed, and omits the legacy launch format", async () => {
    const fetcher = vi.fn(async () => Response.json(forge));
    const catalog = new LoaderCatalog(fetcher);
    expect(await catalog.versions("forge")).toEqual(["26.4", "1.20.1"]);
    expect(await catalog.resolve("forge", "1.20.1")).toMatchObject({ loaderVersion: "1.20.1-47.4.28", argfile: "libraries/net/minecraftforge/forge/1.20.1-47.4.28/unix_args.txt" });
    expect((await catalog.resolve("forge", "26.4"))?.loaderVersion).toBe("26.4-67.0.2");
    expect(await catalog.resolve("forge", "1.12.2")).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("maps both NeoForge schemas and omits beta-only releases from automatic selection", async () => {
    const catalog = new LoaderCatalog(async () => Response.json(neo));
    expect(await catalog.versions("neoforge")).toEqual(["26.3", "1.21.1", "1.21", "1.20.4"]);
    expect((await catalog.resolve("neoforge", "1.21.1"))?.loaderVersion).toBe("21.1.10");
    expect((await catalog.resolve("neoforge", "26.3"))?.loaderVersion).toBe("26.3.0.10");
    expect(await catalog.resolve("neoforge", "26.4")).toBeNull();
  });
});

it("starts the exact installed loader without querying promotions again", async () => {
  const fs = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { resolveInstalledLoader } = await import("../../src/integrations/forge-loader.service");
  const dir = await fs.mkdtemp(join(tmpdir(), "mc-loader-test-"));
  try {
    await fs.writeFile(join(dir, ".mc-bot-loader.json"), JSON.stringify({ platform: "forge", minecraftVersion: "1.20.1", loaderVersion: "1.20.1-47.4.28" }));
    expect((await resolveInstalledLoader(dir, "forge", "1.20.1"))?.argfile).toContain("1.20.1-47.4.28/unix_args.txt");
    await expect(resolveInstalledLoader(dir, "forge", "1.21.1")).rejects.toThrow("does not match");
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
