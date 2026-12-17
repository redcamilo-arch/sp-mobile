# Photo scan engine

## 2.1.0
- Colour can be chosen: `auto`, `off` (only the shape) or `on` (colour counts a lot).
- `auto` also compares photos by shape only, for parts with another paint than in the catalogue.

## 2.0.0
- A part can have several pictures, each marked `cad` (from Inventor) or `photo`. The picture that fits best counts.
- Against a CAD picture only the shape is compared, not the colour.
- The outline is compared in 24 turns instead of 4, so the camera may be held at any angle.

## 1.0.0
- Own module with its own version. Same calculation and same scores as in the platform.
