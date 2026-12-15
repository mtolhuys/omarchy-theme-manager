"""Catalog theme images reach the shell with only the PNG chunks it renders."""
import importlib.util
from pathlib import Path
import struct
import tempfile
import unittest
import zlib

SPEC = importlib.util.spec_from_file_location(
    "install_theme", Path(__file__).resolve().parent.parent / "install-theme.py"
)
install_theme = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(install_theme)


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


PNG = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 0, 0, 0, 0))
       + chunk(b"iCCP", b"p\0\0" + zlib.compress(b"\0" * 100000))
       + chunk(b"zTXt", b"k\0\0" + zlib.compress(b"A" * 100000))
       + chunk(b"IDAT", zlib.compress(b"\0\0"))
       + chunk(b"IEND", b""))


class ThemeImageStripTest(unittest.TestCase):
    def test_copy_image_drops_compressed_ancillary_chunks(self):
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory, "preview.png")
            install_theme.copy_image(PNG, "preview.png", destination)
            data = destination.read_bytes()
        self.assertNotIn(b"zTXt", data)
        self.assertNotIn(b"iCCP", data)
        self.assertIn(b"IDAT", data)

    def test_copy_image_refuses_a_broken_png(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaises(RuntimeError):
                install_theme.copy_image(PNG[:40], "background.png", Path(directory, "x.png"))

    def test_other_formats_are_copied_unchanged(self):
        jpeg = b"\xff\xd8\xff" + b"\0" * 100
        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory, "bg.jpg")
            install_theme.copy_image(jpeg, "bg.jpg", destination)
            self.assertEqual(destination.read_bytes(), jpeg)


if __name__ == "__main__":
    unittest.main()
