# Window overlay masters

The overlay draws Milgard V250, V300, V400, A250, Andersen 100, and IWC Ambassador 8200 from these photos. Each file is one real window, straightened, with the glass cut out so the opening can take on the house photo. The frame border stays at the inch size in `data/overlay-specs.json`.

## Add a better photo

1. Crop to the outside of the frame. A little wall at the edge is fine. The glass can stay in the picture for now.
2. Save a PNG named `{series}_{style}_{color}.png`. Series is `V250`, `V300`, `V400`, `A100`, or `A250`. Style is `hslider`, `vslider`, `picture`, or `casement`.
3. Put the inch size of the frame (outside edge to the glass) in the manifest as `bandIn`. Use the sightline from `data/overlay-specs.json` for that series. If the photo includes a flush fin or Z-bar, set `includesFin` to true and set `bandIn` to the sightline plus that lip.
4. Set `framePx` to the pixel inset of the glass on each side, and `pixelsPerInch` to that inset divided by `bandIn`.
5. List the file in `masters/manifest.json` with `origin` set to `photo`. A recolor of a real photo is `origin: "recolor"` and `candidate: true`.
6. Bump the cache name in `sw.js` so installed copies pick up the new file.

Glass must be transparent. Meeting stiles and check rails stay opaque. Grid bars are stored separately (`bar-a100.webp`, `bar-milgard.webp`) and drawn only when grids are on.

Colors with no showroom photo are recolors and are marked `candidate`. Do not present a candidate as a factory color chip.

## Installed photos

Noble job photos in `assets/gallery/installed/` are exterior shots, not showroom. The V300 white slider and the V250 white slider come from those. The V300 single-hung phone shot (IMG 3162) is too angled to square the check rail, so it is not the live master. The Z-bar width still comes from the manufacturer section. The V250 photo had the fin trimmed into a popout, so it is frame texture only.

IWC Ambassador 8200 (picture and horizontal slider, bronze) is in the picker. Sightlines are from the 8200 horizontal-sliding sheet: opening height is net frame height minus 3-1/2 inch, and the sheet calls the sightline even. The 3-lite photo (IMG 7238) has a bush across the lower right, so it is not a master. The sliding door (IMG 7240) is stored as `8900_hslider_bronze-anodized.webp` and is not drawn, because the overlay does not place patio doors.

`V400Tuscany_stack_white.webp` is the picture-over-slider stack. The quote book has one V400 line, not a separate Tuscany series, so that photo is not used for the V400 slider.

## Glass reflection

`desert-reflection.webp` is the view reflected in the glass. It is one horizontal Arizona photo: blue sky, distant mountains, and saguaros, used across the whole window.

Source: [Majestic Mountains and Saguaros in Tucson Desert](https://www.pexels.com/photo/majestic-mountains-and-saguaros-in-tucson-desert-37019457/) by Lindsey Willard, Tucson, Arizona.

License: [Pexels License](https://www.pexels.com/license/). Free to use and modify, including in a product. Attribution is not required. The photo itself is not resold.
