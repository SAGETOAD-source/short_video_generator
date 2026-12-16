"""ShortsCraft Clip Desk. Run only on your own computer with trusted footage."""
from argparse import ArgumentParser
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic
from threading import BoundedSemaphore
from urllib.parse import parse_qs, urlsplit
import webbrowser

ROOT = Path(__file__).resolve().parent
MAX_BYTES = 150 * 1024 * 1024
MAX_OUTPUT = 100 * 1024 * 1024
STATIC = {"/": ("index.html", "text/html; charset=utf-8"),
          "/desk.css": ("desk.css", "text/css; charset=utf-8"),
          "/desk.js": ("desk.js", "text/javascript; charset=utf-8")}
FILTER = (
    "scale=720:1280:force_original_aspect_ratio=increase:force_divisible_by=2,"
    "crop=720:1280,setsar=1,fps=30"
)


class InvalidClip(Exception):
    pass


def clip_range(query):
    try:
        p = parse_qs(query, strict_parsing=True, max_num_fields=2)
        if set(p) != {"start", "end"}:
            raise ValueError
        a, b = p["start"], p["end"]
        if len(a) != 1 or len(b) != 1 or not all(
            re.fullmatch(r"\d{1,5}(?:\.\d{1,3})?", value) for value in (a[0], b[0])
        ):
            raise ValueError
        start, end = Decimal(a[0]), Decimal(b[0])
        if not (0 <= start < end <= 7200 and Decimal("0.5") <= end-start <= 60):
            raise ValueError
        return start, end
    except (KeyError, InvalidOperation, ValueError) as exc:
        raise InvalidClip("Choose a clip from 0.5 to 60 seconds.") from exc


