# Pawn Browser Assistant

A local chess assistant with browser integration for **Chess.com** and **Lichess**. The extension reads the board state in real time, sends it to a local Python inference server powered by the **Pawn** chess model, and renders suggested moves directly over the board as visual arrows.

## Features

* **Multi-platform support:** Works seamlessly on both **Chess.com** (online games, live games, and computer play) and **Lichess.org** (games, analysis, and puzzles).

* **Real-time board synchronization:**

  * Reads full 6-field FEN directly from the Chess.com board model.

  * Reconstructs accurate FEN on Lichess by parsing piece placement, move history (`SAN`), active clocks, and castling rights.

* **Visual move suggestions:** Draws a clean green SVG arrow directly over the active chessboard and displays the move in both SAN and UCI notation (along with check alerts).

* **Floating control panel:** Injects an isolated Shadow DOM widget on supported pages to toggle hints, re-sync the board, configure your color, and adjust board orientation.

* **100% Local & Private:** Runs completely locally on `127.0.0.1:8765` with read-only board access—never makes automated moves or accesses account credentials.

## Project Structure

Based on the current repository layout:

```
pawn-assistant/
├── extension/
│   ├── background.js          # Service worker handling API requests to localhost:8765
│   ├── bridge.js              # MAIN world script for read-only board extraction
│   ├── content.js             # Shadow DOM floating UI and SVG arrow renderer
│   └── manifest.json          # Chrome Extension Manifest V3 configuration
├── weights/
│   └── pawn-1m.json           # Model configuration (required by server)
│   └── pawn-1m.safetensors    # Model weights (required by server)
├── pawn_browser_server.py     # Local HTTP inference server using MLX & python-chess
└── README.md

```

## Requirements

* **OS:** Windows 10/11, macOS, or Linux (or Docker Desktop / Docker Engine if running containerized).

* **Python:** Python 3.9+ (if running the server natively).

* **Python Dependencies:**

  * `mlx` (runs on CPU via `mx.set_default_device(mx.cpu)`)

  * `chess` (`python-chess`)

  * `pawn` (Pawn model & engine package)

* **Model Weights:** `weights/pawn-1m.json` and `weights/pawn-1m.safetensors`.

* **Browser:** Any Chromium-based browser (Google Chrome, Microsoft Edge, Opera GX, Brave).

## Quick Start

### Option A: Running the Server Natively (Python)

1. Ensure the `pawn-1m` weights are placed inside the `weights/` directory relative to `pawn_browser_server.py`:

   ```
   weights/pawn-1m.json
   weights/pawn-1m.safetensors
   
   ```

2. Install the required dependencies:

   ```
   pip install mlx chess
   # Plus the pawn engine package from https://github.com/d3xvn/pawn
   
   ```

3. Verify the model and environment using the built-in test flag:

   ```
   python pawn_browser_server.py --test
   
   ```

   *Expected output:* `Pawn OK: <move>`

4. Start the local server:

   ```
   python pawn_browser_server.py
   
   ```

   The server will listen on `http://127.0.0.1:8765`. Keep this terminal window open while playing.

### Option B: Running via Docker

If you have a `Dockerfile` configured for the project:

1. Build the Docker image:

   ```
   docker build -t pawn-assistant .
   
   ```

2. Run the container bound to localhost:

   ```
   docker run -d --name pawn-assistant --restart unless-stopped -p 127.0.0.1:8765:8765 pawn-assistant
   
   ```

3. Verify the container and port:

   ```
   docker ps
   docker logs --tail 50 pawn-assistant
   Test-NetConnection 127.0.0.1 -Port 8765
   
   ```

### Installing the Browser Extension

1. Open your browser's extensions management page:

   * **Chrome:** `chrome://extensions/`

   * **Edge:** `edge://extensions/`

   * **Opera GX:** `opera://extensions`

2. Enable **Developer mode** (usually in the top-right corner).

3. Click **Load unpacked**.

4. Select the `extension/` folder (the directory containing `manifest.json`).

5. Open a supported game or board page on **Chess.com** or **Lichess.org** and refresh the tab (`F5`).

## Usage

Once on a supported Chess.com or Lichess page, a floating **Pawn · Browser Assistant** panel will appear in the bottom-right corner:

1. **My Color (`Мой цвет`):** Select whether you are playing as White or Black.

2. **Board Orientation (`Снизу на доске`):** Select which color is at the bottom of the board (auto-detected on Lichess).

3. **Enable Hints (`Включить подсказки`):** Click to start real-time analysis. When it is your turn, Pawn will compute the best move (avoiding repetitions) and draw a green arrow on the board.

4. **Re-sync (`Пересинхронизировать`):** Forces the extension to clear cached state and re-read the board from scratch.

## How It Works

1. **`bridge.js` (MAIN World):** Polls the DOM every `125ms`. On Chess.com, it calls `board.game.getFEN()`. On Lichess, it reads piece coordinates from `<cg-board>`, active clocks, and move lists (`<l4x>` / `.tview2`).

2. **`content.js` (Isolated World):** Receives board updates via `window.postMessage`, checks whose turn it is against your selected color, and renders the SVG move overlay.

3. **`background.js` (Service Worker):** Sends `POST` requests with header `X-Pawn-Client: browser-training-v1` to `http://127.0.0.1:8765/analyze` with a 10-second timeout.

4. **`pawn_browser_server.py`:** Validates the FEN (or reconstructs it from Lichess move history using `python-chess`), runs inference via `Engine.best_moves([board], avoid_repetition=True)`, and returns the UCI move, SAN notation, and check status.

## Troubleshooting

* **"Не удалось связаться с Pawn" / Connection error:**

  * Ensure `pawn_browser_server.py` (or the Docker container) is running and listening on `127.0.0.1:8765`.

  * Check that no firewall or antivirus is blocking local loopback connections on port `8765`.

* **"Нет доступа к позиции доски. Обновите страницу F5":**

  * The extension only activates on specific URLs (`/play/online`, `/play/computer`, `/game/*` on Chess.com, and active board pages on `lichess.org`).

  * Refresh the page (`F5`) after loading or reloading the extension.

* **Wrong arrow direction:**

  * Check the **Board Orientation (`Снизу на доске`)** dropdown in the floating panel and match it to the color at the bottom of your screen.

* **Missing weights error (`FileNotFoundError`):**

  * Confirm that both `weights/pawn-1m.json` and `weights/pawn-1m.safetensors` exist in the `weights/` folder next to `pawn_browser_server.py`.

## Security & Privacy

* **Read-only interaction:** `bridge.js` only reads board state; it never dispatches click/drag events or interacts with site APIs.

* **Strict request validation:** The local HTTP server rejects requests unless `Host` is `127.0.0.1:8765`, `X-Pawn-Client` matches `browser-training-v1`, and any `Origin` header starts with `chrome-extension://`.

* **Localhost binding:** The server binds exclusively to `127.0.0.1` so it is unreachable from external networks.

## Useful Links

* Pawn Repository: [https://github.com/d3xvn/pawn](https://github.com/d3xvn/pawn)

* Pawn Model Weights on Hugging Face: [https://huggingface.co/d3xvn/pawn](https://huggingface.co/d3xvn/pawn)

* MLX Framework: [https://pypi.org/project/mlx/](https://pypi.org/project/mlx/)

## License

This project is licensed under the **MIT License**. See the `LICENSE` file in the repository for details.