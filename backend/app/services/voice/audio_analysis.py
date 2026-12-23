import re
from difflib import SequenceMatcher
from threading import Lock
from typing import Any


_model: Any | None = None
_model_lock = Lock()


def _get_model(model_name: str) -> Any:
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:
                from faster_whisper import WhisperModel

                _model = WhisperModel(model_name, device="cpu", compute_type="int8")
    return _model


def normalize_phrase(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", value.lower(), flags=re.UNICODE)).strip()


def _match_private_phrase(transcript: str, phrases: list[dict[str, str]]) -> dict[str, Any] | None:
    normalized_transcript = normalize_phrase(transcript)
    transcript_words = normalized_transcript.split()
    if not transcript_words:
        return None

    for phrase in phrases:
        phrase_text = normalize_phrase(phrase.get("phrase", ""))
        if not phrase_text:
            continue
        if re.search(rf"(?<!\w){re.escape(phrase_text)}(?!\w)", normalized_transcript):
            return {"phrase_id": phrase.get("id"), "similarity": 1.0}

        phrase_words = phrase_text.split()
        if not phrase_words:
            continue
        candidates = (
            " ".join(transcript_words[index:index + size])
            for size in range(max(1, len(phrase_words) - 1), min(len(transcript_words), len(phrase_words) + 1) + 1)
            for index in range(len(transcript_words) - size + 1)
        )
        best = max((SequenceMatcher(None, phrase_text, candidate).ratio() for candidate in candidates), default=0.0)
        if best >= 0.82:
            return {"phrase_id": phrase.get("id"), "similarity": round(best, 3)}
    return None


def analyze_audio_file(path: str, phrases: list[dict[str, str]], model_name: str) -> dict[str, Any]:
    import librosa
    import numpy as np
    from faster_whisper.audio import decode_audio

    samples = decode_audio(path, sampling_rate=16000)
    if samples.size == 0:
        raise ValueError("The uploaded audio contained no decodable samples.")

    sample_rate = 16000
    duration = float(len(samples) / sample_rate)
    if duration < 0.25:
        raise ValueError("Audio segment is too short to analyze.")

    model = _get_model(model_name)
    segments, info = model.transcribe(samples, beam_size=1, vad_filter=True)
    segments = list(segments)
    transcript = " ".join(segment.text.strip() for segment in segments).strip()
    speech_intervals = [
        (max(0.0, float(segment.start)), min(duration, float(segment.end)))
        for segment in segments
        if float(segment.end) > float(segment.start)
    ]
    speech_duration = sum(end - start for start, end in speech_intervals)
    word_count = len(transcript.split())

    frame_length = 1024
    hop_length = 256
    frame_rms = librosa.feature.rms(y=samples, frame_length=frame_length, hop_length=hop_length)[0]
    energy = float(np.sqrt(np.mean(np.square(samples))))
    energy_variation = float(np.std(frame_rms)) if frame_rms.size else 0.0

    try:
        pitch_hop = 512
        pitches = librosa.yin(samples, fmin=65, fmax=400, sr=sample_rate, frame_length=2048, hop_length=pitch_hop)
        pitch_energy = librosa.feature.rms(y=samples, frame_length=2048, hop_length=pitch_hop)[0]
        frame_count = min(len(pitches), len(pitch_energy))
        energy_floor = max(0.003, float(np.percentile(pitch_energy[:frame_count], 75)) * 0.12)
        voiced_mask = np.isfinite(pitches[:frame_count]) & (pitch_energy[:frame_count] >= energy_floor)
        voiced = pitches[:frame_count][voiced_mask]
        pitch_mean = float(np.mean(voiced)) if voiced.size else None
        pitch_variation = float(np.std(voiced)) if voiced.size else None
    except (ValueError, FloatingPointError):
        pitch_mean = None
        pitch_variation = None

    pauses = [
        max(0.0, next_start - end)
        for (_, end), (next_start, _) in zip(speech_intervals, speech_intervals[1:])
        if next_start - end >= 0.15
    ]
    phrase_match = _match_private_phrase(transcript, phrases)

    return {
        "duration_seconds": round(duration, 2),
        "transcription": {
            "processed": True,
            "language": getattr(info, "language", None),
            "word_count": word_count,
        },
        "indicators": {
            "private_phrase_detected": phrase_match is not None,
            "matched_phrase_id": phrase_match["phrase_id"] if phrase_match else None,
            "match_similarity": phrase_match["similarity"] if phrase_match else None,
            "average_pitch_hz": round(pitch_mean, 1) if pitch_mean is not None else None,
            "pitch_variation_hz": round(pitch_variation, 1) if pitch_variation is not None else None,
            "rms_energy": round(energy, 5),
            "energy_variation": round(energy_variation, 5),
            "speech_rate_words_per_second": round(word_count / speech_duration, 2) if speech_duration > 0 else 0.0,
            "average_pause_seconds": round(float(np.mean(pauses)), 2) if pauses else 0.0,
            "longest_pause_seconds": round(max(pauses), 2) if pauses else 0.0,
            "pause_count": len(pauses),
        },
    }
