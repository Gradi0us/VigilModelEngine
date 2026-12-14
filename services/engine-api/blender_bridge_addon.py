"""Vigil Model Engine Bridge — Blender add-on.

Install: Edit > Preferences > Add-ons > Install from Disk... > pick this file.
Panel:   3D Viewport > N sidebar > "Vigil Bridge".
"""
bl_info = {
    "name": "Vigil Model Engine Bridge",
    "author": "Vigil Model Engine",
    "version": (1, 0, 0),
    "blender": (4, 2, 0),
    "location": "View3D > Sidebar > Vigil Bridge",
    "description": "Pull the active model from Vigil Studio (engine-api) into Blender",
    "category": "Import-Export",
}

import json
import os
import tempfile
import time
import urllib.error
import urllib.request

import bpy

TIMEOUT_S = 60


def _url(context, path):
    return context.scene.vigil_bridge_url.rstrip("/") + path


def _fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "VigilBlenderBridge/1.0"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
        return resp.read(), resp.headers


class VIGIL_OT_check_health(bpy.types.Operator):
    bl_idname = "vigil.check_health"
    bl_label = "Check Engine Health"
    bl_description = "Ping GET /api/health on the Vigil engine-api"

    def execute(self, context):
        try:
            data, _ = _fetch(_url(context, "/api/health"))
            info = json.loads(data.decode("utf-8"))
        except (urllib.error.URLError, OSError, ValueError) as exc:
            context.scene.vigil_bridge_status = f"Offline: {exc}"
            self.report({"ERROR"}, f"Vigil engine unreachable: {exc}")
            return {"CANCELLED"}
        msg = f"OK — Blender {info.get('blenderVersion') or '?'}, GPU {info.get('gpuName') or '?'}"
        context.scene.vigil_bridge_status = msg
        self.report({"INFO"}, msg)
        return {"FINISHED"}


class VIGIL_OT_pull_active_model(bpy.types.Operator):
    bl_idname = "vigil.pull_active_model"
    bl_label = "Pull Active Model from Vigil Studio"
    bl_description = "Download GET /api/bridge/latest (.glb) and import it"

    def execute(self, context):
        try:
            data, headers = _fetch(_url(context, "/api/bridge/latest"))
        except (urllib.error.URLError, OSError) as exc:
            self.report({"ERROR"}, f"Download failed: {exc}")
            return {"CANCELLED"}
        if len(data) < 64 or data[:4] != b"glTF":
            self.report({"ERROR"}, "Server did not return a valid GLB")
            return {"CANCELLED"}
        name = headers.get("X-Vigil-Model-Name") or "vigil_model"
        path = os.path.join(tempfile.gettempdir(), f"vigil_bridge_{int(time.time())}.glb")
        with open(path, "wb") as f:
            f.write(data)
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        new_objs = [o for o in bpy.data.objects if o not in before]
        if bpy.context.object and bpy.context.object.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        bpy.ops.object.select_all(action="DESELECT")
        for o in new_objs:
            o.select_set(True)
        if new_objs:
            context.view_layer.objects.active = new_objs[0]
        self._frame(context)
        context.scene.vigil_bridge_status = f"Imported '{name}' ({len(new_objs)} objects)"
        self.report({"INFO"}, context.scene.vigil_bridge_status)
        return {"FINISHED"}

    @staticmethod
    def _frame(context):
        for window in context.window_manager.windows:
            for area in window.screen.areas:
                if area.type != "VIEW_3D":
                    continue
                region = next((r for r in area.regions if r.type == "WINDOW"), None)
                if region is None:
                    continue
                with context.temp_override(window=window, area=area, region=region):
                    bpy.ops.view3d.view_selected()
                return


class VIGIL_PT_bridge_panel(bpy.types.Panel):
    bl_label = "Vigil Bridge"
    bl_idname = "VIGIL_PT_bridge_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Vigil Bridge"

    def draw(self, context):
        col = self.layout.column(align=True)
        col.prop(context.scene, "vigil_bridge_url", text="Server")
        col.separator()
        col.operator("vigil.check_health", icon="URL")
        col.operator("vigil.pull_active_model", icon="IMPORT")
        if context.scene.vigil_bridge_status:
            col.separator()
            col.label(text=context.scene.vigil_bridge_status)


CLASSES = (VIGIL_OT_check_health, VIGIL_OT_pull_active_model, VIGIL_PT_bridge_panel)


def register():
    bpy.types.Scene.vigil_bridge_url = bpy.props.StringProperty(
        name="Server URL", default="http://127.0.0.1:8787")
    bpy.types.Scene.vigil_bridge_status = bpy.props.StringProperty(name="Status", default="")
    for cls in CLASSES:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
    del bpy.types.Scene.vigil_bridge_status
    del bpy.types.Scene.vigil_bridge_url


if __name__ == "__main__":
    register()
