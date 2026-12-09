import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { IConfigService } from "../config";

export const mapDimensions = ["overworld", "nether", "end"] as const;
export type MapDimension = typeof mapDimensions[number];

export class ChunkMapService {
  constructor(
    private readonly config: IConfigService,
    private readonly projectRoot = process.cwd()
  ) {}

  async readRegion(dimension: MapDimension, regionX: number, regionZ: number): Promise<number[]> {
    const server = path.resolve(this.projectRoot, this.config.getBotConfig().server_directory);
    const world = path.resolve(server, await this.config.getWorldFolder());
    if (!world.startsWith(server + path.sep)) {
      throw new Error("The configured world directory must be inside the Minecraft server directory.");
    }

    const dimensionId = { overworld: "overworld", nether: "the_nether", end: "the_end" }[dimension];
    const current = path.join(world, "dimensions", "minecraft", dimensionId, "region");
    const hasCurrentLayout = /^(?:2[6-9]|[3-9]\d)\./.test(this.config.getBotConfig().installed_version ?? "") ||
      await fs.access(path.join(world, "dimensions", "minecraft", "overworld")).then(() => true, () => false);
    const legacy = {
      overworld: [path.join(world, "region")],
      nether: [path.join(world, "DIM-1", "region"), path.join(world + "_nether", "DIM-1", "region")],
      end: [path.join(world, "DIM1", "region"), path.join(world + "_the_end", "DIM1", "region")]
    };
    const saved = new Set<number>();
    for (const directory of hasCurrentLayout ? [current] : legacy[dimension]) {
      const file = path.join(directory, `r.${regionX}.${regionZ}.mca`);
      const slots = await this.readLocations(file);
      for (const index of slots) saved.add(index);
    }
    return [...saved].sort((a, b) => a - b);
  }

  private async readLocations(file: string): Promise<number[]> {
    let source;
    try {
      source = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }

    try {
      const stat = await source.stat();
      const sectorSize = 4096;
      if (!stat.isFile() || stat.size < sectorSize * 2) return [];
      const header = Buffer.alloc(sectorSize);
      const { bytesRead } = await source.read(header, 0, header.length, 0);
      if (bytesRead !== header.length) return [];

      const slots: number[] = [];
      const sectors = Math.floor(stat.size / sectorSize);
      for (let position = 0; position < header.length; position += 4) {
        const offset = header.readUIntBE(position, 3);
        const length = header.readUInt8(position + 3);
        if (offset >= 2 && length > 0 && offset + length <= sectors) slots.push(position / 4);
      }
      return slots;
    } finally {
      await source.close();
    }
  }
}
