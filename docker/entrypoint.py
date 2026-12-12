#!/usr/bin/env python3
"""
Dev entrypoint for testing topola-webtrees in webtrees.

Runs nathanvaughn/webtrees' standard initialization, then idempotently:
  1. Disables OPcache revalidation delay so local PHP edits show up immediately.
  2. Creates the sample tree and imports /docker/sample.ged via webtrees CLI.
  3. Configures the sample tree as the default public tree rooted at I1.
  4. Programmatically enables the _topola-webtrees_ module in the database.
"""

import importlib.util
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.error

TREE_NAME = os.environ.get("SAMPLE_TREE_NAME", "sample")
TREE_TITLE = os.environ.get("SAMPLE_TREE_TITLE", "Sample Family Tree")
GEDCOM_FILE = os.environ.get("SAMPLE_GEDCOM_FILE", "/docker/sample.ged")
MEDIA_SRC_DIR = os.environ.get("SAMPLE_MEDIA_DIR", "/docker/media")
ROOT_XREF = os.environ.get("SAMPLE_ROOT_XREF", "I1")
MODULE_NAME = "_topola-webtrees_"


def load_base_entrypoint():
    spec = importlib.util.spec_from_file_location("base_entrypoint", "/docker-entrypoint.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run_wt_cli(*args: str) -> None:
    cmd = ["php", "/var/www/webtrees/index.php", *args]
    print(f"[TOPOLA_INIT] Running: {' '.join(cmd)}", file=sys.stderr, flush=True)
    subprocess.check_call(cmd, cwd="/var/www/webtrees")


def enable_module_in_db(base) -> None:
    """Explicitly mark _topola-webtrees_ as enabled in the webtrees database."""
    if base.ENV.dbtype != base.DBType.sqlite:
        return

    db_path = os.path.join(base.DATA_DIR, f"{base.ENV.dbname}.sqlite")
    if not os.path.isfile(db_path):
        print(f"[TOPOLA_INIT] WARNING: SQLite DB not found at {db_path}", file=sys.stderr, flush=True)
        return

    table = f"{base.ENV.tblpfx}module"
    print(f"[TOPOLA_INIT] Enabling module '{MODULE_NAME}' in {table}", file=sys.stderr, flush=True)
    with sqlite3.connect(db_path) as conn:
        conn.execute(
            f"INSERT INTO {table} (module_name, status) VALUES (?, 'enabled') "
            f"ON CONFLICT(module_name) DO UPDATE SET status = 'enabled'",
            (MODULE_NAME,),
        )
        conn.commit()


def sync_sample_media(base) -> None:
    if not os.path.isdir(MEDIA_SRC_DIR):
        return

    media_dest = os.path.join(base.DATA_DIR, "media")
    os.makedirs(media_dest, exist_ok=True)
    for root, _dirs, files in os.walk(MEDIA_SRC_DIR):
        rel_dir = os.path.relpath(root, MEDIA_SRC_DIR)
        dest_dir = media_dest if rel_dir == "." else os.path.join(media_dest, rel_dir)
        os.makedirs(dest_dir, exist_ok=True)
        for entry in files:
            src = os.path.join(root, entry)
            dst = os.path.join(dest_dir, entry)
            shutil.copy2(src, dst)
            rel_path = entry if rel_dir == "." else os.path.join(rel_dir, entry)
            print(f"[TOPOLA_INIT] Copied sample media: {rel_path}", file=sys.stderr, flush=True)


def bootstrap_sample_data(base) -> None:
    sync_sample_media(base)

    marker = os.path.join(base.DATA_DIR, ".topola_bootstrapped")

    if not os.path.isfile(marker):
        print("[TOPOLA_INIT] Bootstrapping sample tree and GEDCOM...", file=sys.stderr, flush=True)
        run_wt_cli("tree", TREE_NAME, "--create", f"--title={TREE_TITLE}")
        run_wt_cli("tree-import", TREE_NAME, GEDCOM_FILE)
        run_wt_cli("tree-setting", TREE_NAME, "PEDIGREE_ROOT_ID", ROOT_XREF)
        run_wt_cli("tree-setting", TREE_NAME, "HIDE_LIVE_PEOPLE", "0")
        run_wt_cli("site-setting", "DEFAULT_GEDCOM", TREE_NAME)

        with open(marker, "w", encoding="utf-8") as fp:
            fp.write("ok\n")
        print("[TOPOLA_INIT] Sample tree imported and configured.", file=sys.stderr, flush=True)

    enable_module_in_db(base)


def patch_retry_urlopen(base) -> None:
    """Retry transient URLError while Apache finishes binding port 80."""
    orig = base.retry_urlopen

    def wrapped(url: str, data: bytes) -> None:
        for attempt in range(15):
            try:
                return orig(url, data)
            except urllib.error.URLError as err:
                print(
                    f"[TOPOLA_INIT] Waiting for Apache ({attempt + 1}/15): {err}",
                    file=sys.stderr,
                    flush=True,
                )
                time.sleep(1)
        return orig(url, data)

    base.retry_urlopen = wrapped


def main() -> None:
    base = load_base_entrypoint()
    patch_retry_urlopen(base)

    base.perms()
    base.php_ini()
    # Pick up local PHP edits immediately during development.
    base.set_php_ini_value("opcache.revalidate_freq", "0")
    base.setup_wizard()
    base.update_config_file()
    base.https()
    base.htaccess()

    bootstrap_sample_data(base)

    base.perms()

    print(
        f"[TOPOLA_INIT] Ready! Open {base.ENV.baseurl}/tree/{TREE_NAME}/topola/{ROOT_XREF}",
        file=sys.stderr,
        flush=True,
    )
    os.execvp("apache2-foreground", ["apache2-foreground"])


if __name__ == "__main__":
    main()
