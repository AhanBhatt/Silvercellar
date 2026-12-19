#target photoshop
// Run via File > Scripts > Browse from the installed integrations folder.
(function () {
    var copy = null, scan = null, stage = null, original = null;

    function quote(file) {
        if (/["%!\r\n]/.test(file.fsName)) {
            throw new Error("Use a local path without quotes, percent signs or exclamation marks.");
        }
        return '"' + file.fsName + '"';
    }

    try {
        if (!app.documents.length) throw new Error("Open a saved RGB document first.");
        original = app.activeDocument;
        if (original.mode !== DocumentMode.RGB || original.bitsPerChannel === BitsPerChannelType.THIRTYTWO) {
            throw new Error("Use an 8-bit or 16-bit RGB document.");
        }
        var exe = new File(new File($.fileName).parent.parent.fsName + "/Silvercellar.exe");
        if (!exe.exists) throw new Error("Run the installed Silvercellar.jsx in the integrations folder.");
        var stem = original.name.replace(/\.[^.]+$/, "");
        var folder = original.path.fsName; // throws for unsaved documents
        var output = new File(folder + "/" + stem + " - Silvercellar.tif");
        for (var n = 2; output.exists; n++) {
            output = new File(folder + "/" + stem + " - Silvercellar (" + n + ").tif");
        }
        var temp = new File(Folder.temp.fsName + "/Silvercellar-PS-" + new Date().getTime() + ".tif");
        if (temp.exists) throw new Error("Temporary path occupied. Try again.");
        var command = '"' + quote(exe) + " --roundtrip " + quote(temp) + " " + quote(output) + '"';
        copy = original.duplicate("Silvercellar input", true);
        copy.flatten();
        copy.bitsPerChannel = BitsPerChannelType.SIXTEEN;
        var opts = new TiffSaveOptions();
        opts.layers = false;
        opts.alphaChannels = false;
        opts.spotColors = false;
        opts.embedColorProfile = true;
        opts.imageCompression = TIFFEncoding.NONE;
        copy.saveAs(temp, opts, true, Extension.LOWERCASE);
        stage = temp;
        copy.close(SaveOptions.DONOTSAVECHANGES);
        copy = null;

        app.system(command);
        if (!output.exists) return; // closed without returning
        scan = app.open(output);
        if (scan.bitsPerChannel !== original.bitsPerChannel) scan.bitsPerChannel = original.bitsPerChannel;
        var layer = scan.activeLayer.duplicate(original, ElementPlacement.PLACEATBEGINNING);
        scan.close(SaveOptions.DONOTSAVECHANGES);
        scan = null;
        app.activeDocument = original;
        layer.name = "Silvercellar";
        original.activeLayer = layer;
    } catch (e) {
        alert("Silvercellar\n" + e.message);
    } finally {
        if (copy) copy.close(SaveOptions.DONOTSAVECHANGES);
        if (scan) scan.close(SaveOptions.DONOTSAVECHANGES);
        if (stage && stage.exists) stage.remove();
        if (original) app.activeDocument = original;
    }
}());

