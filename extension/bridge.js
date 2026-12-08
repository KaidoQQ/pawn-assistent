// Read-only access to the board model; never makes moves or accesses accounts.
(() => {
  const ROLE_CHAR = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };

  function findChessComBoard() {
    const nodes = [...document.querySelectorAll('wc-chess-board, chess-board')].filter(n => {
      const r = n.getBoundingClientRect();
      return r.width > 100 && r.height > 100 && typeof n.game?.getFEN === 'function';
    });
    return nodes.length === 1 ? nodes[0] : null;
  }

  function findLichessBoard() {
    const boards = [...document.querySelectorAll('cg-board')].filter(n => {
      const r = n.getBoundingClientRect();
      return r.width > 120 && r.height > 120 && Math.abs(r.width - r.height) <= r.width * 0.08;
    });
    if (!boards.length) return null;
    boards.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
    return boards[0];
  }

  function allowed() {
    const host = location.hostname;
    if (host === 'www.chess.com' || host === 'chess.com') {
      return /^(\/ru)?\/(play\/(online|computer)|game)(\/|$)/.test(location.pathname);
    }
    if (host === 'lichess.org') {
      return location.pathname !== '/' && findLichessBoard() !== null;
    }
    return false;
  }

  function readLichessMoves() {
    const l4x = document.querySelector('rm6 l4x, l4x');
    if (l4x) {
      const nodes = [...l4x.querySelectorAll('kwdb')];
      const activeIdx = nodes.findIndex(n => n.classList.contains('a1t'));
      const slice = activeIdx >= 0 ? nodes.slice(0, activeIdx + 1) : nodes;
      return slice.map(n => n.textContent.trim()).filter(Boolean);
    }
    const tview = document.querySelector('.tview2');
    if (tview) {
      const nodes = [...tview.querySelectorAll('move')].filter(m => !m.closest('lines'));
      const activeIdx = nodes.findIndex(m => m.classList.contains('active') || m.classList.contains('current'));
      const slice = activeIdx >= 0 ? nodes.slice(0, activeIdx + 1) : nodes;
      return slice.map(m => (m.querySelector('san')?.textContent || m.textContent).trim()).filter(Boolean);
    }
    return [];
  }

  function readLichessTurn(board, grid, whiteBottom) {
    if (document.querySelector('.rclock-white.running, .rclock-white.rclock-turn')) return 'w';
    if (document.querySelector('.rclock-black.running, .rclock-black.rclock-turn')) return 'b';
    if (document.querySelector('.rclock-bottom.running, .rclock-bottom.rclock-turn')) return whiteBottom ? 'w' : 'b';
    if (document.querySelector('.rclock-top.running, .rclock-top.rclock-turn')) return whiteBottom ? 'b' : 'w';

    const br = board.getBoundingClientRect();
    const sqW = br.width / 8, sqH = br.height / 8;
    const movedColors = new Set();
    for (const sq of board.querySelectorAll('square.last-move')) {
      const sr = sq.getBoundingClientRect();
      if (sr.width <= 0 || sr.height <= 0) continue;
      const col = Math.floor((sr.left + sr.width / 2 - br.left) / sqW);
      const row = Math.floor((sr.top + sr.height / 2 - br.top) / sqH);
      if (col < 0 || col > 7 || row < 0 || row > 7) continue;
      const piece = grid[row][col];
      if (piece) movedColors.add(piece === piece.toUpperCase() ? 'w' : 'b');
    }
    if (movedColors.size === 1) {
      const justMoved = [...movedColors][0];
      return justMoved === 'w' ? 'b' : 'w';
    }
    return null;
  }

  function readLichess(board) {
    if (board.querySelector('piece.dragging, piece.anim')) {
      return { pending: true };
    }
    const wrap = board.closest('.cg-wrap');
    const whiteBottom = !wrap?.classList.contains('orientation-black');
    const br = board.getBoundingClientRect();
    const sqW = br.width / 8, sqH = br.height / 8;
    const grid = Array.from({ length: 8 }, () => Array(8).fill(''));

    for (const p of board.querySelectorAll('piece:not(.ghost)')) {
      const isWhite = p.classList.contains('white');
      const isBlack = p.classList.contains('black');
      if (!isWhite && !isBlack) continue;
      let roleChar = null;
      for (const [role, ch] of Object.entries(ROLE_CHAR)) {
        if (p.classList.contains(role)) { roleChar = ch; break; }
      }
      if (!roleChar) continue;
      const pr = p.getBoundingClientRect();
      if (pr.width <= 0 || pr.height <= 0) continue;
      const col = Math.floor((pr.left + pr.width / 2 - br.left) / sqW);
      const row = Math.floor((pr.top + pr.height / 2 - br.top) / sqH);
      if (col < 0 || col > 7 || row < 0 || row > 7) continue;
      if (grid[row][col]) return { pending: true };
      grid[row][col] = isWhite ? roleChar.toUpperCase() : roleChar;
    }

    const ranks = [];
    for (let fenRow = 0; fenRow < 8; fenRow++) {
      const r = whiteBottom ? fenRow : 7 - fenRow;
      let empty = 0, line = '';
      for (let fenCol = 0; fenCol < 8; fenCol++) {
        const c = whiteBottom ? fenCol : 7 - fenCol;
        const cell = grid[r][c];
        if (!cell) {
          empty++;
        } else {
          if (empty) { line += empty; empty = 0; }
          line += cell;
        }
      }
      if (empty) line += empty;
      ranks.push(line);
    }

    const placement = ranks.join('/');
    const moves = readLichessMoves();
    let turn = readLichessTurn(board, grid, whiteBottom);
    if (!turn && moves.length === 0 && placement === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') {
      turn = 'w';
    }
    return {
      lichess: {
        placement,
        orientation: whiteBottom ? 'w' : 'b',
        moves,
        turn
      }
    };
  }

  function read() {
    if (!allowed()) return { fen: null, lichess: null };
    if (location.hostname === 'lichess.org') {
      const board = findLichessBoard();
      return board ? readLichess(board) : { fen: null, lichess: null };
    }
    const node = findChessComBoard();
    if (!node) return { fen: null, lichess: null };
    try {
      const fen = node.game.getFEN();
      if (typeof fen !== 'string' || fen.trim().split(/\s+/).length !== 6) return { fen: null, lichess: null };
      return { fen: fen.trim(), lichess: null };
    } catch {
      return { fen: null, lichess: null };
    }
  }

  setInterval(() => {
    const state = read();
    window.postMessage({ kind: 'pawn-training-position-v1', ...state }, location.origin);
  }, 125);
})();
