import { constants } from "node:fs";
import fs from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { Compound, parseUncompressed } from "prismarine-nbt";

const maxNbtBytes = 8 * 1024 * 1024;
const decompress = promisify(gunzip);

export interface SavedItem {
  id: string;
  slot: number;
  count: number;
  data?: Compound["value"];
}

export interface SavedInventory {
  savedAt: string;
  inventory: SavedItem[];
  enderChest: SavedItem[];
}

function readItems(root: Compound, name: string): SavedItem[] {
  const list = root.value[name];
  if (list?.type !== "list" || list.value.type !== "compound") return [];

  const items: SavedItem[] = [];
  for (const item of list.value.value as Array<Compound["value"]>) {
    const { id, Slot, Count, count, tag, components } = item;
    const quantity = count ?? Count;
    const extra = components ?? tag;
    if (id?.type !== "string" || Slot?.type !== "byte" ||
        (quantity?.type !== "byte" && quantity?.type !== "int") || quantity.value <= 0) continue;
    items.push({
      id: id.value,
      slot: Slot.value,
      count: quantity.value,
      data: extra?.type === "compound" ? extra.value : undefined
    });
  }
  return items.sort((a, b) => a.slot - b.slot);
}

export async function readSavedInventory(filename: string): Promise<SavedInventory | null> {
  let file;
  try {
    file = await fs.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }

  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 2 || stat.size > maxNbtBytes) {
      throw new Error("Cannot read the saved inventory file.");
    }
    const buffer = Buffer.alloc(stat.size);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== buffer.length) throw new Error("The player file changed while it was being read.");
    const raw = buffer[0] === 0x1f && buffer[1] === 0x8b
      ? await decompress(buffer, { maxOutputLength: maxNbtBytes })
      : buffer;
    const root = parseUncompressed(raw, "big");
    return {
      savedAt: stat.mtime.toISOString(),
      inventory: readItems(root, "Inventory"),
      enderChest: readItems(root, "EnderItems")
    };
  } finally {
    await file.close();
  }
}
