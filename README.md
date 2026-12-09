# Treasure Hunt

A treasure hunt that runs over the internet or in the same room. The host writes every clue and answer
before creating a room, shows a QR code, and starts the hunt when everyone has joined. Players join on
their phones, see clue 1 as soon as the host starts, and move on to the next clue after each correct answer.

## Run it

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit and integration tests
```

Environment variables:

- `PORT` – port to listen on (default `3000`).
- `PUBLIC_URL` – public address of the server, e.g. `https://hunt.example.com`. The QR code points here.
  Set this when hosting remotely; without it the QR code uses the address the host page was opened from.

## How it plays

1. **Host** opens the home page, adds clues with their answers (use `|` for alternative answers, e.g.
   `Taj Mahal|Taj`) and creates the room. The host's browser remembers the room so the host can return to it.
2. **Players** scan the QR code or type the room code, then enter a name.
3. **Host** presses *Start hunt*. Everyone in the room sees clue 1.
4. A correct answer (case, accents and punctuation are ignored) reveals the answer and unlocks the next clue.
5. The leaderboard on the host page ranks players by finish order, then by progress.

Players can reload or reconnect and keep their progress. Answers are never sent to players; only the host
sees the answer key.

## Notes

- Rooms live in memory on the server. They are lost when the server restarts and are cleared after 12 hours.
  This suits a single event; add a database if you need persistence.
- Anyone with a room code can join, so codes are only shared with players.
