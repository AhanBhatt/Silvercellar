"""Local API-contract tests for Lightroom Lua and Photoshop ExtendScript.

Optional developer tools: Node and lupa. No Adobe host or SDK is installed here.
Run at repository root with python validation/editor_hosts.py.
"""
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(".cache/bridge-tools").resolve()))
from lupa.lua51 import LuaRuntime

lr = Path("integrations/Silvercellar.lrplugin")
for cancel in (False, True):
    runtime = LuaRuntime(unpack_returned_tuples=True)
    runtime.globals().cancel = cancel
    runtime.execute(r"""
        _PLUGIN={path="C:/Program Files/Silvercellar/integrations/Silvercellar.lrplugin"}
        local photo={getRawMetadata=function() return "D:/Pictures/Cafe.nef" end}
        local catalog={
            getTargetPhoto=function() return photo end,
            withWriteAccessDo=function(self, title, fn) fn() end,
            addPhoto=function(self, path, ref, pos)
                assert(path=="D:/Pictures/Cafe - Silvercellar.tif" and ref==photo and pos=="above")
                added=true
            end
        }
        local modules={
          LrApplication={activeCatalog=function() return catalog end},
          LrPathUtils={
            parent=function(s) return s:match("^(.*)/[^/]+$") end,
            leafName=function(s) return s:match("[^/]+$") end,
            removeExtension=function(s) return s:match("^(.*)%.[^.]+$") end,
            child=function(a,b) return a .. "/" .. b end,
            getStandardFilePath=function(k) assert(k=="temp") return "C:/Temp" end
          },
          LrTasks={
            startAsyncTask=function(fn) fn() end, pcall=pcall,
            execute=function(cmd)
                assert(cmd=='""C:/Program Files/Silvercellar/Silvercellar.exe" --roundtrip "C:/Temp/Silvercellar-Lr-Cafe/Cafe.tif" "D:/Pictures/Cafe - Silvercellar.tif""')
                return cancel and 1 or 0
            end
          },
          LrDialogs={message=function(title,msg) error(msg) end},
          LrFileUtils={
            chooseUniqueFileName=function(s) return s end,
            exists=function(s) return s:match("%.exe$") or not cancel end,
            createAllDirectories=function() end,
            delete=function(s) assert(s=="C:/Temp/Silvercellar-Lr-Cafe/Cafe.tif") deleted=true end,
          },
          LrExportSession=function(session)
             assert(session.photosToExport[1]==photo)
             local settings=session.exportSettings
             assert(settings.LR_format=="TIFF" and settings.LR_tiff_bitDepth==16)
             return {renditions=function()
                return ipairs({{waitForRender=function() return true, settings.LR_export_destinationPathPrefix.."/Cafe.tif" end}})
             end}
          end
        }
        import=function(name) return assert(modules[name]) end
    """)
    assert runtime.execute((lr / "Info.lua").read_text()).LrLibraryMenuItems[1].file == "Develop.lua"
    runtime.execute((lr / "Develop.lua").read_text())
    runtime.execute("assert(deleted and (not added)==cancel)")

jsx = Path("integrations/Silvercellar.jsx").read_text().split("\n", 1)[1]
for cancel in ("true", "false"):
    program = "const cancel = " + cancel + ";\n" + r"""
const assert = require("assert");
var $={fileName:"C:/Program Files/Silvercellar/integrations/Silvercellar.jsx"};
var Folder={temp:{fsName:"C:/Temporary Files"}}, DocumentMode={RGB:1}, BitsPerChannelType={SIXTEEN:16,THIRTYTWO:32};
var ElementPlacement={PLACEATBEGINNING:1}, Extension={LOWERCASE:1}, SaveOptions={DONOTSAVECHANGES:1};
var TIFFEncoding={NONE:1}, TiffSaveOptions=function(){};
var files={}, removed=false, returned=false, opened=false;
function File(path) {
    this.fsName=path;
    this.parent={parent:{fsName:"C:/Program Files/Silvercellar"}};
    this.exists=path.endsWith(".exe");
    this.remove=function(){ removed=true; };
    files[path]=this;
}
function alert(error){ throw new Error(error); }
var copy={
    flatten(){}, close(){},
    saveAs(t, opts, asCopy){assert(asCopy && !opts.layers && opts.embedColorProfile); t.exists=true;}
};
var original={name:"Test.psd",path:{fsName:"D:/Pictures"},mode:1,bitsPerChannel:8,
    duplicate(name, merged){assert(merged);return copy;}};
var app={
    documents:[original], activeDocument:original,
    system(cmd){
        assert(cmd.startsWith('""C:/Program Files/Silvercellar/Silvercellar.exe" --roundtrip "C:/Temporary Files/'));
        assert(cmd.endsWith('" "D:/Pictures/Test - Silvercellar.tif""'));
        files["D:/Pictures/Test - Silvercellar.tif"].exists=!cancel;
    },
    open(){opened=true;return {activeLayer:{duplicate(doc,position){
        assert(doc===original && position===1); returned=true; return {};
    }},close(){}};}
};
""" + jsx + """
assert(app.activeDocument===original && removed && opened===!cancel && returned===!cancel);
if (!cancel) assert(original.activeLayer.name === "Silvercellar");
"""
    subprocess.run(["node", "-"], input=program, text=True, check=True)

print("Lightroom SDK and Photoshop DOM mock return/cancel checks passed.")

