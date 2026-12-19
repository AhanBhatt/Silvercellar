"""Installer tests use temporary catalogs, staged bytes and mocked process launches."""
from contextlib import closing
import hashlib
import os
import sqlite3
import time

import pytest
from PySide6.QtCore import Qt
from PySide6.QtWidgets import QMainWindow

from silvercellar import updates as u
from silvercellar.__main__ import app
from silvercellar.catalog import Catalog, destination
from silvercellar.model import Settings

PAYLOAD = b'non-executable test bytes'
SHA = hashlib.sha256(PAYLOAD).hexdigest()
FILE = 'Silvercellar-2.4.1-Setup-x64.exe'


def fake_release(path):
    path.mkdir(exist_ok=True)
    (path / FILE).write_bytes(PAYLOAD)
    (path / 'SHA256SUMS.txt').write_text(
        f'{SHA}  {FILE}\n{SHA}  Silvercellar-2.4.1-Portable-x64.zip\n{SHA}  ../{FILE}\n')


def test_offline_trust_and_staging(tmp_path):
    folder = tmp_path/'build'
    fake_release(folder)
    item, = u.local_releases(tmp_path)
    assert item.number == '2.4.1'
    assert u.version('2.11.0') > u.version('2.9.0')
    with pytest.raises(ValueError):
        u.stage(item, tmp_path)
    with pytest.raises(ValueError):
        u.stage(item, tmp_path, 'b'*64)
    staged = u.stage(item, tmp_path, SHA.upper())
    assert staged.read_bytes() == PAYLOAD
    assert staged.parent.parent == tmp_path/'Updates'
    item.path.write_bytes(b'x'*len(PAYLOAD))
    with pytest.raises(ValueError, match='checksum'):
        u.stage(item, tmp_path, SHA)
    assert not list(tmp_path.rglob('*.part'))


def test_rollback_pin_and_conflict(tmp_path):
    with pytest.raises(ValueError, match='rollback'):
        u.Release('1.0.0', SHA, 100, asset_id=11)
    fake_release(tmp_path)
    child = tmp_path / 'duplicate'
    fake_release(child)
    (child/'SHA256SUMS.txt').write_text('b'*64+'  '+FILE+'\n')
    with pytest.raises(ValueError, match='Conflicting'):
        u.local_releases(tmp_path)


def test_published_assets_and_refusals(monkeypatch, tmp_path):
    repo = dict(full_name=u.REPOSITORY, private=False, id=1502701079)
    asset = dict(id=42, name=FILE, size=len(PAYLOAD), digest='sha256:'+SHA, state='uploaded',
                 browser_download_url=f'https://github.com/{u.REPOSITORY}/releases/download/v2.4.1/{FILE}')
    release = dict(tag_name='v2.4.1', draft=False, prerelease=False, assets=[asset])
    def request(path='', target=None):
        if target:
            assert path == '/releases/assets/42'
            return target.write(PAYLOAD)
        return [release, dict(release, draft=True), dict(release, prerelease=True)] if path else repo
    monkeypatch.setattr(u, '_api', request)
    package, = u.github_releases()
    assert u.stage(package, tmp_path).read_bytes() == PAYLOAD
    asset['browser_download_url'] = 'https://example.com/malicious'
    with pytest.raises(ValueError, match='source'):
        u.github_releases()
    repo['id'] = 123456
    with pytest.raises(ValueError, match='identity'):
        u.github_releases()


def test_handoff_to_known_process_only(monkeypatch, tmp_path):
    fake_release(tmp_path)
    item, = u.local_releases(tmp_path)
    staged = u.stage(item, tmp_path, SHA)
    invocations = []
    monkeypatch.setenv('SystemRoot', str(tmp_path))
    monkeypatch.setattr(u.subprocess, 'Popen', lambda args, **kw: invocations.append((args, kw)))
    monkeypatch.setattr(u.subprocess, 'CREATE_NO_WINDOW', 0, raising=False)
    u.schedule_install(item, staged, tmp_path/'test app')
    (args, kw), = invocations
    assert args[-1] == u._HANDOFF
    assert str(staged) not in args[-1]
    assert kw['env']['SC_DIGEST'] == SHA and kw['env']['SC_SETUP'] == str(staged)
    assert kw['env']['SC_PARENT'] == str(os.getpid())
    with pytest.raises(ValueError):
        u.schedule_install(item, staged, None)
    assert len(invocations) == 1


