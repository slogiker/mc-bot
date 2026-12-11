import { describe, it, expect, vi } from "vitest";
import { createEventCommands } from "../../src/discord/commands/events.commands";

function setup(values: Record<string, string> = {}) {
  const events = new Map<string, any>();
  const manager = {
    create: vi.fn(async (input: any) => { const event = { id: "123456789012345678", ...input }; events.set(event.id, event); return event; }),
    fetch: vi.fn(async () => events),
    delete: vi.fn(async (id: string) => { if (!events.delete(id)) throw new Error("not found"); })
  };
  const interaction: any = { guild: { scheduledEvents: manager }, options: { getString: (name: string) => values[name] ?? null }, reply: vi.fn(), deferReply: vi.fn(), editReply: vi.fn() };
  return { events, manager, interaction, commands: createEventCommands() };
}

describe("native scheduled events", () => {
  it("creates an external event with explicit dates and location", async () => {
    const s = setup({ name: "Raid", start: "2099-01-02T18:00Z", end: "2099-01-02T19:00Z", location: "Minecraft", description: "Bring gear" });
    await s.commands.find(c => c.data.name === "event_create")!.execute(s.interaction);
    expect(s.manager.create).toHaveBeenCalledOnce();
    expect(s.manager.create.mock.calls[0]![0]).toMatchObject({ name: "Raid", entityType: 3, privacyLevel: 2, entityMetadata: { location: "Minecraft" }, scheduledStartTime: new Date("2099-01-02T18:00Z"), scheduledEndTime: new Date("2099-01-02T19:00Z") });
    expect(s.interaction.editReply).toHaveBeenCalledWith(expect.stringContaining("123456789012345678"));
  });
});


describe("validation and safety", () => {
  const valid = { name: "Raid", start: "2099-01-02T18:00Z", end: "2099-01-02T19:00Z", location: "Server" };
  it.each([
    ["start", "2099-01-02 18:00"], ["start", "2099-02-29T18:00Z"],
    ["start", "2020-01-01T00:00Z"], ["end", "2099-01-02T17:59Z"],
    ["end", "2099-01-02T18:00Z"], ["location", "  "]
  ])("rejects invalid %s value %s without writing", async (field, value) => {
    const s = setup({ ...valid, [field]: value });
    await s.commands[0]!.execute(s.interaction);
    expect(s.manager.create).not.toHaveBeenCalled();
    expect(s.interaction.reply).toHaveBeenCalled();
  });
  it("accepts explicit timezone offsets", async () => {
    const s = setup({ ...valid, start: "2099-01-02T19:00+01:00", end: "2099-01-02T20:00+01:00" });
    await s.commands[0]!.execute(s.interaction);
    expect(s.manager.create.mock.calls[0]![0].scheduledStartTime.toISOString()).toBe("2099-01-02T18:00:00.000Z");
  });
  it("declares manager-only mutation and public listing", () => {
    const commands = createEventCommands();
    expect(commands.map(c => [c.data.name, c.roleLevel])).toEqual([["event_create", "admin"], ["event_list", "anyone"], ["event_delete", "admin"]]);
    expect(commands.every(c => c.data.toJSON().dm_permission === false)).toBe(true);
  });
  it("rejects non-guild requests", async () => {
    const s = setup(valid); s.interaction.guild = null;
    for (const command of s.commands) await command.execute(s.interaction);
    expect(s.interaction.reply).toHaveBeenCalledTimes(3);
    expect(s.manager.create).not.toHaveBeenCalled();
  });
  it("lists only upcoming scheduled events in order with stable IDs and safe mentions", async () => {
    const s = setup();
    s.events.set("222222222222222222", { id: "222222222222222222", name: "@everyone later", status: 1, scheduledStartTimestamp: Date.parse("2099-01-03T00:00Z") });
    s.events.set("111111111111111111", { id: "111111111111111111", name: "earlier", status: 1, scheduledStartTimestamp: Date.parse("2099-01-02T00:00Z") });
    s.events.set("333333333333333333", { id: "333333333333333333", name: "done", status: 3, scheduledStartTimestamp: Date.parse("2099-01-01T00:00Z") });
    await s.commands[1]!.execute(s.interaction);
    const result = s.interaction.editReply.mock.calls[0]![0];
    expect(result.content.indexOf("111111111111111111")).toBeLessThan(result.content.indexOf("222222222222222222"));
    expect(result.content).not.toContain("333333333333333333");
    expect(result.allowedMentions).toEqual({ parse: [] });
  });
  it("deletes the supplied stable ID, never an index", async () => {
    const s = setup({ id: "222222222222222222" });
    s.events.set("111111111111111111", {}); s.events.set("222222222222222222", {});
    await s.commands[2]!.execute(s.interaction);
    expect(s.manager.delete).toHaveBeenCalledWith("222222222222222222");
    expect(s.events.has("111111111111111111")).toBe(true);
    const bad = setup({ id: "1" }); await bad.commands[2]!.execute(bad.interaction);
    expect(bad.manager.delete).not.toHaveBeenCalled();
  });
  it("handles Discord API failures without exposing errors", async () => {
    const s = setup(valid); s.manager.create.mockRejectedValueOnce(new Error("secret"));
    await s.commands[0]!.execute(s.interaction);
    expect(s.interaction.editReply).toHaveBeenCalledWith(expect.stringContaining("Could not create"));
    expect(JSON.stringify(s.interaction.editReply.mock.calls)).not.toContain("secret");
  });
});
