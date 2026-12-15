"""Icon pack archives are extracted inside a file and byte budget."""
import importlib.util
import io
import os
from pathlib import Path
import struct
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest import mock
import zipfile
import zlib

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


    def test_a_zip_link_chain_cannot_reach_outside(self):
        # Each target looks local, but through a -> . the chain climbs out:
        # links are made only after every file and directory, so the
        # directory and file named through them stay inside.
        path = os.path.join(self.root, "chain.zip")

        def link(bundle, name, target):
            info = zipfile.ZipInfo(name)
            info.external_attr = (0o120777 << 16)
            bundle.writestr(info, target)

        with zipfile.ZipFile(path, "w") as bundle:
            link(bundle, "a", ".")
            link(bundle, "a/b", "..")
            link(bundle, "a/c", "b/..")
            bundle.writestr("c/ESCAPED_DIR/", b"")
            bundle.writestr("a/c/ESCAPED_FILE", b"x")
        extract.extract("zip", path, self.dest)
        self.assertEqual(sorted(os.listdir(self.root)), ["chain.zip", "extract"])
        for directory, names, files in os.walk(self.dest):
            for name in names + files:
                resolved = os.path.realpath(os.path.join(directory, name))
                self.assertTrue(resolved.startswith(self.dest), resolved)

    def test_strips_non_rendering_png_chunks_from_a_pack(self):
        def chunk(kind, data):
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

        png = (b"\x89PNG\r\n\x1a\n"
               + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 0, 0, 0, 0))
               + chunk(b"zTXt", b"k\0\0" + zlib.compress(b"A" * 100000))
               + chunk(b"IDAT", zlib.compress(b"\0\0"))
               + chunk(b"IEND", b""))

        def build(bundle):
            add_tar_file(bundle, "Pack/apps/a.png", png)
            add_tar_file(bundle, "Pack/apps/broken.png", b"\x89PNG\r\n\x1a\n" + b"junk")

        extract.extract("tar", self.tar(build), self.dest)
        data = Path(self.dest, "Pack", "apps", "a.png").read_bytes()
        self.assertNotIn(b"zTXt", data)
        self.assertIn(b"IDAT", data)
        self.assertFalse(os.path.exists(os.path.join(self.dest, "Pack", "apps", "broken.png")))

    def test_refuses_control_characters_in_member_names(self):
        # A newline would split one path in two for the line-based shell that
        # picks theme directories, naming a directory outside the pack.
        def build(bundle):
            add_tar_file(bundle, "a\n/usr/share/icons/Adwaita/index.theme", b"[Icon Theme]\n")

        with self.assertRaises(extract.Refused):
            extract.extract("tar", self.tar(build), self.dest)
        self.assertEqual(os.listdir(self.dest), [])

    def test_drops_a_png_icon_larger_than_the_shell_should_decode(self):
        def chunk(kind, data):
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

        def png(side):
            return (b"\x89PNG\r\n\x1a\n"
                    + chunk(b"IHDR", struct.pack(">IIBBBBB", side, side, 8, 0, 0, 0, 0))
                    + chunk(b"IDAT", zlib.compress(b"\0\0"))
                    + chunk(b"IEND", b""))

        def build(bundle):
            add_tar_file(bundle, "Pack/apps/small.png", png(256))
            add_tar_file(bundle, "Pack/apps/huge.png", png(20000))

        extract.extract("tar", self.tar(build), self.dest)
        self.assertTrue(os.path.exists(os.path.join(self.dest, "Pack", "apps", "small.png")))
        self.assertFalse(os.path.exists(os.path.join(self.dest, "Pack", "apps", "huge.png")))

    def test_a_huge_tar_header_is_refused_within_the_memory_cap(self):
        # A PAX header's data is read whole into memory before any member is
        # seen. The address-space cap turns that into a refusal.
        path = os.path.join(self.root, "pax.tar.gz")
        header = tarfile.TarInfo("././@PaxHeader")
        header.type = tarfile.XHDTYPE
        header.size = 200 * 1024 * 1024
        import gzip
        with gzip.open(path, "wb", compresslevel=1) as stream:
            stream.write(header.tobuf(format=tarfile.USTAR_FORMAT))
            block = b"\0" * (1 << 20)
            for _ in range(200):
                stream.write(block)
        program = (
            "import importlib.util, sys\n"
            "spec = importlib.util.spec_from_file_location('x', sys.argv[1])\n"
            "module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)\n"
            "module.MAX_MEMORY_BYTES = 128 * 1024 * 1024\n"
            "sys.argv = sys.argv[1:]\n"
            "raise SystemExit(module.main())\n"
        )
        result = subprocess.run(
            [sys.executable, "-I", "-B", "-c", program, SPEC.origin, "tar", path, self.dest],
            capture_output=True, text=True, timeout=120,
        )
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("more memory", result.stderr)
        self.assertEqual(os.listdir(self.dest), [])


if __name__ == "__main__":
    unittest.main()
