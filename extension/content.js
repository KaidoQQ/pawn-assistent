(() => {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `<style>
    .panel{font:14px system-ui,sans-serif;background:#202421;color:#f5f5f5;border:1px solid #57665a;border-radius:12px;padding:12px;width:255px;box-shadow:0 6px 24px #0005}
    h3{margin:0 0 8px;font-size:16px;color:#a6e3a1}
    label{display:flex;justify-content:space-between;align-items:center;margin:8px 0;gap:6px}
    select,button{font:inherit;color:#fff;background:#343d37;border:1px solid #65766a;border-radius:6px;padding:5px}
    button{width:100%;margin-top:5px;cursor:pointer}
    #status{margin-top:8px;overflow-wrap:anywhere;line-height:1.4}
    small{color:#c3c9c4}
    #fen{font-size:10px;color:#b5c2b6;overflow-wrap:anywhere;margin-top:8px}
  </style>
  <div class="panel"><h3>Pawn · Browser Assistant</h3><small>Chess.com · Lichess</small>
  <label>Мой цвет<select id="side"><option value="w">Белые</option><option value="b">Чёрные</option></select></label>
  <label>Снизу на доске<select id="orientation"><option value="w">Белые</option><option value="b">Чёрные</option></select></label>
  <button id="toggle">Включить подсказки</button><button id="refresh">Пересинхронизировать</button>
  <div id="status">Выберите свой цвет и ориентацию.</div><div id="fen"></div></div>`;
  document.documentElement.append(host);

  const $ = id => shadow.getElementById(id);
  const status = t => { $('status').textContent = t; };
  let enabled = false, posKey = null, currentFen = null, currentLichess = null;
  let lastSeen = 0, changed = 0, version = 0, requested = null, nextRetry = 0, result = null;
  let lastLichessOrientation = null;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 8 8');
  svg.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483645;display:none;';
  document.documentElement.append(svg);

  function findLichessBoardRect() {
    const rects = [...document.querySelectorAll('cg-board')]
      .map(n => n.getBoundingClientRect())
      .filter(r => r.width > 120 && r.height > 120 && Math.abs(r.width - r.height) <= r.width * 0.08);
    if (!rects.length) return null;
    rects.sort((a, b) => b.width - a.width);
    return rects[0];
  }

  function allowed() {
    const h = location.hostname;
    if (h === 'www.chess.com' || h === 'chess.com') {
      return /^(\/ru)?\/(play\/(online|computer)|game)(\/|$)/.test(location.pathname);
    }
    if (h === 'lichess.org') {
      return location.pathname !== '/' && findLichessBoardRect() !== null;
    }
    return false;
  }

  function clear() {
    result = null;
    svg.style.display = 'none';
    svg.replaceChildren();
  }

  function reset() {
    version++;
    requested = null;
    nextRetry = 0;
    clear();
    changed = performance.now();
  }

  function clearPosition() {
    posKey = null;
    currentFen = null;
    currentLichess = null;
    lastLichessOrientation = null;
    reset();
    $('fen').textContent = '';
  }

  function boardRect() {
    if (location.hostname === 'lichess.org') {
      return findLichessBoardRect();
    }
    const a = [...document.querySelectorAll('wc-chess-board, chess-board')]
      .map(n => n.getBoundingClientRect())
      .filter(r => r.width > 100 && r.height > 100);
    if (a.length !== 1) return null;
    const r = a[0];
    if (Math.abs(r.width - r.height) > r.width * 0.06) return null;
    return r;
  }

  function center(square, orientation) {
    const f = square.charCodeAt(0) - 97, r = Number(square[1]) - 1;
    return orientation === 'w' ? [f + 0.5, 7 - r + 0.5] : [7 - f + 0.5, r + 0.5];
  }

  function paint(move) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) return;
    const rect = boardRect();
    if (!rect) { svg.style.display = 'none'; return; }
    Object.assign(svg.style, {
      left: rect.left + 'px',
      top: rect.top + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
      display: 'block'
    });
    const a = center(move.slice(0, 2), $('orientation').value);
    const b = center(move.slice(2, 4), $('orientation').value);
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (!l) return;
    const ux = dx / l, uy = dy / l, tip = [b[0], b[1]], base = [tip[0] - 0.43 * ux, tip[1] - 0.43 * uy];
    const el = (name, attrs) => {
      const n = document.createElementNS(svg.namespaceURI, name);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
    svg.replaceChildren(
      el('line', { x1: a[0], y1: a[1], x2: base[0], y2: base[1], stroke: '#159447', 'stroke-width': '.16', 'stroke-linecap': 'round', opacity: '.9' }),
      el('polygon', { points: `${tip.join(',')} ${base[0] - 0.20 * uy},${base[1] + 0.20 * ux} ${base[0] + 0.20 * uy},${base[1] - 0.20 * ux}`, fill: '#159447', opacity: '.9' })
    );
  }

  $('toggle').onclick = () => {
    enabled = !enabled;
    reset();
    $('toggle').textContent = enabled ? 'Выключить подсказки' : 'Включить подсказки';
    status(enabled ? 'Получение позиции…' : 'Подсказки отключены');
  };
  $('refresh').onclick = () => {
    clearPosition();
    status('Повторное чтение позиции…');
  };
  $('side').onchange = () => {
    if (!currentLichess) $('orientation').value = $('side').value;
    reset();
  };
  $('orientation').onchange = () => {
    if (result && result.move) paint(result.move);
  };

  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || e.data?.kind !== 'pawn-training-position-v1') return;
    lastSeen = performance.now();
    if (e.data.pending) return;

    const nextFen = typeof e.data.fen === 'string' ? e.data.fen : null;
    const li = e.data.lichess && typeof e.data.lichess.placement === 'string' ? e.data.lichess : null;
    if (li && (li.orientation === 'w' || li.orientation === 'b')) {
      if (lastLichessOrientation === null) {
        $('side').value = li.orientation;
      }
      if (lastLichessOrientation !== li.orientation) {
        lastLichessOrientation = li.orientation;
        $('orientation').value = li.orientation;
      }
    }

    const nextKey = nextFen
      ? 'fen:' + nextFen
      : li
        ? 'li:' + JSON.stringify({ p: li.placement, m: li.moves || [], t: li.turn || null })
        : null;

    if (nextKey !== posKey) {
      posKey = nextKey;
      currentFen = nextFen;
      currentLichess = li;
      reset();
      $('fen').textContent = currentFen || currentLichess?.placement || '';
    }
  });

  let previousPath = location.pathname;
  setInterval(() => {
    if (previousPath !== location.pathname) {
      previousPath = location.pathname;
      lastSeen = 0;
      clearPosition();
      status('Смена партии: получение новой позиции…');
    }
    if (!allowed()) {
      clear();
      host.style.display = 'none';
      enabled = false;
      $('toggle').textContent = 'Включить подсказки';
      clearPosition();
      return;
    }
    if (!host.isConnected) document.documentElement.append(host);
    if (!svg.isConnected) document.documentElement.append(svg);
    host.style.display = '';
    if (!enabled) return;

    const now = performance.now();
    if (!posKey || now - lastSeen > 1200) {
      if (requested || result) reset();
      status('Нет доступа к позиции доски. Обновите страницу F5.');
      return;
    }

    const knownTurn = currentFen
      ? currentFen.split(' ')[1]
      : (currentLichess?.turn || (result?.fen ? result.fen.split(' ')[1] : null));
    if (knownTurn && knownTurn !== $('side').value) {
      clear();
      status('Ожидание хода соперника.');
      return;
    }

    if (result && result.key === posKey) {
      if (result.fen && result.fen.split(' ')[1] !== $('side').value) {
        clear();
        status('Ожидание хода соперника.');
        return;
      }
      paint(result.move);
      return;
    }

    if (now - changed < 200 || now < nextRetry || requested === posKey) return;
    const snap = posKey, id = version;
    const msg = currentFen ? { type: 'pawnAnalyze', fen: currentFen } : { type: 'pawnAnalyze', lichess: currentLichess };
    requested = snap;
    status('Pawn анализирует позицию…');

    chrome.runtime.sendMessage(msg, reply => {
      const err = chrome.runtime.lastError;
      if (id !== version || snap !== posKey || !enabled || !allowed() || performance.now() - lastSeen > 1200) return;
      if (err || !reply || reply.error) {
        requested = null;
        nextRetry = performance.now() + 2000;
        status(reply?.error || 'Ошибка связи с расширением.');
        return;
      }
      if (reply.fen) $('fen').textContent = reply.fen;
      if (reply.fen && reply.fen.split(' ')[1] !== $('side').value) {
        result = { ...reply, key: snap };
        svg.style.display = 'none';
        svg.replaceChildren();
        status('Ожидание хода соперника.');
        return;
      }
      if (!reply.move) {
        result = { ...reply, key: snap };
        status(reply.status || 'Нет легальных ходов.');
        return;
      }
      result = { ...reply, key: snap };
      status((reply.check ? 'Шах! ' : '') + 'Pawn: ' + reply.san + ' (' + reply.move + ')');
      paint(reply.move);
    });
  }, 100);
})();
