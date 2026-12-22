# Flanor Studio

[Live island](https://flanorstudio.ir/)

A Persian-language portfolio you explore by driving a Peugeot Pars around a 3D island. Visit the Pazelit, Kif Koochooloo, and Lajvardineh exhibits, or stop at Discord House to join the studio community. The map lets you travel directly, and the game and community links also work without WebGL.

## Explore the island

- Drive the original white Peugeot Pars across the 48 × 46-radius island, including the scenic coastal road.
- Find the three game exhibits and Discord House using destination markers or the map.
- Enter a colored arrival ring and press E or tap the visit button to open an exhibit while moving.
- Discover the Persian hillside sign, **استودیو فلانور**, with freestanding lettering shaped from Vazirmatn.
- Drive on pavement, grass and sand with different handling, steering, sliding, jumping and suspension responses.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

## Controls

| Control | Action |
| --- | --- |
| WASD or arrow keys | Drive |
| Space | Jump |
| Shift | Boost |
| X | Brake |
| E | Visit a nearby exhibit |
| M | Open or close the map |
| R | Return to the starting point and restore the scenery |
| Escape | Open the driving guide or close a dialog |
| Mouse wheel | Zoom |

Crates and pots slide or break depending on impact speed. Benches and lamps tip, and trees resist light impacts. Buildings, rocks, the pond and the hillside are solid. On touchscreens, use the on-screen steering, acceleration, reverse, brake, boost, jump and contextual visit buttons.

## Validation

```sh
node tests/driving.mjs
npm run check
npm run build
```

The simulation checks compare acceleration, braking, steering, sliding, jumping and collisions at 30, 60 and 120 FPS, and exercise prop responses and reset. Astro generates a static site in `dist/`. Use `npm run preview` to preview the production build locally.

## Project structure

| Path | Responsibility |
| --- | --- |
| `src/game/layout.ts` and `stations.ts` | Island dimensions, roads, vehicle dimensions and destination positions |
| `src/game/driving.ts` | Fixed-step arcade driving and collision simulation |
| `src/game/pars.ts` | Original Peugeot Pars geometry, materials and animation |
| `src/game/world.ts`, `terrain.ts` and `plaza.ts` | Island scenery, grass, water and hillside landmark |
| `src/game/interface.ts` and `map.ts` | Persian HUD, destination prompts, dialogs and maps |
| `src/projects.ts` | Game and community content |
| `tests/driving.mjs` | Deterministic driving and scenery checks |

## Assets and credits

The Peugeot Pars was modeled using [reference photographs](https://en.wikipedia.org/wiki/Peugeot_Pars).

The interface uses [Vazirmatn](https://github.com/rastikerdar/vazirmatn) for Persian and Space Grotesk for Latin. The hillside sign uses right-to-left outlines from Vazirmatn at weights 650 and 900.

The material and grass techniques draw on [Bruno Simon’s 2025 portfolio](https://github.com/brunosimon/folio-2025). The bench, lantern, streetlight, and cherry tree models in `src/assets/island-props.glb` were adapted from the [portfolio source at 70764a9](https://github.com/brunosimon/folio-2025/tree/70764a94756cc4de564e493c8ba46c4b5fe03ed1/static) and are distributed with [its MIT license](public/licenses/bruno-simon.txt).

## GitHub Pages

Set **Settings → Pages → Source** to **GitHub Actions**. The included workflow builds and publishes pushes to `main`. The default site URL is `https://flanorstudio.ir` with base path `/`. Optional repository variables `PAGES_ORIGIN` and `PAGES_BASE` override those settings.
