# Window overlay masters

The overlay draws Milgard V250, V300, V400, A250, and Andersen 100 from these photos. Each file is one real window, straightened, with the glass cut out so the opening can take on the house photo. The frame border stays at the inch size in `data/overlay-specs.json`.

## Add a better photo

1. Crop to the outside of the frame. A little wall at the edge is fine. The glass can stay in the picture for now.
2. Save a PNG named `{series}_{style}_{color}.png`. Series is `V250`, `V300`, `V400`, `A100`, or `A250`. Style is `hslider`, `vslider`, `picture`, or `casement`.
3. Put the inch size of the frame (outside edge to the glass) in the manifest as `bandIn`. Use the sightline from `data/overlay-specs.json` for that series. If the photo includes a flush fin or Z-bar, set `includesFin` to true and set `bandIn` to the sightline plus that lip.
4. Set `framePx` to the pixel inset of the glass on each side, and `pixelsPerInch` to that inset divided by `bandIn`.
5. List the file in `masters/manifest.json` with `origin` set to `photo`. A recolor of a real photo is `origin: "recolor"` and `candidate: true`.
6. Bump the cache name in `sw.js` so installed copies pick up the new file.

Glass must be transparent. Meeting stiles and check rails stay opaque. Grid bars are stored separately (`bar-a100.webp`, `bar-milgard.webp`) and drawn only when grids are on.

Colors with no showroom photo are recolors and are marked `candidate`. Do not present a candidate as a factory color chip.
