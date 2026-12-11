import { createHash } from "node:crypto";
import { it, expect, vi } from "vitest";
import { MinecraftJavaMetadata } from "../../src/integrations/java-metadata";

it("uses the verified Mojang release Java requirement instead of a version-range guess", async () => {
  const body = JSON.stringify({ id: "26.4", javaVersion: { majorVersion: 25 }, downloads: { server: {} } });
  const hash = createHash("sha1").update(body).digest("hex");
  const request = vi.fn(async (url: string) => url.endsWith("version_manifest_v2.json")
    ? Response.json({ versions: [{ id: "26.4", type: "release", sha1: hash, url: "https://piston-meta.mojang.com/v1/packages/" + hash + "/26.4.json" }] })
    : new Response(body));
  const meta = new MinecraftJavaMetadata(request);
  expect(await meta.major("26.4")).toBe(25);
  expect(await meta.major("26.4")).toBe(25);
  expect(request).toHaveBeenCalledTimes(2);
});

it("rejects a Temurin artifact URL outside the vendor release repository", async () => {
  const { selectTemurinPackage } = await import("../../src/integrations/managed-java");
  const pkg = { size: 100, checksum: "a".repeat(64), link: "https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17/jre.tar.gz" };
  expect(selectTemurinPackage([{ binary: { package: pkg } }], 17)).toEqual(pkg);
  expect(() => selectTemurinPackage([{ binary: { package: { ...pkg, link: "https://example.test/evil.tar.gz" } } }], 17)).toThrow("No verified");
});
