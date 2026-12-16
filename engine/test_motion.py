"""Regression checks for clips with no dialogue. No ASR download required."""
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from media_tools import FFMPEG
from motion_clips import clip_transcript, motion_candidates
import asr_engine


class MotionTest(unittest.TestCase):
    def test_non_speech_and_music(self):
        with tempfile.TemporaryDirectory() as root:
            source = Path(root) / "beats.mp4"
            subprocess.run([FFMPEG, "-v", "error", "-f", "lavfi", "-i",
                            "testsrc2=s=160x120:r=24:d=10", "-f", "lavfi", "-i",
                            r"aevalsrc=sin(2*PI*90*t)*exp(-60*mod(t\,0.5)):d=10",
                            "-c:v", "libx264", "-c:a", "aac", str(source)], check=True)
            info = {"duration": 10, "has_audio": True}
            with patch.object(asr_engine, "transcribe", side_effect=asr_engine.NoSpeech()):
                self.assertFalse(clip_transcript(source, info, root, "en")[0]["segments"])
            with patch.object(asr_engine, "transcribe", side_effect=ValueError("decoder failed")):
                with self.assertRaisesRegex(ValueError, "decoder failed"):
                    clip_transcript(source, info, root, "en")
            best = motion_candidates(source, info)[0]
            self.assertAlmostEqual(best["bpm"], 120, delta=1)
            self.assertGreater(best["activity"], 0)
            self.assertLess(best["end"]-best["start"], 10)
            info["has_audio"] = False
            self.assertIsNone(motion_candidates(source, info)[0]["bpm"])
            self.assertFalse(clip_transcript(source, info, root, "en")[0]["segments"])
