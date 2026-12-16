"""优先使用项目自带的完整 FFmpeg；允许部署环境显式覆盖。"""
import os
import shutil

if not os.environ.get("FFMPEG_PATH"):
    try:
        import imageio_ffmpeg
        os.environ["FFMPEG_PATH"] = imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        os.environ["FFMPEG_PATH"] = shutil.which("ffmpeg") or "ffmpeg"
FFMPEG = os.environ["FFMPEG_PATH"]
