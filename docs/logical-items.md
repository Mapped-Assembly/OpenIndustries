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

Requires FormaRust commit `05b73658481610e4c4ed5f120c53586aa489652f` or its merged successor for item commands. The dedicated CI workflow pins this implementation and exercises three recognizable fixture thumbnails, whole-item and component selection, distinct repeated assemblies, mobile layout, and existing editor behavior. Fixture geometry is synthetic UI acceptance data, not a physical robot specification.
