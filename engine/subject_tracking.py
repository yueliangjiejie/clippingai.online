#!/usr/bin/env python3
"""Subject-tracked 9:16 reframing for the cloud engine.

Shipsite's jobSpec asks for 9:16 with face/subject tracking at 1080p. This
module provides that with what ClippingAI can honestly do: OpenCV Haar
frontal-face detection per frame, temporally smoothed, driving the horizontal
position of a 9:16 crop window. The vertical extent is always the full frame,
so nothing is cropped away vertically.

Honest limits (stated so nothing is over-claimed):
  * Haar detects frontal faces only. Profile/occluded faces can be missed.
  * When no face is found for a frame the window holds its last position, and
    if no face is ever found the render falls back to a plain center crop.
  * It is subject *tracking* by detection, not a learned tracker or landmark
    model; it does not keep eyes on the upper third and makes no claim to.
"""
from __future__ import annotations

import os
import subprocess
from pathlib import Path

import cv2
import numpy as np

from media_tools import FFMPEG

ROOT = Path(__file__).resolve().parent

# 1080p vertical, matching the paid-lane jobSpec.
OUT_W, OUT_H = 1080, 1920

# YuNet (OpenCV DNN) handles profile and partly occluded faces that Haar misses.
# The model is small (~230 KB); when it is absent we fall back to Haar honestly.
YUNET_MODEL = Path(
    os.environ.get("AI_CUT_FACE_MODEL",
                   ROOT / "models/face_detection_yunet_2023mar.onnx")
)
YUNET_SCORE = 0.6


def speaker_turn(history, speaking):
    """Hold the full view until the same mouth leads for several detections."""
    recent = history[-5:]
    if not speaking or len(recent) < 5:
        return None
    for k in (0, 1):
        if (all(pair[k] > 5 and pair[1-k] <= 5 for pair in recent)
                and sum(pair[k] for pair in recent) > 2 * sum(pair[1-k] for pair in recent)):
            return k
    return None


def face_patch(frame, face):
    x, y, w, h = map(int, face[:4])
    roi = frame[max(0, y):y+h, max(0, x):x+w]
    if min(roi.shape[:2]) < 28:
        return None
    return cv2.cvtColor(cv2.resize(roi, (40, 40)), cv2.COLOR_BGR2GRAY)


