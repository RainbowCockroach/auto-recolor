---
name: recolor-sprites
description: Recolor PNG sprites or game art into many colors with the Auto Recolor command-line tool, keeping shading, soft edges and 16-bit depth. Use when asked to recolor, make color variants or swatches of a PNG, apply a palette (Sims 4 hair, Pooklet, custom hex colors) to images, or reproduce what the Auto Recolor web app does from a script.
---

# Recolor sprites with Auto Recolor

The CLI runs the web app's own engine in Node: same pixels, same file names, same settings file.
Everything prints one JSON object on stdout. Errors print `{"error": "..."}` on stderr, exit code
1 (an input file is bad) or 2 (the command or an option is wrong; the message says what to fix).

Run from the repo root once: `npm install`. Then, from any folder:

```
node <repo>/scripts/recolor-cli.mjs help
```

## Workflow

1. **Look first.** `analyze <png or folder>...` lists each image's hues, strongest first:
   `{"hue": 139.3, "name": "green", "swatch": "#5ca448", "share": 0.36}`. The first is what gets
   recolored by default. If it is the wrong part (e.g. the skin instead of the hair), pass that
   part's hue with `--hue <degrees>`.
2. **Dry run.** `recolor ... --dry-run` lists every file it would write, without writing.
3. **Recolor.** `recolor <png or folder>... --out <folder>` with colors from any mix of:
   - `--color palette/name=#hex` (repeatable; `--color red=#d64541` goes in palette `colors`)
   - `--preset <id>` (repeatable; ids from `presets`, e.g. `ea-hair`, `pooklet`)
   - `--settings <file>`: a file saved by the app's "Save settings", which also carries the dials
   - none of these: the app's three default palettes
4. **Check.** Open one or two written PNGs and look at them before reporting success.

Output: `<out>/<image>/<image>_<palette>_<color>.png`, names lower-cased with dashes
(`My Tree.png` + palette `warm` + color `red` → `my-tree/my-tree_warm_red.png`). Existing files
are overwritten. A folder input takes the PNGs directly inside it, not subfolders.

## Settings

Flags override the settings file, which overrides the defaults.

| Flag | Default | What it does |
|---|---|---|
| `--mode painting\|flat\|manga` | painting | painting keeps shading ratios; flat is the old mode; manga is a cool-shadow/warm-highlight gradient map |
| `--scope main\|whole` | main | main: only the detected (or `--hue`) color and nearby hues; whole: every colorful pixel |
| `--tolerance <deg>` | 25 | hue range around the main color that is recolored |
| `--strength <0-1>` | 1 | opacity of the recolor over the original |
| `--match <0-1>` | 1 | painting/flat: how closely lightness lands on the target's |
| `--variety <0-1.5>` | 1 | painting/flat: how much original hue variation survives |
| `--saturation <x>` | 1 | painting/flat: multiplier on the target's saturation |
| `--shift <deg>` | 10 | manga: how far shadows lean blue and highlights yellow |
| `--contrast <x>` | 1 | painting/manga: how far shadows and highlights reach |

Greys, black outlines and fully transparent pixels are never changed in `main` scope. An image with
no real color gives a `warnings` entry: use `--scope whole` or `--hue`.

## Settings file

To hand settings back to a person, write the same file the app loads with "Load settings":

```json
{
  "kind": "auto-recolor-settings",
  "version": 1,
  "palettes": [{ "name": "warm", "colors": [{ "name": "red", "hex": "#d64541" }] }],
  "settings": { "mode": "painting", "scope": "main", "tolerance": 25, "strength": 1, "match": 1,
                "variety": 1, "saturation": 1, "shift": 10, "contrast": 1 }
}
```

Hex colors must be `#rrggbb`. Unknown or invalid settings fall back to their defaults.
