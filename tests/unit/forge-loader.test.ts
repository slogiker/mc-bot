import { describe, expect, it } from "vitest";
import { getPinnedLoader, loaderLaunchArgs } from "../../src/integrations/forge-loader.service";

describe("pinned modern loaders", () => {
  it("only resolves the explicitly pinned Minecraft versions", () => {
    expect(getPinnedLoader("forge", "1.21.1")?.loaderVersion).toBe("1.21.1-52.1.0");
    expect(getPinnedLoader("neoforge", "1.21.1")?.loaderVersion).toBe("21.1.172");
    expect(getPinnedLoader("forge", "1.12.2")).toBeNull();
    expect(getPinnedLoader("neoforge", "../1.21.1")).toBeNull();
  });
  it("launches using the generated Unix argfile, not the installer jar", () => {
    expect(loaderLaunchArgs("forge", "1.21.1")).toEqual(["@libraries/net/minecraftforge/forge/1.21.1-52.1.0/unix_args.txt", "nogui"]);
    expect(() => loaderLaunchArgs("forge", "1.12.2")).toThrow();
  });
});
