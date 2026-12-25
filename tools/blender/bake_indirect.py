"""
QA 06A — Blender Cycles indirect-light bake script (not executed by the agent: no Blender binary available).

Bakes indirect light for static objects onto a second non-overlapping UV after
the furniture is frozen; direct sun and moving people are excluded from the
bake. Run after the furniture layout is frozen:

  blender --background --python tools/blender/bake_indirect.py -- \
      --input assets/models/room_static.blend --output assets/bakes/room_indirect.png
"""
import argparse
import json
import os
import sys

try:
    import bpy
except Exception as exc:  # pragma: no cover
    print("Blender Python API unavailable:", exc)
    sys.exit(2)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--size", type=int, default=1024)
    return p.parse_args(argv)


def main():
    args = parse_args()
    if not os.path.exists(args.input):
        raise SystemExit("Input not found: " + args.input)
    bpy.ops.wm.open_mainfile(filepath=args.input)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 64
    scene.cycles.bake_type = "INDIRECT"
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    # Exclude direct sun and movable characters: keep only static architecture/furniture.
    for obj in list(scene.objects):
        if obj.type == "LIGHT" and obj.data.type == "SUN":
            obj.hide_render = True
        if obj.type == "ARMATURE" or obj.name.lower().startswith(("npc", "character", "person", "player")):
            obj.hide_render = True
    targets = [o for o in scene.objects if o.type == "MESH" and not o.hide_render]
    for obj in targets:
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        # Ensure a second non-overlapping UV map for the bake.
        if len(obj.data.uv_layers) < 2:
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(island_margin=0.02)
            bpy.ops.object.mode_set(mode="OBJECT")
        obj.data.uv_layers.active_index = min(1, len(obj.data.uv_layers) - 1)
        mat = obj.data.materials[0] if obj.data.materials else None
        if mat is None:
            mat = bpy.data.materials.new("BakeTargetMat")
            obj.data.materials.append(mat)
        mat.use_nodes = True
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        img = bpy.data.images.new(obj.name + "_indirect", args.size, args.size)
        tex.image = img
        mat.node_tree.nodes.active = tex
        try:
            bpy.ops.object.bake(type="INDIRECT")
        except Exception as exc:
            print("bake failed for", obj.name, exc)
    os.makedirs(os.path.dirname(args.output), exist_ok=True)
    # Save the pack image if present; otherwise the scene remains ready to pack.
    try:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.splitext(args.output)[0] + ".blend")
    except Exception as exc:
        print("save failed", exc)
    print(json.dumps({
        "output": args.output, "targets": len(targets), "size": args.size,
        "excluded": ["sun", "armatures/characters"],
        "status": "script authored; execution requires Blender (BLOCKED in agent environment)"
    }, indent=2))


if __name__ == "__main__":
    main()
