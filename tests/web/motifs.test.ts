import { describe, expect, it } from "vitest";
import { MOTIF_NAMES } from "../../src/shared/trip.js";
import { DEFAULT_MOTIF, MOTIFS, motifFor } from "../../src/web/lib/motifs.js";

describe("motifs", () => {
  it("has a drawing for every motif the schema allows", () => {
    for (const name of MOTIF_NAMES) {
      const m = MOTIFS[name];
      expect(m.name).toBe(name);
      expect(m.label.length).toBeGreaterThan(0);
      expect(m.paths.length).toBeGreaterThan(0);
      for (const d of m.paths) expect(d).toMatch(/^M[\d .,\-a-zA-Z]+$/);
    }
  });

  it("looks motifs up by name with compass as the default", () => {
    expect(DEFAULT_MOTIF).toBe("compass");
    expect(motifFor("tram").name).toBe("tram");
    expect(motifFor("shamrock").name).toBe("shamrock");
    expect(motifFor(undefined).name).toBe("compass");
    expect(motifFor(null).name).toBe("compass");
    expect(motifFor("unicorn").name).toBe("compass");
    expect(motifFor("toString").name).toBe("compass");
  });

  it("gives Italian labels", () => {
    expect(MOTIFS.shamrock.label).toBe("Trifoglio");
    expect(MOTIFS.tram.label).toBe("Tram");
  });
});
