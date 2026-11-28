/**
 * iPhone photos (HEIC/HEIF) on a laptop: Chrome and Firefox can't decode them, so the upload used
 * to fail before it was sent. Safari decodes them itself; for the others this file decodes them
 * with libheif (WebAssembly), loaded only when such a photo is added (it is not in the app shell).
 */

/** An image file the app accepts: any image/* type, or a .heic/.heif file whose type the system left empty. */
export function isImageFile(f: { type: string; name?: string }): boolean {
  return /^image\//.test(f.type) || (!f.type && /\.(heic|heif)$/i.test(f.name ?? ''));
}

/** HEIF family, by type, extension or the `ftyp` brand in the first bytes. */
export async function isHeif(f: File): Promise<boolean> {
  if (/^image\/hei[cf]/.test(f.type) || /\.(heic|heif)$/i.test(f.name)) return true;
  const h = new Uint8Array(await f.slice(0, 12).arrayBuffer());
  const brand = String.fromCharCode(...h.slice(4, 12));
  return /^ftyp(heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(brand);
}

interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(target: ImageData, cb: (d: ImageData | null) => void): void;
  free?(): void;
}
interface LibHeif {
  HeifDecoder: new () => { decode(buf: ArrayBuffer | Uint8Array): HeifImage[] };
}

let lib: Promise<LibHeif> | null = null;
function loadLib(): Promise<LibHeif> {
  lib ??= import('libheif-js/libheif-wasm/libheif-bundle.mjs')
    .then(async (m) => (await (m.default as () => LibHeif | Promise<LibHeif>)()) as LibHeif)
    .catch((e) => {
      lib = null; // a failed download can be retried
      throw e;
    });
  return lib;
}

/** Decodes the primary image of a HEIC/HEIF file (rotation already applied by libheif). */
export async function decodeHeif(f: File): Promise<ImageBitmap> {
  const libheif = await loadLib();
  const images = new libheif.HeifDecoder().decode(new Uint8Array(await f.arrayBuffer()));
  const img = images[0];
  if (!img) throw new Error('heif: no image');
  try {
    const w = img.get_width(), h = img.get_height();
    const data = await new Promise<ImageData>((ok, bad) =>
      img.display(new ImageData(w, h), (d) => (d ? ok(d) : bad(new Error('heif: decode')))),
    );
    return await createImageBitmap(data);
  } finally {
    for (const i of images) i.free?.();
  }
}
