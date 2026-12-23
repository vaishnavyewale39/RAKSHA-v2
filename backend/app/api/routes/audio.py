import json
import os
import tempfile
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.services.voice.audio_analysis import analyze_audio_file

router = APIRouter()
MAX_AUDIO_BYTES = 12 * 1024 * 1024
SUPPORTED_AUDIO_TYPES = {
    "audio/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/mp4": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/aac": ".aac",
    "application/octet-stream": ".webm",
}


@router.post("/analyze")
async def analyze_audio(
    file: UploadFile = File(...),
    phrases: str = Form("[]"),
) -> dict[str, Any]:
    content_type = (file.content_type or "application/octet-stream").split(";")[0].lower()
    suffix = SUPPORTED_AUDIO_TYPES.get(content_type)
    if suffix is None:
        raise HTTPException(status_code=415, detail="Unsupported audio type.")

    try:
        private_phrases = json.loads(phrases)
    except json.JSONDecodeError as error:
        raise HTTPException(status_code=422, detail="Phrases must be valid JSON.") from error
    if not isinstance(private_phrases, list) or any(
        not isinstance(item, dict) or not isinstance(item.get("phrase"), str)
        for item in private_phrases
    ):
        raise HTTPException(status_code=422, detail="Phrases must be a list of phrase objects.")
    if len(private_phrases) > 50 or any(len(item["phrase"]) > 160 for item in private_phrases):
        raise HTTPException(status_code=422, detail="Use no more than 50 phrases, each up to 160 characters.")

    temporary_path = None
    try:
        with tempfile.NamedTemporaryFile(prefix="silentguard-", suffix=suffix, delete=False) as audio_file:
            temporary_path = audio_file.name
            total_bytes = 0
            while chunk := await file.read(1024 * 1024):
                total_bytes += len(chunk)
                if total_bytes > MAX_AUDIO_BYTES:
                    raise HTTPException(status_code=413, detail="Audio segment exceeds the 12 MB limit.")
                audio_file.write(chunk)

        if total_bytes == 0:
            raise HTTPException(status_code=400, detail="Audio segment is empty.")

        return await run_in_threadpool(
            analyze_audio_file,
            temporary_path,
            private_phrases,
            settings.WHISPER_MODEL,
        )
    except HTTPException:
        raise
    except ImportError as error:
        raise HTTPException(
            status_code=503,
            detail="Audio analysis dependencies are missing. Install backend/requirements.txt.",
        ) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=503, detail="Audio analysis failed. Check the model and audio format.") from error
    finally:
        await file.close()
        if temporary_path and os.path.exists(temporary_path):
            os.remove(temporary_path)
