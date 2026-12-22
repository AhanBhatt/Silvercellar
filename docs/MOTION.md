# Motion and video development

Open Motion, drop a progressive local clip and let the app index it. The timeline shows a grey tick at each detected hard cut. Use the chevrons to jump between shots, the arrow keys for single frames, and Space for silent playback. This is a graded preview. Playback skips late preview frames when processing runs behind. Export renders at source resolution. Original switches to the input view. The preview uses the desktop profile and SDR display conversion even when exporting HDR.

1. Choose the source transfer. Auto uses transfer metadata and falls back to Rec. 709. For Sony S-Log3 with S-Gamut3.Cine or ARRI LogC3 with ARRI Wide Gamut 3 at EI 800, choose the corresponding input explicitly.
2. Click the current film to open the photo-style library. **16mm · Eastman 7247** is the default. Search for a stock code or gauge such as **Super 8** to narrow down the [camera rolls](STOCKS.md#motion-camera-rolls). Per shot estimates one exposure per detected shot from the median of sampled frame meter readings. Lock to first frame keeps the first reading across cuts. Manual applies no meter correction.
3. Edits initially affect the whole clip. **Add key** enables automatic keyframing. Subsequent edits write keys at the playhead. Numeric controls interpolate linearly in presentation frame order. Stock and paper selections change at the next key. Removing every key restores global editing. Amber diamonds mark keys.
4. Save a local .scmotion project to keep the seed, source path, frame position and grade. Reopen it with Open clip. The source stays separate.
5. Choose H.264 8-bit MP4, HEVC 10-bit MP4 or ProRes 422 HQ 10-bit MOV. Choose Rec. 709, Rec. 2020 PQ or Rec. 2020 HLG output. HDR automatically selects a 10-bit codec. **Export video** never overwrites the source. A suffix protects existing filenames.

## Output frame rate

Leave **Frame rate** at **Source** to keep every frame and its original presentation time, including variable frame rates. To change cadence, select a lower rate such as **18 fps**. Motion limits the choices to the source rate using both the declared average and the indexed frame count and duration. A 29.97 fps clip cannot export at 30 fps. The project saves your choice.

At a lower rate Motion samples the source frame on screen at each output timestamp. The source frame determines the grade, shot meter and grain seed. The final sample extends to the original end time, keeping the running time and audio in sync. The timeline and preview always use source frame numbers.

## Pausing and recovery

**Pause export** discards only the unfinished segment. Resume reopens the last job, verifies the source and continues from the last complete 24-frame checkpoint. Closing during export also leaves recovery data. Completed segments live beside the destination in a .silvercellar-… folder. The project, source digest, output settings, meter and cut list determine which data may be reused. Each segment has its own checksum. Damaged segments are recomputed. The final file is published atomically after audio and video assembly. Keep enough space for both compressed segments and the final output. Removing the checkpoint folder while Silvercellar is closed discards those cached renders. The latest job record is stored locally under the application data directory.

## Colour and timing

* The input decoder preserves the presentation timestamps and handles the YCbCr matrix and range before transfer decoding. Normalized codes pass through 16-bit RGB conversion and a float linear working space. Input and output conversion use [BT.2100](https://www.itu.int/rec/R-REC-BT.2100/en), [S-Log3](https://colour.readthedocs.io/en/latest/generated/colour.models.log_decoding_SLog3.html) and [LogC3](https://colour.readthedocs.io/en/latest/generated/colour.models.log_decoding_ARRILogC3.html) equations. The colour matrices use D65. Log footage needs the indicated primaries and correctly signalled video levels. Log inputs are rendered to selected display outputs. The [OpenFX filter](../ofx/README.md) also re-encodes into the selected log working space.
* In PQ, linear 1.0 corresponds to 203 cd/m². HLG assigns approximately 0.75 signal to diffuse white. The video encoder writes colour primaries, transfer and matrix coefficients. The film and print curves determine available highlight headroom. No Dolby Vision, HDR10+ or mastering display metadata is synthesized. The normalized scene approximations do not constitute a calibrated HDR mastering monitor.
* Halation and optical scatter use the same physical coordinates on every frame. A deterministic hash of the seed and absolute frame number gives a new emulsion for each exposure. Seeking to the same frame restores that field. Metering stays constant within shots. Detection compares RGB histograms and pixel differences. For plausible changes it checks mean-centered thumbnail correlation, which suppresses exposure-only changes and helps find cuts between similarly bright scenes. Adjacent cuts are checked for one-frame flashes. It can miss cuts between similar shots or split a rapid lighting transition. Use the locked meter to suppress changes in such material.
* The PyAV demuxer decodes the first video stream, checks monotonic timestamps and seeks from prior keyframes. The first audio stream is copied for compatible AAC, MP3, ALAC and AC-3 inputs, plus PCM in MOV. Other audio is converted to 48 kHz stereo AAC. Additional streams, subtitles, camera metadata and timecode tracks are omitted. Uncheck audio to export a silent video. No audio plays during grading.
* Use progressive square-pixel material with consistent frame size, valid presentation timestamps and even dimensions. Interlaced sources require deinterlacing first. CUDA accelerates film development on supported machines. Under Encoder, the NVIDIA options use NVENC for H.264 or 10-bit HEVC. Select a software encoder if your GPU or driver lacks that codec. The native CPU film engine is available without CUDA. Decode, RGB conversion and muxing run on the CPU.

## Reproducible checks

Run the following in the locked environment with the native renderer compiled.

~~~powershell
python -m pytest -q tests/test_video.py tests/test_motion_dialog.py
python -m validation.video
python -m validation.video --encoder nvenc-pq --out validation/motion_nvenc.json
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-ofx.ps1 -Test
~~~

The [software H.264](../validation/motion.json) and [NVENC HEVC PQ](../validation/motion_nvenc.json) runs used 12 synthetic 24 fps frames per case, AAC, CUDA, the tungsten stock and checkpoints every five frames. The shot changed at frame 6 with a coincident tone at 250 ms. Encoding format and colour transform both differ between the runs.

| Size and encoder | Export time | Frames/s | Repeated seek maximum error | Audio onset |
| --- | --- | --- | --- | --- |
| 1920 × 1080 H.264 | 2.043 s | 5.87 | 0 | 250.063 ms |
| 3840 × 2160 H.264 | 7.018 s | 1.71 | 0 | 250.063 ms |
| 1920 × 1080 NVENC HEVC PQ | 3.798 s | 3.16 | 0 | 250.063 ms |
| 3840 × 2160 NVENC HEVC PQ | 11.103 s | 1.08 | 0 | 250.063 ms |

Both runs detected the cut at frame 6. A separate stationary point light test gave zero change between frames 0 and 17 with grain disabled. Across 12 exposures the maximum absolute adjacent-frame grain correlation in the green channel was 0.00712. Additional tests covered variable frame timing, AAC conversion from PCM, disabled audio, damaged checkpoints, transfer round trips, HDR tags, shot metering, keyframes and a hidden Qt project edit and export. The timing observations describe short synthetic clips on this laptop. Throughput on long footage and other codecs can differ. Resolve itself was unavailable. The local OFX suite harness is documented separately.

