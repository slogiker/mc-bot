import { describe, expect, it, vi } from "vitest";
import type { ChatInputCommandInteraction } from "discord.js";
import { createLogsCommand } from "../../src/discord/commands/logs.commands";
import { LogDispatcher } from "../../src/minecraft/log-dispatcher";

function fixture(filter: string | null, lines: string[]) {
  const logs = new LogDispatcher("unused.log");
  for (const line of lines) logs.pushLine(line);
  const command = createLogsCommand(logs);
  const editReply = vi.fn();
  const deferReply = vi.fn();
  const interaction = { options: { getString: () => filter }, deferReply, editReply } as unknown as ChatInputCommandInteraction;
  return { command, editReply, deferReply, execute: () => command.execute(interaction) };
}

const sample = ["Server started", "Alex joined the game", "<Alex> Hello", "[Server/WARN]: Slow tick", "RCON Client disconnected", "Alex was slain by Zombie"];

describe("legacy /logs parity", () => {
  it.each([
    [null, [sample[1], sample[2], sample[3], sample[5]]],
    ["chat", [sample[2]]],
    ["errors", [sample[3]]],
    ["joins", [sample[1]]],
    ["raw", sample],
  ] as const)("shows the expected lines for %s", async (filter, expected) => {
    const { command, execute, deferReply, editReply } = fixture(filter, sample);
    expect(command.roleLevel).toBe("admin");
    await execute();
    expect(deferReply).toHaveBeenCalledWith({ ephemeral: true });
    const reply = editReply.mock.calls[0]![0];
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(reply.content.split("\n").slice(1, -1)).toEqual(expected);
  });

  it("keeps the newest text and prevents log lines breaking the code fence", async () => {
    const { execute, editReply } = fixture("raw", ["first", "`".repeat(4500) + " newest"]);
    await execute();
    const content = editReply.mock.calls[0]![0].content as string;
    expect(content.length).toBeLessThanOrEqual(2000);
    expect(content.match(/```/g)).toHaveLength(2);
    expect(content).toContain(" newest");
  });

  it("reports when no matching lines are buffered", async () => {
    const { execute, editReply } = fixture("joins", ["Server started"]);
    await execute();
    expect(editReply.mock.calls[0]![0].content).toContain("No logs found");
  });
});