def render(ffmpeg, ffprobe, source, output, start, end):
    # Only explicitly selected local containers can be decoded. No playlists or network reads.
    with source.open("rb") as file:
        header = file.read(12)
    if header[4:8] in {b"ftyp", b"moov", b"mdat", b"wide"}:
        kind = "mov"
    elif header[:4] == b"\x1a\x45\xdf\xa3":
        kind = "matroska"
    else:
        raise InvalidClip("Choose an MP4, MOV, or WebM video.")
    local_input = ["-protocol_whitelist", "file", "-probesize", "5000000", "-analyzeduration", "5000000", "-f", kind]
    with source.with_name("probe-error").open("wb") as probe_error:
        probe = subprocess.run(
            [ffprobe, "-v", "error", *local_input, "-select_streams", "v:0",
             "-show_entries", "stream=width,height:format=duration", "-of", "json", str(source)],
            stdout=subprocess.PIPE, stderr=probe_error, timeout=12,
        )
    try:
        data = json.loads(probe.stdout)
        info = data["streams"][0]
        duration = Decimal(data["format"]["duration"])
        if probe.returncode or not (duration.is_finite() and duration > 0):
            raise ValueError
        if not (0 < info["width"] <= 4096 and 0 < info["height"] <= 4096):
            raise InvalidClip("Use footage no larger than 4096 pixels on either side.")
        if end > duration + Decimal("0.08"):
            raise InvalidClip("The end time is past the end of the video.")
    except (ValueError, KeyError, IndexError, InvalidOperation) as exc:
        raise InvalidClip("Could not read the source video and its duration.") from exc
    # No shell, filenames and filters fixed by this program; input audio kept when present.
    duration_to_render = min(end, duration) - start
    if duration_to_render < Decimal("0.45"):
        raise InvalidClip("Choose at least a half-second of footage.")
    with source.with_name("render-error").open("wb") as error_log:
        result = subprocess.run(
            [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-filter_threads", "2",
             *local_input, "-threads", "2", "-ss", str(start), "-i", str(source),
             "-t", str(duration_to_render), "-map", "0:v:0", "-map", "0:a:0?",
             "-vf", FILTER, "-c:v", "libx264", "-threads", "2", "-preset", "veryfast",
             "-crf", "21", "-maxrate", "7M", "-bufsize", "14M", "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-b:a", "160k", "-map_metadata", "-1", "-map_chapters", "-1",
             "-movflags", "+faststart", "-y", str(output)],
            stdout=subprocess.DEVNULL, stderr=error_log, timeout=150,
        )
    if result.returncode or not output.is_file() or not (0 < output.stat().st_size <= MAX_OUTPUT):
        raise InvalidClip("Export failed. Try a shorter clip or an MP4 source.")


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(12)
        super().setup()

    def log_message(self, _format, *args):
        # Never log filenames, local media metadata or query strings.
        return

    def headers_for(self, code, content_type, size, attachment=False):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; media-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        if attachment:
            self.send_header("Content-Disposition", 'attachment; filename="shortscraft-clip.mp4"')
        self.end_headers()

    def reply(self, code, text):
        data = text.encode()
        self.headers_for(code, "text/plain; charset=utf-8", len(data))
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get("Host") != self.server.clip_host:
            self.reply(403, "Open the loopback link printed by Clip Desk.")
            return
        entry = STATIC.get(urlsplit(self.path).path)
        if not entry:
            self.reply(404, "Not found.")
            return
        filename, mime = entry
        data = (ROOT / filename).read_bytes()
        self.headers_for(200, mime, len(data))
        self.wfile.write(data)

    def do_POST(self):
        path = urlsplit(self.path)
        if (self.headers.get("Host") != self.server.clip_host
                or self.headers.get("Origin") != self.server.clip_origin):
            self.reply(403, "Only this Clip Desk page can submit an export.")
            return
        if path.path != "/export":
            self.reply(404, "Not found.")
            return
        if self.headers.get("Content-Type") != "application/octet-stream" or self.headers.get("Transfer-Encoding"):
            self.reply(415, "Choose a local video file in Clip Desk.")
            return
        try:
            raw_size = self.headers.get("Content-Length", "")
            if not re.fullmatch(r"\d{1,10}", raw_size):
                raise InvalidClip("A file size is required.")
            size = int(raw_size)
            if not 1 <= size <= MAX_BYTES:
                self.reply(413, "Choose a file smaller than 150 MB.")
                return
            start, end = clip_range(path.query)
        except InvalidClip as error:
            self.reply(400, str(error))
            return
        if not self.server.export_slot.acquire(blocking=False):
            self.reply(429, "An export is already running. Try again when it finishes.")
            return
        try:
            with TemporaryDirectory(prefix="shortscraft-") as directory:
                source, output = Path(directory) / "source.bin", Path(directory) / "clip.mp4"
                deadline = monotonic() + 50
                with source.open("wb") as file:
                    while size:
                        if monotonic() > deadline:
                            raise TimeoutError
                        chunk = self.rfile.read(min(size, 65536))
                        if not chunk:
                            raise InvalidClip("The file did not upload completely.")
                        file.write(chunk)
                        size -= len(chunk)
                render(self.server.tools[0], self.server.tools[1], source, output, start, end)
                self.headers_for(200, "video/mp4", output.stat().st_size, attachment=True)
                with output.open("rb") as file:
                    shutil.copyfileobj(file, self.wfile)
        except InvalidClip as error:
            self.reply(422, str(error))
        except subprocess.TimeoutExpired:
            self.reply(408, "Encoding timed out. Try a shorter clip.")
        except (ConnectionError, TimeoutError):
            return
        except OSError:
            self.reply(500, "Couldn’t prepare the clip. Check available disk space.")
        finally:
            self.server.export_slot.release()


def main():
    parser = ArgumentParser(description="ShortsCraft Clip Desk (local only)")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--open", action="store_true", help="Open the editor in the default browser")
    args = parser.parse_args()
    paths = [shutil.which(tool) for tool in ("ffmpeg", "ffprobe")]
    if not all(paths):
        parser.exit(1, "FFmpeg and ffprobe must be installed and on PATH. See README.md.\n")
    try:
        with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
            server.clip_host = f"127.0.0.1:{server.server_port}"
            server.clip_origin = f"http://{server.clip_host}"
            server.tools = paths
            server.export_slot = BoundedSemaphore()
            print(f"Open {server.clip_origin}  (Ctrl+C to stop)", flush=True)
            if args.open:
                webbrowser.open(server.clip_origin)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError:
        parser.exit(1, "Could not listen on this loopback port. Try --port 8766.\n")


if __name__ == "__main__":
    main()
