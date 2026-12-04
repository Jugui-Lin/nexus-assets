"""Verify the editable shader parameter receives an archived texture path."""

import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase, main


SCRIPT = Path(__file__).resolve().parents[1] / "bridges" / "install" / "c4d_texture_archive.py"
SPEC = importlib.util.spec_from_file_location("test_texture_archive", SCRIPT)
ARCHIVE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ARCHIVE)


class TextureArchiveTest(TestCase):
    def test_octane_asset_filename_maps_to_its_editable_texture_path(self):
        with TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            name = "Test.c4d"
            (root / name).touch()
            source = root / "albedo.jpg"
            source.write_bytes(b"original texture")
            embedded = root / "embedded" / source.name
            embedded.parent.mkdir()
            embedded.write_bytes(b"a different embedded texture")
            fields = {1100: str(embedded), 1108: ""}
            changed = []

            def set_parameter(identifier, value, flags):
                changed.append(identifier)
                fields[identifier] = value
                return True

            owner = SimpleNamespace(GetFirstShader=lambda: None, GetType=lambda: 1029508,
                                    GetParameter=lambda identifier, flags: fields[identifier],
                                    SetParameter=set_parameter)
            doc = SimpleNamespace(GetDocumentPath=lambda: str(root), GetDocumentName=lambda: name,
                                  StartUndo=lambda: True, AddUndo=lambda *args: None, EndUndo=lambda: None)

            def get_assets(document, allow_dialogs, search_path, flags, assets):
                assets.append(dict(owner=owner, filename=str(embedded), paramId=1108))
                return 1

            c4d = SimpleNamespace(documents=SimpleNamespace(GetAllAssetsNew=get_assets),
                                  ASSETDATA_FLAG_TEXTURESONLY=1, ASSETDATA_FLAG_NODOCUMENT=2,
                                  ASSETDATA_FLAG_MULTIPLEUSE=4, ASSETDATA_FLAG_COLLECT_NODES_ASSETS=8,
                                  GETALLASSETSRESULT_FAILED=0, DescID=int, DescLevel=int,
                                  DESCFLAGS_GET_0=0, DESCFLAGS_SET_0=0, UNDOTYPE_CHANGE=1)
            resolve = lambda path: str(source) if path == str(embedded) else None
            count, failures = ARCHIVE.collect(c4d, doc, [owner], resolve, Path.rename)

            self.assertEqual((count, failures), (1, []))
            self.assertEqual(changed, [1100])
            self.assertEqual(fields[1108], "")
            reference = Path(fields[1100])
            self.assertEqual(reference.parent, Path("tex"))
            self.assertEqual((root / reference).read_bytes(), source.read_bytes())


if __name__ == "__main__":
    main()
