# RAKSHA audio-analysis MVP

The dashboard records short audio segments only after microphone permission is granted. It sends each segment to FastAPI for transcription, private-phrase matching, pitch, RMS energy, speech-rate, and pause measurements. The transcript and phrase text are processed in memory and are not included in the API response. Audio is written to a temporary backend file and deleted when analysis finishes.

## Run the audio-analysis API

From `backend/`, create and activate a Python 3.12+ virtual environment, then install dependencies:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

The first analysis downloads the configured faster-whisper model (default: `base`) and may take longer than later requests. Set `WHISPER_MODEL` and `FRONTEND_ORIGINS` in the environment to change the model or allowed frontend origins.

## Run the frontend

From `frontend/`:

```powershell
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and set `VITE_API_URL` if FastAPI is not at `http://localhost:8000`.

## Run the alert server

The existing Express alert server is separate from FastAPI. If you want contact dispatch, run it from `backend/` in another terminal with `npm install` and `npm start` (port 3000). Provider credentials belong in `backend/.env`; never commit that file. The SOS demo stays local and never calls the dispatch server.

## Privacy and limits

- The browser captures eight-second segments in memory and uploads them while monitoring is on. Stopping monitoring stops capture and aborts the browser request.
- FastAPI deletes its temporary upload file after analysis, including on errors. It does not store transcripts, phrases, or extracted features in a database.
- Private phrases, contacts, and sensitivity are saved in browser `localStorage`; this is local to the browser profile and is not encrypted.
- The dashboard displays extracted measurements, not the transcript. Metrics do not compare against a personal baseline yet and must not be treated as a distress diagnosis.
- Browser audio support, network connectivity, CPU speed, and the first model download affect availability and response time.
