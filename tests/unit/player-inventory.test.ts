import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { writeUncompressed, type NBT } from "prismarine-nbt";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSavedInventory } from "../../src/minecraft/player-inventory";

describe("Read-only player inventory", () => {
  let world: string;

  beforeEach(async () => {
    world = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-inventory-test-"));
  });
  afterEach(async () => {
    await fs.rm(world, { recursive: true, force: true });
  });

  it("reads legacy item tags and modern item components from Java player data", async () => {
    const file = path.join(world, "player.dat");
    const player: NBT = {
      type: "compound",
      name: "",
      value: {
        Inventory: {
          type: "list",
          value: { type: "compound", value: [{
            Slot: { type: "byte", value: 103 },
            id: { type: "string", value: "minecraft:iron_helmet" },
            Count: { type: "byte", value: 1 },
            tag: { type: "compound", value: { Damage: { type: "int", value: 3 } } }
          }] }
        },
        EnderItems: {
          type: "list",
          value: { type: "compound", value: [{
            Slot: { type: "byte", value: 2 },
            id: { type: "string", value: "minecraft:diamond" },
            count: { type: "int", value: 7 },
            components: { type: "compound", value: { "minecraft:custom_name": { type: "string", value: "Test" } } }
          }] }
        }
      }
    };
    const original = gzipSync(writeUncompressed(player, "big"));
    await fs.writeFile(file, original);

    expect(await readSavedInventory(file)).toEqual({
      savedAt: expect.any(String),
      inventory: [{
        slot: 103, id: "minecraft:iron_helmet", count: 1,
        data: { Damage: { type: "int", value: 3 } }
      }],
      enderChest: [{
        slot: 2, id: "minecraft:diamond", count: 7,
        data: { "minecraft:custom_name": { type: "string", value: "Test" } }
      }]
    });
    expect(await fs.readFile(file)).toEqual(original);
  });

  it("reads modern equipped items with omitted counts and supersedes old armor slots", async () => {
    const file = path.join(world, "player.dat");
    const player: NBT = {
      type: "compound",
      name: "",
      value: {
        Inventory: {
          type: "list",
          value: { type: "compound", value: [{
            Slot: { type: "byte", value: 103 },
            id: { type: "string", value: "minecraft:iron_helmet" }
          }] }
        },
        equipment: {
          type: "compound",
          value: {
            head: { type: "compound", value: { id: { type: "string", value: "minecraft:diamond_helmet" } } },
            offhand: { type: "compound", value: { id: { type: "string", value: "minecraft:shield" } } }
          }
        }
      }
    };
    await fs.writeFile(file, gzipSync(writeUncompressed(player, "big")));

    expect((await readSavedInventory(file))?.inventory).toEqual([
      { slot: -106, id: "minecraft:shield", count: 1 },
      { slot: 103, id: "minecraft:diamond_helmet", count: 1 }
    ]);
  });

  it("returns no snapshot for players who have no saved file", async () => {
    await expect(readSavedInventory(path.join(world, "missing.dat"))).resolves.toBeNull();
  });
});
