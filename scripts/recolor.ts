// Command-line recolor for scripts and AI coding agents: the same engine, settings file and
// output names as the web app, without a browser. Every answer is one JSON object on stdout;
// errors are a JSON object on stderr with exit code 1 (bad input file) or 2 (bad command).
// Started by scripts/recolor-cli.mjs, which bundles this file first:
//
//   node scripts/recolor-cli.mjs help
//   node scripts/recolor-cli.mjs analyze sprites/tree.png
//   node scripts/recolor-cli.mjs recolor sprites/ --settings auto-recolor-settings.json --out recolored
//
// Output matches the app's "Save to folder": <out>/<image>/<image>_<palette>_<color>.png.
// #region Setup
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildColorTable, colorMask, computeStats, detectMainHues } from '../src/engine/analyze';
import { hueName, oklchToHex } from '../src/engine/color';
import { decodePng, encodePng } from '../src/engine/png';
import { applyColors, recolorColors } from '../src/engine/recolor';
import { DEFAULT_SETTINGS, type Settings } from '../src/engine/types';
import { defaultPalettes, folderName, makeColor, makePalette, outputsFor, readSettings, readSettingsFile, type Palette } from '../src/model';
import { PRESETS } from '../src/presets';
// #endregion

// #region Config
export const HELP = `Auto Recolor CLI: recolors PNG sprites into every color of your palettes.

Commands
  recolor <png or folder>...   Write <out>/<image>/<image>_<palette>_<color>.png for every color.
  analyze <png or folder>...   Size, bit depth and the hues each image could be recolored by.
  presets                      The built-in palette library (ids for --preset).
  help                         This text.

Palettes (recolor). Combined in this order; with none given, the app's default palettes are used.
  --settings <file>            A settings file saved by the app ("Save settings"): palettes and settings.
  --preset <id>                A library palette, e.g. --preset pooklet. Repeatable.
  --color <palette/name=#hex>  One color, e.g. --color warm/red=#d64541. Repeatable. No "palette/" means "colors".

Settings (recolor). Flags override the settings file, which overrides the defaults.
  --mode painting|flat|manga   Default painting.
  --scope main|whole           main: only the image's main color. whole: everything. Default main.
  --tolerance <degrees>        Hue range that still counts as the main color. Default 25.
  --strength <0-1>             How much of the recolor is applied. Default 1.
  --match <0-1>                Painting/flat: how closely lightness follows the target. Default 1.
  --variety <0-1.5>            Painting/flat: how much original hue variation survives. Default 1.
  --saturation <number>        Painting/flat: multiplier on the target's saturation. Default 1.
  --shift <degrees>            Manga: how far shadows lean blue and highlights yellow. Default 10.
  --contrast <number>          Painting/manga: how far shadows and highlights reach. Default 1.
  --hue <degrees>              The color to replace, as an OKLCH hue from "analyze". Default: detected main hue.

Output (recolor)
  --out <folder>               Where to write. Default ./recolored. Existing files are overwritten.
  --dry-run                    List the files without writing them.

Exit codes: 0 done, 1 an input file couldn't be read, 2 the command or an option is wrong.`;

const NUMBER_SETTINGS = ['tolerance', 'strength', 'match', 'variety', 'saturation', 'shift', 'contrast'] as const;

const OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  settings: { type: 'string' },
  preset: { type: 'string', multiple: true },
  color: { type: 'string', multiple: true },
  mode: { type: 'string' },
  scope: { type: 'string' },
  hue: { type: 'string' },
  out: { type: 'string' },
  'dry-run': { type: 'boolean' },
  tolerance: { type: 'string' },
  strength: { type: 'string' },
  match: { type: 'string' },
  variety: { type: 'string' },
  saturation: { type: 'string' },
  shift: { type: 'string' },
  contrast: { type: 'string' },
} as const;

export class UsageError extends Error {}
// #endregion

