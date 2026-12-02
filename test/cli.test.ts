import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { buildColorTable, colorMask, computeStats, detectMainHue } from '../src/engine/analyze';
import { decodePng, encodePng } from '../src/engine/png';
import { recolor } from '../src/engine/recolor';
import { DEFAULT_SETTINGS, type Raster } from '../src/engine/types';
import { settingsFile, makePalette } from '../src/model';
import { run, UsageError } from '../scripts/recolor';

const dir = mkdtempSync(join(tmpdir(), 'auto-recolor-cli-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Green shades on top, a brown band below: one clear main hue and something it must leave alone.
const W = 8, H = 8;
const data = new Uint8Array(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const rgb = i < 48 ? [40, 90 + (i % 8) * 15, 50] : [110, 70, 40];
  data.set([...rgb, 255], i * 4);
}
const sprite: Raster = { width: W, height: H, depth: 8, data };
const spritePath = join(dir, 'My Tree.png');
writeFileSync(spritePath, encodePng(sprite));

type RecolorResult = { count: number; files: { file: string; palette: string; color: string }[]; warnings: string[] };

describe('cli', () => {
  test('writes the same pixels as the app, under the app file names', async () => {
    const out = join(dir, 'out1');
    const result = await run(['recolor', spritePath, '--color', 'warm/red=#d64541', '--out', out]) as RecolorResult;
    expect(result.files.map(f => f.file)).toEqual([join(out, 'my-tree', 'my-tree_warm_red.png')]);

    const t = buildColorTable(sprite);
    const hue = detectMainHue(t)!;
    const expected = recolor(sprite, t, colorMask(t, hue, DEFAULT_SETTINGS), computeStats(t, hue, DEFAULT_SETTINGS), '#d64541', DEFAULT_SETTINGS);
    expect(decodePng(readFileSync(result.files[0]!.file)).data).toEqual(expected.data);
  });

  test('takes palettes and settings from a saved settings file, flags win', async () => {
    const file = join(dir, 'settings.json');
    const palettes = [makePalette('cool', [['blue', '#3d7be0'], ['teal', '#23a9a0']])];
    writeFileSync(file, JSON.stringify(settingsFile(palettes, { ...DEFAULT_SETTINGS, mode: 'manga', strength: 0.5 })));
    const result = await run(['recolor', dir, '--settings', file, '--strength', '0.8', '--dry-run']) as RecolorResult & { settings: typeof DEFAULT_SETTINGS };
    expect(result.settings).toMatchObject({ mode: 'manga', strength: 0.8 });
    expect(result.files.map(f => `${f.palette}/${f.color}`)).toEqual(['cool/blue', 'cool/teal']);
  });

  test('analyze reports the main hue first', async () => {
    const result = await run(['analyze', spritePath]) as { images: { mainHue: number; hues: { name: string }[] }[] };
    expect(result.images[0]!.hues[0]!.name).toBe('green');
    expect(result.images[0]!.mainHue).toBeCloseTo(detectMainHue(buildColorTable(sprite))!, 0);
  });

  test('presets lists library ids', async () => {
    const result = await run(['presets']) as { presets: { id: string }[] };
    expect(result.presets.map(p => p.id)).toContain('pooklet');
  });

  test.each([
    [['recolor', spritePath, '--mode', 'nope']],
    [['recolor', spritePath, '--strength', 'lots']],
    [['recolor', spritePath, '--color', 'red']],
    [['recolor', spritePath, '--preset', 'nope']],
    [['recolor', spritePath, '--unknown']],
    [['recolor', join(dir, 'missing.png')]],
    [['explode']],
  ])('rejects %j as a usage error', async args => {
    await expect(run(args)).rejects.toBeInstanceOf(UsageError);
  });
});
