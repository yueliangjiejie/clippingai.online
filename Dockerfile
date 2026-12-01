FROM python:3.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    FFPROBE_PATH=/usr/bin/ffprobe \
    AI_CUT_DATA_DIR=/data \
    AI_CUT_ASR_MODEL=/app/models/faster-whisper-base \
    AI_CUT_FONTS_DIR=/usr/share/fonts/opentype/noto \
    AI_CUT_FONT_NAME="Noto Sans CJK SC" \
    AI_CUT_AUTH_MODE=token

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk fontconfig libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 app \
    && mkdir -p /app /data \
    && chown app:app /app /data

WORKDIR /app
COPY requirements.txt requirements-local.txt ./
RUN pip install --no-cache-dir -r requirements-local.txt

COPY --chown=app:app scripts/setup_models.py ./scripts/setup_models.py
USER app
# Public ASR weights are fetched at build time, not committed to GitHub.
RUN python scripts/setup_models.py
COPY --chown=app:app . .

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=3)" || exit 1
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080", "--workers", "1"]
