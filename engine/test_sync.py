"""The flash at source second 3 must land at second 2 after a 1 s cut."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import cv2
from subject_tracking import FFMPEG, render_tracked


class SyncTest(unittest.TestCase):
    def test_tracking(self):
        with tempfile.TemporaryDirectory() as temp:
            src, result = (Path(temp) / name for name in ("source.mp4", "result.mp4"))
            for rate in ("15", "24", "30", "30000/1001", "60", "variable"):
                with self.subTest(rate=rate):
                    fps = "60" if rate == "variable" else rate
                    filters = "drawbox=c=white:t=fill:enable='gte(t,3)'"
                    if rate == "variable":
                        filters += ",select='if(lt(t,3),not(mod(n,4)),1)'"
                    subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                                    f"color=black:s=320x180:r={fps}:d=6", "-f", "lavfi",
                                    "-i", "sine=duration=6:sample_rate=48000", "-vf", filters,
                                    "-fps_mode", "vfr", "-c:v", "libx264", "-c:a", "aac", str(src)], check=True)
                    render_tracked(src, result, None, 1, 6, width=180, height=320)
                    data = json.loads(subprocess.check_output(["ffprobe", "-v", "error",
                        "-show_entries", "stream=codec_type,duration", "-of", "json", str(result)]))
                    spans = {s["codec_type"]: float(s["duration"]) for s in data["streams"]}
                    self.assertAlmostEqual(spans["video"], spans["audio"], delta=0.05)
                    self.assertAlmostEqual(spans["video"], 5, delta=0.05)
                    cap = cv2.VideoCapture(str(result))
                    try:
                        for index in range(120):
                            ok, frame = cap.read()
                            self.assertTrue(ok)
                            if frame.mean() > 150:
                                break
                        self.assertAlmostEqual(index, 48, delta=2)
                    finally:
                        cap.release()