def test_migration_and_backup_include_wal(tmp_path):
    first = Catalog(tmp_path)
    first.set('theme', 'old')
    first.db.close()
    original = tmp_path/'darkroom.sqlite'
    first.path.rename(original)
    with closing(sqlite3.connect(original)) as old:
        old.execute('PRAGMA journal_mode=WAL')
        old.execute("UPDATE prefs SET value=? WHERE key='theme'", ('"live"',))
        old.commit()
        modern = Catalog(tmp_path)
        assert modern.get('theme') == 'live'
        modern.set('theme', 'modern')
        frame = modern.add(tmp_path/'test.jpg', Settings(stock=17))
        modern.enqueue([modern.frame(frame)], tmp_path, 'exr')
        assert destination(modern.claim()).suffix == '.exr'
        backup = u.backup_catalog(modern)
        with closing(sqlite3.connect(backup)) as snapshot:
            assert snapshot.execute('SELECT COUNT(*) FROM frames').fetchone() == (1,)
        modern.db.close()
        assert old.execute('SELECT COUNT(*) FROM frames').fetchone() == (0,)
        again = Catalog(tmp_path)
        assert again.get('theme') == 'modern'
        again.db.close()


def test_update_dialog_opt_in(monkeypatch, tmp_path):
    from silvercellar.update_dialog import dialog
    qt = app()
    parent = QMainWindow()
    parent.catalog = Catalog(tmp_path)
    parent.closed = False
    fake_release(tmp_path)
    monkeypatch.setattr(u, '_api', lambda *_: pytest.fail('Unexpected network call'))
    monkeypatch.setattr(u, 'installation', lambda: tmp_path/'test')
    u.setup_updates(parent)
    assert not hasattr(parent, '_update_dialog')
    d = dialog(parent)
    d.setAttribute(Qt.WA_DontShowOnScreen)
    u.check_updates(parent)
    d.search(str(tmp_path))
    end = time.monotonic()+3
    while d.busy and time.monotonic() < end:
        qt.processEvents()
        time.sleep(.005)
    assert not d.busy and d.versions.count() == 1
    assert not d.install.isEnabled()
    d.digest.setText(SHA)
    assert d.install.isEnabled()
    d.auto.setChecked(True)
    assert parent.catalog.get('update_source') == str(tmp_path)
    u.setup_updates(parent)
    d.auto.setChecked(False)
    assert not parent.catalog.get('update_source')
    d.reject()
    parent.closed = True
    parent.catalog.db.close()
    parent.close()
    qt.processEvents()


def test_verified_automatic_update_on_quit(monkeypatch, tmp_path):
    from silvercellar.update_dialog import dialog
    qt = app()
    parent = QMainWindow()
    parent.catalog = Catalog(tmp_path)
    parent.closed = False
    parent.catalog.set('update_source', 'github')
    parent.catalog.set('update_auto_install', True)
    release = u.Release('3.7.2', SHA, len(PAYLOAD), asset_id=140)
    monkeypatch.setattr(u, 'github_releases', lambda: [release])
    monkeypatch.setattr(u, 'installation', lambda: tmp_path/'installed copy')
    monkeypatch.setattr(u, '_api', lambda url, file: file.write(PAYLOAD))
    invocations = []
    monkeypatch.setattr(u, 'schedule_install',
                        lambda *args, **kwargs: invocations.append((args, kwargs)))
    panel = dialog(parent)
    panel.automatic()
    end = time.monotonic()+3
    while panel.busy and time.monotonic() < end:
        qt.processEvents()
        time.sleep(.005)
    item, staged = parent._automatic_install
    assert staged.read_bytes() == PAYLOAD
    assert item == release
    assert not invocations
    u.install_on_quit(parent)
    assert invocations == [((item, staged, tmp_path/'installed copy'), dict(restart=False))]
    parent._automatic_install = (item, staged)
    panel.on_quit.setChecked(False)
    u.install_on_quit(parent)
    assert len(invocations) == 1
    parent.catalog.db.close()
    parent.closed = True
    parent.close()
    qt.processEvents()


def test_unauthorized_and_tampered_release(monkeypatch, tmp_path):
    fake_release(tmp_path)
    item, = u.local_releases(tmp_path)
    staged = u.stage(item, tmp_path, SHA)
    staged.write_bytes(b'tampered')
    monkeypatch.setattr(u.subprocess, 'Popen', lambda *args, **kwargs: pytest.fail('must not launch'))
    with pytest.raises(ValueError, match='changed'):
        u.schedule_install(item, staged, tmp_path/'testapp')
    def deny(*args, **kwargs):
        raise u.subprocess.CalledProcessError(1, 'gh')
    monkeypatch.setattr(u, '_github_cli', lambda: tmp_path/'gh.exe')
    monkeypatch.setattr(u.subprocess, 'run', deny)
    with pytest.raises(OSError, match='access'):
        u.github_releases()
