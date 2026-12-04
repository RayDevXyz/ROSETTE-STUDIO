# Rosette Studio · Python generator

The command-line version of the holders and plates, for when you'd rather script than click. The web app in the repository root covers everything here plus the split clamp and angled holders.

A press-fit corner block for 20 × 20 mm bookcase wood. The block has a square socket on its face, and carved-look rosette plates pop into it and out again.

## Which clip?

| File | Fits | How it holds |
|---|---|---|
| `clip_post.stl` | a 20 × 20 mm square post/upright | wraps 3 sides and snaps behind the post with stepped lips; crush ribs take up slack |
| `clip_edge.stl` | the front edge of a 20 mm thick shelf | U-clamp pushed onto the edge; its legs reach 14 mm over and under the shelf; crush ribs grip it |
| `corner_L_left.stl` / `corner_L_right.stl` | the joint where a shelf meets a side panel (rosette over the joint, arms up the panel and along the shelf) | clamps the shelf top and bottom; legs on both sides of the panel; crush ribs everywhere |

### L-corner notes
- **Left** means the side panel is on the left and the shelf runs to the right. **Right** is the mirror image.
- For the corner **under** a shelf, take the *other* hand and turn it upside down (rotate 180°). So the two files cover all four corners of a shelf.
- If the cabinet stands against a wall or another cabinet and there's no room for the leg on the outside of the panel, run `python rosette.py --no-outer-leg`. The shelf clamp alone holds it.
- If your panel or shelf isn't 20 mm, use `--panel 18 --shelf 22` (for example). The arm length is `arm` in `Params` (40 mm from the joint).
- **Print it face down** (the STL is already oriented that way). All the legs then grow straight up with no supports.

**Print a `fit_test_*` slice first.** It's 6 mm long and takes about 10 minutes. It should push on firmly by hand and stay put. If it doesn't, change `crush_rib` in `rosette.py` (±0.05 mm per step) and regenerate.

## Fit numbers (defaults)

- Wood channel: 20.30 mm, ribs 0.35 mm → **0.20 mm interference per side** on the wood
- Socket: 24.0 mm, plate 23.7 mm, ribs 0.25 mm → **0.10 mm interference per side** on the plate (a snug pop-in that you can pry out)
- The plate base is 2.4 mm, the same as the socket depth, so the plate sits flush and the carving stands up to 2.2 mm proud
- To get a plate out, put a fingernail or a small flat screwdriver in the notch at the bottom edge

## Printing

- **Clips**: print **standing on end** (the STL is already oriented that way). The legs flex across the layers instead of between them, and the U-profile needs no supports. The socket's top edge is a short 24 mm bridge, which is fine without supports. Use PETG if you can, because it handles snap-fits better than PLA. 0.2 mm layers, 3 walls.
- **Plates**: print **flat, carving up**, with no supports. Use 0.08–0.12 mm layers (or adaptive layers) so the carving comes out crisp. A wood-fill PLA or a "silk ivory" filament gives the classic carved-rosette look.

## Make your own plates

```
python png2plate.py my_design.png --frame          # white = high
python png2plate.py depth.png --invert --relief 1.8
```
The image is center-cropped to a square. 237 × 237 px = 0.1 mm per pixel. You can use depth maps of real wood rosettes, your own grayscale drawings, or logos.

In other CAD software, the envelope to design in is **23.7 × 23.7 mm, 2.4 mm base, up to 2.2 mm relief**.

## Change sizes

Edit `Params` in `rosette.py` (wood size, face size, socket size, tolerances), then run:

```
python rosette.py              # regenerates everything into ./stl
python rosette.py --magnets    # 6x2 mm magnet pocket in the clip + 6x1 mm in each plate
python rosette.py --profile 18 # e.g. 18 mm wood (post/edge clips)
```
Requires Python 3 with numpy and scipy (Pillow for png2plate). `render_preview.py` makes preview.png (and `main_corner()` makes preview_corner.png).
