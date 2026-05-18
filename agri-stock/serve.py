"""농수산물 모의거래소 로컬 서버 — 항상 이 폴더를 루트로 제공합니다."""
from __future__ import annotations

import http.server
import os
import socketserver
import sys
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
HOST = "127.0.0.1"
PORT_START = 8765


def main() -> None:
    os.chdir(ROOT)
    handler = http.server.SimpleHTTPRequestHandler

    for port in range(PORT_START, PORT_START + 20):
        try:
            with socketserver.TCPServer((HOST, port), handler) as httpd:
                url = f"http://{HOST}:{port}/"
                print("=" * 50)
                print("  농수산물 모의거래소 (agri-stock)")
                print(f"  폴더: {ROOT}")
                print(f"  주소: {url}")
                print()
                print("  주의: 주소 끝에 /agri-stock/ 를 붙이면 404 입니다.")
                print("        위 주소 그대로 사용하세요.")
                print("=" * 50)
                webbrowser.open(url)
                httpd.serve_forever()
        except OSError:
            continue

    print("사용 가능한 포트를 찾지 못했습니다.", file=sys.stderr)
    sys.exit(1)


if __name__ == "__main__":
    main()
