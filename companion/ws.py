"""A very small RFC 6455 WebSocket server framing layer.

Only what REC needs: the opening handshake key, text frames, binary frames and
the control frames (ping, pong, close). No extensions, no compression.
Standard library only.
"""

from __future__ import annotations

import base64
import hashlib
import struct

GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

OP_CONT = 0x0
OP_TEXT = 0x1
OP_BINARY = 0x2
OP_CLOSE = 0x8
OP_PING = 0x9
OP_PONG = 0xA


class WSError(Exception):
    """The peer sent something that is not valid WebSocket framing."""


class WSClosed(Exception):
    """The connection is closed, by the peer or by us."""


def accept_key(client_key: str) -> str:
    """The Sec-WebSocket-Accept value for a Sec-WebSocket-Key."""
    digest = hashlib.sha1(client_key.encode("ascii", "ignore") + GUID).digest()
    return base64.b64encode(digest).decode("ascii")


def _mask(payload: bytes, key: bytes) -> bytes:
    if not payload:
        return payload
    # XOR with a repeating 4 byte key. int.from_bytes + big integer XOR is much
    # faster than a Python loop for the 256 KB upload chunks we receive.
    n = len(payload)
    stream = (key * (n // 4 + 1))[:n]
    return (int.from_bytes(payload, "big") ^ int.from_bytes(stream, "big")).to_bytes(n, "big")


class WebSocket:
    """Read and write frames on an accepted socket."""

    def __init__(self, rfile, wfile, max_frame: int = 8 * 1024 * 1024):
        self._r = rfile
        self._w = wfile
        self._max_frame = max_frame
        self.closed = False

    # ------------------------------------------------------------- reading

    def _read(self, count: int) -> bytes:
        data = self._r.read(count)
        if data is None or len(data) < count:
            raise WSClosed("connection closed")
        return data

    def recv(self) -> tuple[int, bytes]:
        """Return the next complete data message as (opcode, payload)."""
        opcode = None
        chunks: list[bytes] = []
        total = 0
        while True:
            b1, b2 = self._read(2)
            fin = b1 & 0x80
            op = b1 & 0x0F
            masked = b2 & 0x80
            length = b2 & 0x7F
            if length == 126:
                (length,) = struct.unpack("!H", self._read(2))
            elif length == 127:
                (length,) = struct.unpack("!Q", self._read(8))
            if length > self._max_frame:
                raise WSError(f"frame of {length} bytes is larger than the {self._max_frame} byte limit")
            mask = self._read(4) if masked else b""
            payload = self._read(length) if length else b""
            if masked:
                payload = _mask(payload, mask)

            if op == OP_CLOSE:
                try:
                    self.send_close()
                except Exception:
                    pass
                raise WSClosed("peer closed")
            if op == OP_PING:
                self._send_op(OP_PONG, payload)
                continue
            if op == OP_PONG:
                continue

            if op == OP_CONT:
                if opcode is None:
                    raise WSError("continuation frame without a start frame")
            elif op in (OP_TEXT, OP_BINARY):
                if opcode is not None:
                    raise WSError("new message before the previous one finished")
                opcode = op
            else:
                raise WSError(f"unsupported opcode {op}")

            chunks.append(payload)
            total += len(payload)
            if total > self._max_frame:
                raise WSError("message is too large")
            if fin:
                return opcode, b"".join(chunks)

    # ------------------------------------------------------------- writing

    def _send_op(self, opcode: int, payload: bytes) -> None:
        if self.closed:
            raise WSClosed("write on a closed socket")
        header = bytearray()
        header.append(0x80 | opcode)
        n = len(payload)
        if n < 126:
            header.append(n)
        elif n < 65536:
            header.append(126)
            header += struct.pack("!H", n)
        else:
            header.append(127)
            header += struct.pack("!Q", n)
        try:
            self._w.write(bytes(header))
            if n:
                self._w.write(payload)
            self._w.flush()
        except (BrokenPipeError, ConnectionResetError, ValueError, OSError) as exc:
            self.closed = True
            raise WSClosed(str(exc)) from exc

    def send_text(self, text: str) -> None:
        self._send_op(OP_TEXT, text.encode("utf-8"))

    def send_binary(self, data: bytes) -> None:
        self._send_op(OP_BINARY, data)

    def send_close(self, code: int = 1000, reason: str = "") -> None:
        if self.closed:
            return
        payload = struct.pack("!H", code) + reason.encode("utf-8")[:120]
        try:
            self._send_op(OP_CLOSE, payload)
        finally:
            self.closed = True
