# SonicSync AI 🎧
### Real-Time Contextual Audio Generation Using AI

SonicSync AI is an AI-powered audio application that converts spoken context into environmental soundscapes. It transcribes recorded speech, identifies environmental contexts, generates matching ambient sounds, and combines them with the original voice into a single audio output.

## 🚀 Project Overview

Imagine speaking about a forest and hearing birds chirping, wind blowing, and other forest ambience alongside your voice.

SonicSync AI aims to make this possible by combining speech recognition, contextual understanding, AI sound generation, and audio mixing.

## ✨ Key Features

- **Speech Recording:** Record voice directly through the browser.
- **Noise Suppression:** Optional microphone noise suppression.
- **Speech-to-Text:** Transcribe recordings using Whisper.
- **Context Detection:** Identify environmental contexts from spoken content.
- **AI Sound Generation:** Generate contextual environmental sounds.
- **Audio Mixing:** Combine original speech and generated ambience.
- **Final Audio Export:** Produce a downloadable WAV audio file.

## 🌍 Supported Context Categories

1. Forest
2. Birds
3. Dog
4. Rain
5. Ocean
6. Traffic
7. Wind
8. Water
9. Fire
10. Train
11. City
12. Farm

## 🛠️ Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Python, FastAPI |
| Speech Recognition | Faster-Whisper |
| Sound Generation | Stability AI Stable Audio through Mirli |
| Audio Processing | Web Audio API |
| Noise Suppression | RNNoise WASM |
| Development Tools | VS Code, Git, GitHub |

## 🏗️ System Architecture

```text
User
  |
  v
React Frontend
  |
  v
Voice Recording
  |
  v
Noise Suppression
  |
  v
FastAPI Backend
  |
  v
Whisper Speech Transcription
  |
  v
Context Detection
  |
  v
Mirli AI Sound Generation
  |
  v
Audio Mixing
  |
  v
Final WAV Audio Output
```

## ⚙️ Project Structure

```text
SonicSync-AI/
│
├── backend/
│   └── main.py
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── App.tsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
│
├── .gitignore
└── README.md
```

## 💻 Installation and Setup

### Prerequisites

- Python 3.13
- Node.js and npm
- Git
- Mirli local sound-generation service
- Compatible AI sound-generation model

### 1. Clone the Repository

```bash
git clone https://github.com/manideepbusa-bit/SonicSync-AI.git
cd SonicSync-AI
```

### 2. Backend Setup

Create and activate a Python virtual environment:

```cmd
python -m venv .venv
.venv\Scripts\activate
```

Install the required backend dependencies according to the backend imports and configuration.

Start the backend:

```cmd
uvicorn backend.main:app --reload --reload-dir backend
```

Backend address:

`http://127.0.0.1:8000`

### 3. Frontend Setup

Open another terminal:

```cmd
cd frontend
npm install
npm run dev
```

Frontend address:

`http://localhost:5173`

### 4. Sound Generation Service

Start the Mirli local service and ensure its rendering API is available at:

`http://127.0.0.1:17494/api/render`

The backend uses this service for environmental sound generation.

## 🔄 Application Workflow

1. The user records speech through the application.
2. Noise suppression can be enabled or disabled.
3. The recorded audio is sent to the backend.
4. Whisper converts speech into text.
5. The application identifies relevant environmental contexts.
6. Mirli generates the corresponding environmental ambience.
7. The original voice and generated ambience are mixed.
8. The final audio is exported as a WAV file.

## 🎯 Project Objective

The objective of SonicSync AI is to explore how artificial intelligence can connect human speech with contextual environmental audio generation.

Potential applications include:

- Immersive storytelling
- Audio content creation
- Educational experiences
- Interactive media
- Creative sound design

## 🚧 Current Development Status

SonicSync AI is an ongoing development project. Features and integrations are being tested and improved.

The application currently follows a recorded-audio processing workflow