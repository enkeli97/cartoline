import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** The logo drawing in `file`, whitespace collapsed. */
export function logoGroup(file: string): string {
  const m = readFileSync(file, "utf8").match(/<g transform="rotate\(-7 32 32\)">[\s\S]*?<\/g>/);
  if (!m) throw new Error(`no logo in ${file}`);
  return m[0].replace(/\s+/g, " ").replace(/> </g, "><");
}
const SOURCE = "src/web/public/brand/logo.svg";

it.each([
  "src/web/components/BrandMark.svelte",
  "src/server/oauth/login-page.ts",
  "src/web/public/favicon.svg",
  "src/web/public/brand/app-icon.svg",
])("%s draws the same logo as logo.svg", (file) => {
  expect(logoGroup(file)).toBe(logoGroup(SOURCE));
});

it.each(["Sidebar", "NavSheet"])("%s uses the logo on its single way home", (name) => {
  const src = readFileSync(`src/web/components/${name}.svelte`, "utf8");
  const buttons = src.match(/<button[^>]*onclick=\{onhome\}>[\s\S]*?<\/button>/g) ?? [];
  expect(buttons).toHaveLength(1);
  expect(buttons[0]).toContain("<BrandMark size={24} />");
  expect(buttons[0]).toContain("Tutti i viaggi");
});

const PUBLIC = "src/web/public";
const pngSize = (name: string) => {
  const b = readFileSync(`${PUBLIC}/${name}`);
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

it("every icon has its declared size", () => {
  const m = JSON.parse(readFileSync(`${PUBLIC}/manifest.webmanifest`, "utf8"));
  expect(m).toMatchObject({
    name: "Cartoline", short_name: "Cartoline", lang: "it", start_url: "/", display: "standalone",
    background_color: "#F7F2E7", theme_color: "#F7F2E7",
  });
  expect(m.icons.map((i: { src: string; purpose?: string }) => [i.src, i.purpose ?? "any"])).toEqual([
    ["/icon-192.png", "any"], ["/icon-512.png", "any"], ["/icon-maskable-512.png", "maskable"],
  ]);
  for (const i of m.icons) expect(pngSize(i.src.slice(1)).join("x")).toBe(i.sizes);
  expect(pngSize("apple-touch-icon.png")).toEqual([180, 180]);
  expect(pngSize("favicon-32.png")).toEqual([32, 32]);
});

it("index.html links the manifest and the icons", () => {
  const html = readFileSync("src/web/index.html", "utf8");
  for (const href of ["/manifest.webmanifest", "/apple-touch-icon.png", "/favicon.svg", "/favicon-32.png"])
    expect(html).toContain(`href="${href}"`);
  expect(html).toContain('name="theme-color" content="#F7F2E7"');
});
