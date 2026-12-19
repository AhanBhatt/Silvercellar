"""Thread-confined catalog. An export always records an immutable edit snapshot."""
from contextlib import closing, contextmanager, nullcontext
from dataclasses import replace
import json
import os
from pathlib import Path
import re
import sqlite3
import uuid

from .model import Settings, STOCKS
from .stocks import DEFAULT_STOCK


def catalog_path(root):
    """Fork the v1 snapshot once. Older binaries cannot read v2 edit JSON."""
    legacy = root / "darkroom.sqlite"
    current = root / "darkroom-v2.sqlite"
    if legacy.is_file() and not current.exists():
        temp = root / f".catalog-{uuid.uuid4().hex}.sqlite"
        try:
            with closing(sqlite3.connect(legacy.resolve().as_uri() + "?mode=ro", uri=True)) as old:
                with closing(sqlite3.connect(temp)) as new:
                    old.backup(new)
                    new.execute("PRAGMA journal_mode=DELETE")
                    if new.execute("PRAGMA quick_check").fetchone() != ("ok",):
                        raise sqlite3.DatabaseError("The Silvercellar 1 catalog failed verification.")
            # The main window owns the catalog lock. Secondary readers must
            # never replace a newer database created while taking the snapshot.
            try:
                if os.name == "nt":
                    temp.rename(current)
                else:
                    os.link(temp, current)
            except FileExistsError:
                pass
        finally:
            temp.unlink(missing_ok=True)
    return current


class Catalog:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.path = catalog_path(self.root)
        self.db = sqlite3.connect(self.path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS frames(
                id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT COLLATE NOCASE,
                version INT, edits TEXT, history TEXT DEFAULT '[]', future TEXT DEFAULT '[]',
                UNIQUE(path, version));
            CREATE TABLE IF NOT EXISTS recipes(name TEXT PRIMARY KEY COLLATE NOCASE, edits TEXT);
            CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY, value TEXT);
            CREATE TABLE IF NOT EXISTS jobs(
                id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT, edits TEXT, dest TEXT,
                kind TEXT, strip INT, state TEXT DEFAULT 'queued', priority INT DEFAULT 0,
                result TEXT DEFAULT '');
            UPDATE jobs SET state='queued' WHERE state='running';
        """)

    def get(self, key, fallback=None):
        row = self.db.execute("SELECT value FROM prefs WHERE key=?", (key,)).fetchone()
        return fallback if row is None else json.loads(row[0])

    def set(self, key, value):
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO prefs VALUES (?,?)", (key, json.dumps(value)))

    def add(self, path, copy=None):
        path = str(Path(path).resolve())
        with self.db:
            if copy is None:
                row = self.db.execute("SELECT id FROM frames WHERE path=? ORDER BY version LIMIT 1", (path,)).fetchone()
                if row:
                    return row[0]
            version = self.db.execute("SELECT COALESCE(MAX(version),0)+1 FROM frames WHERE path=?", (path,)).fetchone()[0]
            settings = copy if copy is not None else replace(Settings.new(), stock=DEFAULT_STOCK)
            return self.db.execute("INSERT INTO frames(path,version,edits) VALUES (?,?,?)",
                                   (path, version, settings.dump())).lastrowid

    def frame(self, key):
        return self.db.execute("SELECT * FROM frames WHERE id=?", (key,)).fetchone()

    def frames(self):
        return list(self.db.execute("SELECT * FROM frames ORDER BY id"))

    def remove(self, key):
        with self.db:
            self.db.execute("DELETE FROM frames WHERE id=?", (key,))

    def edit(self, key, settings=None, direction=0, *, transaction=True):
        row = self.frame(key)
        undo, redo = json.loads(row['history']), json.loads(row['future'])
        current = row['edits']
        if direction:
            src, dst = (undo, redo) if direction < 0 else (redo, undo)
            if not src:
                return Settings.load(current)
            dst.append(current)
            new = src.pop()
        else:
            new = settings.dump()
            if current == new:
                return settings
            undo.append(current)
            redo = []
        with (self.db if transaction else nullcontext()):
            self.db.execute("UPDATE frames SET edits=?,history=?,future=? WHERE id=?",
                            (new, json.dumps(undo[-80:]), json.dumps(redo), key))
        return Settings.load(new)

    def recipes(self):
        return dict(self.db.execute("SELECT name, edits FROM recipes ORDER BY name"))

    def save(self, name, settings):
        with self.db:
            if settings is None:
                self.db.execute("DELETE FROM recipes WHERE name=?", (name,))
            else:
                self.db.execute("INSERT OR REPLACE INTO recipes VALUES (?,?)",
                                (name, replace(settings, seed=0).dump()))

    def enqueue(self, frames, dest, kind, strip=True):
        with self.db:
            self.db.executemany("INSERT INTO jobs(path,edits,dest,kind,strip) VALUES (?,?,?,?,?)",
                                [(f['path'], f['edits'], str(dest), kind, bool(strip)) for f in frames])

    def jobs(self):
        return list(self.db.execute("SELECT * FROM jobs ORDER BY CASE state WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, priority DESC,id"))

    def claim(self):
        with self.db:
            return self.db.execute("""UPDATE jobs SET state='running' WHERE id=(
                SELECT id FROM jobs WHERE state='queued' ORDER BY priority DESC,id LIMIT 1)
                RETURNING *""").fetchone()

    def update(self, key, state, result=""):
        with self.db:
            self.db.execute("UPDATE jobs SET state=?,result=? WHERE id=?", (state, result, key))

    def prioritize(self, key):
        with self.db:
            self.db.execute("UPDATE jobs SET priority=(SELECT MAX(priority)+1 FROM jobs) WHERE id=? AND state='queued'", (key,))

    def clear(self):
        with self.db:
            self.db.execute("DELETE FROM jobs WHERE state IN ('done','cancelled')")

def destination(job):
    src = Path(job['path'])
    if job['kind'] == 'original':
        return Path(job['dest']) / src.name
    suffix = dict(jpeg=".jpg", png=".png", tiff16=".tif", tiff32=".tif", exr=".exr")[job['kind']]
    stock = STOCKS[Settings.load(job['edits']).stock].replace(" ", "-")
    stock = re.sub(r'[<>:"/\\|?*]', '-', stock)
    return Path(job['dest']) / f"{src.stem[:160]}_{stock}{suffix}"

@contextmanager
def atomic_output(target):
    """Publish only complete files, even when another writer wins the same name."""
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f".silvercellar-{uuid.uuid4().hex}{target.suffix}")
    result = []
    try:
        yield temp, result
        for count in range(1, 100000):
            path = target if count == 1 else target.with_stem(f"{target.stem} ({count})")
            try:
                if os.name == "nt":
                    os.rename(temp, path)  # Windows rename is exclusive.
                else:
                    os.link(temp, path)
                result.append(path)
                return
            except FileExistsError:
                continue
        raise FileExistsError(f"No free filename for {target}")
    finally:
        temp.unlink(missing_ok=True)
