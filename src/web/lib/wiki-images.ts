const cache = new Map<string, string>();
const BATCH = 35;

function applyImage(img: HTMLImageElement, url: string): void {
  const mark = () => {
    img.classList.add("loaded");
    img.closest(".img-frame")?.classList.add("has-img");
  };
  img.onload = mark;
  img.src = url;
  if (img.complete && img.naturalWidth > 0) mark();
}

type WikiData = {
  query?: {
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
    pages?: Record<string, { title: string; thumbnail?: { source: string }; imageinfo?: { thumburl?: string; url?: string }[] }>;
  };
};

async function getJson(url: string): Promise<WikiData | null> {
  try {
    return (await (await fetch(url)).json()) as WikiData;
  } catch (e) {
    console.error("wiki-images: lookup failed", e);
    return null;
  }
}

/** Fills `img[data-wiki]` elements under `root` with Wikipedia thumbnails, falling back to Commons. */
export async function hydrateImages(root: HTMLElement | null): Promise<void> {
  if (!root) return;
  const imgs = Array.from(root.querySelectorAll<HTMLImageElement>("img[data-wiki]"));
  const attr = (img: HTMLImageElement, k: string) => img.getAttribute(k) ?? "";

  const missingWiki: string[] = [];
  for (const img of imgs) {
    const w = attr(img, "data-wiki");
    if (cache.has("w:" + w)) applyImage(img, cache.get("w:" + w)!);
    else if (w) missingWiki.push(w);
  }
  const uniqueWiki = [...new Set(missingWiki)];
  for (let i = 0; i < uniqueWiki.length; i += BATCH) {
    const batch = uniqueWiki.slice(i, i + BATCH);
    const data = await getJson(
      "https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&format=json&origin=*&pilimit=50&pithumbsize=640&redirects=1&titles=" +
        encodeURIComponent(batch.join("|")),
    );
    if (!data) continue;
    const norm: Record<string, string> = {};
    const redir: Record<string, string> = {};
    const byTitle: Record<string, string> = {};
    for (const n of data.query?.normalized ?? []) norm[n.from] = n.to;
    for (const r of data.query?.redirects ?? []) redir[r.from] = r.to;
    for (const p of Object.values(data.query?.pages ?? {})) if (p.thumbnail?.source) byTitle[p.title] = p.thumbnail.source;
    for (const orig of batch) {
      let t = norm[orig] ?? orig;
      t = redir[t] ?? t;
      const u = byTitle[t];
      if (u) cache.set("w:" + orig, u);
    }
  }

  const needCommons: string[] = [];
  for (const img of imgs) {
    const w = attr(img, "data-wiki");
    const c = attr(img, "data-commons");
    if (cache.has("w:" + w)) applyImage(img, cache.get("w:" + w)!);
    else if (c && cache.has("c:" + c)) applyImage(img, cache.get("c:" + c)!);
    else if (c) needCommons.push(c);
  }
  const uniqueCommons = [...new Set(needCommons)];
  for (let j = 0; j < uniqueCommons.length; j += BATCH) {
    const batch = uniqueCommons.slice(j, j + BATCH);
    const data = await getJson(
      "https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url&iiurlwidth=640&format=json&origin=*&titles=" +
        encodeURIComponent(batch.join("|")),
    );
    if (!data) continue;
    const norm: Record<string, string> = {};
    const byFile: Record<string, string> = {};
    for (const n of data.query?.normalized ?? []) norm[n.from] = n.to;
    for (const p of Object.values(data.query?.pages ?? {})) {
      const info = p.imageinfo?.[0];
      if (info && (info.thumburl || info.url)) byFile[p.title] = (info.thumburl ?? info.url)!;
    }
    for (const orig of batch) {
      const t = norm[orig] ?? orig;
      const u = byFile[t];
      if (u) cache.set("c:" + orig, u);
    }
  }
  for (const img of imgs) {
    const c = attr(img, "data-commons");
    if (!img.getAttribute("src") && c && cache.has("c:" + c)) applyImage(img, cache.get("c:" + c)!);
  }
}
