import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { assertJarOnlyAllowed, previewUpgrade } from "../../src/integrations/upgrade-preview";

let directory: string;
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "mc-preview-")); });
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

it("classifies matched releases and blocks unknown installed jars", async () => {
  const mods = join(directory, "mods");
  await mkdir(mods);
  await writeFile(join(mods, "known.jar"), "installed bytes");
  await writeFile(join(mods, "unknown.jar"), "unknown bytes");
  const known = createHash("sha512").update("installed bytes").digest("hex");
  const replacement = { filename: "known-new.jar", primary: true, hashes: { sha512: "1".repeat(128) } };
  const lookup = vi.fn(async () => ({ [known]: { id: "candidate", project_id: "knownMod", version_number: "2.0", version_type: "release", game_versions: ["1.21.4"], loaders: ["fabric"], files: [replacement], dependencies: [] } }));
  const result = await previewUpgrade(directory, "fabric", "1.21.4", lookup);
  expect(lookup).toHaveBeenCalledWith(expect.arrayContaining([known]), ["fabric"], "1.21.4");
  expect(result).toEqual({ targetVersion: "1.21.4", platform: "fabric", blocked: true, addons: [
    { installedFile: "known.jar", candidateFile: "known-new.jar", candidateVersion: "2.0", status: "candidate" },
    { installedFile: "unknown.jar", status: "blocked", reason: expect.any(String) }
  ] });
});

it("does not report a candidate from another loader or game version", async () => {
  const mods = join(directory, "mods");
  await mkdir(mods);
  await writeFile(join(mods, "sample.jar"), "sample");
  const lookup = vi.fn(async (hashes: string[]) => ({ [hashes[0]!]: { version_type: "release", game_versions: ["1.21.4"], loaders: ["forge"], files: [], dependencies: [] } }));
  expect((await previewUpgrade(directory, "neoforge", "1.21.4", lookup)).addons[0]?.status).toBe("blocked");
});

it("flags dependencies for review instead of claiming compatibility", async () => {
  const mods = join(directory, "mods");
  await mkdir(mods);
  await writeFile(join(mods, "sample.jar"), "sample");
  const lookup = async (hashes: string[]) => ({ [hashes[0]!]: { id: "candidate", project_id: "sample", version_number: "2.0", version_type: "release", game_versions: ["1.21.4"], loaders: ["forge"], files: [{ filename: "sample.jar", primary: true, hashes: { sha512: "1".repeat(128) } }], dependencies: [{ dependency_type: "required" }] } });
  expect(await previewUpgrade(directory, "forge", "1.21.4", lookup)).toMatchObject({ blocked: true, addons: [{ status: "review" }] });
});

it("does not allow a JAR-only replacement when either add-on directory contains a JAR", async () => {
  await expect(assertJarOnlyAllowed(directory)).resolves.toBeUndefined();
  await mkdir(join(directory, "plugins"));
  await writeFile(join(directory, "plugins", "existing.JAR"), "not replaced");
  await expect(assertJarOnlyAllowed(directory)).rejects.toThrow("JAR-only replacement is disabled");
});
