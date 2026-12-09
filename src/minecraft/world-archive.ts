import fs from "node:fs/promises";
import path from "node:path";

export async function archiveWorld(serverDirectory: string, levelName: string): Promise<string> {
  const name = levelName.trim();
  if (!name || name === "." || name === ".." || /[/\\]/.test(name)) {
    throw new Error("The level name must be a single directory name.");
  }

  const server = await fs.realpath(serverDirectory);
  const candidates = [name, `${name}_nether`, `${name}_the_end`];
  const worlds: string[] = [];
  for (const candidate of candidates) {
    const entry = await fs.lstat(path.join(server, candidate)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (!entry) continue;
    if (!entry.isDirectory()) {
      throw new Error(`The world path is not a regular directory: ${candidate}`);
    }
    worlds.push(candidate);
  }
  if (!worlds.includes(name)) {
    throw new Error(`World directory not found: ${name}`);
  }

  const archive = await fs.mkdtemp(path.join(server, "world-archive-"));
  const moved: string[] = [];
  try {
    for (const world of worlds) {
      await fs.rename(path.join(server, world), path.join(archive, world));
      moved.push(world);
    }
  } catch (error) {
    const rollback = await Promise.allSettled(moved.map((world) =>
      fs.rename(path.join(archive, world), path.join(server, world))
    ));
    if (rollback.some((result) => result.status === "rejected")) {
      throw new Error(`World archive was interrupted. Inspect ${archive} for moved directories.`, { cause: error });
    }
    await fs.rmdir(archive);
    throw error;
  }
  return archive;
}
