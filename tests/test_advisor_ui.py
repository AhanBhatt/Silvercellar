"""End-to-end dialog interaction without touching the user's catalog."""
import time

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QApplication, QWidget

from silvercellar.advisor_ui import AdvisorDialog
from silvercellar.catalog import Catalog
from silvercellar.model import DATA, Settings


def test_development_assistant(tmp_path):
    app = QApplication.instance() or QApplication([])
    owner = QWidget()
    owner.catalog = Catalog(tmp_path)
    a, b = sorted((DATA/"demos").glob("*.jpg"))
    dialog = AdvisorDialog(owner, a, Settings(grain=.37))
    dialog.setAttribute(Qt.WA_DontShowOnScreen)
    dialog.show()

    def finish():
        deadline = time.monotonic()+60
        while dialog.busy:
            app.processEvents()
            time.sleep(.01)
            assert time.monotonic() < deadline
        app.processEvents()

    try:
        finish()
        assert len(dialog.matches) == 5 and dialog.apply.isEnabled()
        dialog.cards[3].click()
        assert dialog.settings == dialog.matches[3].settings
        # The full unrestricted optimizer is covered separately. Keep Qt
        # deadlines realistic on CPU-only CI workers.
        for key, control in dialog.locks.items():
            if key != "scanner":
                control.setChecked(True)
        dialog.set_target(b)
        finish()
        assert len(dialog.matches) == 3 and dialog.settings.grain == .37
        assert dialog.save.isEnabled() and not dialog.target_proof.image.isNull()
        dialog.save.click()
        assert len(owner.catalog.recipes()) == 3
        dialog.locks["stock"].setChecked(False)
        assert not dialog.apply.isEnabled()
        dialog.switch(2)
        dialog.profile.add(a, a)
        dialog.profile.add(b, b)
        dialog.profile.auto.setChecked(False)
        dialog.profile.table.cellWidget(1, 4).setChecked(True)
        dialog.run.click()
        finish()
        assert dialog.result_profile.independent
        assert not dialog.apply.isEnabled()
        dialog.profile.name.setText("Autumn")
        dialog.apply.click()
        assert dialog.profile_name == "Autumn" and len(dialog.settings.calibration) == 30
    finally:
        dialog.worker.close()
        dialog.close()
        owner.catalog.db.close()
        owner.close()
