#!/usr/bin/env python3
"""Sert `dist-gristblocks-studio` SANS cache navigateur.

Le `python3 -m http.server` par défaut n'envoie aucun `Cache-Control` : le
navigateur (et l'iframe Grist) peut donc garder l'ANCIEN `gristblocks-studio.html`
— qui pointe vers l'ancien bundle haché — même après un rebuild.

Usage (depuis client/packages/lowcoder) :

    python3 serve-gristblocks.py            # port 8311

Puis recharger la page Grist : plus besoin de Ctrl+Shift+R.
"""
from __future__ import annotations

import functools
import http.server
import os

PORT = int(os.environ.get("GB_PORT", "8311"))
DIRECTORY = os.environ.get("GB_DIR", "dist-gristblocks-studio")


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        # ⚠️ Dev : permet aux tests locaux (page 8310) de fetcher les fichiers.
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()


def main() -> None:
    handler = functools.partial(NoCacheHandler, directory=DIRECTORY)
    server = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), handler)
    print(f"Serving {DIRECTORY} on 0.0.0.0:{PORT} (Cache-Control: no-store)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()