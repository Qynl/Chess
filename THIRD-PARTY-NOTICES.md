# Third-party notices

NOUGHTMATE's chess engine, evaluation, learning loop, board, charts and interface are original code in
this repository, licensed MIT. The following third-party works are used or referenced.

## Runtime dependencies

### React and React DOM

MIT License. Copyright (c) Meta Platforms, Inc. and affiliates.
https://github.com/facebook/react/blob/main/LICENSE

### Space Grotesk (variable font)

Copyright 2020 The Space Grotesk Project Authors
(https://github.com/floriankarsten/space-grotesk).

Licensed under the SIL Open Font License, Version 1.1. The full text is at
`public/licenses/SpaceGrotesk-OFL.txt`, and is published with the site at `/licenses/SpaceGrotesk-OFL.txt`.

### JetBrains Mono (variable font)

Copyright 2020 The JetBrains Mono Project Authors
(https://github.com/JetBrains/JetBrainsMono).

Licensed under the SIL Open Font License, Version 1.1. The full text is at
`public/licenses/JetBrainsMono-OFL.txt`, and is published with the site at
`/licenses/JetBrainsMono-OFL.txt`.

## Build-time dependencies

- **Vite** — MIT, https://github.com/vitejs/vite/blob/main/LICENSE
- **TypeScript** — Apache-2.0, https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt
- **@vitejs/plugin-react** — MIT
- **tsx** — MIT

These are not shipped in the built site.

## Stockfish (optional, not distributed)

Stockfish is free software licensed under the **GNU General Public License, version 3**.
https://github.com/official-stockfish/Stockfish

NOUGHTMATE does not include, link, bundle or require Stockfish. A user may load a separate single-file
Stockfish JavaScript build for optional analysis; that build remains a separate GPL-3.0 work and the
user is responsible for complying with its licence, including providing corresponding source if they
redistribute it. The engine's moves never depend on Stockfish.

The GPL-3.0 text is included at `public/licenses/GPL-3.0.txt` and published at `/licenses/GPL-3.0.txt`.

## Data and services

No third-party analytics, advertising, authentication, cloud database or paid API is used. The
application makes no network request at runtime except the optional fetch of its own static engine
bundle when the user asks to download it. Games are imported as PGN; no chess.com account is accessed
and no moves are automated on any external service.
