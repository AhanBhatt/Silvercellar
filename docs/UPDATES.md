# Updates and rollback

Silvercellar starts offline. Open **Silvercellar → Updates and rollback** to choose a release source. No source or background check is enabled on a fresh install. Installation from within the app requires the Windows per-user installation registered to the running Silvercellar.exe. Portable and development copies can inspect available versions.

## Local release folder

Select **Open folder** and choose a directory containing the release's `SHA256SUMS.txt` and `Silvercellar-X.Y.Z-Setup-x64.exe`. Each release may occupy a separate subfolder one level below the selected folder. Only installers matching a stable version are listed.

For an offline installation, paste the installer SHA-256 from a separately trusted release record. An attacker who can replace an installer can also replace a manifest in the same folder. The original 1.0.0 installer already has a trusted digest in the application, verified against both the release copy and the tested build. Confirm the selected update or rollback. Silvercellar checks the staged copy and backs up the open catalog before closing. Windows Setup installs in the current location and Silvercellar restarts after success.

## Private GitHub releases

Install [GitHub CLI](https://cli.github.com/) and authenticate to github.com using your own account with access to the private repository. For a nonstandard installation, set `SILVERCELLAR_GH` to the absolute path to your trusted `gh.exe`. Credentials stay with the CLI. Silvercellar contains no access token.

**Check private GitHub** queries the [GitHub API via gh](https://cli.github.com/manual/gh_api). The app checks that the repository is private and named AhanBhatt/Silvercellar. It considers the first 100 releases and excludes drafts, previews and unconventional tags. It requires the expected x64 installer name, exact release URL, uploaded state, numeric asset ID and a SHA-256 digest in [GitHub's asset metadata](https://docs.github.com/en/rest/releases/assets). The download uses that numeric ID. This trusts the private repository, its release publishers and GitHub. These checks do not establish an independent publisher signature.

**Check this source on launch** remembers one source. Changing the source clears the previous opt-in. For GitHub only, you can also select **Download GitHub updates and install when I quit**. Starting at the next launch, Silvercellar can stage the latest newer stable installer while you work. A successful download is verified again at quit and by a helper after shutdown. The helper holds the verified file open against writes during setup. The app stays closed after an automatic installation. Unchecking this option cancels pending automatic installation. An interrupted, unauthenticated or incomplete check does not trigger installation. If the app quits during a transfer, the next launch can try again. Rollback always requires manual confirmation and turns off automatic installation.

## Catalog and recovery

The first version 2 launch takes a consistent SQLite snapshot of the version 1 catalog, including committed write-ahead log pages. It verifies the snapshot before publishing `darkroom-v2.sqlite`. Version 1 keeps its original `darkroom.sqlite`. When rolling back to 1.0.0, the older app shows its previous library. Version 2 work remains available on reinstalling version 2. Changes made separately in the two catalogs do not merge. Keep the newer installer available because version 1 has no built-in updater.

Under the application's local data folder, `Catalog backups` holds verified SQLite snapshots taken before each installation. These include edit records, recipes, preferences and queue state. Original photographs remain at their existing paths. The `Updates` directory holds staged files and setup logs. Keep a backup before removing any catalog or replacing a snapshot. The installer uses [Inno Setup's restart and application handling flags](https://jrsoftware.org/ishelp/topic_setupcmdline.htm) to avoid rebooting the computer or closing other applications. Close any separate editor integrations before installing. If setup fails, the helper reports its log path. Reopen the app or rerun a verified installer manually.

## Publisher signing

The project does not supply a code-signing certificate. Current unsigned builds can trigger Windows publisher warnings. To sign a release, install the [Windows SDK signing tools](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool) and provision a valid code-signing certificate with its private key in the Windows Personal certificate store. Use your issuer's trusted HTTPS RFC 3161 timestamp endpoint.

```powershell
.\scripts\sign.ps1 -Thumbprint $certificateThumbprint -TimestampUrl $timestampUrl -Path .\dist\Silvercellar\Silvercellar.exe
.\.cache\inno\tools\ISCC.exe /Q .\scripts\Silvercellar.iss
.\scripts\sign.ps1 -Thumbprint $certificateThumbprint -TimestampUrl $timestampUrl -Path .\release\Silvercellar-2.0.0-Setup-x64.exe
```

The script selects the CurrentUser store by default. Pass `-MachineStore` for LocalMachine. The certificate thumbprint selects a certificate. File signatures and timestamps use SHA-256. The script checks the Windows signature and signer after signing. Rebuild the portable archive from the signed distribution and regenerate release checksums after all signing. Test the signed artifacts before publication.

## Verification scope

`tests/test_updates.py` exercises isolated SQLite databases, the Qt controls, offline trust checks, fake private release metadata and binary content, authorization failure, cancellation, automatic handoff and tamper detection. Process launches and network requests are mocked. These checks use isolated data. A separate live test used the CLI with the private repository. The app ignored the unreleased v2 draft, found the original stable installer and downloaded a byte-for-byte match to the checksum-pinned v1 build. After publication, the same client identified v2.0.0 as the newest stable release, listed v1.0.0 for rollback and staged the 250,919,198-byte v2 installer. Its SHA-256 matched the tested [release record](release-assets.json). The local-folder path also staged the final installer using its trusted digest. Automatic installation on quit is tested through mocked handoffs. See [release QA](QA.md) for installer tests.
