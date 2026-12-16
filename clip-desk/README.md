# ShortsCraft Clip Desk

The local first release of ShortsCraft: choose your own MP4/MOV/WebM, preview the 9:16 center crop, trim 0.5–60 seconds, and download a 720 × 1280 H.264 MP4 with original audio when present. Footage is processed on the same computer, never sent to a cloud service. The input and intermediate output are temporary; only the copy you download is kept.

## Run on a computer

1. Install Python 3.10+ and an up-to-date [FFmpeg build](https://ffmpeg.org/download.html) that includes `ffmpeg`, `ffprobe` and the `libx264` encoder. Put both FFmpeg commands on your PATH. Confirm with `ffmpeg -version` and `ffprobe -version`.
2. In this folder, run `python server.py --open` (or `py -3 server.py --open` on Windows). Alternatively, open the loopback URL it prints in your browser.
3. Choose a video you own or have permission to edit. Click **Play selection**, then **Export MP4** and **Download MP4**. Press Ctrl+C in the terminal to stop.

No npm packages, API keys, account, or network connection are needed after installing the requirements. The editor binds only to 127.0.0.1, accepts a single render at a time, and caps size, resolution and runtime. Use updated FFmpeg and only trusted local footage. Do not deploy it as a public server or expose the loopback port.

Use a recent Chrome or Edge for MP4 preview. Browser decoding is required for the source preview, so if your MOV/HEVC does not preview, try an H.264 MP4 source. A file must be under 150 MiB and at most 4096 pixels on either side. This release does not claim YouTube import, automated highlight detection, generated music, or social posting. The older experimental studio is separate and not part of this release.

## Test

Run `python smoke_test.py`. It synthesizes a tiny MP4 with audio, checks the running server, exports a clip, and uses ffprobe to check its actual size, codec, audio, and duration. Temporary files are removed on exit.
