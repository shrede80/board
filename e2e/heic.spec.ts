import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { login, newProject, saved } from './helpers';

/**
 * iPhone photos (HEIC) added on a laptop: Chrome can't decode them itself, so the app decodes them
 * (libheif, loaded on demand) before compressing and uploading. A format no one can read (TIFF here)
 * says so by name instead of a bare «ما انرفعت».
 */
test.skip(({ viewport }) => (viewport?.width ?? 0) < 760, 'laptop browser (Safari on the phone reads HEIC itself)');

// 640×480: left half red, right half blue
const HEIC = readFileSync('e2e/fixtures/photo.heic');

test('a HEIC photo uploads from the laptop; an unreadable format names itself', async ({ page }) => {
  await login(page);
  await newProject(page, 'صور الآيفون', 'short');
  await page.getByText('الستوري بورد').click();
  await page.getByRole('button', { name: '+ شخصية' }).click();
  await page.getByTestId('lib-name').fill('ريم');

  // the system may leave the type empty for .heic: the extension is enough
  const upload = page.waitForResponse((r) => r.url().endsWith('/api/images') && r.request().method() === 'POST');
  await page.getByTestId('gallery-input').setInputFiles({ name: 'IMG_0001.HEIC', mimeType: '', buffer: HEIC });
  const res = await upload;
  expect(res.status()).toBe(200);
  const { id } = (await res.json()) as { id: string };
  const tile = page.getByTestId('gallery-tile');
  await expect(tile).toHaveCount(1);
  await expect(tile).not.toContainText('ما انرفعت');
  await saved(page);

  // what was stored is the photo itself, the right size and colours
  const px = await page.evaluate(async (imageId) => {
    const bmp = await createImageBitmap(await (await fetch(`/api/images/${imageId}`)).blob());
    const cv = new OffscreenCanvas(bmp.width, bmp.height);
    const g = cv.getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    const at = (x: number) => Array.from(g.getImageData(x, bmp.height / 2, 1, 1).data.slice(0, 3));
    return { w: bmp.width, h: bmp.height, left: at(10), right: at(bmp.width - 10) };
  }, id);
  expect([px.w, px.h]).toEqual([640, 480]);
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 40);
  expect(near(px.left, [220, 60, 40]), `left ${px.left}`).toBe(true);
  expect(near(px.right, [40, 90, 200]), `right ${px.right}`).toBe(true);

  // TIFF: the browser can't read it → the message names the format
  await page.getByTestId('gallery-input').setInputFiles({ name: 'scan.tif', mimeType: 'image/tiff', buffer: Buffer.from('II*\0' + 'x'.repeat(200)) });
  await expect(page.getByText('صيغة الصورة (TIF) ما يقرأها المتصفح', { exact: false }).first()).toBeVisible();
});
