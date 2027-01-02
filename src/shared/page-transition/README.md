# Smooth page change

Opening a simulator, or going back to the homepage, is one continuous move instead of a flash of a loading screen. It works for every link that stays inside the site, from the hero's Open button, the "Pick a device" tiles, the footer and the simulators' own links.

1. **Old page (`leave.js`).** What was clicked grows into a cover: a tile spreads over the page, or the hero's 3D model stays while the page around it fades. Then the page changes.
2. **New page (`enter.js`).** It runs in `<head>` and draws the same cover in the same place, so the change cannot be seen. When the 3D scene is drawn and running smoothly, the cover fades away.

| File | What it does |
| :--- | :--- |
| `cover.js` | Draws the cover, and carries its look to the next page in `sessionStorage`. Both halves use it. |
| `leave.js` | Listens for clicks on links inside the site, plays the first half, prefetches pages the visitor points at. |
| `enter.js` | Shows the cover on the new page and decides when to lift it. |
| `page-transition.css` | Cover styles and the thin waiting line, which appears only after one second. |

## Adding a simulator

Put this in its `<head>`, after the theme script and before fonts and libraries, with the right number of `../`:

```html
<link rel="stylesheet" href="../../../shared/page-transition/page-transition.css">
<script src="../../../shared/page-transition/cover.js"></script>
<script src="../../../shared/page-transition/enter.js" data-name="LVDT" data-picture="lvdt"></script>
<script defer src="../../../shared/page-transition/leave.js"></script>
```

`data-picture` is a file name in `shared/home/img/` without `.webp`. It is used when someone opens the simulator directly. `npm run verify` checks that every simulator has these lines.

## Rules

- The cover lifts when the page has a `<canvas>` and its `#loading` element, if it has one, is hidden. Don't add a loading screen with another id.
- Timings are the constants at the top of `leave.js` (`MOVE_MS`) and `enter.js` (`LEAST_MS`, `SETTLE_MS`, `MOST_MS`). After 12 seconds the cover lifts whatever happens, so nobody gets stuck.
- `cover.js` must place the picture the same way on both pages. Change `fit()` only there.
- Ctrl, Cmd or middle click, and links to other sites, work as normal links. With "reduce motion" on, things fade and nothing moves.
