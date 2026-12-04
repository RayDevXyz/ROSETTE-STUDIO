<p align="center">
  <img src="src/logo.svg" width="120" alt="Rosette Studio logo: an old Gothic bookcase">
</p>

<h1 align="center">Rosette Studio</h1>

<p align="center"><i>A small workshop for carved corner rosettes on bookcases.</i></p>

<p align="center"><a href="LICENSE"><img alt="License: CC BY-NC-SA 4.0" src="https://img.shields.io/badge/license-CC%20BY--NC--SA%204.0-8b1e1e"></a></p>

Old bookcases often have a carved wooden rosette on each corner block. **Rosette Studio** makes that idea 3D-printable. A holder press-fits onto your bookcase without screws or glue, and a small carved plate pops into its face. You design the plates in the browser, export print-ready STL files, and swap plates whenever you like.

Everything runs in one HTML file with no build tools, no server and no dependencies.

**Open it:** https://raydevxyz.github.io/ROSETTE-STUDIO/

---

## Features

**Plate designer**
- Build a carving from layers: frame beads, rings, discs and domes, squares, petals, rays, dots, stars and polygons, text, and your own images (white is high, black is low)
- Blend modes per layer: *raise*, *add*, *carve* and *set*
- Presets: classic bullseye, carved flower, sunburst, compass star, monogram, blank
- Live 3D preview and a height map, with undo and redo

**Holder designer**
| Type | Fits | How it holds |
|---|---|---|
| Post | a square upright | wraps three sides and hooks behind it |
| Shelf edge | the front edge of a shelf | U-clamp over the edge |
| L · left / right | where a shelf meets a side panel | clamps the shelf, with legs on both sides of the panel |
| Split post / split edge | a post or shelf edge | two jaws slide into each other; the rosette face slides over their rail and locks them |

- **Turn** and **tip** the rosette (single-piece holders), for example 45° to face out across a corner
- Every wood size and tolerance is adjustable
- An exploded view shows how the split clamp goes together

**Export**
- A `.zip` with print-ready STL files already oriented for the printer bed, a small fit-test print, and print notes
- Save and open designs as `.json`
- Your work is kept in your browser automatically (localStorage)

## Use it

Open `index.html` in any modern browser (Chrome, Edge, Firefox or Safari). That's all.

### Host it on GitHub Pages

1. Create a new repository on GitHub, for example `rosette-studio`, and push this folder to it:
   ```bash
   git init
   git add .
   git commit -m "Rosette Studio"
   git branch -M main
   git remote add origin https://github.com/<your-user>/<your-repo>.git
   git push -u origin main
   ```
2. On GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*, choose branch **main** and folder **/ (root)**, then click **Save**.
4. After a minute the site is live at `https://<your-user>.github.io/<your-repo>/`.

The empty `.nojekyll` file tells GitHub Pages to serve the files as they are.

To show a "Source on GitHub" link on the About page, set `REPO_URL` at the top of `src/app.js` and rebuild (see below).

## How the system fits together

- **The plate** is a square tile with a flat base and relief carving on top. Its base is exactly as thick as the holder's socket is deep, so the plate sits flush and only the carving stands proud. Default: 23.7 × 23.7 mm, 2.4 mm base, up to 2.2 mm of relief.
- **The socket** has small crush ribs that grip the plate by 0.10 mm per side. That's snug enough to stay put and loose enough to pry out with a fingernail at the notch.
- **The holder** grips the wood with crush ribs (0.20 mm per side by default). The ribs absorb small differences between printers and wood, and they don't mark the wood.
- **The split clamp** has two jaws whose fingers interleave in front of the wood. Together they form a T-rail with 45° sides. The rosette face slides over that rail, which locks the jaws together, and a friction rib in the slot holds the face in place.
- **Magnets (optional):** pockets for 6×2 mm magnets in the holder and 6×1 mm in the plate.

## Printing

> These designs have been checked digitally: every mesh is watertight, and the assembled parts only touch where the crush ribs are meant to. They have **not been print-tested yet**, so print the fit test first.

1. **Fit test first.** Every holder export includes a small fit-test print. If it's too loose or too tight, change *crush rib* (Holder → Fit & tolerances) by 0.05 mm and export again.
2. **Holders:** print them as exported, with no supports. PETG grips best; PLA works. Use 0.2 mm layers and 3 walls.
   - Post and edge holders stand on their end.
   - L-corners print face down when straight and legs down when angled.
   - Split-clamp jaws lie on their leg with the fingers up, and the face stands on its bottom end.
   - Angled holders export as three overlapping solids (clip, wedge and face). PrusaSlicer, Bambu Studio, OrcaSlicer and Cura merge them into one part.
3. **Plates:** print them flat with the carving up and no supports. Fine layers (0.08–0.12 mm) bring out the carving. Wood-fill or ivory filaments give a classic look.

## Project structure

```
index.html            the built app, served by GitHub Pages
build.py              builds index.html from src/
src/
  shell.html          page layout and the medieval theme (CSS)
  app.js              UI, WebGL viewer, export, undo, storage
  core.js             geometry engine (plates, holders, STL and zip writers), with no DOM
  logo.svg            the bookcase logo (also used as the favicon)
tests/
  test_core.js        builds every holder type and plate preset
  test_split.js       split clamp: assembled, exploded, print parts, fit tests
  test_collide.js     checks that assembled split-clamp parts don't collide
  check_stl.py        checks every STL is watertight
generator/            the original Python generator (no browser needed)
```

### Build

After editing anything in `src/`, rebuild the single-file app:

```bash
python3 build.py
```

### Test

Requires Node.js. `check_stl.py` also needs Python 3 with NumPy.

```bash
node tests/test_core.js
node tests/test_split.js
node tests/test_collide.js
python3 tests/check_stl.py tests/out
```

### How the geometry works

- **Plates** are height maps (0.1 mm grid on export), meshed as a closed solid with a chamfered edge.
- **Straight holders** are built from axis-aligned boxes and meshed exactly on a rectilinear grid, so the STLs are crisp and small.
- **Angled holders** are three exact closed solids (clip, convex wedge and rotated face), placed so they overlap; your slicer merges them.
- **Exports** are written in the browser as binary STL and packed into a `.zip`, compressed with the browser's built-in `CompressionStream` where available.

### Python generator

`generator/` contains the original command-line version: the post, edge and L-corner holders plus plate presets, and `png2plate.py` to turn any grayscale image into a plate. See [`generator/README.md`](generator/README.md).

## Contributing

Contributions are welcome: bug fixes, new presets, new holder types and print-test reports. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

© 2026 Ray. Licensed under [Creative Commons BY-NC-SA 4.0](LICENSE).

- ✅ Use it, print the parts for yourself, share them, change them and contribute back
- ✅ Credit *Rosette Studio by Ray* and link back here
- ❌ **No commercial use.** Don't sell the software, the STL files or printed parts, or offer it as a paid service
- 🔁 Share changed versions under the same license

For commercial use, ask first.
