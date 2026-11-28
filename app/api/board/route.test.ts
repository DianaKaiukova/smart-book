import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  config: { occupancyIngestKey: "test-key", occupancySource: "board" },
  room: vi.fn(), ingest: vi.fn(),
}));
vi.mock("@/lib/config", () => ({ appConfig: mocks.config }));
vi.mock("@/lib/db", () => ({ db: { room: { findUnique: mocks.room } } }));
vi.mock("@/lib/occupancy/ingest", () => ({ ingestOccupancyEvent: mocks.ingest }));
import { POST } from "./route";

const roomId = "N.0.56";
function send(body: unknown, key = "test-key") {
  return POST(new Request("https://local.test/api/board", {
    method: "POST", headers: { "x-occupancy-key": key }, body: JSON.stringify(body),
  }));
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.config.occupancySource = "board";
  mocks.room.mockResolvedValue({ id: roomId });
});

it("authenticates the probe without changing room or booking state", async () => {
  const packet = { kind: "probe", roomId };
  expect((await send(packet, "wrong")).status).toBe(401);
  expect(mocks.room).not.toHaveBeenCalled();
  expect(await (await send(packet)).json()).toEqual({ connected: true, roomId, mode: "board" });
  mocks.room.mockResolvedValue(null);
  expect((await send(packet)).status).toBe(422);
  expect(mocks.ingest).not.toHaveBeenCalled();
});

it("sends server-timestamped camera results to the normal occupancy service", async () => {
  const packet = { kind: "observation", roomId, peopleCount: 0, items: ["bottle"] };
  mocks.config.occupancySource = "sim";
  expect((await send(packet)).status).toBe(409);
  mocks.config.occupancySource = "board";
  expect((await send({ ...packet, peopleCount: -1 })).status).toBe(400);
  expect(mocks.ingest).not.toHaveBeenCalled();
  expect((await send(packet)).status).toBe(202);
  expect(mocks.ingest).toHaveBeenCalledWith({
    roomId, peopleCount: 0, items: ["bottle"], ts: expect.any(String), occupied: false, source: "board",
  });
});
