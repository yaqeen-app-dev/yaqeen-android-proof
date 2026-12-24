#!/usr/bin/env python3
"""A host-side logging proxy: it records which hosts the device asks for, and gets out of the way.

The row it serves is "which hosts does the app contact", not "what does it send", so nothing is decrypted and
nothing is blocked. Every request is logged as one line before it is tunnelled:

    CONNECT play.googleapis.com:443
    GET fonts.example.com:80

Usage: net-hosts-proxy.py <port> <logfile>
"""
import socket
import socketserver
import sys
import threading
from urllib.parse import urlsplit

PORT = int(sys.argv[1])
LOG = sys.argv[2]
_lock = threading.Lock()


def log(line: str) -> None:
    with _lock:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")


def pump(a: socket.socket, b: socket.socket) -> None:
    try:
        while True:
            data = a.recv(65536)
            if not data:
                break
            b.sendall(data)
    except Exception:
        pass
    finally:
        for s in (a, b):
            try:
                s.shutdown(socket.SHUT_RDWR)
            except Exception:
                pass


class Handler(socketserver.StreamRequestHandler):
    timeout = 30

    def handle(self) -> None:
        try:
            line = self.rfile.readline(65536).decode("latin-1").strip()
            if not line:
                return
            parts = line.split()
            method = parts[0]
            target = parts[1] if len(parts) > 1 else ""
            headers = []
            while True:
                h = self.rfile.readline(65536)
                if h in (b"\r\n", b"\n", b""):
                    break
                headers.append(h)

            if method.upper() == "CONNECT":
                host, _, port = target.partition(":")
                port = port or "443"
                log(f"CONNECT {host}:{port}")
                try:
                    up = socket.create_connection((host, int(port)), timeout=20)
                except Exception as e:  # noqa: BLE001 - the log is the evidence
                    log(f"FAILED {host}:{port} {e.__class__.__name__}")
                    self.wfile.write(b"HTTP/1.1 502 Bad Gateway\r\n\r\n")
                    return
                self.wfile.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
                self.wfile.flush()
                threading.Thread(target=pump, args=(self.connection, up), daemon=True).start()
                pump(up, self.connection)
                return

            u = urlsplit(target)
            host = u.hostname or ""
            port = u.port or 80
            log(f"{method} {host}:{port}{u.path or '/'}")
            try:
                up = socket.create_connection((host, port), timeout=20)
            except Exception as e:  # noqa: BLE001
                log(f"FAILED {host}:{port} {e.__class__.__name__}")
                self.wfile.write(b"HTTP/1.1 502 Bad Gateway\r\n\r\n")
                return
            path = (u.path or "/") + (("?" + u.query) if u.query else "")
            up.sendall(f"{method} {path} HTTP/1.1\r\n".encode("latin-1"))
            for h in headers:
                up.sendall(h)
            up.sendall(b"\r\n")
            threading.Thread(target=pump, args=(self.connection, up), daemon=True).start()
            pump(up, self.connection)
        except Exception:  # noqa: BLE001 - a proxy that dies takes the measurement with it
            pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    open(LOG, "a", encoding="utf-8").close()
    with Server(("0.0.0.0", PORT), Handler) as srv:
        log(f"# listening on {PORT}")
        srv.serve_forever()