// #region Main flow
export async function run(argv: string[]): Promise<unknown> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError(`${e instanceof Error ? e.message : String(e)}. Run "help" for the options.`);
  }
  const { values, positionals } = parsed;
  const [command, ...paths] = positionals;
  if (values.help || !command || command === 'help') return { help: HELP };

  if (command === 'presets') {
    return {
      presets: PRESETS.map(p => ({ id: p.id, title: p.title, paletteName: p.name, uses: p.uses, description: p.description, credit: p.credit, colors: p.colors.map(([name, hex]) => ({ name, hex })) })),
    };
  }

  if (command !== 'recolor' && command !== 'analyze') throw new UsageError(`Unknown command "${command}". Use recolor, analyze, presets or help.`);
  const files = listPngs(paths);

  if (command === 'analyze') {
    const images = [];
    for (const file of files) {
      const raster = readPng(file);
      const hues = detectMainHues(buildColorTable(raster)).map(candidate => ({
        hue: round(candidate.hue),
        name: hueName(candidate.hue),
        swatch: oklchToHex({ l: candidate.l, c: candidate.c, h: candidate.hue }),
        share: round(candidate.share, 3),
      }));
      images.push({ file, width: raster.width, height: raster.height, depth: raster.depth, mainHue: hues[0]?.hue ?? null, hues });
    }
    return { images };
  }

  let palettes: Palette[] = [];
  let settings: Settings = { ...DEFAULT_SETTINGS };
  if (values.settings) {
    let loaded;
    try {
      loaded = readSettingsFile(JSON.parse(readFileSync(values.settings, 'utf8')));
    } catch (e) {
      throw new Error(`Couldn't read the settings file ${values.settings}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
    if (!loaded) throw new UsageError(`${values.settings} isn't an Auto Recolor settings file (it needs "kind": "auto-recolor-settings").`);
    palettes.push(...(loaded.palettes ?? []));
    settings = loaded.settings ?? settings;
  }

  for (const id of values.preset ?? []) {
    const preset = PRESETS.find(p => p.id === id);
    if (!preset) throw new UsageError(`No preset "${id}". Known: ${PRESETS.map(p => p.id).join(', ')}.`);
    palettes.push(makePalette(preset.name, preset.colors, preset.id));
  }

  for (const spec of values.color ?? []) {
    const match = /^(?:(.+?)\/)?(.+)=(#[0-9a-f]{6})$/i.exec(spec);
    if (!match) throw new UsageError(`--color "${spec}" should look like warm/red=#d64541.`);
    const paletteName = match[1] ?? 'colors';
    const existing = palettes.find(p => p.name === paletteName && !p.presetId);
    const [name, hex] = [match[2]!, match[3]!.toLowerCase()];
    if (existing) existing.colors.push(makeColor(name, hex));
    else palettes.push(makePalette(paletteName, [[name, hex]]));
  }
  if (!palettes.length) palettes = defaultPalettes();

  const overrides: Record<string, unknown> = { mode: values.mode, scope: values.scope };
  for (const name of NUMBER_SETTINGS) {
    if (values[name] !== undefined) overrides[name] = Number(values[name]);
  }
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    const checked = readSettings({ [name]: value })[name as keyof Settings];
    if (checked !== value) throw new UsageError(`--${name} ${String(value)} isn't a valid value. Run "help" for the choices.`);
    (settings as unknown as Record<string, unknown>)[name] = value;
  }

  let pickedHue: number | null = null;
  if (values.hue !== undefined) {
    pickedHue = Number(values.hue);
    if (!Number.isFinite(pickedHue)) throw new UsageError(`--hue "${values.hue}" should be a number of degrees, e.g. 140.`);
  }

  const outFolder = resolve(values.out ?? 'recolored');
  const isDryRun = values['dry-run'] ?? false;
  const takenFolders = new Set<string>();
  const written = [];
  const warnings: string[] = [];
  for (const file of files) {
    const raster = readPng(file);
    const table = buildColorTable(raster);
    const folder = folderName(basename(file), takenFolders);
    takenFolders.add(folder);

    // Same choice as the app: a picked hue, else the detected one, else 0 for an image with no real color.
    const detectedHue = detectMainHues(table)[0]?.hue ?? null;
    const hue = pickedHue ?? detectedHue ?? 0;
    const stats = computeStats(table, hue, settings);
    const mask = colorMask(table, hue, settings);

    if (!isDryRun) mkdirSync(join(outFolder, folder), { recursive: true });
    for (const output of outputsFor(folder, palettes)) {
      const path = join(outFolder, folder, output.file);
      if (!isDryRun) {
        const colors = recolorColors(table, mask, stats, output.color.hex, settings, raster.depth);
        writeFileSync(path, encodePng(applyColors(raster, table, colors)));
      }
      written.push({ image: file, palette: output.palette.name, color: output.color.name, hex: output.color.hex, file: path });
    }
    if (detectedHue === null && pickedHue === null && settings.scope === 'main') warnings.push(`${file} has no real color, so "main" scope changes nothing. Try --scope whole.`);
  }

  return {
    out: outFolder,
    dryRun: isDryRun,
    settings,
    palettes: palettes.map(p => ({ name: p.name, colors: p.colors.map(c => ({ name: c.name, hex: c.hex })) })),
    count: written.length,
    files: written,
    warnings,
  };
}

// #endregion

// #region Helpers
function listPngs(paths: string[]): string[] {
  if (!paths.length) throw new UsageError('Give at least one PNG file or folder.');
  const files: string[] = [];
  for (const path of paths) {
    let isFolder;
    try {
      isFolder = statSync(path).isDirectory();
    } catch {
      throw new UsageError(`${path} doesn't exist.`);
    }
    if (!isFolder) { files.push(path); continue; }
    const inside = readdirSync(path).filter(name => name.toLowerCase().endsWith('.png')).sort();
    if (!inside.length) throw new UsageError(`${path} has no PNG files.`);
    files.push(...inside.map(name => join(path, name)));
  }
  return files;
}

function readPng(file: string) {
  try {
    return decodePng(readFileSync(file));
  } catch (e) {
    throw new Error(`Couldn't read ${file} as a PNG: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

function round(value: number, digits = 1) {
  return Number(value.toFixed(digits));
}
// #endregion