class SubjectTracker:
    """Finds the dominant face and smooths its horizontal centre over time.

    Prefers OpenCV's YuNet detector (handles profile/occluded faces); falls back
    to Haar frontal-face detection when the YuNet model file is unavailable.
    """

    def __init__(self, smoothing: float = 0.45, detect_every: int = 2):
        self.smoothing = smoothing
        self.detect_every = max(1, detect_every)
        self.center_x: float | None = None
        self.frame_index = 0
        self.detections = 0
        self.previous = None
        self.motion = []
        self.group = False
        self.solo = False
        self.hold_group = 0
        self.group_frames = 0
        self.speaker_frames = 0
        self.detector = None
        self.backend = "none"
        if YUNET_MODEL.exists():
            try:
                self.detector = cv2.FaceDetectorYN.create(
                    str(YUNET_MODEL), "", (320, 320), YUNET_SCORE, 0.3, 50)
                self.backend = "yunet"
            except cv2.error:
                self.detector = None
        if self.detector is None:
            haar = cv2.CascadeClassifier(
                cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
            if haar.empty():
                raise RuntimeError("No usable face detector: YuNet model missing and Haar failed to load")
            self.detector = haar
            self.backend = "haar"
        self._input_size = (320, 320)

    def _pair(self, frame, faces, speaking):
        self.group = True
        if len(faces) != 2:
            self.previous = None
            self.motion.clear()
            return None
        ordered = sorted(faces, key=lambda f: f[0]+f[2]/2)
        centers = [float(f[0]+f[2]/2) for f in ordered]
        patches = [face_patch(frame, f) for f in ordered]
        old, self.previous = self.previous, (centers, patches)
        if (old is None or any(p is None for p in patches + old[1])
                or any(abs(x-y) > frame.shape[1]*.06 for x,y in zip(centers,old[0]))):
            self.motion.clear()
            return None
        motion = []
        for patch, prev in zip(patches, old[1]):
            diff = cv2.absdiff(patch, prev)
            mouth = diff[25:36, 9:31].mean()
            cheeks = diff[16:25, 4:36].mean()
            motion.append(max(0., mouth-cheeks))
        self.motion = (self.motion + [motion])[-5:]
        k = speaker_turn(self.motion, speaking)
        if k is None:
            return None
        self.solo = True
        return centers[k], float(ordered[k][2])

    def _detect(self, frame: np.ndarray, speaking: bool) -> tuple[float, float] | None:
        """Return (center_x, face_width) in source pixels, or None."""
        self.group = self.solo = False
        height, width = frame.shape[:2]
        if self.backend == "yunet":
            if self._input_size != (width, height):
                self.detector.setInputSize((width, height))
                self._input_size = (width, height)
            _, faces = self.detector.detect(frame)
            if faces is not None and len(faces) > 1:
                strong = [f for f in faces if f[-1] >= .83]
                if len(strong) >= 2:
                    return self._pair(frame, strong, speaking)
            self.previous = None
            self.motion.clear()
            if faces is None or len(faces) == 0:
                return None
            x, _y, w, _h = max(faces, key=lambda f: f[2] * f[3])[:4]
            return float(x + w / 2.0), float(w)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        scale = min(1.0, 640.0 / max(1, width))
        if scale < 1.0:
            gray = cv2.resize(gray, None, fx=scale, fy=scale)
        faces = self.detector.detectMultiScale(gray, 1.1, 5, minSize=(30, 30))
        if len(faces) > 1:
            self.group = True
            return None
        if not len(faces):
            return None
        x, _y, w, _h = max(faces, key=lambda box: box[2] * box[3]).astype(float) / scale
        return float(x + w / 2.0), float(w)

    def update(self, frame: np.ndarray, speaking: bool = False) -> float | None:
        """Return the smoothed horizontal centre (px) of the subject, if known."""
        self.frame_index += 1
        if self.frame_index % self.detect_every == 0 or self.frame_index == 1:
            found = self._detect(frame, speaking)
            if self.group:
                self.hold_group = 4
            elif self.hold_group:
                self.hold_group -= 1
                self.group = True
                found = None
            if self.group and not self.solo:
                self.center_x = None
            if found is not None:
                center, _width = found
                self.detections += 1
                if self.center_x is None or self.solo:
                    self.center_x = center
                else:
                    # Exponential smoothing keeps the window from jittering
                    # between frames while still following a moving subject.
                    self.center_x = self.center_x * (1 - self.smoothing) + center * self.smoothing
        return self.center_x

    @property
    def tracked(self) -> bool:
        return self.detections > 0


def _crop_x(center_x: float | None, frame_w: int, crop_w: int) -> int:
    if center_x is None:
        return max(0, (frame_w - crop_w) // 2)
    return int(max(0, min(frame_w - crop_w, center_x - crop_w / 2.0)))


def render_tracked(source: Path, output: Path, subtitle: Path | None,
                   start: float, end: float, *, width: int = OUT_W, height: int = OUT_H,
                   fps: int = 24, on_progress=None, fade: float = 0.0, speech=()) -> dict:
    """Re-encode [start,end] as a vertical clip whose crop follows the subject.

    Frames are sampled by FFmpeg at the requested timestamps, cropped to 9:16 around the tracked subject and
    written to a temporary silent file; audio and burned-in subtitles are then
    applied by ffmpeg. Returns a report describing what actually happened.
    """
    capture = cv2.VideoCapture(str(source))
    if not capture.isOpened():
        raise RuntimeError("source video could not be opened")
    frame_w = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    frame_h = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    capture.release()
    if frame_w <= 0 or frame_h <= 0:
        raise RuntimeError("source video has no readable dimensions")

    # A 9:16 window inside the source, using the full frame height.
    crop_h = frame_h
    crop_w = int(round(crop_h * 9 / 16))
    if crop_w > frame_w:
        crop_w = frame_w
        crop_h = int(round(crop_w * 16 / 9))
    top = max(0, (frame_h - crop_h) // 2)

    tracker = SubjectTracker()
    silent = output.with_name(output.stem + ".silent.mp4")
    writer = cv2.VideoWriter(str(silent), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    if not writer.isOpened():
        raise RuntimeError("could not create the video writer")

    duration = max(0.001, end - start)
    written = 0
    word = 0
    frames_needed = max(1, round(duration * fps))
    # Sampling by PTS keeps variable-rate and high-rate sources on the audio clock.
    decode = [FFMPEG, "-v", "error", "-nostdin", "-ss", f"{start:.6f}", "-i", str(source),
              "-map", "0:v:0", "-an", "-vf", f"fps={fps},scale={frame_w}:{frame_h}",
              "-frames:v", str(frames_needed), "-pix_fmt", "bgr24", "-f", "rawvideo", "pipe:1"]
    try:
        with subprocess.Popen(decode, stdout=subprocess.PIPE) as decoder:
            frame_size = frame_w * frame_h * 3
            for index in range(frames_needed):
                raw = decoder.stdout.read(frame_size)
                if len(raw) != frame_size:
                    break
                frame = np.frombuffer(raw, dtype=np.uint8).reshape(frame_h, frame_w, 3)
                now = start + index / fps
                while word < len(speech) and speech[word][1] < now:
                    word += 1
                speaking = word < len(speech) and speech[word][0] <= now
                center = tracker.update(frame, speaking)
                if tracker.group and not (tracker.solo and speaking) and frame_w > crop_w:
                    tracker.group_frames += 1
                    fitted_h = max(1, round(width * frame_h / frame_w))
                    pad = (height - fitted_h) // 2
                    # Fill the portrait canvas with a soft, dark extension of the shot.
                    x = (frame_w - crop_w) // 2
                    bg = cv2.resize(frame[:, x:x+crop_w], (36, 64), interpolation=cv2.INTER_AREA)
                    bg = cv2.convertScaleAbs(cv2.GaussianBlur(bg, (0, 0), 4), alpha=.55)
                    cropped = cv2.resize(bg, (width, height))
                    cropped[pad:pad+fitted_h] = cv2.resize(frame, (width, fitted_h))
                else:
                    tracker.speaker_frames += int(tracker.solo)
                    left = _crop_x(center, frame_w, crop_w)
                    cropped = frame[top:top + crop_h, left:left + crop_w]
                if cropped.size == 0:
                    break
                writer.write(cv2.resize(cropped, (width, height), interpolation=cv2.INTER_AREA))
                written += 1
                if on_progress:
                    on_progress(index / frames_needed)
        if decoder.returncode or not written or written < frames_needed - 1:
            raise RuntimeError(f"video timing mismatch: rendered {written}/{frames_needed} frames")
    except Exception:
        writer.release()
        silent.unlink(missing_ok=True)
        raise
    writer.release()

    command = [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(silent),
               "-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", str(source),
               "-map", "0:v:0", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast",
               "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
               "-movflags", "+faststart"]
    # Build the video filter chain: subtitles (if any) plus an optional edge fade.
    filters = []
    if subtitle is not None and subtitle.exists() and subtitle.stat().st_size:
        # .ass already carries its own styles (word highlight, margins, outline) at
        # the output resolution, so use it directly. Plain .srt gets a scaled default.
        fonts = "/System/Library/Fonts" if Path("/System/Library/Fonts").exists() else ""
        fontopt = f":fontsdir='{_filter_path(Path(fonts))}'" if fonts else ""
        if subtitle.suffix.lower() == ".ass":
            filters.append(f"ass='{_filter_path(subtitle)}'{fontopt}")
        else:
            fontname = "Heiti SC" if fonts else "Noto Sans CJK SC"
            size = max(24, round(height / 1920 * 56))
            filters.append(f"subtitles='{_filter_path(subtitle)}'{fontopt}"
                           f":force_style='FontName={fontname},FontSize={size},Outline=3,"
                           f"Alignment=2,MarginV={round(height * 0.06)}'")
    applied_fade = 0.0
    if fade and fade > 0:
        applied_fade = min(fade, duration / 2.0)
        if applied_fade > 0.01:
            filters.append(f"fade=t=in:st=0:d={applied_fade:.3f},"
                           f"fade=t=out:st={duration - applied_fade:.3f}:d={applied_fade:.3f}")
    if filters:
        command += ["-vf", ",".join(filters)]
    command.append(str(output))
    try:
        subprocess.run(command, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as exc:
        silent.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg failed: {exc.stderr[-600:]}") from exc
    finally:
        silent.unlink(missing_ok=True)

    if not output.exists() or output.stat().st_size == 0:
        raise RuntimeError("renderer produced no file")
    return {
        "width": width,
        "height": height,
        "frames": written,
        "subject_tracked": tracker.tracked,
        "face_detections": tracker.detections,
        "group_frames": tracker.group_frames,
        "speaker_frames": tracker.speaker_frames,
        "face_detector": tracker.backend,
        "framing": "subject_tracking" if tracker.tracked else "center_crop_fallback",
        "transition": {"fade_seconds": round(applied_fade, 3)},
    }


def _filter_path(path: Path) -> str:
    """Escape a path for use inside an ffmpeg filter argument."""
    return str(path.resolve()).replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
