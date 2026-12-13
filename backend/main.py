
import asyncio
import io
import json
import tempfile
import threading
import wave
from pathlib import Path
from urllib.request import Request as URLRequest, urlopen
from urllib.error import HTTPError, URLError

from fastapi import (
    FastAPI,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
    Request,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field
from vosk import Model, KaldiRecognizer
from faster_whisper import WhisperModel


# --------------------------------------------------
# SONICSYNC AI 3.0 BACKEND
# --------------------------------------------------

app = FastAPI(
    title="SonicSync AI",
    description="Recording-Based Contextual Environmental Audio Generation",
    version="3.0.0",
)


# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

MIRLI_API_URL = "http://127.0.0.1:17494/api/render"
AUDIO_SAMPLE_RATE = 16000
MAX_RECORDING_SIZE = 30 * 1024 * 1024

VOSK_MODEL_PATH = (
    Path(__file__).resolve().parent
    / "vosk-model-small-en-us-0.15"
)

WHISPER_MODEL_SIZE = "small"
WHISPER_DEVICE = "cpu"
WHISPER_COMPUTE_TYPE = "int8"

WHISPER_MODEL = None
WHISPER_LOCK = threading.Lock()


# --------------------------------------------------
# LOAD EXISTING VOSK MODEL
# Preserved for the old WebSocket endpoint.
# --------------------------------------------------

print("Loading Vosk compatibility model...")

if not VOSK_MODEL_PATH.is_dir():
    raise FileNotFoundError(
        f"Vosk model folder was not found: {VOSK_MODEL_PATH}"
    )

VOSK_MODEL = Model(str(VOSK_MODEL_PATH))

print("Vosk compatibility model loaded!")


# --------------------------------------------------
# WHISPER MODEL
# Loaded only when the first recording is transcribed.
# --------------------------------------------------

def get_whisper_model():

    global WHISPER_MODEL

    if WHISPER_MODEL is None:

        with WHISPER_LOCK:

            if WHISPER_MODEL is None:

                print(
                    "Loading Whisper Small model. "
                    "The first download may take some time..."
                )

                WHISPER_MODEL = WhisperModel(
                    WHISPER_MODEL_SIZE,
                    device=WHISPER_DEVICE,
                    compute_type=WHISPER_COMPUTE_TYPE,
                )

                print("Whisper Small model loaded successfully!")

    return WHISPER_MODEL


# --------------------------------------------------
# CORS
# --------------------------------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# REQUEST MODEL
# --------------------------------------------------

class SoundRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=1000)
    duration_s: float = Field(default=5, gt=0, le=120)
    steps: int = Field(default=8, ge=1)
    cfg: float = Field(default=1, ge=0, le=3)


# --------------------------------------------------
# BASIC ENDPOINTS
# --------------------------------------------------

@app.get("/")
def home():

    return {
        "message": "Welcome to SonicSync AI 3.0!",
        "status": "Backend is running",
        "speech_recognition": "faster-whisper",
        "recording_transcription": "Available",
        "sound_generation": "Mirli",
    }


@app.get("/health")
def health():

    return {
        "status": "healthy",
        "whisper": (
            "ready" if WHISPER_MODEL is not None
            else "installed_not_loaded"
        ),
        "legacy_vosk": "ready",
        "sample_rate": AUDIO_SAMPLE_RATE,
        "version": "3.0.0",
    }


# --------------------------------------------------
# EXISTING VOSK WEBSOCKET
# Preserved for compatibility with the old workflow.
# --------------------------------------------------

@app.websocket("/ws/transcribe")
async def transcribe_audio(websocket: WebSocket):

    await websocket.accept()

    recognizer = KaldiRecognizer(
        VOSK_MODEL,
        AUDIO_SAMPLE_RATE,
    )

    recognizer.SetWords(True)

    print("Vosk WebSocket client connected.")

    try:

        await websocket.send_json({
            "type": "ready",
            "message": "Vosk compatibility service is ready.",
            "sample_rate": AUDIO_SAMPLE_RATE,
            "audio_format": "mono PCM16",
        })

        while True:

            audio_chunk = await websocket.receive_bytes()

            if not audio_chunk:
                continue

            is_final = await asyncio.to_thread(
                recognizer.AcceptWaveform,
                audio_chunk,
            )

            if is_final:

                result = await asyncio.to_thread(
                    recognizer.Result
                )

                result_data = json.loads(result)

                transcript = result_data.get(
                    "text", ""
                ).strip()

                if transcript:

                    await websocket.send_json({
                        "type": "final",
                        "text": transcript,
                    })

            else:

                result = await asyncio.to_thread(
                    recognizer.PartialResult
                )

                result_data = json.loads(result)

                partial_transcript = result_data.get(
                    "partial", ""
                ).strip()

                await websocket.send_json({
                    "type": "partial",
                    "text": partial_transcript,
                })

    except WebSocketDisconnect:

        print("Vosk WebSocket client disconnected.")

    except Exception as error:

        print(f"Vosk recognition error: {error}")

        try:

            await websocket.send_json({
                "type": "error",
                "message": "Speech recognition failed.",
            })

        except Exception:
            pass


