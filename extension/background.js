function permitted(url) {
  try { const u = new URL(url); return u.origin === 'https://www.chess.com' && /^\/(?:ru\/)?(play\/online|game\/(live\/)?\d+)\/?$/i.test(u.pathname);}
  catch { return false; }
}chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'pawnAnalyze') return false;
  (async () => {
    try {
      const payload = message.lichess ? { lichess: message.lichess } : { fen: message.fen };
      const response = await fetch('http://127.0.0.1:8765/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Pawn-Client': 'browser-training-v1' },
        body: JSON.stringify(payload),
        cache: 'no-store',
        signal: AbortSignal.timeout(10000)
      });
      reply(await response.json());
    } catch (e) {
      reply({ error: 'Не удалось связаться с Pawn. Проверьте PowerShell и сервер.' });
    }
  })();
  return true;
});
