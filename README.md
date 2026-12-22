# Fleet Grid War

[![Tests](https://github.com/Ayano18/Battle-Ship-Game/actions/workflows/ci.yml/badge.svg)](https://github.com/Ayano18/Battle-Ship-Game/actions/workflows/ci.yml)

A two-player naval guessing game for the browser, drawn like an old console game. Hide five ships, then take turns firing at the other grid. Share a room code with a friend, or fight a bot with five difficulty levels.

![The title screen: a pixel-art battleship at sunset beside the game menu](docs/screenshots/title.png)

- Real-time play against a friend, with chat
- Five bot levels, from Easy to Insane
- Works on computers and phones, with mouse, touch or keyboard
- Runs without internet once it is installed
- The server decides everything, so a player cannot peek at the other fleet

It uses Node.js, Express 5, Socket.IO 4, Bootstrap 5 and plain JavaScript. There is no database, build step or API key.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```
git clone https://github.com/Ayano18/Battle-Ship-Game.git
cd Battle-Ship-Game
npm install
npm start
```

Then open <http://localhost:3000>.

On Windows you can double-click `Play Fleet Grid War.bat` instead of typing the last two commands. In VS Code, run `npm install` once and then press F5.

To try both sides on one computer, press **Host a room** in one tab and join it from another.

The game needs its Node.js server, so opening `index.html` directly, Live Server and GitHub Pages do not work.

## How to play

![Placing ships on the grid](docs/screenshots/placement.png)

1. **Place your fleet.** Drag ships onto the grid, or tap a ship and then a square. Rotate with the button or `R`. Ships may touch but not overlap.
2. **Take turns firing.** Each turn is one shot, hit or miss. The Insane bot is the one exception. A ring in the water is a miss and a fire is a hit.
3. **Sink all five ships to win.**

![A battle in progress, with burning ships on both boards](docs/screenshots/battle.png)

The boards also work from the keyboard: arrow keys move, and Enter places or fires.

### Play vs. Bot

You choose a difficulty before each new game. "Shots to win" is the average the bot needs to sink a randomly placed fleet, measured over 3,000 games per level.

| Difficulty | How it plays | Shots to win |
|---|---|---|
| Easy | Fires at random, even after a hit. | 95 |
| Normal | Searches at random. After a hit it tries the neighbouring squares and follows the line until the ship sinks. | 60 |
| Hard | Searches in a checkerboard pattern, then chases like Normal. | 51 |
| Brutal | Counts every way your remaining ships could still fit and fires at the likeliest square. | 45 |
| Insane | Aims like Brutal, and fires again after every hit. You still get one shot per turn. | 45 |

The bot waits 450 to 800 ms before each shot. It learns only the results of its own shots and is never given your board.

## Play on your local network

1. Start the server on one computer. If Windows Firewall asks, allow Node.js on **private** networks.
2. Find that computer's IPv4 address with `ipconfig` (Windows), or `ip addr` / `ifconfig` (Linux, macOS).
3. On another device on the same Wi-Fi, open `http://<that address>:3000`, for example `http://192.168.1.20:3000`.

The server listens on every network interface by default. Set `HOST=127.0.0.1` to keep it on your own computer.

## Play without internet

Only `npm install` needs the internet, and only once. After that the game runs and looks the same offline, because its styles and fonts are stored in `public/`. Two devices on the same Wi-Fi can play each other even if that Wi-Fi has no internet.

## How it prevents cheating

The server is the only place that knows both fleets, and it makes every decision.

- **Nothing hidden is sent.** A browser never receives the position of an unsunk enemy ship before the game ends, so there is nothing to find in DevTools. This applies to the bot's fleet too.
- **Every action is checked on the server:** fleet layout, turn order, grid bounds and repeat shots. Checks in the browser are only for quick feedback.
- **Seats are private.** Each player gets a secret `playerToken` for reconnecting. The other player never sees it.
- **Requests are limited** per connection: 40 events per 5 seconds, 10 join attempts per 30 seconds, and 5 chat messages per 5 seconds.

## Disconnects

If a player refreshes or drops out, their seat is held for 30 seconds while the opponent sees a countdown. If they return, the game carries on. If not, a battle is forfeited, and a room still placing ships reopens under the same code.

Rooms are kept in memory. Restarting the server ends every game, and the game must run as a single server process. Idle rooms are removed after 30 minutes and finished ones after 10.

## Chat

Chat appears when your opponent is a person. The server trims messages and rejects empty ones and those over 200 characters. The page shows them with `textContent`, so markup is never run. Mute drops your opponent's messages until you unmute.

## Development

| Command | What it does |
|---|---|
| `npm start` | Starts the game |
| `npm run dev` | Starts it and restarts when a file changes |
| `npm test` | Runs the tests |

To change the port or address, copy `.env.example` to `.env` and edit it. The messages between browser and server are listed in [docs/socket-events.md](docs/socket-events.md).

## Project layout

```
public/              Page, styles, fonts and browser modules
public/js/art.js     Colours and pixel art, all drawn in code
public/js/scene.js   The animated title screen
src/server.js        Express, Socket.IO events, limits and shutdown
src/roomManager.js   Rooms, phases, turns, reconnects and bot timing
src/gameLogic.js     Pure game rules
src/botAI.js         Bot targeting
src/chat.js          Chat validation and rate limiter
src/config.js        Settings
tests/               Unit tests (node:test)
docs/                Screenshots and the list of Socket.IO events
```

## License

The code is under the [MIT License](LICENSE). The Jersey 10 and Jersey 15 fonts in `public/fonts` are under the SIL Open Font License, and Bootstrap in `public/vendor` is under the MIT License. Their licences are included beside them.
