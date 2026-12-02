"""Build pinned packages and portable box assets using installed OpenForma APIs."""
from __future__ import annotations

import hashlib
import itertools
import json
from pathlib import Path
from typing import Any

import mujoco
import numpy as np
from forma_core.control.mujoco_joints import MujocoJointAdapter, MujocoJointConfiguration
from forma_core.control.package import MachinePackage

ROOT = Path(__file__).resolve().parent


def write_json(path: Path, value: Any) -> None:
    """Write deterministic, reviewable JSON."""
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + '\n', encoding='utf-8')


def digest(path: Path) -> str:
    """Hash the exact bytes consumed by the native loader."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def prepare(source: Path) -> dict[str, str]:
    """Validate a declarative case and export its native box geometry and body IDs."""
    output = ROOT / 'public' / source.name
    output.mkdir(parents=True, exist_ok=True)
    model_path = output / 'model.xml'
    model_path.write_bytes((source / 'model.xml').read_bytes())
    raw = json.loads((source / 'machine-source.json').read_text())
    raw['artifacts'] = [dict(path='model.xml', role='mujoco-scene', sha256=digest(model_path))]
    config = MujocoJointConfiguration.model_validate(raw)
    config_path = output / 'joints.json'
    write_json(config_path, config.model_dump(mode='json'))
    adapter = MujocoJointAdapter(config, output)
    task = json.loads((source / 'task.json').read_text())
    package = MachinePackage.model_validate(dict(
        definition=adapter.definition().model_dump(mode='json'), model_source='external',
        adapter=adapter.describe().model_dump(mode='json'), actions=[task['action']],
        artifacts=[dict(path='joints.json', role='mujoco-joints', sha256=digest(config_path))]))
    write_json(output / 'machine.json', package.model_dump(mode='json'))
    # Coordinates use the explicit Z-up -> Y-up basis, not a second kinematic model.
    basis = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])
    corners = np.array(list(itertools.product((-1, 1), repeat=3)), dtype=float)
    triangles = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1,
                 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3]
    assets, mappings = [], []
    for body in range(1, adapter.model.nbody):
        name = adapter.model.body(body).name
        if not name:
            raise ValueError('Every visualized body needs an explicit identity.')
        parts = []
        for geom in range(adapter.model.ngeom):
            if adapter.model.geom_bodyid[geom] != body:
                continue
            if adapter.model.geom_type[geom] != mujoco.mjtGeom.mjGEOM_BOX:
                raise ValueError('This benchmark asset exporter supports only declared boxes.')
            rotation = np.zeros(9)
            mujoco.mju_quat2Mat(rotation, adapter.model.geom_quat[geom])
            vertices = ((corners * adapter.model.geom_size[geom]) @ rotation.reshape(3, 3).T
                        + adapter.model.geom_pos[geom]) @ basis.T
            parts.append(dict(id=adapter.model.geom(geom).name, name=adapter.model.geom(geom).name,
                              vertices=vertices.ravel().tolist(), indices=triangles,
                              color=[.15, .65, .9] if body % 2 else [.95, .55, .15], metadata={'exporter': 'native-mjcf-box-export'}))
        if not parts:
            raise ValueError(f'No declared geometry for {name}')
        vertices = np.array([p['vertices'] for p in parts]).reshape(-1, 3)
        assets.append(dict(schemaVersion=1, id=name, name=name, units='m', upAxis='Y',
                           source=dict(kind='generated', filename='model.xml', digest=digest(model_path),
                                       generator='oi-fixture'), parts=parts,
                           hierarchy=dict(id=name, name=name, partIds=[p['id'] for p in parts], children=[]),
                           dimensions=(vertices.max(axis=0)-vertices.min(axis=0)).tolist(),
                           originOffset=[0, 0, 0], warnings=[]))
        mappings.append(dict(entityId=name, bodyIndex=body, bodyName=name))
    write_json(output / 'case.json', dict(id=source.name, task=task, assets=assets, mappings=mappings,
                                         configuration_sha256=config.sha256))
    adapter.close()
    return dict(id=source.name, url=f'/{source.name}/case.json')


def main() -> None:
    """Prepare every declared case through the same compiler path."""
    index = [prepare(path) for path in sorted((ROOT / 'cases').iterdir()) if path.is_dir()]
    write_json(ROOT / 'public' / 'cases.json', index)


if __name__ == '__main__':
    main()
