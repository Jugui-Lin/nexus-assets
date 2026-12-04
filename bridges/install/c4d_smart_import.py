"""Prepare asset files off the UI thread and apply them in the original scene."""
import importlib.util
import queue
import threading
import time
from contextlib import contextmanager
from pathlib import Path


_STATUS = {
    "preparing": "检查模型与贴图",
    "direct-max": "正在使用 Blender 直接解析 MAX",
    "direct-max-reading": "正在读取 MAX 场景",
    "direct-max-building": "正在构建网格和材质",
    "direct-max-exporting": "正在导出 FBX 和贴图",
    "direct-max-verifying": "正在检查 FBX",
    "application-max": "正在调用 3ds Max Batch 转换 MAX",
    "blender": "正在转换 Blender 工程",
    "waiting-document": "素材已准备，请切回目标 Cinema 4D 工程继续导入",
    "importing": "正在导入 Cinema 4D 工程",
    "exporting": "正在保存 Cinema 4D 工程和贴图",
}
_DOCUMENT_WAIT_SECONDS = 5 * 60


def _scene_loader_settings(c4d, plugin_id):
    plugin = c4d.plugins.FindPlugin(plugin_id, c4d.PLUGINTYPE_SCENELOADER)
    data = {}
    if plugin is not None and plugin.Message(c4d.MSG_RETRIEVEPRIVATEDATA, data):
        return data.get("imexporter")
    return None


@contextmanager
def _temporary_import_settings(importer, settings):
    previous = {key: importer[key] for key in settings}
    try:
        for key, value in settings.items():
            importer[key] = value
        yield
    finally:
        for key, value in previous.items():
            importer[key] = value


def _fbx_standard_material_mode(c4d, importer, parameter):
    try:
        for properties, desc_id, _ in importer.GetDescription(c4d.DESCFLAGS_DESC_NONE):
            if desc_id[0].id == parameter:
                # In the 2023 importer the cycle is None, Standard, Node Material.
                values = list(properties[c4d.DESC_CYCLE])
                if len(values) == 3:
                    return values[1][0]
                break
    except (AttributeError, IndexError, KeyError, RuntimeError, TypeError):
        pass
    return None


@contextmanager
def _fbx_import_settings(c4d, path, options, *, standard_scene=False):
    if Path(path).suffix.lower() != ".fbx":
        yield
        return
    importer = _scene_loader_settings(c4d, c4d.FORMAT_FBX_IMPORT)
    if importer is None:
        yield
        return
    normals = options is None or (options["objects"] and options.get("normals", True))
    normal_mode = c4d.FBXIMPORT_NORMALS_NORMALTAGS if normals else c4d.FBXIMPORT_NORMALS_NONE
    settings = {
        c4d.FBXIMPORT_NORMALS: normal_mode,
        c4d.FBXIMPORT_CAMERAS: options is None or (options["objects"] and options["cameras"]),
        c4d.FBXIMPORT_LIGHTS: options is None or (options["objects"] and options["lights"]),
    }
    if options is not None:
        objects = options["objects"]
        settings.update({
            c4d.FBXIMPORT_GEOMETRY: objects,
            c4d.FBXIMPORT_TRACKS: objects and options["animation"],
            c4d.FBXIMPORT_MATERIALS: options["materials"],
        })
    if standard_scene:
        if options is None:
            settings[c4d.FBXIMPORT_GEOMETRY] = True
            materials = getattr(c4d, "FBXIMPORT_MATERIALS", None)
            if materials is not None:
                settings[materials] = True
        material_mode = getattr(c4d, "FBXIMPORT_MATERIALMODE", None)
        if material_mode is not None:
            standard = _fbx_standard_material_mode(c4d, importer, material_mode)
            if standard is not None:
                settings[material_mode] = standard
        substances = getattr(c4d, "FBXIMPORT_SUBSTANCES", None)
        if substances is not None:
            settings[substances] = False
    with _temporary_import_settings(importer, settings):
        yield


@contextmanager
def _obj_material_settings(c4d):
    plugin_id = getattr(c4d, "FORMAT_OBJ2IMPORT", None)
    parameter = getattr(c4d, "OBJIMPORTOPTIONS_MATERIAL", None)
    mtl_file = getattr(c4d, "OBJIMPORTOPTIONS_MATERIAL_MTLFILE", None)
    if None not in (plugin_id, parameter, mtl_file):
        importer = _scene_loader_settings(c4d, plugin_id)
        if importer is not None:
            with _temporary_import_settings(importer, {parameter: mtl_file}):
                yield
            return
    yield


