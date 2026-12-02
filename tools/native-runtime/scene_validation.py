"""Shared local OI scene validation and coordinate utilities."""

from __future__ import annotations

import hashlib
import math
from typing import Any

Json = dict[str, Any]
Vec3 = tuple[float, float, float]
Matrix = list[list[float]]
MAX_BYTES = 75 * 1024 * 1024


def identity() -> Matrix:
    """Return a row-major identity matrix for internal computation."""
    return [[float(i == j) for j in range(4)] for i in range(4)]


def multiply(a: Matrix, b: Matrix) -> Matrix:
    """Multiply row-major matrices; serialization is column-major."""
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def transform(matrix: Matrix, point: Vec3) -> Vec3:
    """Transform a point with an affine matrix."""
    return tuple(sum(matrix[i][j] * point[j] for j in range(3)) + matrix[i][3] for i in range(3))

def pose_matrix(position: Vec3, rotation: Vec3) -> Matrix:
    """Match Three.js Euler XYZ in degrees: translation times Rx times Ry times Rz."""
    x, y, z = (math.radians(v) for v in rotation)
    rx = [[1, 0, 0, 0], [0, math.cos(x), -math.sin(x), 0], [0, math.sin(x), math.cos(x), 0], [0, 0, 0, 1]]
    ry = [[math.cos(y), 0, math.sin(y), 0], [0, 1, 0, 0], [-math.sin(y), 0, math.cos(y), 0], [0, 0, 0, 1]]
    rz = [[math.cos(z), -math.sin(z), 0, 0], [math.sin(z), math.cos(z), 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
    result = multiply(multiply(rx, ry), rz)
    for i in range(3):
        result[i][3] = position[i]
    return result


def finite(value: Any, label: str) -> float:
    """Require a finite numeric value without accepting booleans."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{label} must be a finite number")
    return float(value)


def vector(value: Any, label: str) -> Vec3:
    """Validate a bounded three-component vector."""
    if not isinstance(value, list) or len(value) != 3:
        raise ValueError(f"{label} must have three components")
    result = tuple(finite(v, label) for v in value)
    if any(abs(v) > 1e6 for v in result):
        raise ValueError(f"{label} exceeds the supported local coordinate range")
    return result


def text_id(value: Any, label: str) -> str:
    """Require an identifier or name of bounded length."""
    if not isinstance(value, str) or not 0 < len(value) <= 512:
        raise ValueError(f"{label} must be a nonempty string of at most 512 characters")
    return value

def digest(data: bytes) -> str:
    """Compute byte identity for input and output evidence."""
    return hashlib.sha256(data).hexdigest()

def validate_scene(scene: Json) -> tuple[dict[str, Json], dict[str, Json]]:
    """Validate the supported local scene and exact source/version bindings.

    Animation is handled separately; this validator checks base geometry.
    Missing geometry is rejected rather than replaced with an invented envelope.
    """
    if scene.get("format") != "astra.scene" or scene.get("version") != 1 or scene.get("units") != "m" or scene.get("upAxis") != "Y":
        raise ValueError("Only astra.scene v1 with meters/Y-up is supported")
    refs: dict[str, Json] = {}
    assets: dict[str, Json] = {}
    versions: dict[str, Json] = {}
    for ref in scene.get("assets", []):
        key = text_id(ref.get("id"), "asset.id")
        if key in refs:
            raise ValueError("Duplicate asset reference")
        refs[key] = ref
    for asset in scene.get("bundledAssets", []):
        key = text_id(asset.get("id"), "bundled asset.id")
        if key in assets:
            raise ValueError("Duplicate bundled asset")
        assets[key] = asset
    for entry in scene.get("bundledVersions", []):
        key = text_id(entry.get("cloudVersionId"), "cloudVersionId")
        if key in versions:
            raise ValueError("Duplicate cloud version")
        versions[key] = entry["asset"]
    instances = scene.get("instances")
    if not isinstance(instances, list) or not 1 <= len(instances) <= 1000:
        raise ValueError("A scene must have 1..1000 instances")
    ids: set[str] = set()
    bound: dict[str, Json] = {}
    for instance in instances:
        key = text_id(instance.get("id"), "instance.id")
        text_id(instance.get("name"), "instance.name")
        if key in ids:
            raise ValueError("Duplicate instance ID")
        ids.add(key)
        vector(instance.get("position"), "position")
        vector(instance.get("rotation"), "rotation")
        if not isinstance(instance.get("visible"), bool):
            raise ValueError("visible must be boolean")
        asset_id = instance.get("assetId")
        asset = versions.get(instance["cloudVersionId"]) if "cloudVersionId" in instance else assets.get(asset_id)
        ref = refs.get(asset_id)
        if not asset or not ref or asset.get("id") != asset_id:
            raise ValueError(f"Missing exact geometry binding for {key}")
        text_id(asset.get("name"), "asset.name")
        if asset.get("units") != "m" or asset.get("upAxis") != "Y" or asset.get("schemaVersion") != 1:
            raise ValueError("Asset must use schemaVersion 1, meters/Y-up")
        source = asset.get("source", {})
        if source.get("kind") not in ("form", "step", "generated"):
            raise ValueError("Invalid source kind")
        text_id(source.get("filename"), "source filename")
        text_id(source.get("digest"), "source digest")
        for field in ("kind", "digest", "version", "projectId"):
            if source.get(field) != ref.get("source", {}).get(field):
                raise ValueError(f"Source revision mismatch: {key}/{field}")
        project = asset.get("formProject") or {}
        if ref.get("projectRevision") is not None and ref["projectRevision"] != project.get("revision"):
            raise ValueError("Source project revision mismatch")
        if source.get("projectId") is not None and project.get("projectId") not in (None, source["projectId"]):
            raise ValueError("Source project ID mismatch")
        vector(asset.get("originOffset"), "originOffset")
        parts = asset.get("parts")
        if not isinstance(parts, list) or not parts:
            raise ValueError("Asset has no mesh parts")
        part_ids: set[str] = set()
        total = 0
        for part in parts:
            part_id = text_id(part.get("id"), "part.id")
            text_id(part.get("name"), "part.name")
            if part_id in part_ids:
                raise ValueError("Duplicate part ID")
            part_ids.add(part_id)
            vertices, indices = part.get("vertices"), part.get("indices")
            if not isinstance(vertices, list) or len(vertices) < 9 or len(vertices) % 3:
                raise ValueError("Invalid mesh vertices")
            for v in vertices:
                if abs(finite(v, "vertex")) > 1e6:
                    raise ValueError("Vertex exceeds local range")
            total += len(vertices) // 3
            if total > 2_000_000:
                raise ValueError("Asset exceeds 2 million vertices")
            if not isinstance(indices, list) or not indices or len(indices) % 3 or any(type(i) is not int or not 0 <= i < len(vertices) // 3 for i in indices):
                raise ValueError("Invalid triangle indices")
            color = vector(part.get("color", [0.7, 0.8, 0.75]), "part color")
            if any(not 0 <= c <= 1 for c in color):
                raise ValueError("Color must be linear RGB within 0..1")
        bound[key] = asset
    return bound, refs

