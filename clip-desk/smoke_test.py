"""End-to-end loopback smoke test, using only synthetic footage."""
import json
from pathlib import Path
from subprocess import Popen, PIPE, run
import sys
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def main():
    root = Path(__file__).resolve().parent
    with TemporaryDirectory(prefix="shortscraft-test-") as directory:
        source = Path(directory) / "source.mp4"
        target = Path(directory) / "clip.mp4"
        run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-threads", "2",
             "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30",
             "-f", "lavfi", "-i", "sine=frequency=550:sample_rate=48000",
             "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(source)], check=True, timeout=20)
        with Popen([sys.executable, str(root/"server.py"), "--port", "0"], stdout=PIPE, text=True) as app:
            try:
                url = app.stdout.readline().split()[1]
                with urlopen(url, timeout=8) as result:
                    assert b"ShortsCraft" in result.read()
                def export(query, origin=url, payload=source.read_bytes()):
                    return urlopen(Request(url+"/export?"+query, data=payload, headers={
                        "Origin":origin, "Content-Type":"application/octet-stream"
                    }), timeout=30)
                for query, origin, payload, code in [
                    ("start=0&end=2", "https://example.com", b"", 403),
                    ("start=0&end=65", url, b"not a video", 400),
                    ("start=0&end=2", url, b"not a video", 422),
                    ("start=0&end=19", url, source.read_bytes(), 422),
                ]:
                    try:
                        with export(query, origin, payload): raise AssertionError("Request accepted unexpectedly")
                    except HTTPError as error:
                        assert error.code == code, (error.code, code)
                with export("start=1&end=3") as response:
                    assert response.headers["Content-Type"] == "video/mp4"
                    assert response.headers["Content-Disposition"].endswith('shortscraft-clip.mp4"')
                    target.write_bytes(response.read())
                output = run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(target)], check=True, capture_output=True, timeout=10)
                parsed = json.loads(output.stdout)
                streams = {s["codec_type"]:s for s in parsed["streams"]}
                video = streams["video"]
                assert (video["width"], video["height"], video["codec_name"]) == (720, 1280, "h264"), video
                assert streams["audio"]["codec_name"] == "aac"
                assert abs(float(parsed["format"]["duration"])-2) <= .08
                print("Pass: actual 720 × 1280 H.264/AAC export, 2 s. Invalid format, range and origin rejected.")
            finally:
                app.terminate()


if __name__ == "__main__":
    main()
