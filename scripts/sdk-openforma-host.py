"""Test-only launcher for the unmodified upstream HTTP host and ideal-kinematics runtime."""
from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path
import socket
import sys
from typing import Any


def main() -> None:
    """Load declarative fixture packages and serve upstream routes on an ephemeral local port."""
    checkout = Path(os.environ['OPENFORMA_CHECKOUT']).resolve()
    sys.path.insert(0, str(checkout))
    from forma_core.control import MachineRegistry, MachineRuntime
    from forma_core.control.package import MachinePackage
    import uvicorn

    spec = importlib.util.spec_from_file_location('upstream_control_host', checkout / 'examples/control_studio/server.py')
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    registry = MachineRegistry()
    documents: list[dict[str, Any]] = json.loads(Path(sys.argv[1]).read_text())
    for document in documents:
        package = MachinePackage.model_validate(document)
        if package.definition.backend != 'virtual' or package.adapter.adapter_id != 'forma.ideal':
            raise ValueError('Integration fixtures must be explicitly ideal virtual machines.')
        registry.add(MachineRuntime(package.definition, package=package))
    app = module.create_app(registry, task_directory=Path(sys.argv[2]))
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        print(json.dumps({'endpoint': f'http://127.0.0.1:{listener.getsockname()[1]}'}), flush=True)
        server = uvicorn.Server(uvicorn.Config(app, log_level='error'))
        server.run(sockets=[listener])


if __name__ == '__main__':
    main()
