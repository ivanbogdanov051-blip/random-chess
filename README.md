# Random Chess

3D chess that starts normal and doesn't stay that way.

**Play it: https://ivanbogdanov051-blip.github.io/random-chess/**

A randomizer throws events at the board while you play: new pieces, portals, bombs, tilting tables, knights with lasers. Pick how bad it gets, from Classic (plain chess) to Meltdown.

- Play the computer (four difficulties), a friend online, or someone on the same screen
- 43 chaos events, 8 extra pieces, 10 abilities, 3 piece sets
- For online play, press **Friend online**, create a room, and send the link or code

## Run it locally

Open `index.html` in a browser. There is nothing to install or build. Online play needs an internet connection.

## Code

| File | What it does |
| --- | --- |
| `js/engine.js` | Rules, chaos events and the computer player. No graphics. |
| `js/pieces.js` | Piece models and materials, all generated in code |
| `js/view.js` | 3D scene, animations, particles, camera |
| `js/net.js` | Online rooms over PeerJS |
| `js/ui.js`, `js/main.js` | Interface and game flow |

Licences for bundled libraries and fonts are in `vendor/LICENSES.txt`.
