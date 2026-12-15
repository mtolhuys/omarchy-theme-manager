"""Remove and Reset delete only wallpapers Theme Manager installed."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
ATTRIBUTE = "user.io.github.mtolhuys.theme-manager"


def xattrs_supported(directory):
    probe = Path(directory, ".xattr-probe")
    probe.write_bytes(b"x")
    try:
        os.setxattr(probe, "user.probe", b"1")
        return True
    except OSError:
        return False
    finally:
        probe.unlink()


class WallpaperOwnershipTest(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.home = os.path.realpath(self.work.name)
        if not xattrs_supported(self.home):
            self.skipTest("no user extended attributes on this file system")
        os.chmod(self.home, 0o700)
        self.theme_dir = Path(self.home, ".config", "omarchy", "backgrounds", "catppuccin")
        self.env = {"PATH": "/usr/bin", "HOME": self.home}

    def run_script(self, *argv):
        return subprocess.run(
            ["/usr/bin/bash", *argv], cwd=ROOT, env=self.env, capture_output=True, text=True
        )

    def publish(self, name):
        source = Path(self.home, "downloads", name)
        source.parent.mkdir(exist_ok=True)
        source.write_bytes(b"\xff\xd8\xff" + b"\0" * 8192)
        result = self.run_script(str(ROOT / "install-wallpaper.sh"), "catppuccin", str(source))
        self.assertEqual(result.returncode, 0, result.stderr)
        return Path(result.stdout.strip())

    def users_own(self, name):
        self.theme_dir.mkdir(parents=True, exist_ok=True)
        path = self.theme_dir / name
        path.write_bytes(b"\xff\xd8\xff" + b"\1" * 8192)
        return path

    def test_published_copy_carries_the_attribute(self):
        installed = self.publish("downloaded.jpg")
        info = os.stat(installed)
        self.assertEqual(
            os.getxattr(installed, ATTRIBUTE),
            b"installed %d %d %d" % (info.st_ino, info.st_size, info.st_mtime_ns),
        )

    def delete_all(self):
        return subprocess.run(
            ["python3", "-B", str(ROOT / "delete-wallpapers.py"), "catppuccin", "all"],
            cwd=ROOT, env=self.env, capture_output=True, text=True,
        )

    def test_a_copy_that_keeps_the_attribute_is_not_the_plugins(self):
        installed = self.publish("downloaded.jpg")
        copy = self.theme_dir / "mine.jpg"
        subprocess.run(["/usr/bin/cp", "-a", str(installed), str(copy)], check=True)
        self.assertEqual(os.getxattr(copy, ATTRIBUTE), os.getxattr(installed, ATTRIBUTE))
        result = self.delete_all()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(installed.exists())
        self.assertTrue(copy.exists())

    def test_an_installed_file_edited_in_place_is_kept(self):
        installed = self.publish("downloaded.jpg")
        with open(installed, "ab") as stream:
            stream.write(b"edited")
        result = self.delete_all()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(installed.exists())

    def test_reset_still_restores_when_the_folder_is_refused(self):
        installed = self.publish("downloaded.jpg")
        os.chmod(self.theme_dir, 0o775)
        stock = Path(self.home, ".local", "state", "omarchy", "current", "theme", "backgrounds")
        stock.mkdir(parents=True)
        (stock / "1-stock.jpg").write_bytes(b"\xff\xd8\xff" + b"\0" * 8192)
        bin_dir = Path(self.home, "bin")
        bin_dir.mkdir()
        fake = bin_dir / "omarchy-theme-bg-set"
        fake.write_text("#!/usr/bin/bash\nexit 0\n")
        fake.chmod(0o755)
        env = dict(self.env, PATH=f"{bin_dir}:/usr/bin")
        result = subprocess.run(
            ["/usr/bin/bash", str(ROOT / "reset-wallpaper.sh"), "catppuccin"],
            cwd=ROOT, env=env, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Left the theme's wallpaper folder", result.stderr)
        self.assertTrue(installed.exists())

    def test_remove_refuses_a_link_to_an_installed_wallpaper(self):
        installed = self.publish("downloaded.jpg")
        link = self.theme_dir / "link.jpg"
        link.symlink_to(installed.name)
        result = self.run_script(str(ROOT / "remove-wallpaper.sh"), "catppuccin", str(link))
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(installed.exists())
        self.assertTrue(link.is_symlink())

    def test_reset_deletes_installed_copies_and_keeps_the_users_own(self):
        installed = self.publish("downloaded.jpg")
        mine = self.users_own("mine.jpg")
        result = subprocess.run(
            ["python3", "-B", str(ROOT / "delete-wallpapers.py"), "catppuccin", "all"],
            cwd=ROOT, env=self.env, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(installed.exists())
        self.assertTrue(mine.exists())
        self.assertEqual(result.stdout.strip(), str(installed))

    def test_remove_refuses_a_wallpaper_the_plugin_did_not_install(self):
        mine = self.users_own("mine.jpg")
        result = self.run_script(str(ROOT / "remove-wallpaper.sh"), "catppuccin", str(mine))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("not installed by Theme Manager", result.stderr)
        self.assertTrue(mine.exists())

    def test_remove_deletes_an_installed_wallpaper(self):
        installed = self.publish("downloaded.jpg")
        result = subprocess.run(
            ["python3", "-B", str(ROOT / "delete-wallpapers.py"), "catppuccin", "one", installed.name],
            cwd=ROOT, env=self.env, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(installed.exists())

    def test_a_link_to_an_installed_copy_is_not_followed(self):
        installed = self.publish("downloaded.jpg")
        link = self.theme_dir / "link.jpg"
        link.symlink_to(installed)
        result = subprocess.run(
            ["python3", "-B", str(ROOT / "delete-wallpapers.py"), "catppuccin", "one", "link.jpg"],
            cwd=ROOT, env=self.env, capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(installed.exists())
        self.assertTrue(link.is_symlink())


if __name__ == "__main__":
    unittest.main()
