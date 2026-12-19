"""Opt-in installer discovery and explicit update/rollback approval."""
from threading import Thread

from PySide6.QtCore import Signal, Qt
from PySide6.QtWidgets import (QCheckBox, QComboBox, QDialog, QFileDialog, QLineEdit,
                               QMessageBox, QProgressBar)

from . import __version__, updates
from .theme import button, label, box, rule


def dialog(window):
    if not hasattr(window, '_update_dialog'):
        window._update_dialog = UpdateDialog(window)
    return window._update_dialog


class UpdateDialog(QDialog):
    completed = Signal(object, object, object)

    def __init__(self, window):
        super().__init__(window)
        self.owner = window
        self.setWindowTitle('Silvercellar updates')
        self.setFixedWidth(490)
        self.setStyleSheet("""
            QCheckBox::indicator { width: 13px; height: 13px; border: 1px solid #888b90;
                                   border-radius: 4px; background: #28292a; }
            QCheckBox::indicator:checked { background: #ffb463; border-color: #ffcd93; }
            QCheckBox::indicator:disabled { background: #1c1d1e; border-color: #424346; }
            QCheckBox:disabled { color: #8c8c8f; }
        """)
        self.busy = self.silent = False
        self.cancelled = False
        self.rejected.connect(self.dismiss)
        self.source = window.catalog.get('update_source', '')
        self.root = window.catalog.root
        self.install_dir = updates.installation()
        self.completed.connect(self.receive)
        layout = box(self, True, 22, 12)
        layout.addWidget(label(f'INSTALLED   /   {__version__}', 'kicker'))
        layout.addWidget(label('Updates and rollback', 'title'))
        description = label('Choose a local release folder or connect to the private repository '
                            'using your signed-in GitHub CLI.', 'dim')
        description.setWordWrap(True)
        layout.addWidget(description)
        choices = box()
        self.local = button('Open folder', 'folder-open', self.browse, style='rim')
        self.online = button('Check private GitHub', action=lambda: self.search('github'), style='rim')
        choices.addWidget(self.local)
        choices.addWidget(self.online)
        layout.addLayout(choices)
        self.auto = QCheckBox('Check this source on launch')
        self.auto.setChecked(bool(self.source))
        self.auto.setEnabled(bool(self.source))
        self.auto.toggled.connect(self.remember)
        layout.addWidget(self.auto)
        self.on_quit = QCheckBox('Download GitHub updates and install when I quit')
        self.on_quit.setChecked(bool(self.install_dir and self.source == 'github'
                                     and window.catalog.get('update_auto_install', False)))
        self.on_quit.setEnabled(bool(self.install_dir and self.source == 'github'))
        self.on_quit.toggled.connect(self.remember_install)
        layout.addWidget(self.on_quit)
        self.origin = label(self.source_label(), 'dim')
        self.origin.setWordWrap(True)
        layout.addWidget(self.origin)
        layout.addWidget(rule())
        self.status = label('Checks are off by default. Rollback always asks first.')
        self.status.setWordWrap(True)
        layout.addWidget(self.status)
        self.bar = QProgressBar()
        self.bar.setRange(0, 0)
        self.bar.hide()
        layout.addWidget(self.bar)
        self.versions = QComboBox()
        self.versions.setAccessibleName('Release version')
        self.versions.currentIndexChanged.connect(self.selection)
        self.versions.hide()
        layout.addWidget(self.versions)
        self.trust = label('Paste the installer SHA-256 from a separately trusted copy '
                           'of the publisher’s release record.', 'dim')
        self.trust.setWordWrap(True)
        self.trust.hide()
        layout.addWidget(self.trust)
        self.digest = QLineEdit()
        self.digest.setPlaceholderText('Independent SHA-256')
        self.digest.setAccessibleName('Trusted installer SHA-256')
        self.digest.setMaxLength(128)
        self.digest.textChanged.connect(self.ready)
        self.digest.hide()
        layout.addWidget(self.digest)
        if not self.install_dir:
            portable = label('To apply an update, open Silvercellar from its installed location. '
                             'Portable copies can browse releases.', 'dim')
            portable.setWordWrap(True)
            layout.addWidget(portable)
        footer = box()
        footer.addWidget(button('Close', action=self.reject))
        footer.addStretch()
        self.install = button('Install update', action=self.confirm, style='primary')
        self.install.setEnabled(False)
        footer.addWidget(self.install)
        layout.addLayout(footer)
        self.setMinimumHeight(self.sizeHint().height())

    def source_label(self):
        if not self.source:
            return 'No source selected'
        return updates.REPOSITORY if self.source == 'github' else self.source

    def remember(self, checked):
        self.owner.catalog.set('update_source', self.source if checked else '')
        if not checked:
            self.on_quit.setChecked(False)
        self.on_quit.setEnabled(bool(checked and self.install_dir and self.source == 'github'))

    def remember_install(self, enabled):
        self.owner.catalog.set('update_auto_install', enabled)
        if not enabled:
            self.owner._automatic_install = None
            self.status.setText('Automatic installation is off.')
        else:
            self.status.setText('Starting next launch, newer GitHub releases will install on quit.')

    def dismiss(self):
        # Closing before the manual file transfer finishes cancels installation,
        # even if the menu is reopened before the worker returns.
        self.cancelled = True

    def browse(self):
        folder = QFileDialog.getExistingDirectory(self, 'Select release folder')
        if folder:
            self.search(folder)

    def automatic(self):
        if self.source and not self.isVisible() and not self.busy and self.auto.isChecked():
            self.search(self.source, True)

    def run(self, operation, job):
        if self.busy:
            return
        self.busy = True
        self.cancelled = False
        self.bar.show()
        for child in (self.online, self.local, self.versions, self.install, self.auto, self.digest):
            child.setEnabled(False)

        def worker():
            try:
                result = job()
                error = None
            except Exception as exc:
                result, error = None, str(exc)
            try:
                self.completed.emit(operation, result, error)
            except RuntimeError:
                pass  # Window closed while the driver was finishing.

        Thread(target=worker, name='updates', daemon=True).start()

    def search(self, source, silent=False):
        if self.busy:
            return
        if self.source != source:
            self.auto.setChecked(False)
        self.source, self.silent = source, silent
        self.on_quit.setEnabled(bool(self.auto.isChecked() and self.install_dir and source == 'github'))
        self.origin.setText(self.source_label())
        self.status.setText('Checking for stable releases…')
        self.versions.clear()
        self.versions.hide()
        self.run('search', updates.github_releases if source == 'github'
                 else lambda: updates.local_releases(source))

    def selection(self):
        item = self.versions.currentData()
        self.digest.clear()
        independent = bool(item and item.path and item.number not in updates.PINNED)
        self.digest.setVisible(independent)
        self.trust.setVisible(independent)
        self.install.setText('Roll back' if item and updates.version(item.number) <
                             updates.version(__version__) else 'Install update')
        self.ready()
        self.adjustSize()

    def ready(self):
        item = self.versions.currentData()
        self.install.setEnabled(bool(self.install_dir and not self.busy and item
                                     and item.number != __version__
                                     and (not item.path or item.number in updates.PINNED
                                          or updates.HEX.fullmatch(self.digest.text().strip()))))

    def receive(self, operation, result, error):
        if self.owner.closed:
            return
        self.busy = False
        self.bar.hide()
        for child in (self.online, self.local, self.versions, self.auto, self.digest):
            child.setEnabled(True)
        self.ready()
        if error:
            self.status.setText(error)
            return
        if operation == 'search':
            new = any(updates.version(r.number) > updates.version(__version__) for r in result)
            for item in result:
                action = ('Installed' if item.number == __version__ else 'Update'
                          if updates.version(item.number) > updates.version(__version__) else 'Rollback')
                self.versions.addItem(f'{action}   ·   Silvercellar {item.number}   ·   '
                                      f'{item.size/1_000_000:.1f} MB', item)
            self.versions.setVisible(bool(result))
            self.status.setText('A newer version is available.' if new
                                else 'No newer stable release was found.')
            self.selection()
            if self.silent and new:
                self.silent = False
                if self.source == 'github' and self.on_quit.isChecked() and self.install_dir:
                    item = result[0]
                    self.status.setText('Downloading a newer release for installation on quit…')
                    self.run('automatic', lambda: (item, updates.stage(item, self.root)))
                elif self.owner.isVisible():
                    self.open()
            self.silent = False
        elif operation == 'automatic':
            if self.on_quit.isChecked() and self.auto.isChecked() and self.source == 'github':
                self.owner._automatic_install = result
                self.status.setText(f'Verified {result[0].number}. It will install on quit. '
                                    'Uncheck automatic installation to cancel.')
        elif self.isVisible() and not self.cancelled:
            release, path = result
            try:
                if updates.version(release.number) < updates.version(__version__):
                    self.on_quit.setChecked(False)
                self.owner.commit()
                updates.backup_catalog(self.owner.catalog)
                updates.schedule_install(release, path, self.install_dir)
            except Exception as exc:
                self.status.setText(str(exc))
                return
            self.owner._automatic_install = None
            self.accept()
            self.owner.close()
        else:
            self.status.setText('Installation cancelled. The verified file remains in Updates.')

    def confirm(self):
        item = self.versions.currentData()
        if self.busy or not item or not self.install.isEnabled():
            return
        text = (f'Install Silvercellar {item.number}? The app will verify the installer, '
                'back up the catalog, close and restart. Active exports may be requeued.')
        if updates.version(item.number)[0] < 2:
            text += (' Version 1 opens its earlier catalog. Your version 2 work stays in '
                     'a separate catalog and will return when you reinstall version 2.')
        if QMessageBox.question(self, 'Confirm installation', text,
                                QMessageBox.Yes | QMessageBox.Cancel, QMessageBox.Cancel) != QMessageBox.Yes:
            return
        trusted = self.digest.text()
        self.status.setText('Preparing and verifying the installer…')
        self.run('stage', lambda: (item, updates.stage(item, self.root, trusted)))
