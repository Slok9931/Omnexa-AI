
import sys
import os
import fcntl
import difflib
import argparse
import threading
import time
from datetime import datetime

from pathlib import Path
from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler

# CONFIGURATION
TARGET_DIR = Path.home() / "Desktop/Omnexa-AI"
LOG_FILE = Path.home() / "Desktop/Omnexa-AI/command_history.log"


IGNORE_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".cache",
    ".idea",
    ".vscode",
    "coverage",
    ".pytest_cache",
    ".mypy_cache",
    ".turbo",
    ".vercel"
}

IGNORE_FILES = {
    "command_history.log",
    ".DS_Store",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml"
}

IGNORE_EXTENSIONS = {
    ".pyc",
    ".pyo",
    ".log",
    ".tmp",
    ".swp",
    ".swo"
}


def valid_path(path):
    try:
        path = Path(path).resolve()
        target = TARGET_DIR.resolve()

        relative = path.relative_to(target)

        # Ignore specified directories anywhere in the path
        if any(part in IGNORE_DIRS for part in relative.parts):
            return False

        # Ignore specified files
        if path.name in IGNORE_FILES:
            return False

        # Ignore generated file extensions
        if path.suffix.lower() in IGNORE_EXTENSIONS:
            return False

        # Ignore the activity log itself
        if path == LOG_FILE.resolve():
            return False

        return True

    except (ValueError, OSError):
        return False

snapshots = {}
timers = {}
timer_lock = threading.Lock()


def read_file(path):
    try:
        return path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return None



def write_entry(header, body=""):
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)

    with open(LOG_FILE, "a+", encoding="utf-8") as f:
        fcntl.flock(f, fcntl.LOCK_EX)

        f.seek(0)
        step = sum(
            1 for line in f
            if line.startswith("Step:")
        ) + 1

        f.seek(0, os.SEEK_END)

        f.write(f"\nStep:{step} - {header}\n")

        f.write(
            f"Time: {datetime.now().astimezone().strftime('%Y-%m-%d %H:%M:%S')}\n"
        )

        if body:
            f.write(body.rstrip() + "\n")

        f.write("Explanation:\n")
        f.write("-" * 50 + "\n")
        f.flush()

        fcntl.flock(f, fcntl.LOCK_UN)


def log_command(command, cwd):
    try:
        current = Path(cwd).resolve()
        target = TARGET_DIR.resolve()

        if current == target or target in current.parents:
            write_entry(f"COMMAND: {command}")

    except (OSError, ValueError):
        pass


def valid_path(path):
    try:
        path = Path(path).resolve()
        relative = path.relative_to(TARGET_DIR.resolve())

        if any(part in IGNORE_DIRS for part in relative.parts):
            return False

        return path != LOG_FILE.resolve()

    except (ValueError, OSError):
        return False


def process_change(path):
    path = Path(path)

    if not valid_path(path):
        return

    old = snapshots.get(path)

    if path.exists() and path.is_file():
        new = read_file(path)
    else:
        new = None

    # Ignore binary or unreadable files
    if new is None and path.exists():
        return

    if old == new:
        return

    relative = path.relative_to(TARGET_DIR.resolve())

    if old is None and new is not None:
        action = "CREATED"
        diff = list(difflib.unified_diff(
            [], new.splitlines(),
            fromfile="Before",
            tofile="After",
            lineterm=""
        ))

    elif old is not None and new is None:
        action = "DELETED"
        diff = list(difflib.unified_diff(
            old.splitlines(), [],
            fromfile="Before",
            tofile="After",
            lineterm=""
        ))

    else:
        action = "MODIFIED"
        diff = list(difflib.unified_diff(
            old.splitlines(),
            new.splitlines(),
            fromfile="Before",
            tofile="After",
            lineterm=""
        ))

    body = "\n".join(diff)

    write_entry(
        f"{action}: {relative}",
        body
    )

    if new is None:
        snapshots.pop(path, None)
    else:
        snapshots[path] = new


def schedule_change(path):
    path = Path(path)

    if not valid_path(path):
        return

    with timer_lock:
        previous = timers.pop(path, None)

        if previous:
            previous.cancel()

        timer = threading.Timer(
            0.35,
            process_change,
            args=(path,)
        )

        timers[path] = timer
        timer.start()


class ProjectHandler(FileSystemEventHandler):

    def on_modified(self, event):
        if not event.is_directory:
            schedule_change(event.src_path)

    def on_created(self, event):
        if not event.is_directory:
            schedule_change(event.src_path)

    def on_deleted(self, event):
        if not event.is_directory:
            schedule_change(event.src_path)

    def on_moved(self, event):
        if not event.is_directory:
            schedule_change(event.src_path)
            schedule_change(event.dest_path)


def start_monitoring():
    if not TARGET_DIR.is_dir():
        print("Target directory does not exist:", TARGET_DIR)
        return

    # Initial snapshots
    for path in TARGET_DIR.rglob("*"):
        if path.is_file() and valid_path(path):
            content = read_file(path)

            if content is not None:
                snapshots[path] = content

    observer = Observer()
    observer.schedule(
        ProjectHandler(),
        str(TARGET_DIR),
        recursive=True
    )

    observer.start()

    print("Project Activity Logger started!")
    print("Monitoring:", TARGET_DIR)
    print("Log file:", LOG_FILE)
    print("Press Ctrl+C to stop.")

    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        observer.stop()

    observer.join()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--command")
    parser.add_argument("--cwd")

    args = parser.parse_args()

    if args.command is not None:
        log_command(args.command, args.cwd or os.getcwd())
    else:
        start_monitoring()
