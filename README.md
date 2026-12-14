# SonicSync AI

**Real-time Contextual Environmental Audio Generation**

SonicSync AI is a web application designed to connect spoken context
with generated environmental sound. The intended experience is simple:
speak about a scene or environment, identify the context, and generate a
matching soundscape.

> **Project status:** This repository contains a React + TypeScript
> frontend and a Python FastAPI backend. Actual sound generation depends
> on the locally available MIRLI rendering service and the configured
> audio model. Do not interpret the interface or concept visuals as
> proof that every capability is deployed or production-ready.

## Overview

SonicSync AI explores contextual audio generation by combining:

-   A browser-based interface for recording and interacting with the
    application.
-   Vosk-based speech recognition in the backend.
-   Context-aware sound prompts.
-   Audio generation through the configured MIRLI render API.
-   A cinematic, responsive interface with animated visual elements.

## Key components

### Frontend

The frontend is built with React, TypeScript and Vite. The interface
includes a cinematic introduction, navigation, animated visual sections
and the audio-workflow interface.

The visual layer uses:

-   **Three.js** for 3D graphics.
-   **GSAP** and **ScrollTrigger** for animation sequences.
-   **Lenis** for smooth scrolling.
-   **CSS** for responsive layout, transitions and reduced-motion
    support.

### Backend

The backend uses **Python**, **FastAPI** and **Uvicorn**.

-   **Vosk** loads the English speech model from
    `backend/vosk-model-small-en-us-0.15`.
-   The WebSocket speech endpoint accepts raw mono PCM16 audio at 16
    kHz.
-   The sound-generation endpoint sends a prompt and generation settings
    to the configured MIRLI render API and returns WAV audio.

## Architecture

``` text
Browser
  |
  | React + TypeScript + Vite
  | Three.js / GSAP / Lenis
  |
  | HTTP + WebSocket
  v
FastAPI backend
  |
  +--> Vosk speech recognition
  |
  +--> MIRLI render API
          |
          v
      Audio generation model
          |
          v
       WAV response
```

## Repository structure

``` text
SonicSync-AI/
├── backend/
│   ├── main.py
│   └── vosk-model-small-en-us-0.15/
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── App.tsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.tsx
│   ├── package.json
│   └── ...
└── README.md
```

## Requirements

-   Python 3.13 (or a compatible Python version supported by the
    installed dependencies)
-   Node.js and npm
-   Git
-   The Vosk model directory at `backend/vosk-model-small-en-us-0.15`
-   A running MIRLI rendering service at the address configured in
    `backend/main.py` for sound generation

Install frontend dependencies from the frontend directory:

``` bash
cd frontend
npm install
```

Install backend dependencies using the project's Python environment and
dependency list, if provided. If the repository does not include a
backend requirements file, install the Python packages used by
`backend/main.py` in accordance with your environment rather than
assuming a requirements filename.

## Run locally

Open two terminals from the repository root.

### 1. Start the backend

``` powershell
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
cd backend
uvicorn main:app --reload
```

If your virtual environment is already active at the repository root, do
not activate it again.

Backend URLs:

-   API root: http://127.0.0.1:8000/
-   Health check: http://127.0.0.1:8000/health
-   Interactive API docs: http://127.0.0.1:8000/docs

### 2. Start the frontend

In the second terminal:

``` bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (commonly http://localhost:5173).

Keep both terminals running while using the application.

## Backend API

  -----------------------------------------------------------------------
  Method                  Path                    Purpose
  ----------------------- ----------------------- -----------------------
  `GET`                   `/`                     Backend welcome/status
                                                  response

  `GET`                   `/health`               Health status and
                                                  speech sample rate

  `WebSocket`             `/ws/transcribe`        Receives mono PCM16
                                                  audio at 16 kHz and
                                                  streams Vosk
                                                  transcription messages

  `POST`                  `/generate-sound`       Sends a sound prompt to
                                                  the configured MIRLI
                                                  render service and
                                                  returns WAV audio
  -----------------------------------------------------------------------

### Sound generation request

The `/generate-sound` endpoint accepts a JSON body with these fields:

``` json
{
  "prompt": "Forest ambience with birds singing",
  "duration_s": 5,
  "steps": 8,
  "cfg": 1
}
```

The backend validates the prompt length (3--1000 characters), duration
(greater than 0 and up to 120 seconds), steps (at least 1) and CFG
(0--3).

### Speech WebSocket format

Connect to:

``` text
ws://127.0.0.1:8000/ws/transcribe
```

The client must send raw mono PCM16 audio at a 16 kHz sample rate. The
server sends JSON messages indicating readiness, partial transcription,
final transcription or an error.

## Configuration notes

The backend currently configures the MIRLI render endpoint in
`backend/main.py`:

``` python
MIRLI_API_URL = "http://127.0.0.1:17494/api/render"
```

Make sure the rendering service is running and reachable at that address
before testing sound generation. The Vosk model directory must also
exist at the path expected by the backend.

## Troubleshooting

-   **Frontend does not load:** confirm `npm install` completed in
    `frontend`, then run `npm run dev` there.
-   **API docs do not load:** confirm the backend terminal shows Uvicorn
    running on port `8000`.
-   **Speech recognition does not start:** check microphone permission
    and ensure the client sends mono PCM16 audio at 16 kHz.
-   **Sound generation fails or times out:** confirm the MIRLI service
    is running at the configured URL and check its logs.
-   **Vosk model error:** verify that
    `backend/vosk-model-small-en-us-0.15` exists and contains the model
    files.

## Development notes

-   Keep backend audio-processing and API contracts unchanged when
    making frontend-only visual updates.
-   Run a frontend production build before committing changes:

``` bash
cd frontend
npm run build
```

-   Review changes before pushing:

``` bash
git status
git diff
git add README.md
git commit -m "Improve SonicSync AI documentation"
git push origin main
```

## Disclaimer

SonicSync AI is a development project. Performance, latency, real-time
behavior, noise suppression and model output quality depend on the
connected browser, audio hardware, backend configuration and
audio-generation service. Verify each feature in the running application
before describing it as fully implemented.

------------------------------------------------------------------------

**Repository:** https://github.com/manideepbusa-bit/SonicSync-AI
