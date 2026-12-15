#!/usr/bin/env python3
"""Delete wallpapers Theme Manager installed into a theme's wallpaper directory.

~/.config/omarchy/backgrounds/<theme>/ is where Omarchy looks for the user's
own wallpapers as well as where the plugin publishes its copies, so a file is
deleted only when it carries the attribute publish-wallpaper.py sets on every
copy it makes. Anything else there is the user's and is left in place.

The directory chain is opened with checked no-follow descriptors and never
created; each entry is opened no-follow, checked to be a regular file with
the attribute, and unlinked by name relative to the directory.

Usage:
  delete-wallpapers.py <theme-name> one <file-name>   delete that file
  delete-wallpapers.py <theme-name> all               delete every installed one
Prints each deleted file's absolute path.
"""

import errno
import os
import stat
import sys

from safe_paths import OWNER_ATTRIBUTE, fail, open_owned_directory, owner_value, require_home, verify_owned_directory
CHAIN = (".config", "omarchy", "backgrounds")


def validate_name(value, label):
    if not value or value in {".", ".."} or "/" in value or "\0" in value or len(value.encode()) > 255:
        fail(f"Invalid {label}")


def open_directory(parent_fd, name):
    try:
        fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=parent_fd)
    except FileNotFoundError:
        return -1
    except OSError as error:
        if error.errno in {errno.ENOTDIR, errno.ELOOP}:
            fail("The wallpaper folder is reached through a link, so nothing was deleted")
        raise
    verify_owned_directory(fd, "wallpaper directory")
    return fd


def installed_by_plugin(directory_fd, name):
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=directory_fd)
    except OSError as error:
        if error.errno in {errno.ENOENT, errno.ELOOP, errno.ENXIO, errno.EISDIR}:
            return False
        raise
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            return False
        try:
            return os.getxattr(fd, OWNER_ATTRIBUTE) == owner_value(info)
        except OSError:
            return False
    finally:
        os.close(fd)


def delete(theme, mode, file_name=""):
    validate_name(theme, "theme name")
    if mode == "one":
        validate_name(file_name, "wallpaper name")
    home = require_home()
    fds = []
    try:
        fds.append(open_owned_directory(home, "HOME"))
        for name in CHAIN + (theme,):
            fd = open_directory(fds[-1], name)
            if fd < 0:
                if mode == "one":
                    fail("Wallpaper file does not exist")
                return []
            fds.append(fd)
        directory_fd = fds[-1]
        directory = os.path.join(home, *CHAIN, theme)
        names = [file_name] if mode == "one" else sorted(os.listdir(directory_fd))
        deleted = []
        for name in names:
            if not installed_by_plugin(directory_fd, name):
                if mode == "one":
                    fail("This wallpaper was not installed by Theme Manager, so it was left in place")
                continue
            os.unlink(name, dir_fd=directory_fd)
            deleted.append(os.path.join(directory, name))
        return deleted
    finally:
        for fd in reversed(fds):
            os.close(fd)


def main():
    args = sys.argv[1:]
    if not (len(args) == 3 and args[1] == "one" or len(args) == 2 and args[1] == "all"):
        print(__doc__.split("Usage:")[1].rstrip(), file=sys.stderr)
        return 2
    try:
        for path in delete(*args):
            print(path)
    except (OSError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
