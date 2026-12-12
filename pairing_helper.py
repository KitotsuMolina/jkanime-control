#!/usr/bin/env python3
"""One-time LAN handoff for pairing the Android app with the extension."""

import argparse
import ipaddress
import json
import re
import secrets
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote
from urllib.request import urlopen

PORT = 8766


def local_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(("192.0.2.1", 80))
            return probe.getsockname()[0]
        except OSError:
            pass
    for candidate in socket.gethostbyname_ex(socket.gethostname())[2]:
        if ipaddress.ip_address(candidate).is_private:
            return candidate
    raise RuntimeError("No se encontró una dirección de red local; usa --address IP")


class PairingServer(ThreadingHTTPServer):
    def __init__(self, address, subnet):
        super().__init__(("127.0.0.1", PORT), PairingHandler)
        self.address = address
        self.subnet = subnet
        self.lock = threading.Lock()
        self.nonce = secrets.token_urlsafe(24)
        self.result = None
        self.active_until = 0


class PairingHandler(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass  # The pairing token must never appear in request logs.

    def reply(self, status, value):
        payload = json.dumps(value, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def loopback(self):
        return ipaddress.ip_address(self.client_address[0]).is_loopback

    def do_GET(self):
        if not self.loopback():
            self.reply(403, {"error": "local only"})
            return
        if self.path == "/session":
            with self.server.lock:
                self.server.active_until = time.monotonic() + 120
                uri = "jkcontrol://pair?desktop=" + quote(self.server.address + ":" + str(PORT)) + "&nonce=" + quote(self.server.nonce)
                self.reply(200, {"uri": uri, "paired": self.server.result is not None})
        elif self.path == "/result":
            with self.server.lock:
                self.reply(200, {"pair": self.server.result})
        else:
            self.reply(404, {"error": "not found"})

    def do_POST(self):
        if self.path == "/reset":
            if not self.loopback():
                self.reply(403, {"error": "local only"})
                return
            with self.server.lock:
                self.server.nonce = secrets.token_urlsafe(24)
                self.server.result = None
                self.server.active_until = 0
            self.reply(200, {"ok": True})
            return
        self.reply(404, {"error": "not found"})


def probe_phone(ip, nonce):
    try:
        with urlopen(f"http://{ip}:8765/discover?nonce={nonce}", timeout=0.4) as response:
            data = json.loads(response.read(2048))
        if data.get("address") == f"{ip}:8765" and re.fullmatch(r"[A-F0-9]{16}", data.get("token", "")):
            return data
    except Exception:
        pass
    return None


def scan_once(server):
    with server.lock:
        nonce = server.nonce
    hosts = [str(ip) for ip in server.subnet.hosts() if str(ip) != server.address]
    with ThreadPoolExecutor(max_workers=48) as pool:
        futures = [pool.submit(probe_phone, ip, nonce) for ip in hosts]
        for future in as_completed(futures):
            result = future.result()
            if result:
                with server.lock:
                    if server.nonce == nonce and server.result is None:
                        server.result = result
                break


def discovery_loop(server):
    while True:
        with server.lock:
            active = server.result is None and time.monotonic() < server.active_until
        if active:
            scan_once(server)
        time.sleep(2)


def main():
    parser = argparse.ArgumentParser(description="JKAnime Control QR pairing helper")
    parser.add_argument("--address", help="IP local del portátil")
    parser.add_argument("--subnet", help="Subred que buscará el portátil; por defecto, su /24")
    args = parser.parse_args()
    address = args.address or local_ip()
    if not ipaddress.ip_address(address).is_private:
        parser.error("--address debe ser una IP local")
    subnet = ipaddress.ip_network(args.subnet or address + "/24", strict=False)
    if subnet.version != 4 or subnet.num_addresses > 1024:
        parser.error("--subnet debe ser una red IPv4 de hasta 1024 direcciones")
    server = PairingServer(address, subnet)
    threading.Thread(target=discovery_loop, args=(server,), daemon=True).start()
    print(f"Servicio QR activo en localhost:{PORT}; buscando el móvil en {subnet}.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
