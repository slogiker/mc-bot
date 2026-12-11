import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminApiServer } from "../../src/api/server";

let server: AdminApiServer | undefined;
afterEach(async () => { await server?.stop(); server = undefined; });

describe("read-only software planning API", () => {
  it("fails closed without a known loader or installed version", async () => {
    const config = { installed_platform: null as string | null, installed_version: null as string | null };
    const modrinth = { search: vi.fn() };
    const versions = { getAllVersions: vi.fn() };
    server = new AdminApiServer({ configService: { getBotConfig: () => config }, modrinthService: modrinth, versionService: versions } as any, { port: 38763, apiKey: "secret" });
    await server.start();
    const headers = { Authorization: "Bearer secret" };
    expect(await (await fetch("http://127.0.0.1:38763/api/software/versions", { headers })).json()).toEqual({ platform: "unknown", installedVersion: null, versions: [] });
    for (const [platform, version] of [["fabric", null], ["vanilla", "1.21.1"], ["unknown", "1.21.1"]]) {
      config.installed_platform = platform; config.installed_version = version;
      expect(await (await fetch("http://127.0.0.1:38763/api/software/mods?q=x", { headers })).json()).toEqual({ projects: [] });
    }
    expect(modrinth.search).not.toHaveBeenCalled();
    expect(versions.getAllVersions).not.toHaveBeenCalled();
  });
  it("only returns projects with a matching installed game version and loader", async () => {
    const modrinth = {
      search: vi.fn().mockResolvedValue([{ slug: "yes", title: "Yes", description: "OK", projectType: "mod" }, { slug: "no", title: "No", description: "Wrong version", projectType: "mod" }]),
      getVersions: vi.fn().mockImplementation(async (slug: string) => [{ projectId: slug + "-id", gameVersions: [slug === "yes" ? "1.21.1" : "1.20"], loaders: ["fabric"] }])
    };
    server = new AdminApiServer({ configService: { getBotConfig: () => ({ installed_platform: "fabric", installed_version: "1.21.1" }) }, modrinthService: modrinth } as any, { port: 38761, apiKey: "secret" });
    await server.start();
    const url = "http://127.0.0.1:38761/api/software/mods?q=test";
    expect((await fetch(url)).status).toBe(401);
    const response = await fetch(url, { headers: { Authorization: "Bearer secret" } });
    expect(await response.json()).toEqual({ projects: [{ id: "yes-id", title: "Yes", description: "OK", slug: "yes" }] });
    expect(modrinth.search).toHaveBeenCalledWith("test", 10, "fabric");
    expect(modrinth.getVersions).toHaveBeenCalledWith("yes", "1.21.1", "fabric");
  });
  it("requires admin authentication and returns installed platform version candidates", async () => {
    const versions = { getAllVersions: vi.fn().mockResolvedValue(["1.21.4", "1.21.1"]) };
    server = new AdminApiServer({ configService: { getBotConfig: () => ({ installed_platform: "fabric", installed_version: "1.21.1" }) }, versionService: versions } as any, { port: 38762, apiKey: "secret", telemetryReadKey: "reader" });
    await server.start();
    const url = "http://127.0.0.1:38762/api/software/versions";
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: { Authorization: "Bearer reader" } })).status).toBe(401);
    const response = await fetch(url, { headers: { Authorization: "Bearer secret" } });
    expect(await response.json()).toEqual({ platform: "fabric", installedVersion: "1.21.1", versions: ["1.21.4", "1.21.1"] });
    expect(versions.getAllVersions).toHaveBeenCalledWith("fabric");
  });
});
