-- Windows Lightroom Classic. Keep catalog writes outside the host render/wait.
local App = import "LrApplication"
local Dialogs = import "LrDialogs"
local Session = import "LrExportSession"
local Files = import "LrFileUtils"
local Paths = import "LrPathUtils"
local Tasks = import "LrTasks"

local function quote(path)
    if path:find('["%%!\r\n]') then
        error("Use a local Windows path without quotes, percent signs or exclamation marks.")
    end
    return '"' .. path .. '"'
end

local function develop()
    local catalog = App.activeCatalog()
    local photo = catalog:getTargetPhoto()
    if not photo then error("Select one photograph in the Library module.") end
    local original = photo:getRawMetadata("path")
    local folder = Paths.parent(original)
    local stem = Paths.removeExtension(Paths.leafName(original))
    local exe = Paths.child(Paths.parent(Paths.parent(_PLUGIN.path)), "Silvercellar.exe")
    if not Files.exists(exe) then error("Add the plug-in from the installed integrations folder.") end
    local output = Files.chooseUniqueFileName(Paths.child(folder, stem .. " - Silvercellar.tif"))
    quote(exe)
    quote(output)
    local temp = Paths.getStandardFilePath("temp")
    local staging = Files.chooseUniqueFileName(Paths.child(temp, "Silvercellar-Lr-" .. stem))
    Files.createAllDirectories(staging)
    local export = Session {
        photosToExport = { photo },
        exportSettings = {
            LR_export_destinationType = "specificFolder",
            LR_export_destinationPathPrefix = staging,
            LR_export_useSubfolder = false,
            LR_export_colorSpace = "sRGB",
            LR_format = "TIFF",
            LR_tiff_bitDepth = 16,
            LR_tiff_compressionMethod = "compressionMethod_None",
            LR_reimportExportedPhoto = false,
            LR_collisionHandling = "rename",
            LR_size_doConstrain = false,
            LR_renamingTokensOn = false,
            LR_useWatermark = false,
            LR_outputSharpeningOn = false,
            LR_removeLocationMetadata = true,
        }
    }
    for _, rendition in export:renditions { stopIfCanceled = true } do
        local ok, input = rendition:waitForRender()
        if not ok then error(tostring(input)) end
        if Paths.parent(input) ~= staging or input == original then
            error("Lightroom exported outside the temporary folder. The source was left alone.")
        end
        local command = '"' .. quote(exe) .. " --roundtrip " .. quote(input) .. " " .. quote(output) .. '"'
        local code = Tasks.execute(command)
        Files.delete(input)
        if code == 1 and not Files.exists(output) then return end
        if code ~= 0 or not Files.exists(output) then error("Silvercellar did not return a TIFF.") end
        catalog:withWriteAccessDo("Return from Silvercellar", function()
            catalog:addPhoto(output, photo, "above")
        end)
    end
end

Tasks.startAsyncTask(function()
    local success, message = Tasks.pcall(develop)
    if not success then Dialogs.message("Silvercellar", tostring(message), "warning") end
end)

