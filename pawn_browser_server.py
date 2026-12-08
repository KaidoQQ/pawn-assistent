# -*- coding: utf-8 -*-
"""Local Pawn server for the Chess.com and Lichess browser assistant extension."""
import argparse
import json
import re
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import chess

ROOT = Path(__file__).resolve().parent
WEIGHTS = ROOT / 'weights' / 'pawn-1m'
PORT = 8765
FIGURINE_MAP = str.maketrans({
    '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N', '♙': 'P',
    '♚': 'K', '♛': 'Q', '♜': 'R', '♝': 'B', '♞': 'N', '♟': 'P',
})
MOVE_NOISE_RE = re.compile(r'^(?:\d+\.+)|[!?‼⁇⁉⁈]+$')

def load_engine():
    import mlx.core as mx
    from pawn.model import load
    from pawn.engine import Engine
    mx.set_default_device(mx.cpu)
    for suffix in ('.json', '.safetensors'):
        if not Path(str(WEIGHTS) + suffix).is_file():
            raise FileNotFoundError(str(WEIGHTS) + suffix)
    model = load(str(WEIGHTS))
    model.set_dtype(mx.float32)
    return Engine(model)

def normalize_san(token):
    if not isinstance(token, str):
        return ''
    san = token.strip().translate(FIGURINE_MAP)
    san = san.replace('0-0-0', 'O-O-O').replace('0-0', 'O-O')
    san = MOVE_NOISE_RE.sub('', san).strip()
    return san


def infer_castling_rights(board):
    rights = []
    if board.piece_at(chess.E1) == chess.Piece(chess.KING, chess.WHITE):
        if board.piece_at(chess.H1) == chess.Piece(chess.ROOK, chess.WHITE):
            rights.append('K')
        if board.piece_at(chess.A1) == chess.Piece(chess.ROOK, chess.WHITE):
            rights.append('Q')
    if board.piece_at(chess.E8) == chess.Piece(chess.KING, chess.BLACK):
        if board.piece_at(chess.H8) == chess.Piece(chess.ROOK, chess.BLACK):
            rights.append('k')
        if board.piece_at(chess.A8) == chess.Piece(chess.ROOK, chess.BLACK):
            rights.append('q')
    return ''.join(rights) or '-'


def resolve_lichess_fen(payload):
    if not isinstance(payload, dict):
        raise ValueError('Некорректный формат данных Lichess')
    placement = payload.get('placement')
    if not isinstance(placement, str) or not 15 <= len(placement) <= 128:
        raise ValueError('Некорректная расстановка фигур Lichess')
    turn_hint = payload.get('turn')
    if turn_hint not in (None, 'w', 'b'):
        raise ValueError('Некорректная очередь хода')
    moves = payload.get('moves') or []
    if not isinstance(moves, list) or len(moves) > 1000:
        raise ValueError('Некорректный список ходов Lichess')

    # Check board placement syntax early via python-chess.
    probe = chess.Board(None)
    probe.set_board_fen(placement)
    canonical_placement = probe.board_fen()

    if not moves and canonical_placement == chess.STARTING_BOARD_FEN and turn_hint in (None, 'w'):
        return chess.STARTING_FEN

    if moves:
        board = chess.Board()
        matched_fen = board.fen() if board.board_fen() == canonical_placement and (turn_hint is None or turn_hint == 'w') else None
        for raw_token in moves:
            san = normalize_san(raw_token)
            if not san or san in ('1-0', '0-1', '1/2-1/2', '*'):
                continue
            try:
                move = board.parse_san(san)
            except ValueError:
                matched_fen = None
                break
            board.push(move)
            if board.board_fen() == canonical_placement:
                board_turn = 'w' if board.turn == chess.WHITE else 'b'
                if turn_hint is None or turn_hint == board_turn:
                    matched_fen = board.fen()
        if matched_fen is not None:
            return matched_fen

    # Fallback for custom positions, puzzles, or incomplete move lists.
    if turn_hint in ('w', 'b'):
        probe.turn = chess.WHITE if turn_hint == 'w' else chess.BLACK
    else:
        probe.turn = chess.WHITE if len(moves) % 2 == 0 else chess.BLACK
    probe.set_castling_fen(infer_castling_rights(probe))
    if not probe.is_valid():
        raise ValueError('Позиция доски ещё не синхронизирована')
    return probe.fen()


def recommend(engine, fen):
    if not isinstance(fen, str) or len(fen) > 160 or len(fen.split()) != 6:
        raise ValueError('Нужен полный FEN из шести полей')
    board = chess.Board(fen)
    if not board.is_valid():
        raise ValueError('Некорректная шахматная позиция')
    if board.is_game_over():
        return {'fen': fen, 'move': None, 'status': 'Партия завершена'}
    move = engine.best_moves([board], avoid_repetition=True)[0]
    if move not in board.legal_moves:
        raise ValueError('Pawn вернул нелегальный ход')
    return {'fen': fen, 'move': move.uci(), 'san': board.san(move), 'check': board.is_check()}

class Handler(BaseHTTPRequestHandler):
    def respond(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        origin = self.headers.get('Origin', '')
        if (self.path != '/analyze' or self.headers.get('Host') != f'127.0.0.1:{PORT}'
            or self.headers.get('X-Pawn-Client') != 'browser-training-v1'
            or (origin and not origin.startswith('chrome-extension://'))):
            self.respond(403, {'error': 'Запрос не разрешён'})
            return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 16384:
                raise ValueError('Неверный размер запроса')
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError('Ожидается JSON-объект')
            if 'fen' in data and data['fen'] is not None:
                fen = data['fen']
            elif 'lichess' in data and data['lichess'] is not None:
                fen = resolve_lichess_fen(data['lichess'])
            else:
                raise ValueError('Нужен FEN или данные позиции Lichess')
            result = recommend(self.server.engine, fen)
            self.respond(200, result)
        except (ValueError, KeyError, TypeError) as e:
            self.respond(400, {'error': str(e)})
        except Exception as e:
            self.respond(500, {'error': 'Ошибка Pawn: ' + str(e)})

    def log_message(self, fmt, *args):
        pass

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--test', action='store_true')
    args = parser.parse_args()
    engine = load_engine()
    result = recommend(engine, chess.STARTING_FEN)
    print('Pawn OK:', result['move'], flush=True)
    if args.test:
        return
    with HTTPServer(('127.0.0.1', PORT), Handler) as server:
        server.engine = engine
        print(f'Pawn Browser Assistant: http://127.0.0.1:{PORT}', flush=True)
        print('Оставьте это окно открытым. Ctrl+C — остановить.', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == '__main__':
    main()