def load_module(name):
    path = Path(__file__).with_name("nexus_" + name + ".py")
    spec = importlib.util.spec_from_file_location("_nexus_" + name, path)
    if spec is None or spec.loader is None:
        raise ImportError("无法载入 Nexus Cinema 4D 导入组件：" + name)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class SmartImporter:
    scene_formats = None
    scene_import_options = True
    scoped_preferences = True
    max_texture_bindings = True
    archive_textures = True
    pbr_material_sets = True

    def __init__(self, c4d, app_root, *, scene_formats=None):
        self.c4d = c4d
        self.app_root = Path(app_root)
        self.scene_formats = scene_formats
        self.cache_settings = load_module("c4d_cache")
        preferences = self.cache_settings.read_preferences(self.app_root)
        self.cache, self.cache_lease, self.cache_warning = self.cache_settings.open_cache(
            self.app_root, preferences=preferences,
        )
        self.caches = {(None, preferences.get("directory")): (self.cache, self.cache_lease, self.cache_warning)}
        self.cache_lock = threading.Lock()
        self.preparation = load_module("c4d_asset_prep")
        self.materials = load_module("c4d_materials")
        supports_max = scene_formats is None or "max" in scene_formats
        self.max_material_preferences = supports_max
        self.max_octane_materials = supports_max and "octane" in self.materials.available_renderers(c4d)
        if supports_max:
            self.conversion = load_module("c4d_conversion")
            self.max_decode = load_module("c4d_max_decode")
        if scene_formats is None:
            self.project_export = load_module("c4d_project_export")
            self.texture_archive = load_module("c4d_texture_archive")
        else:
            self.scene_import_options = False
            self.scoped_preferences = supports_max
            self.max_texture_bindings = supports_max
            self.archive_textures = False
            self.pbr_material_sets = False
            self.project_export = None
        self.archive_target = None
        self.document = None
        self.pending_import = None
        self.generation = 0
        self.results = queue.Queue()
        self.import_progress = queue.Queue()
        self.status_updates = queue.Queue()
        self.status_stage = None
        self.active_job = None
        self.cancel_event = None

    def submit(self, job):
        if self.scene_formats is not None:
            job = self._standard_scene_job(job)
        self.document = self.c4d.documents.GetActiveDocument()
        if self.document is None and not job.get("projectExport"):
            raise RuntimeError("请先打开一个 Cinema 4D 工程。")
        scene = (job.get("options") or {}).get("scene_import") or {}
        self.archive_target = (self.texture_archive.project_directory(self.document, allow_unsaved=True)
                               if scene.get("storeTextures") else None)
        self.generation += 1
        self.pending_import = None
        self.active_job = job["id"]
        self.cancel_event = threading.Event()
        self._show_status("preparing")
        worker = threading.Thread(
            target=self._prepare, args=(job, self.generation, self.cancel_event), name="Nexus C4D Asset", daemon=True,
        )
        try:
            worker.start()
        except RuntimeError:
            self.cancel()
            raise

    def _standard_scene_job(self, job):
        if job.get("projectExport"):
            raise ValueError("请将素材导入当前 Cinema 4D 场景。")
        original = Path(job["path"])
        source = original.resolve()
        if (not source.is_file() or original.suffix.lower()[1:] not in self.scene_formats
                or source.suffix.lower()[1:] not in self.scene_formats):
            formats = " / ".join(extension.upper() for extension in self.scene_formats)
            raise ValueError(f"请选择可读取的 {formats} 文件。")
        options = {"kind": "scene", "renderer": "standard"}
        scene_job = {"id": job["id"], "path": str(source), "options": options}
        if source.suffix.lower() == ".max":
            requested = job.get("options") or {}
            mode = requested.get("max_mode")
            if mode is not None:
                if mode not in ("direct", "application"):
                    raise ValueError("MAX 转换模式无效。")
                options["max_mode"] = mode
            renderer = requested.get("max_material_renderer")
            if renderer is not None:
                if renderer not in ("octane", "standard", "auto"):
                    raise ValueError("MAX 导入材质设置无效。")
                options["max_material_renderer"] = renderer
            if job.get("c4dPreferences") is not None:
                scene_job["c4dPreferences"] = job["c4dPreferences"]
        return scene_job

    def cancel(self):
        self.generation += 1
        if self.cancel_event is not None:
            self.cancel_event.set()
        self.cancel_event = None
        self.active_job = None
        self.document = None
        self.pending_import = None
        self.archive_target = None
        self._clear_status()

    def _prepare(self, job, generation, cancel=None):
        try:
            self._stage(job["id"], "preparing")
            options = job.get("options") or {}
            scene_import = options.get("scene_import")
            if scene_import is not None and not all(scene_import[key] for key in ("objects", "materials", "textures")):
                options = dict(options, texture_resolution=None)
            export = job.get("projectExport")
            if export:
                options = dict(options, kind="scene", lod=None)
            cache, cache_warning, preferences = self._job_runtime(job)
            if self.scene_formats is None:
                plan = self.preparation.prepare(None, job["path"], options, cache)
            else:
                plan = self.preparation.prepare(None, job["path"], options, cache, match_material_names=True)
                plan["standard_scene"] = True
            if cancel is not None and cancel.is_set():
                return
            plan["renderer"] = options.get("renderer", "auto")
            if cache_warning:
                plan["warnings"] = [*plan.get("warnings", []), cache_warning]
            if plan["kind"] == "scene":
                source = job["path"] if export else plan["path"]
                plan["source_path"] = str(source)
                mode = export.get("mode") if export else options.get("max_mode") or preferences.get("maxMode")
                extension = Path(source).suffix.lower()
                if extension == ".max":
                    self._stage(job["id"], "direct-max" if mode == "direct" else "application-max")
                elif extension == ".blend":
                    self._stage(job["id"], "blender")
                if self.scene_formats is None or extension == ".max":
                    try:
                        plan["path"] = self._convert(source, mode, preferences, cache, cancel, job_id=job["id"])
                    except RuntimeError as error:
                        if (extension != ".max" or mode == "direct"
                                or scene_import is not None and not scene_import["objects"]
                                or not isinstance(error, getattr(self.conversion, "MaxSceneLoadCrash", ()))):
                            raise
                        plan.update(self._recover_max_modifier_scene(source, preferences, cache, cancel, job["id"]))
                        mode = "direct"
                if extension == ".max":
                    warning = (self.max_decode.texture_warning(plan["path"]) if mode == "direct"
                               else self.conversion.max_export_warning(plan["path"]))
                    if warning:
                        plan["warnings"] = [*plan.get("warnings", []), warning]
                    if mode == "direct":
                        scene_warning = self.max_decode.scene_object_warning(plan["path"], scene_import)
                        if scene_warning:
                            plan["warnings"] = [*plan.get("warnings", []), scene_warning]
                        scene_settings = self.max_decode.render_settings(plan["path"])
                        if scene_settings.get("materials"):
                            plan["max_material_settings"] = scene_settings["materials"]
                        if scene_settings.get("lights"):
                            plan["max_light_settings"] = scene_settings["lights"]
                        if scene_import is None or scene_import["objects"]:
                            splines = self.max_decode.spline_shapes(plan["path"])
                            plan["max_splines"] = splines
                            modified = sum(shape.get("hasModifiers", False) for shape in splines.values())
                            if modified and not plan.get("max_modifier_fbx"):
                                plan["warnings"] = [*plan.get("warnings", []),
                                                    f"{modified} 个样条已恢复基础曲线，修改器未求值"]
                    restore = scene_import is None or scene_import["materials"] and scene_import["textures"]
                    renderer = options.get("max_material_renderer") or preferences.get("maxMaterialRenderer", "octane")
                    if renderer not in ("octane", "standard", "auto"):
                        raise ValueError("MAX 导入材质设置无效。")
                    plan["renderer"] = renderer
                    plan["max_material_import"] = True
                    if mode != "direct" and (scene_import is None or scene_import["materials"]):
                        if restore:
                            plan["batch_media_pending"] = not Path(plan["path"]).with_suffix(".fbm").is_dir()
                        bindings, settings = self.conversion.max_material_data(plan["path"], source, include_textures=restore)
                        if settings:
                            plan["max_batch_material_settings"] = settings
                        if bindings:
                            plan["scene_material_maps"] = bindings
                    if restore:
                        plan["restore_scene_textures"] = True
                        if mode == "direct":
                            bindings = self.max_decode.texture_bindings(plan["path"], source)
                            if bindings:
                                plan["scene_material_maps"] = bindings
                            baked = self.preparation.collect_baked_scene_maps(source, options, cache)
                            if baked:
                                plan["baked_material_maps"] = baked
                if scene_import is not None:
                    plan["scene_import"] = scene_import
            if export:
                plan["projectExport"] = export
                plan["name"] = Path(job["path"]).stem
            self.results.put((generation, job["id"], plan, None))
        except Exception as error:
            self.results.put((generation, job["id"], None, str(error) or type(error).__name__))

    def _job_runtime(self, job):
        snapshot = job.get("c4dPreferences")
        if snapshot is None:
            return self.cache, self.cache_warning, self.cache_settings.read_preferences(self.app_root)
        workspace_key, preferences = self.cache_settings.job_preferences(snapshot)
        cache_key = (workspace_key, preferences.get("directory"))
        with self.cache_lock:
            if cache_key not in self.caches:
                self.caches[cache_key] = self.cache_settings.open_cache(self.app_root, workspace_key, preferences)
            cache, _lease, warning = self.caches[cache_key]
        return cache, warning, preferences

    def _stage(self, job_id, stage):
        self.import_progress.put({"jobId": job_id, "stage": stage})
        self.status_updates.put((job_id, stage))

    def _show_status(self, stage):
        gui = getattr(self.c4d, "gui", None)
        if gui is None or self.status_stage == stage:
            return
        try:
            if stage == "waiting-document":
                gui.StatusClear()
            gui.StatusSetText("Nexus · " + _STATUS[stage])
            self.status_stage = stage
            if stage != "waiting-document":
                gui.StatusSetSpin()
        except (AttributeError, RuntimeError):
            pass

    def _clear_status(self):
        if self.status_stage is not None:
            self.status_stage = None
            try:
                self.c4d.gui.StatusClear()
            except (AttributeError, RuntimeError):
                pass

    def _display_worker_status(self):
        latest = None
        while True:
            try:
                job, stage = self.status_updates.get_nowait()
            except queue.Empty:
                break
            if job == self.active_job:
                latest = stage
        if latest is not None:
            self._show_status(latest)

    def _convert(self, source, mode, preferences, cache, cancel=None, *, job_id):
        ext = Path(source).suffix.lower()
        converted = cache / "converted"
        blender = preferences.get("blenderExecutable")
        if ext == ".max" and mode == "direct":
            def report_phase(phase):
                name = "verifying" if phase == "exported" else phase
                self._stage(job_id, "direct-max-" + name)

            return self.max_decode.convert(source, converted, blender_executable=blender, cancel=cancel,
                                           on_phase=report_phase)
        executable = preferences.get("maxBatchExecutable") if ext == ".max" else blender
        return self.conversion.convert(source, converted, executable_path=executable, cancel=cancel)

    def _recover_max_modifier_scene(self, source, preferences, cache, cancel, job_id):
        self._stage(job_id, "direct-max")
        output = self._convert(source, "direct", preferences, cache, cancel, job_id=job_id)
        shapes = [shape for shape in self.max_decode.spline_shapes(output).values() if shape.get("hasModifiers")]
        if not shapes or any(not shape.get("nativeSelection") for shape in shapes):
            raise RuntimeError("3ds Max 无法完整读取场景，也无法从原始对象定位全部样条修改器")
        targets = {shape["nativeSelection"]["name"]: shape["nativeSelection"]["ancestors"] for shape in shapes}
        if len(targets) != len(shapes):
            raise RuntimeError("MAX 场景中的样条名称重复，无法完整恢复修改器")
        self.max_decode.check_modifier_recovery_source(output)
        self._stage(job_id, "application-max")
        modifiers = self.conversion.convert_max_modifier_meshes(
            source, cache / "converted", targets, executable_path=preferences.get("maxBatchExecutable"), cancel=cancel,
        )
        return {"path": output, "max_modifier_fbx": modifiers}

    def _ready_document(self, deadline):
        target = self.document
        if target is None or not target.IsAlive():
            raise RuntimeError("准备期间关闭了目标 Cinema 4D 工程，请重新打开后导入。")
        if deadline is not None and time.monotonic() >= deadline:
            raise RuntimeError("等待切回目标 Cinema 4D 工程超时，请重新导入。")
        documents = self.c4d.documents
        active = documents.GetActiveDocument()
        if active is not None and active == target:
            return active
        opened = documents.GetFirstDocument()
        while opened is not None:
            if opened == target:
                return None
            opened = opened.GetNext()
        raise RuntimeError("准备期间关闭了目标 Cinema 4D 工程，请重新打开后导入。")

    def poll(self):
        self._display_worker_status()
        pending = self.pending_import
        self.pending_import = None
        if pending is None:
            try:
                result = self.results.get_nowait()
            except queue.Empty:
                return None
            deadline = None
        else:
            deadline, result = pending
        generation, job_id, plan, failure = result
        if generation != self.generation:
            return None
        try:
            if failure is not None:
                raise RuntimeError(failure)
            c4d = self.c4d
            export = plan.get("projectExport")
            if export:
                self._stage(job_id, "exporting")
                self._show_status("exporting")
                export_options = {"maps": plan.get("maps")}
                if plan.get("max_material_import"):
                    export_options["prepare_materials"] = lambda doc: self._prepare_export_materials(doc, plan)
                with _fbx_import_settings(c4d, plan["path"], plan.get("scene_import"),
                                          standard_scene=bool(plan.get("max_material_import"))):
                    project = self.project_export.export_project(
                        c4d, plan["path"], export["destination"], plan["name"], **export_options,
                    )
                warnings = [*plan.get("warnings", []), *project["warnings"]]
                if project["missingTextures"]:
                    warnings.append("缺失：" + "、".join(project["missingTextures"][:4]))
                if project["unsupportedTextures"]:
                    warnings.append("外部依赖：" + "、".join(project["unsupportedTextures"][:4]))
                message = " · ".join([f"已保存工程并收集 {project['textureCount']} 项贴图", *warnings])
                return {"jobId": job_id, "ok": True, "message": message[:1000], "projectPath": project["projectPath"]}
            doc = self._ready_document(deadline)
            if doc is None:
                if deadline is None:
                    deadline = time.monotonic() + _DOCUMENT_WAIT_SECONDS
                self._show_status("waiting-document")
                self.pending_import = (deadline, result)
                return None
            if self.archive_target is not None and self.texture_archive.project_directory(doc) != self.archive_target:
                raise RuntimeError("准备期间更改了工程保存目录，请重新导入。")
            self._stage(job_id, "importing")
            self._show_status("importing")
            message = self._apply(doc, plan)
            return {"jobId": job_id, "ok": True, "message": message[:1000]}
        except Exception as error:
            return {"jobId": job_id, "ok": False, "error": str(error)[:1000]}
        finally:
            if self.pending_import is None:
                self.document = None
                self.active_job = None
                self.cancel_event = None
                self.archive_target = None
                self._clear_status()

    def _max_octane(self, doc, plan):
        c4d = self.c4d
        if not self.materials.wants_octane(c4d, doc, plan["renderer"]):
            return False, None
        if "octane" not in self.materials.available_renderers(c4d):
            return False, "当前 Cinema 4D 未加载 Octane，已使用标准材质"
        return True, None

    def _link_scene_textures(self, doc, materials, plan, *family):
        # Cinema 4D may extract embedded FBX media only when loading the scene.
        if plan.get("batch_media_pending") and Path(plan["path"]).with_suffix(".fbm").is_dir():
            bindings, settings = self.conversion.max_material_data(plan["path"], plan["source_path"])
            plan["scene_material_maps"] = bindings
            plan["max_batch_material_settings"] = settings
        return self.materials.link_standard_scene_textures(self.c4d, doc, materials, plan, *family)

    def _prepare_export_materials(self, doc, plan):
        splines = self._restore_splines(doc.GetObjects(), plan)
        modifier_note = self._merge_modifier_meshes(doc, splines, plan)
        materials = doc.GetMaterials()
        has_light_settings = bool(plan.get("max_light_settings"))
        if not materials and not has_light_settings:
            return [modifier_note] if modifier_note else []
        notes = [modifier_note]
        objects = list(self._objects(doc))
        if has_light_settings:
            notes.append(self.materials.restore_vray_scene_lights(self.c4d, doc, objects, plan))
        if materials and plan.get("restore_scene_textures"):
            try:
                notes.append(self._link_scene_textures(doc, materials, plan))
            except Exception as error:
                notes.append("标准材质贴图未能关联：" + (str(error) or type(error).__name__))
        octane, warning = self._max_octane(doc, plan)
        if warning:
            notes.append(warning)
        if octane and materials:
            try:
                notes.append(self.materials.convert_octane(self.c4d, doc, materials, objects, plan))
            except Exception as error:
                notes.append("Octane 材质转换失败：" + (str(error) or type(error).__name__))
        elif materials and plan.get("max_batch_material_settings"):
            try:
                notes.append(self.materials.apply_max_batch_material_settings(self.c4d, materials, plan))
            except Exception as error:
                notes.append("MAX 材质数值未能应用：" + (str(error) or type(error).__name__))
        if octane and has_light_settings:
            try:
                notes.append(self.materials.convert_octane_lights(self.c4d, doc, objects, plan))
            except Exception as error:
                notes.append("Octane 灯光转换失败：" + (str(error) or type(error).__name__))
        return [note for note in notes if note]

    def _apply(self, doc, plan):
        c4d = self.c4d
        warnings = list(plan.get("warnings", []))
        if plan["kind"] == "scene":
            path = plan["path"]
            options = plan.get("scene_import")
            archive_requested = bool(options and options.get("storeTextures"))
            store_textures = archive_requested and self.archive_target is not None
            if archive_requested and not store_textures:
                warnings.append("当前工程没有可用的保存位置，已跳过贴图归档并保留贴图引用")
            previous_materials = doc.GetMaterials() if store_textures else ()
            link_maps = bool(plan.get("maps"))
            is_fbx = Path(path).suffix.lower() == ".fbx"
            is_max = plan.get("max_material_import")
            convert_materials = (is_fbx and not is_max
                                 and self.materials.wants_octane(c4d, doc, plan.get("renderer", "auto")))
            if is_fbx and is_max and (options is None or options["materials"]):
                convert_materials, warning = self._max_octane(doc, plan)
                if warning:
                    plan = dict(plan, renderer="standard")
                    warnings.append(warning)
            if options is not None:
                link_maps = link_maps and options["materials"] and options["textures"] and options["objects"]
            if (options is not None or convert_materials or plan.get("restore_scene_textures")
                    or plan.get("standard_scene") or plan.get("max_material_import")):
                imported, details = self._merge_filtered(doc, path, options, plan, convert_materials)
            else:
                link_maps = link_maps and Path(path).suffix.lower() != ".c4d"
                units = {obj.GetGUID() for obj in self._objects(doc)} if link_maps else set()
                flags = c4d.SCENEFILTER_OBJECTS | c4d.SCENEFILTER_MATERIALS | c4d.SCENEFILTER_MERGESCENE
                c4d.StopAllThreads()
                self._merge_document(doc, path, flags)
                imported = (obj for obj in self._objects(doc) if obj.GetGUID() not in units)
                details = "已合并模型或工程"
            c4d.EventAdd()
            if plan.get("lod") is not None:
                details += " · LOD" + str(plan["lod"])
            if link_maps:
                try:
                    targets = [obj for obj in imported if obj.CheckType(c4d.Opolygon) and not obj.GetTag(c4d.Ttexture)]
                    if targets:
                        message = self.materials.apply(c4d, doc, dict(plan, kind="pbr", objects=targets))
                        if message:
                            details += " · " + message
                except Exception as error:
                    warnings.append("关联材质未生成：" + str(error))
            if store_textures:
                try:
                    materials = [material for material in doc.GetMaterials() if material not in previous_materials]
                    resolve = self.materials._scene_texture_resolver(plan, doc.GetDocumentPath())
                    count, failures = self.texture_archive.collect(
                        c4d, doc, [*materials, *imported], resolve,
                        self.project_export._rename_without_replacing,
                    )
                    if count:
                        details += f" · 已将 {count} 项贴图改为工程内相对引用"
                    if failures:
                        warnings.append("未归档贴图：" + "、".join(failures[:4])
                                        + (f" 等 {len(failures)} 项" if len(failures) > 4 else ""))
                    if not count and not failures:
                        details += " · 无需归档贴图"
                    c4d.EventAdd()
                except Exception as error:
                    warnings.append("贴图归档失败：" + str(error))
        else:
            details = self.materials.apply(c4d, doc, plan) or "已导入"
        return " · ".join([details] + warnings)

    def _merge_document(self, doc, path, flags, options=None, *, standard_scene=False):
        flags |= getattr(self.c4d, "SCENEFILTER_PROGRESSALLOWED", 0)
        settings = (_obj_material_settings(self.c4d) if standard_scene and Path(path).suffix.lower() == ".obj"
                    else _fbx_import_settings(self.c4d, path, options, standard_scene=standard_scene))
        with settings:
            if not self.c4d.documents.MergeDocument(doc, path, flags, None):
                raise RuntimeError("Cinema 4D 无法读取这个模型或工程，请检查对应导入器。")

    def _restore_splines(self, roots, plan):
        shapes = plan.get("max_splines")
        if not shapes:
            return {}
        c4d = self.c4d
        anchors = {}
        for obj in self._walk(roots):
            name = obj.GetName()
            if name in shapes and obj.CheckType(c4d.Onull):
                if name in anchors:
                    raise RuntimeError("MAX 样条的 FBX 定位对象重复")
                anchors[name] = obj
        if anchors.keys() != shapes.keys():
            raise RuntimeError("Cinema 4D 未载入全部 MAX 样条的 FBX 定位对象")

        def local_vector(point):
            # Blender FBX and C4D use opposite local Z axes. The imported
            # anchor matrix already contains the file's units and orientation.
            x, y, z = point
            return c4d.Vector(x, y, -z)

        native_splines = {}
        for marker, shape in shapes.items():
            anchor = anchors[marker]
            segments = shape["segments"]
            length = sum(len(segment["knots"]) for segment in segments)
            spline = c4d.SplineObject(length, c4d.SPLINETYPE_BEZIER)
            if spline is None or spline.ResizeObject(length, len(segments)) is False:
                raise RuntimeError("Cinema 4D 无法建立 MAX 样条")
            spline.SetName(shape["name"])
            points = []
            offset = 0
            for index, segment in enumerate(segments):
                knots = [(local_vector(point), local_vector(left), local_vector(right), linear)
                         for point, left, right, linear in segment["knots"]]
                count = len(knots)
                closed = segment["closed"]
                spline.SetSegment(index, count, closed)
                for i, (point, left, right, linear) in enumerate(knots):
                    previous = knots[i - 1]
                    if (i > 0 or closed) and previous[3]:
                        left = point + (previous[0] - point) / 3.0
                    if (i + 1 < count or closed) and linear:
                        right = point + (knots[(i + 1) % count][0] - point) / 3.0
                    spline.SetTangent(offset + i, left - point, right - point)
                    points.append(point)
                offset += count
            spline.SetAllPoints(points)
            spline.InsertBefore(anchor)
            spline.SetMl(anchor.GetMl())
            for child in anchor.GetChildren():
                child.Remove()
                child.InsertUnderLast(spline)
            anchor.Remove()
            spline.Message(c4d.MSG_UPDATE)
            if selection := shape.get("nativeSelection"):
                native_splines[selection["name"]] = spline
        return native_splines

    def _merge_modifier_meshes(self, doc, splines, plan, options=None):
        path = plan.get("max_modifier_fbx")
        if not path:
            return ""
        c4d = self.c4d
        roots_before = {obj.GetGUID() for obj in doc.GetObjects()}
        flags = c4d.SCENEFILTER_OBJECTS | c4d.SCENEFILTER_MERGESCENE | c4d.SCENEFILTER_NOUNDO
        if options is None or options["materials"]:
            flags |= c4d.SCENEFILTER_MATERIALS
        self._merge_document(doc, path, flags, options, standard_scene=True)
        roots = [obj for obj in doc.GetObjects() if obj.GetGUID() not in roots_before]
        meshes = {}
        for obj in self._walk(roots):
            if obj.CheckType(c4d.Opolygon) and obj.GetPolygonCount() > 0:
                name = obj.GetName()
                if name in meshes or name not in splines:
                    raise RuntimeError("MAX 修改器转换结果包含意外或重复网格")
                meshes[name] = obj
        if meshes.keys() != splines.keys():
            raise RuntimeError("Cinema 4D 未载入全部 MAX 修改器求值网格")
        # FBX has already placed the evaluated meshes in scene space. Keep
        # them under an identity transform so nested non-uniform spline scales
        # cannot force Cinema 4D to decompose and change a mesh transform.
        group = c4d.BaseObject(c4d.Onull)
        if group is None:
            raise RuntimeError("Cinema 4D 无法建立 MAX 修改器网格组")
        group.SetName("MAX 修改器网格")
        doc.InsertObject(group)
        for root in roots:
            root.Remove()
            root.InsertUnderLast(group)
        return f"已恢复 {len(meshes)} 个样条的修改器网格"

    def _merge_filtered(self, doc, path, options, plan, convert_materials):
        c4d = self.c4d
        c4d.StopAllThreads()
        previous_roots = {obj.GetGUID() for obj in doc.GetObjects()}
        previous_materials = doc.GetMaterials()
        previous_selection = doc.GetActiveObjects(c4d.GETACTIVEOBJECTFLAGS_CHILDREN)
        flags = c4d.SCENEFILTER_MERGESCENE | c4d.SCENEFILTER_NOUNDO
        if options is None or options["objects"]:
            flags |= c4d.SCENEFILTER_OBJECTS
        if options is None or options["materials"]:
            flags |= c4d.SCENEFILTER_MATERIALS

        def added():
            return ([obj for obj in doc.GetObjects() if obj.GetGUID() not in previous_roots],
                    [material for material in doc.GetMaterials() if material not in previous_materials])

        try:
            self._merge_document(doc, path, flags, options,
                                 standard_scene=bool(plan.get("standard_scene") or plan.get("max_material_import")))
            modifier_note = ""
            if options is None or options["objects"]:
                splines = self._restore_splines(added()[0], plan)
                modifier_note = self._merge_modifier_meshes(doc, splines, plan, options)
            roots, materials = added()
            if options is not None:
                restrictive_objects = any(not options[key] for key in (
                    "materials", "cameras", "lights", "animation", "emptyObjects",
                ))
                if options["objects"] and restrictive_objects:
                    self._filter_objects(roots, options)
                elif not options["objects"]:
                    for obj in roots:
                        obj.Remove()
                if not options["materials"]:
                    for material in materials:
                        material.Remove()
                roots, materials = added()
            imported = list(self._walk(roots))
            if not imported and not materials:
                raise RuntimeError("导入器没有载入符合选项的对象或材质，请检查源文件和导入选项。")
            conversions = [modifier_note]
            if imported and (options is None or options["lights"]) and plan.get("max_light_settings"):
                conversions.append(self.materials.restore_vray_scene_lights(c4d, doc, imported, plan))
            if materials and (plan.get("standard_scene") or plan.get("restore_scene_textures")):
                family = (self.preparation._family_tokens,) if plan.get("standard_scene") else ()
                try:
                    conversions.append(self._link_scene_textures(doc, materials, plan, *family))
                except Exception as error:
                    conversions.append("标准材质贴图未能关联：" + (str(error) or type(error).__name__))
            if convert_materials:
                if materials:
                    try:
                        conversions.append(self.materials.convert_octane(c4d, doc, materials, imported, plan))
                    except Exception as error:
                        conversions.append("Octane 材质转换失败：" + (str(error) or type(error).__name__))
                    roots, materials = added()
                if imported and (options is None or options["lights"]) and not plan.get("standard_scene"):
                    try:
                        conversions.append(self.materials.convert_octane_lights(c4d, doc, imported, plan))
                    except Exception as error:
                        conversions.append("Octane 灯光转换失败：" + (str(error) or type(error).__name__))
            elif materials and plan.get("max_batch_material_settings"):
                try:
                    conversions.append(self.materials.apply_max_batch_material_settings(c4d, materials, plan))
                except Exception as error:
                    conversions.append("MAX 材质数值未能应用：" + (str(error) or type(error).__name__))
            if not doc.StartUndo():
                raise RuntimeError("无法开启 Cinema 4D 撤销记录。")
            try:
                for node in materials + roots:
                    doc.AddUndo(c4d.UNDOTYPE_NEWOBJ, node)
            finally:
                doc.EndUndo()
        except Exception:
            roots, materials = added()
            for node in roots + materials:
                node.Remove()
            doc.SetActiveObject(None)
            for obj in previous_selection:
                doc.SetActiveObject(obj, c4d.SELECTION_ADD)
            c4d.EventAdd()
            raise
        details = f"已导入 {len(imported)} 个对象、{len(materials)} 个材质"
        return imported, " · ".join(filter(None, [details, *conversions]))

    def _filter_objects(self, roots, options):
        c4d = self.c4d
        for obj in reversed(list(self._walk(roots))):
            if ((not options["cameras"] and obj.CheckType(c4d.Ocamera))
                    or (not options["lights"] and obj.CheckType(c4d.Olight))):
                for child in obj.GetChildren():
                    transform = child.GetMg()
                    child.Remove()
                    child.InsertBefore(obj)
                    child.SetMg(transform)
                obj.Remove()
                continue
            tags = obj.GetTags()
            if not options["animation"]:
                for node in [obj, *tags]:
                    for track in node.GetCTracks():
                        track.Remove()
            if not options["materials"]:
                for tag in tags:
                    if tag.CheckType(c4d.Ttexture):
                        tag.Remove()
            if not options["emptyObjects"] and obj.CheckType(c4d.Onull) and not obj.GetChildren() and not obj.GetTags():
                obj.Remove()

    def _objects(self, doc):
        return self._walk(doc.GetObjects())

    @staticmethod
    def _walk(roots):
        pending = list(roots)
        while pending:
            obj = pending.pop()
            pending.extend(obj.GetChildren())
            yield obj
