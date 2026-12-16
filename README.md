# ShortsCraft Studio

ShortsCraft turns your own footage into vertical clips. The default project is the browser editor: pick a file, use **Find highlights** or set the in and out points manually, preview the result, adjust framing and audio, then export a 720 × 1280 MP4. It doesn't upload your video, require an account, or add a watermark.

The product homepage shows the workflow and links straight to `studio.html`. **Try the sample** opens the editor with an original, silent landscape animation and an editable 6–14 second cut. The sample is fetched only when chosen.

## Run the web app

Use Node 22 or newer.

```sh
npm run dev
```

Open the loopback address printed in the terminal. `npm run build` creates a static release in `web-studio/dist`; serve that directory with any HTTPS static host. The first export downloads roughly 31 MB of encoder code from the same site. The source video stays in the browser. The UI supports 100 MB MP4/MOV/WebM files, with 0.5–60 second cuts and a source resolution cap of 4096 pixels per side. If your browser cannot preview the source, try H.264 MP4. A low-memory phone may need a shorter selection or desktop browser.

```sh
npm --prefix web-studio test
```

**For speech clips:** after choosing your video, add its matching SRT or WebVTT file and select **Find highlights**. The editor uses timed text, sentence endings, and pauses to suggest editable cuts that keep the setup with the answer or payoff. It does not transcribe speech, burn captions onto the video, or predict virality. It works best with punctuated captions and clear pauses. With no usable caption cut, it falls back to local visual changes and, where available, audio energy. No captions or video are uploaded.

The browser editor has no back end, external ingest, or automatic posting. The earlier YouTube-oriented prototype is retained in the repository as experimental code and is not part of the static release; do not expose its server publicly. An alternative for larger, supported local sources is the [local Clip Desk](clip-desk/README.md), which uses installed desktop FFmpeg rather than a browser encoder.

[Open-source notices and encoder source](web-studio/src/notices.html).
