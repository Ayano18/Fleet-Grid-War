# Socket.IO events

The messages between the browser and the server. [src/server.js](../src/server.js) handles them, and [public/js/main.js](../public/js/main.js) is the browser side.


## Client to server

| Event | Payload |
|---|---|
| `room:create` | `{ playerName }` |
| `room:create-bot` | `{ playerName, difficulty }`, where difficulty is `easy`, `normal`, `hard`, `brutal` or `insane` |
| `room:join` | `{ roomCode, playerName }` |
| `room:rejoin` | `{ roomCode, playerToken }` |
| `room:leave` | none |
| `fleet:submit` | `{ ships: [{ id, row, col, orientation }] }`, where orientation is `H` or `V` |
| `fleet:randomize` | none |
| `shot:fire` | `{ row, col }` |
| `rematch:request` | none |
| `chat:send` | `{ text }` |

Every event accepts an acknowledgement callback. Creating, joining and rejoining a room use it to return `{ ok, roomCode, playerId, playerToken, playerName }` privately to that player.

## Server to client

| Event | Payload |
|---|---|
| `room:state` | Phase, players, ready flags, `currentTurnId`, `winnerId`, ships remaining, shots so far and sunk ships |
| `fleet:confirmed` | `{ ships, ready }`, your own ships only |
| `shot:result` | `{ shooterId, row, col, outcome, sunkShip? }` |
| `player:connection` | `{ playerId, connected, reconnectDeadlineMs }`, where the deadline is the milliseconds left, or `null` |
| `game:over` | `{ winnerId, reason, enemyFleet }`, where reason is `fleet_sunk`, `disconnect` or `forfeit` |
| `action:error` | `{ code, message }` |
| `chat:message` | `{ senderId, senderName, text, timestamp }` |
| `room:closed` | `{}`, when an idle room is removed |
| `session:replaced` | `{}`, when the same seat is opened in another tab |
