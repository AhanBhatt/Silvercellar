## Silvercellar 2.0.0 for Windows x64

Start with one photograph, choose a film and press **Ctrl+E** for a full-size scan. Version 2 adds 53 film choices in total, five suggestions per photograph, editable reference matches, personal profiles, virtual rolls, local adjustments, extended optics and chemistry, and a Motion workspace.

[First photograph](https://github.com/AhanBhatt/Silvercellar/blob/v2.0.0/docs/guide.md) · [All changes](https://github.com/AhanBhatt/Silvercellar/blob/v2.0.0/docs/CHANGELOG.md) · [Verification](https://github.com/AhanBhatt/Silvercellar/blob/v2.0.0/docs/QA.md) · [Measurement limits](https://github.com/AhanBhatt/Silvercellar/blob/v2.0.0/docs/comparison.md)

### Choose a download

- **Setup-x64.exe** installs for the current Windows account. **Portable-x64.zip** runs after full extraction. Choose either one. Both include the offline application, samples and integrations. The binaries are unsigned. Check the file hash against the release record before launch.
- **Gallery.zip** contains the photographs, 53 individual film proofs, interactive comparisons and workflow recordings. Extract it and open **index.html** locally.
- **Integrations.zip** provides a separate copy of the included editor files and native OpenFX bundle. It requires the matching Silvercellar installation. See [editor setup](https://github.com/AhanBhatt/Silvercellar/blob/v2.0.0/docs/EDITORS.md) and [OpenFX setup](https://github.com/AhanBhatt/Silvercellar/blob/v2.0.0/ofx/README.md).
- **Validation.md** combines the release checks, render model and benchmark reports. **Source.zip** contains the tested checkout. **ThirdPartySources.zip** contains companion software sources and notices. **SHA256SUMS.txt** covers all seven downloads.

### Upgrading from version 1

Exit Silvercellar before installing. On first launch, version 2 copies the previous catalog to a new database. Your originals stay in place. Reverting to version 1 opens the previous catalog. Edits made separately in each version do not merge. Back up the catalog and photographs before changing versions. [Updates and recovery](https://github.com/AhanBhatt/Silvercellar/blob/v2.0.0/docs/UPDATES.md)

### Scope of verification

The film browser identifies 42 fitted profiles, seven estimates and four artistic looks. Lens, scanner and chemical controls include approximations. Actual Gold 200 scans showed substantial residual color differences. Measurements cover specific workloads and cannot establish overall superiority.

Windows testing covered CPU, CUDA and AMD OpenCL. The editor bridges and native OpenFX filter passed local harness tests. Resolve, Lightroom Classic, Photoshop, Capture One and Intel graphics were unavailable for direct testing. Updates are opt-in. Signing requires an authorized publisher certificate.
