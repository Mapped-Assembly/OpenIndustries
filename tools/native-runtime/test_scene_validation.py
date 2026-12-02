"""Contract checks for local scene geometry and exact asset bindings."""

from __future__ import annotations

import unittest
from typing import Any

from scene_validation import pose_matrix, transform, validate_scene


def sample_scene() -> dict[str, Any]:
    """Build an asymmetric shared-asset fixture independent of FIELD-LAB."""
    asset = {"schemaVersion": 1, "id": "equipment", "name": "Asymmetric test shape",
             "units": "m", "upAxis": "Y", "originOffset": [100, 200, 300],
             "source": {"kind": "generated", "filename": "test", "digest": "test-digest"},
             "parts": [{"id": "body", "name": "body", "vertices": [0, 0, 0, 2, 0, 0, 0, 3, 1],
                        "indices": [0, 1, 2], "color": [1, 0, 0]}]}
    return {"format": "astra.scene", "version": 1, "units": "m", "upAxis": "Y",
            "assets": [{"id": "equipment", "source": asset["source"], "dimensions": [2, 3, 1]}],
            "bundledAssets": [asset], "animation": {"tracks": []},
            "instances": [{"id": "first", "name": "first", "assetId": "equipment", "position": [5, 6, 7], "rotation": [0, 0, 0], "visible": True},
                          {"id": "second", "name": "second", "assetId": "equipment", "position": [-2, 0, 1], "rotation": [0, 90, 0], "visible": True}]}

class SceneValidationTests(unittest.TestCase):
    """Check local geometry, coordinate conventions and exact bindings."""

    def test_euler_xyz(self) -> None:
        """Test simultaneous Euler rotations against an independent analytic result."""
        point = transform(pose_matrix((0, 0, 0), (90, 90, 90)), (1, 2, 3))
        for actual, expected in zip(point, (3, -2, 1)):
            self.assertAlmostEqual(actual, expected)

    def test_scale_axis_and_indices_rejected(self) -> None:
        """Deliberate malformed-unit/axis/geometry cases fail instead of guessing."""
        for field, value in (("units", "mm"), ("upAxis", "Z")):
            scene = sample_scene()
            scene[field] = value
            with self.assertRaises(ValueError):
                validate_scene(scene)
        scene = sample_scene()
        scene["bundledAssets"][0]["parts"][0]["indices"][0] = 9
        with self.assertRaises(ValueError):
            validate_scene(scene)

    def test_missing_geometry_and_source_mismatch(self) -> None:
        """Identity alone cannot substitute for exact source/revision binding."""
        scene = sample_scene()
        scene["bundledAssets"] = []
        with self.assertRaises(ValueError):
            validate_scene(scene)
        scene = sample_scene()
        scene["assets"][0]["source"] = {**scene["assets"][0]["source"], "digest": "different"}
        with self.assertRaises(ValueError):
            validate_scene(scene)
        scene = sample_scene()
        scene["instances"][0]["cloudVersionId"] = "missing-version"
        with self.assertRaises(ValueError):
            validate_scene(scene)

    def test_shared_asset_binding(self) -> None:
        """Two placed instances retain their exact shared asset identity."""
        scene = sample_scene()
        bound, refs = validate_scene(scene)
        self.assertIs(bound["first"], bound["second"])
        self.assertEqual(set(refs), {"equipment"})
        self.assertEqual(bound["first"]["originOffset"], [100, 200, 300])


if __name__ == "__main__":
    unittest.main()
