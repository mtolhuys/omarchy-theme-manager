"""Icon pack archives are extracted inside a file and byte budget."""
import importlib.util
import io
import os
from pathlib import Path
import struct
import tarfile
import tempfile
import unittest
from unittest import mock
import zipfile

SPEC = importlib.util.spec_from_file_location(
    "extract_icons", Path(__file__).resolve().parent.parent / "extract-icons.py"
)
extract = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(extract)


def add_tar_file(bundle, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    bundle.addfile(info, io.BytesIO(data))


def add_tar_link(bundle, name, target):
    info = tarfile.TarInfo(name)
    info.type = tarfile.SYMTYPE
    info.linkname = target
    bundle.addfile(info)


class ExtractIconsTest(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.root = os.path.realpath(self.work.name)
        self.dest = os.path.join(self.root, "extract")
        os.mkdir(self.dest)

    def tar(self, build):
        path = os.path.join(self.root, "pack.tar.gz")
        with tarfile.open(path, "w:gz") as bundle:
            build(bundle)
        return path

    def test_extracts_a_theme_and_keeps_links_inside_it(self):
        def build(bundle):
            add_tar_file(bundle, "Pack/index.theme", b"[Icon Theme]\nName=Pack\n")
            add_tar_file(bundle, "Pack/apps/a.svg", b"<svg/>")
            add_tar_link(bundle, "Pack/apps/b.svg", "a.svg")
            add_tar_link(bundle, "Pack/apps/out.svg", "../../../outside")
            add_tar_link(bundle, "Pack/apps/abs.svg", "/etc/passwd")

        extract.extract_tar(self.tar(build), self.dest)
        apps = os.path.join(self.dest, "Pack", "apps")
        self.assertEqual(Path(apps, "a.svg").read_bytes(), b"<svg/>")
        self.assertEqual(os.readlink(os.path.join(apps, "b.svg")), "a.svg")
        self.assertFalse(os.path.lexists(os.path.join(apps, "out.svg")))
        self.assertFalse(os.path.lexists(os.path.join(apps, "abs.svg")))

    def test_refuses_a_tar_past_the_byte_budget_before_writing(self):
        def build(bundle):
            add_tar_file(bundle, "Pack/index.theme", b"x" * 600)
            add_tar_file(bundle, "Pack/big.svg", b"x" * 600)

        with mock.patch.object(extract, "MAX_EXPANDED_BYTES", 1000):
            with self.assertRaisesRegex(extract.Refused, "expands to more than"):
                extract.extract_tar(self.tar(build), self.dest)
        self.assertEqual(os.listdir(self.dest), [])

    def test_refuses_too_many_members(self):
        def build(bundle):
            for index in range(5):
                add_tar_file(bundle, "Pack/%d.svg" % index, b"x")

        with mock.patch.object(extract, "MAX_MEMBERS", 4):
            with self.assertRaisesRegex(extract.Refused, "too many files"):
                extract.extract_tar(self.tar(build), self.dest)
        self.assertEqual(os.listdir(self.dest), [])

    def test_refuses_traversal_and_absolute_members(self):
        for name in ("../escape.svg", "Pack/../../escape.svg", "/abs.svg"):
            with self.subTest(name=name):
                path = os.path.join(self.root, "bad.tar")
                with tarfile.open(path, "w") as bundle:
                    add_tar_file(bundle, name, b"x")
                with self.assertRaises(extract.Refused):
                    extract.extract_tar(path, self.dest)
        self.assertFalse(os.path.exists(os.path.join(self.root, "escape.svg")))

    def test_refuses_a_zip_past_the_byte_budget_before_writing(self):
        path = os.path.join(self.root, "pack.zip")
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as bundle:
            bundle.writestr("Pack/index.theme", b"x" * 600)
            bundle.writestr("Pack/big.svg", b"x" * 600)
        with mock.patch.object(extract, "MAX_EXPANDED_BYTES", 1000):
            with self.assertRaisesRegex(extract.Refused, "expands to more than"):
                extract.extract_zip(path, self.dest)
        self.assertEqual(os.listdir(self.dest), [])

    def test_a_zip_member_that_understates_its_size_writes_no_more_than_declared(self):
        # A zip bomb declares a small size and inflates to far more. Patch the
        # declared size in both headers down to 10 bytes for 1 MiB of data.
        path = os.path.join(self.root, "bomb.zip")
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as bundle:
            bundle.writestr("Pack/bomb.svg", b"\0" * (1024 * 1024))
        data = bytearray(Path(path).read_bytes())
        local = data.index(b"PK\x03\x04")
        struct.pack_into("<I", data, local + 22, 10)
        central = data.index(b"PK\x01\x02")
        struct.pack_into("<I", data, central + 24, 10)
        Path(path).write_bytes(bytes(data))

        try:
            extract.extract_zip(path, self.dest)
        except (zipfile.BadZipFile, extract.Refused):
            pass
        written = os.path.join(self.dest, "Pack", "bomb.svg")
        size = os.path.getsize(written) if os.path.exists(written) else 0
        self.assertLessEqual(size, 10)

    def test_zip_keeps_inside_links_and_skips_others(self):
        path = os.path.join(self.root, "links.zip")

        def link(bundle, name, target):
            info = zipfile.ZipInfo(name)
            info.external_attr = (0o120777 << 16)
            bundle.writestr(info, target)

        with zipfile.ZipFile(path, "w") as bundle:
            bundle.writestr("Pack/a.svg", b"<svg/>")
            link(bundle, "Pack/b.svg", "a.svg")
            link(bundle, "Pack/out.svg", "../../outside")
            link(bundle, "Pack/abs.svg", "/etc/passwd")
        extract.extract_zip(path, self.dest)
        pack = os.path.join(self.dest, "Pack")
        self.assertEqual(os.readlink(os.path.join(pack, "b.svg")), "a.svg")
        self.assertFalse(os.path.lexists(os.path.join(pack, "out.svg")))
        self.assertFalse(os.path.lexists(os.path.join(pack, "abs.svg")))


if __name__ == "__main__":
    unittest.main()
