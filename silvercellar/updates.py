"""Offline and opt-in updates for the per-user Silvercellar installation."""
from contextlib import closing
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import uuid

from . import __version__

REPOSITORY = 'AhanBhatt/Silvercellar'
REPOSITORY_ID = 1502701079
API = f'repos/{REPOSITORY}'
VERSION = r'(?:0|[1-9][0-9]{0,4})'
VERSION = rf'{VERSION}\.{VERSION}\.{VERSION}'
INSTALLER = re.compile(rf'Silvercellar-({VERSION})-Setup-x64\.exe')
HEX = re.compile(r'[0-9a-fA-F]{64}')
# Verified against both the original tested artifact and its published release.
PINNED = {'2.1.1': '41cbfa4263e2f8f03e74e7f14512d8a87cc95636bb0a2cdc2e7539109293c56a',
          '2.1.0': 'dc7b1cf7ef8eebdc40bc58f13251973f4009a82d5b2962ffe617e30b2a7afe39',
          '2.0.0': 'dfb472f3161b5147f74cfbb34220d0338cdfeccca6538633f61f28673a253518',
          '1.0.0': 'd529ae763faf086a6cf1b8fef2a35c1ee0847876eacbc7565516e0a64505f44c'}
UNINSTALL = (r'Software\Microsoft\Windows\CurrentVersion\Uninstall'
             r'\{A56DF3AF-1C81-452F-9517-9B793256083D}_is1')
MAX_SIZE = 2_000_000_000


def version(text):
    if not re.fullmatch(VERSION, text):
        raise ValueError('Expected a stable release version.')
    return tuple(int(n) for n in text.split('.'))


@dataclass(frozen=True)
class Release:
    number: str
    sha256: str
    size: int
    path: Path | None = None
    asset_id: int | None = None

    @property
    def filename(self):
        return f'Silvercellar-{self.number}-Setup-x64.exe'

    def __post_init__(self):
        version(self.number)
        if not HEX.fullmatch(self.sha256) or not 0 < self.size <= MAX_SIZE:
            raise ValueError('Invalid release checksum or size.')
        if self.number in PINNED and self.sha256.lower() != PINNED[self.number]:
            raise ValueError('Release checksum differs from the built-in rollback record.')
        if self.path is not None:
            if self.path.name != self.filename or self.asset_id is not None:
                raise ValueError('Unexpected local installer name.')
        elif type(self.asset_id) is not int or self.asset_id <= 0:
            raise ValueError('Invalid GitHub asset ID.')


def _sorted(releases):
    result = {}
    for release in releases:
        if release.number in result and result[release.number].sha256 != release.sha256:
            raise ValueError(f'Conflicting checksums for {release.number}.')
        result[release.number] = release
    return sorted(result.values(), key=lambda r: version(r.number), reverse=True)


def local_releases(folder):
    """An adjacent manifest checks consistency. Trust is established separately."""
    folder = Path(folder).resolve(strict=True)
    manifests = [folder / 'SHA256SUMS.txt']
    manifests.extend(folder.glob('*/SHA256SUMS.txt'))
    found = []
    for path in manifests:
        if not path.is_file() or path.stat().st_size > 128*1024:
            continue
        if not path.resolve().is_relative_to(folder):
            continue
        for line in path.read_text('utf-8-sig').splitlines():
            digest, _, name = line.partition('  ')
            match = INSTALLER.fullmatch(name)
            if not match:
                continue
            file = path.parent / name
            if file.is_file() and file.resolve().is_relative_to(folder):
                found.append(Release(match[1], digest.lower(), file.stat().st_size, path=file))
    if not found:
        raise ValueError('Select a folder with a Silvercellar x64 installer and SHA256SUMS.txt.')
    return _sorted(found)


def _github_cli():
    override = os.getenv('SILVERCELLAR_GH')
    candidates = [Path(override)] if override else [
        Path(os.environ.get(key, '')) / 'GitHub CLI' / 'gh.exe'
        for key in ('ProgramFiles', 'ProgramW6432', 'LOCALAPPDATA')]
    for binary in candidates:
        if binary.is_absolute() and binary.name.lower() == 'gh.exe' and binary.is_file():
            return binary
    raise OSError('Install GitHub CLI and sign in to github.com using gh auth login.')


