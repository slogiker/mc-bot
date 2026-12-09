import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IConfigService } from "../../src/config";
import { ChunkMapService } from "../../src/minecraft/chunk-map.service";

describe("Saved chunk map", () => {
  let project: string;
  let map: ChunkMapService;

  beforeEach(async () => {
    project = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-chunk-map-"));
    const config = {
      getBotConfig: () => ({ server_directory: "minecraft" }),
      getWorldFolder: async () => "my-world"
    } as IConfigService;
    map = new ChunkMapService(config, project);
  });

  afterEach(async () => {
    await fs.rm(project, { recursive: true, force: true });
  });

  it("uses the Anvil location table within a negative-coordinate region", async () => {
    const directory = path.join(project, "minecraft/my-world/region");
    await fs.mkdir(directory, { recursive: true });
    const data = Buffer.alloc(4 * 4096);
    data.writeUInt32BE(0x00000201, 31 * 4);
    data.writeUInt32BE(0x00000301, 1023 * 4);
    data.writeUInt32BE(0x00000401, 0); // Points beyond the file.
    await fs.writeFile(path.join(directory, "r.-1.-2.mca"), data);

    await expect(map.readRegion("overworld", -1, -2)).resolves.toEqual([31, 1023]);
    await expect(map.readRegion("overworld", -1, -1)).resolves.toEqual([]);
  });

  it("prefers the namespaced world layout introduced in Minecraft 26.1", async () => {
    const world = path.join(project, "minecraft/my-world");
    const directory = path.join(world, "dimensions/minecraft/overworld/region");
    await fs.mkdir(directory, { recursive: true });
    await fs.mkdir(path.join(world, "region"));
    const data = Buffer.alloc(3 * 4096);
    data.writeUInt32BE(0x00000201, 9 * 4);
    await fs.writeFile(path.join(directory, "r.0.0.mca"), data);
    await fs.writeFile(path.join(world, "region/r.1.0.mca"), data);
    await expect(map.readRegion("overworld", 0, 0)).resolves.toEqual([9]);
    await expect(map.readRegion("overworld", 1, 0)).resolves.toEqual([]);
  });

  it("reads a separate Paper Nether directory and tolerates a partial file", async () => {
    const directory = path.join(project, "minecraft/my-world_nether/DIM-1/region");
    await fs.mkdir(directory, { recursive: true });
    const data = Buffer.alloc(3 * 4096);
    data.writeUInt32BE(0x00000201, 0);
    await fs.writeFile(path.join(directory, "r.0.0.mca"), data);
    await fs.writeFile(path.join(directory, "r.1.0.mca"), data.subarray(0, 100));

    await expect(map.readRegion("nether", 0, 0)).resolves.toEqual([0]);
    await expect(map.readRegion("nether", 1, 0)).resolves.toEqual([]);
    await expect(map.readRegion("end", 0, 0)).resolves.toEqual([]);
  });
});
