"""Serve the built consumer and installed runtime on one loopback origin."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import uvicorn
from forma_core.control.host import create_app


def main() -> None:
    """Load validated packages; all execution remains inside OpenForma."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8766)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    app = create_app(package_paths=sorted((root / 'public').glob('*/machine.json')),
                     web_root=root / 'dist')
    config = uvicorn.Config(app, host='127.0.0.1', port=args.port, log_level='warning')
    listener = config.bind_socket()
    try:
        print(json.dumps({'endpoint': f'http://127.0.0.1:{listener.getsockname()[1]}'}), flush=True)
        uvicorn.Server(config).run(sockets=[listener])
    finally:
        listener.close()


if __name__ == '__main__':
    main()
