import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { archiveWorld } from "../../src/minecraft/world-archive";

describe("World archival", () => {
  let server: string;

  beforeEach(async () => {
    server = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-archive-test-"));
  });

  afterEach(async () => {
    await fs.rm(server, { recursive: true, force: true });
  });

  it("preserves world files and separate dimensions without moving configuration", async () => {
    for (const world of ["my-world", "my-world_nether", "my-world_the_end"]) {
      await fs.mkdir(path.join(server, world));
      await fs.writeFile(path.join(server, world, "level.dat"), world);
    }
    await fs.writeFile(path.join(server, "server.properties"), "");

    const archive = await archiveWorld(server, "my-world");

    expect((await fs.readdir(server)).sort()).toEqual(["server.properties", path.basename(archive)].sort());
    expect(await fs.readFile(path.join(archive, "my-world_the_end", "level.dat"), "utf8"))
      .toBe("my-world_the_end");
  });

  it("rejects traversal and symlink worlds before moving any directories", async () => {
    await fs.mkdir(path.join(server, "real-world"));
    await fs.symlink(path.join(server, "real-world"), path.join(server, "linked-world"));

    await expect(archiveWorld(server, "../real-world")).rejects.toThrow("single directory name");
    await expect(archiveWorld(server, "linked-world")).rejects.toThrow("regular directory");
    expect((await fs.readdir(server)).sort()).toEqual(["linked-world", "real-world"]);
  });
});
