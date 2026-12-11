import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { ConfigService } from "../../src/config";
import { DatapackService } from "../../src/minecraft/datapack.service";
import { ChunkMapService } from "../../src/minecraft/chunk-map.service";
import { VersionService } from "../../src/integrations/version.service";
import { loaderCatalog } from "../../src/integrations/loader-catalog";
import { JreService } from "../../src/integrations/jre.service";
import { installLoader, resolveInstalledLoader } from "../../src/integrations/forge-loader.service";
import { RconService } from "../../src/minecraft/rcon.service";

const platform = (["fabric", "forge", "neoforge"] as const).find((name) => process.argv.includes("--" + name)) ?? "vanilla";
const minecraftVersion = process.env.SMOKE_MINECRAFT_VERSION || (platform === "fabric" ? "26.4" : "1.21.1");
const controller = new AbortController();
const deadline = controller.signal;
let passed = false;
process.once("beforeExit", () => {
  if (!passed && !process.exitCode) {
    console.error("Minecraft smoke ended before all assertions completed.");
    process.exitCode = 1;
  }
});
const watchdog = setTimeout(() => {
  controller.abort(new Error("Minecraft smoke exceeded seven minutes."));
  console.error("Minecraft smoke exceeded seven minutes.");
  process.exitCode = 1;
}, 420_000);

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: deadline });
  if (!response.ok) throw new Error(`Minecraft download metadata returned HTTP ${response.status}.`);
  return await response.json() as T;
}

async function downloadVanilla(): Promise<Buffer> {
  const manifest = await getJson<{ versions: Array<{ id: string; url: string }> }>(
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
  );
  const entry = manifest.versions.find(({ id }) => id === minecraftVersion);
  assert(entry, "Minecraft release is missing from the Mojang manifest.");
  const version = await getJson<{ downloads: { server: { url: string; sha1: string } } }>(entry.url);
  const response = await fetch(version.downloads.server.url, { signal: deadline });
  assert(response.ok, `Minecraft download failed with HTTP ${response.status}.`);
  const jar = Buffer.from(await response.arrayBuffer());
  assert.equal(createHash("sha1").update(jar).digest("hex"), version.downloads.server.sha1);
  return jar;
}

async function downloadFabric(): Promise<Buffer> {
  const url = await new VersionService().getDownloadUrl("fabric", minecraftVersion);
  assert(url, `Could not resolve a stable Fabric installer for ${minecraftVersion}.`);
  const response = await fetch(url, { signal: deadline });
  assert(response.ok, `Fabric download failed with HTTP ${response.status}.`);
  return Buffer.from(await response.arrayBuffer());
}

async function pickRconPort(): Promise<number> {
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  assert(address && typeof address !== "string");
  socket.close();
  await once(socket, "close");
  return address.port;
}

async function smoke(): Promise<void> {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "mc-bot-java-smoke-"));
  const server = path.join(temp, "mc-server");
  try {
    const usesArgfile = platform === "forge" || platform === "neoforge";
    const java = await new JreService(temp).getJavaExecutable(minecraftVersion);
    let loaderArgs: string[] | undefined;
    if (usesArgfile) {
      const release = await loaderCatalog.resolve(platform, minecraftVersion);
      assert(release, "No matching loader artifact");
      await installLoader(release, server, java);
      const installed = await resolveInstalledLoader(server, platform, minecraftVersion);
      assert.equal(installed?.loaderVersion, release.loaderVersion);
      loaderArgs = ["@" + release.argfile, "nogui"];
    } else {
      await fs.mkdir(server);
      await fs.writeFile(path.join(server, "server.jar"), await (platform === "fabric" ? downloadFabric() : downloadVanilla()));
    }
    await fs.writeFile(path.join(server, "eula.txt"), "eula=true\n");
    const password = randomBytes(24).toString("hex");
    const port = await pickRconPort();
    await fs.writeFile(path.join(server, "server.properties"), [
      "server-ip=127.0.0.1", "server-port=0", "online-mode=false", "level-type=minecraft:flat",
      "enable-rcon=true", `rcon.port=${port}`, `rcon.password=${password}`,
      "view-distance=3", "simulation-distance=3", "spawn-protection=0", "max-tick-time=-1"
    ].join("\n"));
    const config = new ConfigService(temp);
    await config.init();
    await config.updateBotConfig((bot) => { bot.installed_version = minecraftVersion; bot.installed_platform = platform; });
    assert(await new DatapackService(config, temp).ensureDatapackInstalled());

    const child = spawn(java, ["-XX:ActiveProcessorCount=2", "-Xms512M", "-Xmx1500M", ...(loaderArgs ?? ["-jar", "server.jar", "nogui"])], {
      cwd: server, stdio: ["pipe", "pipe", "pipe"]
    });
    let log = "";
    child.once("error", (error) => controller.abort(error));
    let ready = false;
    let rconListening = false;
    const capture = (chunk: Buffer) => {
      log = (log + chunk.toString("utf8")).slice(-12000);
      ready ||= /Done \(/.test(log);
      rconListening ||= log.includes("Thread RCON Listener started");
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    const exited = once(child, "exit");
    const rcon = new RconService("127.0.0.1", port, () => password);
    try {
      while (!ready || !rconListening) {
        deadline.throwIfAborted();
        assert.equal(child.exitCode, null, log);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      await fs.stat(path.join(server, "world", "level.dat"));
      const packs = await rcon.sendCommand("datapack list enabled");
      assert(packs.success && packs.response.includes("file/mc-bot"), packs.response);
      const setScore = await rcon.sendCommand("scoreboard players set mcbot_smoke mcbot_playtime 42");
      assert(setScore.success, setScore.response);
      const scores = await rcon.sendCommand("scoreboard players get mcbot_smoke mcbot_playtime");
      assert(scores.success && /\b42\b/.test(scores.response), scores.response);
      const force = await rcon.sendCommand("forceload add 0 0");
      assert(force.success && /marked/i.test(force.response), force.response);
      let chunkLoaded = false;
      for (let attempt = 0; attempt < 30 && !chunkLoaded; attempt++) {
        const check = await rcon.sendCommand("execute if loaded 0 64 0");
        chunkLoaded = check.success && /test passed/i.test(check.response);
        if (!chunkLoaded) await new Promise((resolve) => setTimeout(resolve, 200));
      }
      assert(chunkLoaded, "The fixture chunk did not finish loading.");
      const saved = await rcon.sendCommand("save-all flush");
      assert(saved.success && saved.response.includes("Saved"), saved.response);
      const map = new ChunkMapService(config, temp);
      const regions = await Promise.all([-1, 0].flatMap((x) =>
        [-1, 0].map((z) => map.readRegion("overworld", x, z))
      ));
      assert(regions.some((region) => region.length > 0), "No saved chunks were read from the world.");
      console.log(`${platform}: RCON, datapack and saved region assertions passed; stopping JVM.`);
      await rcon.disconnect();
      child.stdin.write("stop\n");
      deadline.throwIfAborted();
      const [code] = await Promise.race([
        exited,
        once(deadline, "abort").then(() => { throw deadline.reason; })
      ]);
      assert.equal(code, 0, log);
      passed = true;
      console.log(`${platform} ${minecraftVersion} smoke passed: datapack, RCON, and saved chunk map.`);
    } catch (error) {
      console.error(log);
      throw error;
    } finally {
      await rcon.disconnect();
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await exited.catch(() => {});
      }
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

void smoke().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => clearTimeout(watchdog));
