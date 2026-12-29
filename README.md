# Random Chess

3D chess that starts normal and doesn't stay that way.

**Play it: https://ivanbogdanov051-blip.github.io/random-chess/**

A randomizer throws events at the board while you play: new pieces, portals, bombs, tilting tables, knights with lasers. Pick how bad it gets, from Classic (plain chess) to Meltdown.

- Play the computer (four difficulties), a friend online, or someone on the same screen
- 9 game modes, 107 chaos events, 19 extra pieces plus the Reality King, 10 abilities, 3 piece sets
- For online play, press **Friend online**, create a room, and send the link or code

## Game modes

| Mode | How it plays |
| --- | --- |
| Standard | Normal chess with a randomizer at the pace you pick |
| Survival | A disaster after every move |
| Time and 10 | 10 turns each to prepare behind a wall, then 10 disasters and 10 chaos events in a row |
| Extreme player | A third player, the Reality King, picks a chaos event every 3 moves |
| Shop | Collect coins, then buy and sell pieces, abilities and tricks |
| Rule | Both kings are Reality Kings, and the only chaos is what they pick |
| Mystery army | Random back row, the same for both sides |
| Body snatchers | Pieces you capture join your side |
| Hill rush | Checkmate, or get your king safely to the centre |

Extreme player works online with three people, or two and a computer.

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
