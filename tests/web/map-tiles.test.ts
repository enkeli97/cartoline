import { expect, it } from "vitest";
import { TILE_URL } from "../../src/web/lib/map-tiles.js";

it("uses keyless OSM tiles without subdomain or retina placeholders", () => {
  expect(TILE_URL.startsWith("https://tile.openstreetmap.org/")).toBe(true);
  expect(TILE_URL).not.toContain("{s}");
  expect(TILE_URL).not.toContain("{r}");
});
