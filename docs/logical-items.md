# Whole-item thumbnails in the Rust workbench

The item shelf renders one card for each explicit logical item and each ungrouped instance. Each preview uses the exact loaded meshes, colors and world poses of its members. It does not generate a substitute model, infer groups from names or treat parent frames as membership. Regions remain separate work-zone buttons.

Select a card to highlight the whole item in 3D or plan view. Expand **Components** to inspect and edit individual links or parts with their original IDs and asset pins. Whole-item selection does not perform a group move, CAD edit or runtime action. An unavailable/hidden preview is labeled explicitly.

The paired FormaRust change introduces snapshot 0.4.0 and the revision-checked `set_items` command. Old snapshots still work as standalone-instance cards. To group an existing scene, submit an explicit inventory through the existing SDK/MCP scene command interface:

```json
{
  "operation": "set_items",
  "items": [
    {"id": "robot-1", "name": "robot arm_1", "instance_ids": ["turret-1", "upper-1", "forearm-1", "wrist-1", "left-finger-1", "right-finger-1"]}
  ]
}
```

Use actual instance IDs and preserve other inventory entries when replacing the list. A second robot has its own item ID and member IDs. A lamp can share a table's parent frame while remaining a separate item. Save the scene normally to preserve membership.

Requires FormaRust commit `d57ec44d467427e143d0e11a548becfd64c5455e` or its merged successor for item commands. The dedicated CI workflow pins this implementation and exercises three recognizable fixture thumbnails, whole-item and component selection, distinct repeated assemblies, mobile layout, and existing editor behavior. Fixture geometry is synthetic UI acceptance data, not a physical robot specification.

Check `GET /v1/scenes/{id}/capabilities` before submitting membership edits. The
coordinated FormaRust candidate `21d7ed434ad6e07d31646656559b6afc5e95d0e3`
does not advertise `set_items`. With `FORMA_SERVICE_BIN` pointing to that build,
run `node scripts/rust-items-browser-test.mjs --expect-unsupported` to check
rejection, unchanged state and individual selection. Omit the flag on the CI
runtime to require successful membership writes and the full hierarchy checks.
The candidate's WASM also rejects grouped 0.4.0 snapshots. With its bindings
installed and the dashboard built, run `npm run test:rust-offline-browser -- --production --expect-unsupported`
to verify rejection and preservation of the previous scene. The development
snapshot must pass the same test without `--expect-unsupported`.
Keep a native snapshot for grouped scenes. Portable OI export requires ungrouping first.
