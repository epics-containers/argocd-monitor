import { describe, it, expect, vi, beforeEach } from "vitest";
import { getGroupsConfig } from "@/api/groups-config";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

const respond = (status: number, body: unknown) =>
  mockFetch.mockResolvedValueOnce(
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );

describe("getGroupsConfig", () => {
  beforeEach(() => mockFetch.mockReset());

  it("returns the groups in config order, keeping shared namespaces", async () => {
    respond(200, {
      groups: [
        { name: "B", namespaces: ["b1", "a1"] },
        { name: "A", namespaces: ["a1", "a2"] },
      ],
    });
    expect(await getGroupsConfig()).toEqual([
      { name: "B", namespaces: ["b1", "a1"] },
      { name: "A", namespaces: ["a1", "a2"] },
    ]);
    expect(mockFetch).toHaveBeenCalledWith("/api/groups-config");
  });

  it("drops malformed entries and non-string namespaces", async () => {
    respond(200, {
      groups: [
        { name: "", namespaces: [] },
        { name: "No list" },
        "junk",
        { name: "Ok", namespaces: ["a", 3, null] },
      ],
    });
    expect(await getGroupsConfig()).toEqual([{ name: "Ok", namespaces: ["a"] }]);
  });

  it("returns no groups on 404 or a malformed body", async () => {
    respond(404, "not found");
    expect(await getGroupsConfig()).toEqual([]);
    respond(200, "not json");
    expect(await getGroupsConfig()).toEqual([]);
    respond(200, { groups: "nope" });
    expect(await getGroupsConfig()).toEqual([]);
  });

  it("throws on other HTTP errors so the failure isn't cached", async () => {
    respond(500, "boom");
    await expect(getGroupsConfig()).rejects.toThrow("500");
  });
});