def _api(suffix='', target=None):
    gh = _github_cli()
    accept = 'application/json' if target is None else 'application/octet-stream'
    args = [str(gh), 'api', '--hostname', 'github.com', API+suffix, '-H', 'Accept: '+accept]
    env = dict(os.environ, GH_PROMPT_DISABLED='1', GH_NO_UPDATE_NOTIFIER='1',
               GH_NO_EXTENSION_UPDATE_NOTIFIER='1', GH_HOST='github.com')
    try:
        done = subprocess.run(args, cwd=gh.parent, env=env, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE if target is None else target,
                              stderr=subprocess.DEVNULL, timeout=25 if target is None else 600,
                              check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return json.loads(done.stdout) if target is None else None
    except (subprocess.SubprocessError, ValueError) as exc:
        raise OSError('GitHub could not fetch this release. Check your network and '
                      'repository access with gh auth status.') from exc


def github_releases():
    """Use only the fixed repository and published, non-preview tags."""
    metadata = _api()
    if metadata.get('id') != REPOSITORY_ID or metadata.get('full_name') != REPOSITORY:
        raise ValueError('The repository identity could not be verified.')
    found = []
    for release in _api('/releases?per_page=100'):
        tag = release.get('tag_name', '')
        if release.get('draft') is not False or release.get('prerelease') is not False:
            continue
        if not re.fullmatch('v'+VERSION, tag):
            continue
        for item in release.get('assets', []):
            name = item.get('name', '')
            if name != f'Silvercellar-{tag[1:]}-Setup-x64.exe':
                continue
            source = f'https://github.com/{REPOSITORY}/releases/download/{tag}/{name}'
            if item.get('browser_download_url') != source or item.get('state') != 'uploaded':
                raise ValueError('The installer source does not match the release.')
            digest = item.get('digest') or ''
            if not digest.startswith('sha256:'):
                raise ValueError('GitHub did not supply an installer SHA-256 digest.')
            found.append(Release(tag[1:], digest[7:].lower(), item['size'], asset_id=item['id']))
    return _sorted(found)


def stage(release, root, trusted_digest=''):
    """Copy or stream the selected file, then verify it before publication."""
    if release.path:
        expected = PINNED.get(release.number, trusted_digest.strip().lower())
        if not HEX.fullmatch(expected) or expected != release.sha256:
            raise ValueError('Use the SHA-256 copied separately from the trusted release.')
    root = Path(root) / 'Updates'
    root.mkdir(parents=True, exist_ok=True)
    directory = Path(tempfile.mkdtemp(prefix='stage-', dir=root))
    temp = directory / 'installer.part'
    try:
        with temp.open('xb') as file:
            if release.path:
                with release.path.open('rb') as source:
                    shutil.copyfileobj(source, file, 1024*1024)
            else:
                _api('/releases/assets/' + str(release.asset_id), file)
        if temp.stat().st_size != release.size:
            raise ValueError('The installer download is incomplete.')
        with temp.open('rb') as file:
            digest = hashlib.file_digest(file, 'sha256').hexdigest()
        if digest != release.sha256:
            raise ValueError('Installer checksum failed. Nothing was installed.')
        result = directory / release.filename
        temp.rename(result)
        return result
    except BaseException:
        temp.unlink(missing_ok=True)
        directory.rmdir()
        raise


def backup_catalog(catalog):
    """Include committed WAL pages, then verify the snapshot before closing."""
    folder = catalog.root / 'Catalog backups'
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f'Silvercellar-{__version__}-{uuid.uuid4().hex[:12]}.sqlite'
    with closing(sqlite3.connect(path)) as copy:
        catalog.db.backup(copy)
        copy.execute('PRAGMA journal_mode=DELETE')
        if copy.execute('PRAGMA quick_check').fetchone() != ('ok',):
            raise sqlite3.DatabaseError('Catalog backup failed verification.')
    return path


def installation():
    if sys.platform != 'win32' or not getattr(sys, 'frozen', False):
        return None
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL, 0,
                            winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as reg:
            folder = Path(winreg.QueryValueEx(reg, 'InstallLocation')[0])
        app = folder / 'Silvercellar.exe'
        if app.samefile(sys.executable):
            return folder.resolve()
    except OSError:
        pass
    return None


# Constant command. No file path or release metadata is interpolated into code.
# Hold the verified file open without write/delete sharing through setup exit.
_HANDOFF = r"""
$ErrorActionPreference = 'Stop'
$bundle = $env:SC_SETUP
$dir = $env:SC_APP
try {
    $hostApp = Get-Process -Id ([int]$env:SC_PARENT) -ErrorAction SilentlyContinue
    if ($hostApp) { $hostApp | Wait-Process -Timeout 180 }
    $stream = [IO.File]::Open($bundle, 'Open', 'Read', 'Read')
    try {
        $digest = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash
        if ($digest -ne $env:SC_DIGEST) { throw 'The installer changed after verification.' }
        $options = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /NORESTARTAPPLICATIONS /DIR="' + $dir + '" /LOG="' + $env:SC_LOG + '"'
        $installer = Start-Process -FilePath $bundle -ArgumentList $options -WindowStyle Hidden -Wait -PassThru
        if ($installer.ExitCode -ne 0) { throw "Setup exited with code $($installer.ExitCode)." }
    } finally {
        $stream.Dispose()
    }
    if ($env:SC_RELAUNCH -eq '1') {
        $app = Join-Path $dir 'Silvercellar.exe'
        Start-Process -FilePath $app -WorkingDirectory $dir
    }
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show("Silvercellar could not finish setup. $($_.Exception.Message) Check $env:SC_LOG", 'Silvercellar')
    exit 1
}
"""


def schedule_install(release, staged, folder, *, restart=True):
    if not folder or staged.name != release.filename:
        raise ValueError('Select a verified installer from the per-user installation.')
    with staged.open('rb') as installer:
        if hashlib.file_digest(installer, 'sha256').hexdigest() != release.sha256:
            raise ValueError('The staged installer changed. Installation cancelled.')
    powershell = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    env = dict(os.environ, SC_SETUP=str(staged), SC_APP=str(folder), SC_PARENT=str(os.getpid()),
               SC_DIGEST=release.sha256, SC_LOG=str(staged.parent / 'setup.log'),
               SC_RELAUNCH='1' if restart else '0')
    # The new process launches an independently installed PyInstaller executable.
    env['PYINSTALLER_RESET_ENVIRONMENT'] = '1'
    subprocess.Popen([str(powershell), '-NoProfile', '-NonInteractive', '-WindowStyle',
                      'Hidden', '-Command', _HANDOFF], cwd=staged.parent, env=env,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)


def check_updates(window):
    """Open the updater from the application menu."""
    from .update_dialog import dialog
    panel = dialog(window)
    panel.open()


def setup_updates(window):
    """Called once at startup. Fresh installs do no discovery or network I/O."""
    if window.catalog.get('update_source', ''):
        from .update_dialog import dialog
        from PySide6.QtCore import QTimer
        QTimer.singleShot(2500, window, lambda: dialog(window).automatic()
                          if not window.closed else None)


def install_on_quit(window):
    """Only an authenticated, already verified, newer release can be queued."""
    pending = getattr(window, '_automatic_install', None)
    if not pending:
        return
    window._automatic_install = None
    catalog = window.catalog
    item, staged = pending
    try:
        if (not catalog.get('update_auto_install', False)
                or catalog.get('update_source') != 'github'
                or not item.asset_id or item.path
                or version(item.number) <= version(__version__)):
            return
        folder = installation()
        if not folder:
            return
        # Recheck on the independent helper after this process exits.
        backup_catalog(catalog)
        schedule_install(item, staged, folder, restart=False)
    except (OSError, ValueError, sqlite3.Error) as exc:
        from PySide6.QtWidgets import QMessageBox
        QMessageBox.warning(window, 'Update deferred', str(exc))

