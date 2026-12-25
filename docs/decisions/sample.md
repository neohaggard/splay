# The sample app: Shoal

An ocean swimming club, in `examples/shoal`. It is the first thing people see in Splay.

- **One idea, used everywhere: the swim cap.** Everyone is their cap, and each swim is one cap in a season's stack. It gives
  14 people faces without photos. Turned down: photos (licences, blurry when zoomed) and an icon library (looks like
  every other app).
- **Seven flat inks, no gradients or shadows.** Taken from beach flags and zinc, not the pale blue every water app uses. Each
  spot owns an ink, so its poster, map, pin and caps match. Cost: a new spot needs a new ink, or has to share one.
- **One coastline, drawn once** (`drawing/coast.ts`) and cropped by every map. Depth bands are the shoreline
  stroked wider and wider. Cost: moving a headland means checking all six spots.
- **Detail screens sit above the tabs**, not inside one. A swimmer can be opened from a meet, a spot or a swim, and Back has
  to return there. Turned down: shared route groups, which are harder to read.
- **Plain StyleSheet, with colours from `useTheme()`** passed inline. No style factory, because Splay edits what is written here.
- **The date is fixed** at Friday 12 February 2027, 6:10 am, so all the numbers agree and screenshots don't change.
- **Nothing is saved between launches.** State lives in two small contexts. Storage would add a dependency and show nothing new.
- **Links use `PressableLink`** because `Link asChild` drops function styles on the web.