# --------------------------------------------------
# WHISPER RECORDING TRANSCRIPTION
# --------------------------------------------------

def transcribe_wav_recording(audio_data: bytes):

    temporary_path = None

    try:

        # Confirm that the uploaded recording is a valid WAV.
        with wave.open(
            io.BytesIO(audio_data),
            "rb",
        ) as wav_file:

            if wav_file.getnframes() == 0:
                raise ValueError("The recording contains no audio.")

        # Create a temporary WAV file for Whisper.
        with tempfile.NamedTemporaryFile(
            suffix=".wav",
            delete=False,
        ) as temporary_file:

            temporary_file.write(audio_data)
            temporary_path = temporary_file.name

        # Load Whisper only when required.
        model = get_whisper_model()

        # Transcribe the complete recording.
        segments, info = model.transcribe(
            temporary_path,
            language="en",
            beam_size=5,
            vad_filter=True,
            condition_on_previous_text=False,
        )

        transcript_parts = []

        for segment in segments:

            text = segment.text.strip()

            if text:
                transcript_parts.append(text)

        transcript = " ".join(transcript_parts).strip()

        return {
            "transcript": transcript,
            "status": "success",
            "engine": "faster-whisper",
            "model": WHISPER_MODEL_SIZE,
            "language": info.language,
            "language_probability": round(
                info.language_probability, 4
            ),
        }

    except (wave.Error, EOFError) as error:

        raise ValueError(
            "Invalid or corrupted WAV recording."
        ) from error

    finally:

        if temporary_path:

            try:
                Path(temporary_path).unlink(missing_ok=True)
            except OSError:
                pass


@app.post("/transcribe-recording")
async def transcribe_recording(request: Request):

    audio_data = await request.body()

    if not audio_data:

        raise HTTPException(
            status_code=400,
            detail="No audio recording was received.",
        )

    if len(audio_data) > MAX_RECORDING_SIZE:

        raise HTTPException(
            status_code=413,
            detail="Recording exceeds the 30 MB limit.",
        )

    try:

        result = await asyncio.to_thread(
            transcribe_wav_recording,
            audio_data,
        )

        return result

    except ValueError as error:

        raise HTTPException(
            status_code=400,
            detail=str(error),
        ) from error

    except Exception as error:

        print(f"Whisper transcription error: {error}")

        raise HTTPException(
            status_code=500,
            detail=(
                "Whisper could not transcribe this recording. "
                "Check the backend terminal for details."
            ),
        ) from error


# --------------------------------------------------
# AI ENVIRONMENTAL SOUND GENERATION - MIRLI
# --------------------------------------------------

@app.post("/generate-sound")
def generate_sound(request: SoundRequest):

    payload = {
        "model": "audiocpp-stable-audio-3-sfx",
        "prompt": request.prompt,
        "duration_s": request.duration_s,
        "steps": request.steps,
        "cfg": request.cfg,
    }

    try:

        request_data = json.dumps(
            payload
        ).encode("utf-8")

        mirli_request = URLRequest(
            MIRLI_API_URL,
            data=request_data,
            headers={
                "Content-Type": "application/json"
            },
            method="POST",
        )

        with urlopen(
            mirli_request,
            timeout=300,
        ) as result:

            audio_data = result.read()

            if not audio_data:

                raise HTTPException(
                    status_code=502,
                    detail="Mirli returned empty audio.",
                )

            return Response(
                content=audio_data,
                media_type="audio/wav",
                headers={
                    "Content-Disposition":
                    'inline; filename="sonicsync-generated.wav"'
                },
            )

    except HTTPError as error:

        error_details = error.read().decode(
            "utf-8",
            errors="replace",
        )

        raise HTTPException(
            status_code=502,
            detail=f"Mirli API error: {error_details}",
        ) from error

    except URLError as error:

        raise HTTPException(
            status_code=503,
            detail=f"Cannot connect to Mirli: {error.reason}",
        ) from error

    except TimeoutError as error:

        raise HTTPException(
            status_code=504,
            detail="AI sound generation timed out.",
        ) from error
