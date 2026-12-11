import { afterEach, expect, it, vi } from "vitest";
import { AdminApiServer } from "../../src/api/server";

let server: AdminApiServer | undefined;
afterEach(async () => { await server?.stop(); server = undefined; });

it("guards moderation behind the operator credential and binds the audit actor server-side", async () => {
  const execute = vi.fn(async () => ({ id: "fixture", transportSuccess: true, response: "Minecraft responded" }));
  const isRunning = vi.fn(async () => true);
  server = new AdminApiServer({ minecraftService: { isRunning }, moderation: { execute } } as any, {
    host: "127.0.0.1", port: 0, apiKey: "fixture-operator", telemetryReadKey: "fixture-reader",
  });
  await server.start();
  const address = (server as unknown as { server: { address(): { port: number } } }).server.address();
  const url = `http://127.0.0.1:${address.port}/api/moderation`;
  const post = (key: string, player: string) => fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "op", player, actor: "forged" }),
  });
  expect((await post("fixture-reader", "FixtureUser")).status).toBe(401);
  expect((await post("fixture-operator", "not valid")).status).toBe(400);
  isRunning.mockResolvedValueOnce(false);
  expect((await post("fixture-operator", "FixtureUser")).status).toBe(409);
  expect(execute).not.toHaveBeenCalled();
  expect(await (await post("fixture-operator", "FixtureUser")).json()).toMatchObject({ transportSuccess: true });
  expect(execute).toHaveBeenCalledExactlyOnceWith({ action: "op", player: "FixtureUser" }, "dashboard:operator");
});
