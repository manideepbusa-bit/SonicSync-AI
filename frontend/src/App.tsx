import { useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import * as THREE from 'three'
import { loadRnnoise, RnnoiseWorkletNode } from '@sapphi-red/web-noise-suppressor'
import rnnoiseWorkletPath from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url'
import rnnoiseWasmPath from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url'
import rnnoiseWasmSimdPath from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url'
import './App.css'

gsap.registerPlugin(ScrollTrigger)

type ContextResult = { name: string; confidence: number; matchedWords: string[] }
const contextKeywords: Record<string, string[]> = {
  Forest: ['forest', 'woods', 'jungle', 'trees', 'woodland'], Birds: ['bird', 'birds', 'singing', 'chirping', 'tweeting'],
  Dog: ['dog', 'dogs', 'puppy', 'barking', 'bark'], Rain: ['rain', 'raining', 'rainfall', 'thunderstorm', 'drizzle'],
  Ocean: ['ocean', 'sea', 'waves', 'beach', 'seaside'], Traffic: ['traffic', 'cars', 'car', 'vehicles', 'highway', 'road'],
  Wind: ['wind', 'windy', 'breeze', 'blowing'], Water: ['river', 'waterfall', 'stream', 'flowing water'],
  Fire: ['fire', 'fireplace', 'flames', 'burning', 'campfire'], Train: ['train', 'railway', 'locomotive', 'station'],
  City: ['city', 'street', 'crowd', 'people', 'urban'], Farm: ['farm', 'cows', 'cow', 'sheep', 'chicken', 'rooster'],
}
const soundPrompts: Record<string, string> = {
  Forest: 'Peaceful forest ambience, gentle wind through tall trees, rustling leaves and distant wildlife.',
  Birds: 'Multiple natural birds chirping and singing at different distances outdoors.', Dog: 'A dog barking naturally in an outdoor environment.',
  Rain: 'Steady natural rainfall on leaves and ground with distant gentle thunder.', Ocean: 'Ocean waves rolling onto a beach with a soft coastal breeze.',
  Traffic: 'Urban traffic with cars passing, distant engines and street ambience.', Wind: 'Natural wind blowing through trees with gentle rustling leaves.',
  Water: 'A flowing river with gentle water movement and small splashes.', Fire: 'A campfire with realistic crackling flames and occasional small pops.',
  Train: 'A moving train with rhythmic railway sounds and distant station ambience.', City: 'A busy city street with distant people, footsteps and urban sounds.',
  Farm: 'A peaceful farm with distant cows, chickens and rooster calls.',
}
const icons: Record<string, string> = { Forest: '✳', Birds: '⌁', Dog: '◉', Rain: '⁙', Ocean: '≈', Traffic: '↗', Wind: '〰', Water: '⌇', Fire: '♨', Train: '⇢', City: '▦', Farm: '✺' }

function detectContexts(text: string): ContextResult[] {
  const normalized = text.toLowerCase()
  const words: string[] = normalized.match(/[a-z]+/g) ?? []
  const entries = Object.entries(contextKeywords) as [string, string[]][]

  return entries
    .map(([name, keywords]) => {
      const matchedWords = keywords.filter((word: string) =>
        word.includes(' ') ? normalized.includes(word) : words.includes(word)
      )
      return {
        name,
        matchedWords,
        confidence: matchedWords.length
          ? Math.min(95, 65 + (matchedWords.length - 1) * 15)
          : 0,
      }
    })
    .filter(item => item.matchedWords.length > 0)
    .sort((a, b) => b.confidence - a.confidence)
}
function makeWavBlob(buffer: AudioBuffer): Blob {
  const channels = Math.min(2, buffer.numberOfChannels), frames = buffer.length, bytes = 2, length = frames * channels * bytes
  const output = new ArrayBuffer(44 + length), view = new DataView(output)
  const write = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)) }
  write(0, 'RIFF'); view.setUint32(4, 36 + length, true); write(8, 'WAVE'); write(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * bytes, true)
  view.setUint16(32, channels * bytes, true); view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, length, true)
  const data = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel)); let offset = 44
  for (let frame = 0; frame < frames; frame++) for (let channel = 0; channel < channels; channel++) {
    const sample = Math.max(-1, Math.min(1, data[channel][frame])); view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true); offset += 2
  }
  return new Blob([output], { type: 'audio/wav' })
}
async function mixAudio(voice: AudioBuffer, ambienceBlob: Blob, voiceVolume: number, ambienceVolume: number): Promise<Blob> {
  const context = new AudioContext()
  try {
    const ambience = await context.decodeAudioData(await ambienceBlob.arrayBuffer())
    const channels = Math.max(1, Math.min(2, voice.numberOfChannels))
    const offline = new OfflineAudioContext(channels, voice.length, voice.sampleRate)
    const voiceNode = offline.createBufferSource(); voiceNode.buffer = voice
    const voiceGain = offline.createGain(); voiceGain.gain.value = voiceVolume / 100
    voiceNode.connect(voiceGain).connect(offline.destination); voiceNode.start(0)
    const ambienceNode = offline.createBufferSource(); ambienceNode.buffer = ambience; ambienceNode.loop = true
    const ambienceGain = offline.createGain(); ambienceGain.gain.value = ambienceVolume / 100
    ambienceNode.connect(ambienceGain).connect(offline.destination); ambienceNode.start(0)
    return makeWavBlob(await offline.startRendering())
  } finally { await context.close() }
}
function formatTime(seconds: number) { return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}` }

function ThreeHero() {
  const mountRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = mountRef.current
    if (!host) return
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100)
    camera.position.z = 6
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.setSize(host.clientWidth, host.clientHeight)
    renderer.setClearColor(0x000000, 0); host.appendChild(renderer.domElement)
    const group = new THREE.Group(); scene.add(group)
    const geometry = new THREE.TorusKnotGeometry(1.25, 0.28, 180, 24, 2, 5)
    const material = new THREE.MeshStandardMaterial({ color: 0xd5ff3f, metalness: 0.72, roughness: 0.24, wireframe: true })
    const knot = new THREE.Mesh(geometry, material); group.add(knot)
    const glow = new THREE.PointLight(0xd5ff3f, 22, 12); glow.position.set(2, 2, 3); scene.add(glow)
    scene.add(new THREE.AmbientLight(0xffffff, 1.1))
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.008, 8, 160), new THREE.MeshBasicMaterial({ color: 0x8ea83c, transparent: true, opacity: 0.6 }))
    ring.rotation.x = 1.05; group.add(ring)
    let frame = 0, raf = 0
    const resize = () => { if (!host) return; const w = host.clientWidth, h = host.clientHeight; camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix(); renderer.setSize(w, h) }
    const animate = () => { frame += 0.004; group.rotation.y = frame * 0.65; group.rotation.x = Math.sin(frame) * 0.18; knot.rotation.z = frame * 0.25; renderer.render(scene, camera); raf = requestAnimationFrame(animate) }
    const observer = new ResizeObserver(resize); observer.observe(host); animate()
    return () => { cancelAnimationFrame(raf); observer.disconnect(); geometry.dispose(); material.dispose(); renderer.dispose(); host.removeChild(renderer.domElement) }
  }, [])
  return <div className="three-hero" ref={mountRef} aria-label="Animated three dimensional audio sculpture" />
}
function Waveform({ active = false }: { active?: boolean }) {
  return <div className={`waveform ${active ? 'waveform-active' : ''}`} aria-hidden="true">{Array.from({ length: 48 }, (_, i) => <span key={i} style={{ '--bar': `${16 + ((i * 19) % 78)}%`, '--delay': `${(i % 11) * -0.1}s` } as React.CSSProperties} />)}</div>
}

export default function App() {
  const [noiseSuppression, setNoiseSuppression] = useState(true), [isRecording, setIsRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0), [status, setStatus] = useState('Studio standing by')
  const [noiseEngineStatus, setNoiseEngineStatus] = useState('BROWSER FILTER READY')
  const [error, setError] = useState(''), [transcript, setTranscript] = useState(''), [contexts, setContexts] = useState<ContextResult[]>([])
  const [selectedContexts, setSelectedContexts] = useState<string[]>([]), [soundPrompt, setSoundPrompt] = useState('')
  const [isTranscribing, setIsTranscribing] = useState(false), [isGenerating, setIsGenerating] = useState(false)
  const [generationStatus, setGenerationStatus] = useState(''), [voiceVolume, setVoiceVolume] = useState(100), [ambienceVolume, setAmbienceVolume] = useState(18)
  const [recordingUrl, setRecordingUrl] = useState(''), [ambienceUrl, setAmbienceUrl] = useState(''), [finalUrl, setFinalUrl] = useState(''), [finalReady, setFinalReady] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null), streamRef = useRef<MediaStream | null>(null), chunksRef = useRef<Blob[]>([])
  const originalBlobRef = useRef<Blob | null>(null), originalBufferRef = useRef<AudioBuffer | null>(null), ambienceBlobRef = useRef<Blob | null>(null)
  const timerRef = useRef<number | null>(null), startTimeRef = useRef(0)
  const noiseContextRef = useRef<AudioContext | null>(null)
  const noiseSourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const rnnoiseRef = useRef<RnnoiseWorkletNode | null>(null)
  const processedStreamRef = useRef<MediaStream | null>(null)

  useEffect(() => {
    const lenis = new Lenis({ lerp: 0.085, smoothWheel: true })
    let raf = 0
    const tick = (time: number) => { lenis.raf(time); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    lenis.on('scroll', ScrollTrigger.update)
    gsap.ticker.lagSmoothing(0)
    const ctx = gsap.context(() => {
      gsap.from('.hero-copy > *', { y: 28, opacity: 0, duration: 0.85, stagger: 0.1, ease: 'power3.out', delay: 0.15 })
      gsap.from('.hero-visual', { opacity: 0, scale: 0.88, duration: 1.2, ease: 'power3.out', delay: 0.25 })

      // Cinematic scroll choreography: the opening drifts away as the story takes over.
      gsap.to('.hero-copy', { yPercent: -18, opacity: 0.25, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 1 } })
      gsap.to('.hero-visual', { yPercent: 22, scale: 1.12, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 1 } })

      const storyPanels = gsap.utils.toArray<HTMLElement>('.story-panel')
      if (storyPanels.length > 1) {
        gsap.set(storyPanels.slice(1), { autoAlpha: 0, y: 70, scale: 0.97 })
        const storyTimeline = gsap.timeline({
          scrollTrigger: {
            trigger: '.story-sequence', start: 'top top', end: `+=${storyPanels.length * 95}%`,
            pin: true, scrub: 1, anticipatePin: 1,
          },
        })
        storyPanels.slice(1).forEach((panel, index) => {
          storyTimeline.to(storyPanels[index], { autoAlpha: 0, y: -55, scale: 0.97, duration: 1 }, index)
            .fromTo(panel, { autoAlpha: 0, y: 70, scale: 0.97 }, { autoAlpha: 1, y: 0, scale: 1, duration: 1 }, index + 0.18)
        })
      }

      gsap.utils.toArray<HTMLElement>('.reveal').forEach(el => gsap.from(el, { y: 42, opacity: 0, duration: 0.85, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 86%' } }))
      gsap.utils.toArray<HTMLElement>('.process-row > div').forEach((el, index) => gsap.from(el, { y: 28, opacity: 0, duration: 0.65, delay: index * 0.06, ease: 'power2.out', scrollTrigger: { trigger: '.process-row', start: 'top 82%' } }))
    })
    return () => { cancelAnimationFrame(raf); lenis.destroy(); ctx.revert(); ScrollTrigger.getAll().forEach(trigger => trigger.kill()) }
  }, [])
  useEffect(() => () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current)
    streamRef.current?.getTracks().forEach(track => track.stop())
    processedStreamRef.current?.getTracks().forEach(track => track.stop())
    noiseSourceRef.current?.disconnect()
    rnnoiseRef.current?.disconnect()
    if (noiseContextRef.current && noiseContextRef.current.state !== 'closed') void noiseContextRef.current.close()
  }, [])

  async function startRecording() {
    setError(''); setTranscript(''); setContexts([]); setSelectedContexts([]); setGenerationStatus(''); setFinalReady(false); setStatus('Requesting microphone access…')
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone recording is unavailable. Open this app in Chrome or Edge using localhost.')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression, echoCancellation: true, autoGainControl: true } })
      streamRef.current = stream
      let captureStream = stream

      // RNNoise neural denoising runs locally in an AudioWorklet. If setup fails,
      // recording safely falls back to the browser microphone filters above.
      if (noiseSuppression) {
        try {
          setNoiseEngineStatus('STARTING RNNOISE…')
          const context = new AudioContext()
          await context.audioWorklet.addModule(rnnoiseWorkletPath)
          const wasmBinary = await loadRnnoise({ url: rnnoiseWasmPath, simdUrl: rnnoiseWasmSimdPath })
          const source = context.createMediaStreamSource(stream)
          const denoiser = new RnnoiseWorkletNode(context, { wasmBinary, maxChannels: 1 })
          const destination = context.createMediaStreamDestination()
          source.connect(denoiser)
          denoiser.connect(destination)
          await context.resume()
          noiseContextRef.current = context
          noiseSourceRef.current = source
          rnnoiseRef.current = denoiser
          processedStreamRef.current = destination.stream
          captureStream = destination.stream
          setNoiseEngineStatus('RNNOISE AI + BROWSER FILTER ACTIVE')
        } catch (noiseError) {
          console.warn('RNNoise could not start; using browser noise suppression:', noiseError)
          setNoiseEngineStatus('BROWSER FILTER ACTIVE · RNNOISE UNAVAILABLE')
          if (noiseContextRef.current && noiseContextRef.current.state !== 'closed') await noiseContextRef.current.close()
          noiseContextRef.current = null
          noiseSourceRef.current?.disconnect(); noiseSourceRef.current = null
          rnnoiseRef.current?.disconnect(); rnnoiseRef.current = null
          processedStreamRef.current?.getTracks().forEach(track => track.stop()); processedStreamRef.current = null
          captureStream = stream
        }
      } else {
        setNoiseEngineStatus('NOISE FILTERS OFF')
      }

      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type))
      const recorder = mime ? new MediaRecorder(captureStream, { mimeType: mime }) : new MediaRecorder(captureStream)
      chunksRef.current = []
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data) }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' }); originalBlobRef.current = blob
        const url = URL.createObjectURL(blob); setRecordingUrl(previous => { if (previous) URL.revokeObjectURL(previous); return url })
        streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null
        processedStreamRef.current?.getTracks().forEach(track => track.stop()); processedStreamRef.current = null
        noiseSourceRef.current?.disconnect(); noiseSourceRef.current = null
        rnnoiseRef.current?.disconnect(); rnnoiseRef.current = null
        if (noiseContextRef.current && noiseContextRef.current.state !== 'closed') void noiseContextRef.current.close()
        noiseContextRef.current = null
        setStatus('Recording captured. Ready for transcription.')
      }
      recorderRef.current = recorder; recorder.start(250); startTimeRef.current = Date.now(); setRecordingSeconds(0)
      timerRef.current = window.setInterval(() => { const elapsed = Math.floor((Date.now() - startTimeRef.current) / 1000); setRecordingSeconds(elapsed); if (elapsed >= 120) stopRecording() }, 250)
      setIsRecording(true); setStatus('Capturing your voice…')
    } catch (err) {
      setStatus('Microphone unavailable'); setError(err instanceof Error ? err.message : 'Could not access your microphone.')
      streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null
      processedStreamRef.current?.getTracks().forEach(track => track.stop()); processedStreamRef.current = null
      if (noiseContextRef.current && noiseContextRef.current.state !== 'closed') await noiseContextRef.current.close()
      noiseContextRef.current = null
    }
  }
  function stopRecording() {
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop()
    setIsRecording(false)
  }
  async function transcribeRecording() {
    if (!originalBlobRef.current) { setError('Record your speech first.'); return }
    setError(''); setIsTranscribing(true); setStatus('Preparing recording for speech recognition…')
    try {
      const context = new AudioContext(); let decoded: AudioBuffer
      try { decoded = await context.decodeAudioData(await originalBlobRef.current.arrayBuffer()) } finally { await context.close() }
      originalBufferRef.current = decoded
      const rate = 16000, offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate), source = offline.createBufferSource()
      source.buffer = decoded; source.connect(offline.destination); source.start(0)
      const wav = makeWavBlob(await offline.startRendering())
      const response = await fetch('http://127.0.0.1:8000/transcribe-recording', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav })
      if (!response.ok) throw new Error(`Transcription failed (${response.status}): ${await response.text()}`)
      const result = await response.json() as { transcript?: string }, text = (result.transcript || '').trim()
      setTranscript(text); const detected = detectContexts(text); setContexts(detected); setSelectedContexts(detected.map(item => item.name))
      setStatus(text ? 'Speech understood. Review your detected sound worlds.' : 'No speech was recognized.')
      if (!text) setError('No speech was recognized. Try speaking clearly and recording again.')
    } catch (err) { console.error(err); setStatus('Transcription failed'); setError(err instanceof Error ? err.message : 'Could not transcribe this recording.') } finally { setIsTranscribing(false) }
  }
  function toggleContext(name: string) { setSelectedContexts(prev => prev.includes(name) ? prev.filter(item => item !== name) : [...prev, name]) }
  async function generateAndMix() {
    if (!originalBufferRef.current) { setError('Record and transcribe your speech before generating ambience.'); return }
    const descriptions = selectedContexts.map(name => soundPrompts[name]).filter(Boolean)
    const prompt = soundPrompt.trim() || ['Create one coherent, realistic environmental soundscape.', 'Combine these environmental elements naturally:', descriptions.join(' '), 'Natural ambience only, no music and no speech.'].join(' ')
    if (!prompt.trim() || (!soundPrompt.trim() && selectedContexts.length === 0)) { setError('Select at least one detected environment or enter a sound description.'); return }
    setError(''); setIsGenerating(true); setFinalReady(false); setGenerationStatus('Connecting to the sound generation engine…')
    try {
      const response = await fetch('http://127.0.0.1:8000/generate-sound', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, duration_s: 5, steps: 8, cfg: 1 }) })
      if (!response.ok) throw new Error(`Sound generation failed (${response.status}): ${await response.text()}`)
      const ambience = await response.blob(); if (!ambience.size) throw new Error('The sound engine returned an empty audio file.')
      ambienceBlobRef.current = ambience; const ambienceObjectUrl = URL.createObjectURL(ambience)
      setAmbienceUrl(previous => { if (previous) URL.revokeObjectURL(previous); return ambienceObjectUrl })
      setGenerationStatus('Soundscape created. Blending it beneath your original voice…')
      const mixed = await mixAudio(originalBufferRef.current, ambience, voiceVolume, ambienceVolume), url = URL.createObjectURL(mixed)
      setFinalUrl(previous => { if (previous) URL.revokeObjectURL(previous); return url }); setFinalReady(true); setGenerationStatus('Your soundscape is ready.'); setStatus('SonicSync processing complete')
    } catch (err) { console.error(err); setGenerationStatus('Generation or mixing needs attention.'); setError(err instanceof Error ? err.message : 'Could not generate and mix the environmental audio.') } finally { setIsGenerating(false) }
  }
  async function rebuildMix() {
    if (!originalBufferRef.current || !ambienceBlobRef.current) return
    setError(''); setGenerationStatus('Updating your audio balance…')
    try { const mixed = await mixAudio(originalBufferRef.current, ambienceBlobRef.current, voiceVolume, ambienceVolume), url = URL.createObjectURL(mixed); setFinalUrl(previous => { if (previous) URL.revokeObjectURL(previous); return url }); setFinalReady(true); setGenerationStatus('Mix updated.') }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not update the mix.') }
  }

  return <main className="site-shell" id="top">
    <div className="cinematic-intro" aria-hidden="true">
      <div className="intro-slab intro-slab-a" />
      <div className="intro-slab intro-slab-b" />
      <div className="intro-slab intro-slab-c" />
      <div className="intro-slab intro-slab-d" />
      <div className="intro-center">
        <span className="intro-kicker">AN INTELLIGENT AUDIO EXPERIENCE</span>
        <strong>SONIC<span>SYNC</span></strong>
        <small>YOUR VOICE. YOUR WORLD. YOUR SOUND.</small>
      </div>
      <span className="intro-counter">SS—001 / 2026</span>
    </div>
    <header className="topbar"><a className="brand" href="#top"><span className="brand-mark"><i /><i /><i /><i /></span><span>SONICSYNC<sup>®</sup><small>INTELLIGENT AUDIO STUDIO</small></span></a><nav className="nav-pills"><a className="nav-pill" href="#vision">VISION <span>↘</span></a><a className="nav-pill" href="#studio">STUDIO <span>↘</span></a><a className="nav-pill" href="#technology">TECH <span>↘</span></a></nav><a className="nav-cta nav-cta-3d" href="#studio"><span className="nav-cta-orb">✳</span> ENTER STUDIO <b>↗</b></a></header>
    <section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="pulse" /> REALITY, REIMAGINED THROUGH SOUND</div><h1>GIVE YOUR<br /><em>STORY</em> A<br />SOUND.</h1><p>Your words create a world. SonicSync listens, understands the scene, and builds an immersive soundscape around your voice.</p><div className="hero-actions"><a className="button lime-button" href="#studio">START CREATING <b>↗</b></a><a className="quiet-link" href="#vision">EXPLORE THE EXPERIENCE ↓</a></div><div className="hero-caption"><span>01 / 04</span><i /> CONTEXTUAL AUDIO GENERATION</div></div><div className="hero-visual"><div className="visual-grid" /><div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" /><ThreeHero /><div className="visual-label label-top"><span className="pulse" /> AUDIO INTELLIGENCE <b>ACTIVE</b></div><div className="visual-label label-bottom">SOUND IS A NEW DIMENSION <b>↗</b></div><div className="visual-coord">SS—001 / 2026</div></div><div className="hero-scroll">SCROLL TO EXPLORE <span /></div></section>
    <section className="story-sequence" id="experience" aria-label="The SonicSync experience">
      <div className="story-noise" />
      <div className="story-topline"><span>THE SONICSYNC EXPERIENCE</span><span>SCROLL TO FEEL THE SHIFT&nbsp; ↓</span></div>
      <div className="story-index"><span>01 — 03</span><i /></div>
      <div className="story-stage">
        <article className="story-panel story-panel-one">
          <div className="story-kicker"><i /> FIRST, THERE IS A VOICE</div>
          <h2>WORDS<br />HAVE <em>WEIGHT.</em></h2>
          <p>A place. A memory. A moment. It begins with the way you describe it.</p>
          <div className="story-sound-art sound-art-one" aria-hidden="true"><span /><span /><span /><span /><span /><span /><span /><span /><span /></div>
          <span className="story-coordinate">INPUT / 001</span>
        </article>
        <article className="story-panel story-panel-two">
          <div className="story-kicker"><i /> THEN, MEANING TAKES SHAPE</div>
          <h2>WE LISTEN<br />BETWEEN<br /><em>THE LINES.</em></h2>
          <p>Whisper transcribes your recording. SonicSync finds the environments hidden in your words.</p>
          <div className="story-orbit-art" aria-hidden="true"><b>CONTEXT</b><i /><i /><i /><span>AI</span></div>
          <span className="story-coordinate">ANALYSIS / 002</span>
        </article>
        <article className="story-panel story-panel-three">
          <div className="story-kicker"><i /> FINALLY, THE WORLD APPEARS</div>
          <h2>DON'T JUST<br /><em>IMAGINE IT.</em><br />HEAR IT.</h2>
          <p>Generated ambience joins your original voice in one immersive final recording.</p>
          <div className="story-sound-art sound-art-three" aria-hidden="true"><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /></div>
          <a className="story-enter" href="#studio">ENTER THE STUDIO <b>↗</b></a>
          <span className="story-coordinate">OUTPUT / 003</span>
        </article>
      </div>
      <div className="story-progress"><span>SCROLL</span><i /></div>
    </section>
    <section className="manifesto section-pad" id="vision"><div className="eyebrow reveal">[ THE SONICSYNC EXPERIENCE ]</div><div className="manifesto-grid"><h2 className="reveal">NOT JUST<br />WHAT YOU SAY.<br /><em>WHAT IT FEELS LIKE.</em></h2><div className="manifesto-copy reveal"><p>Imagine describing a forest. The birds. The wind. The leaves moving around you. SonicSync transforms the meaning in your speech into an atmosphere you can actually hear.</p><div className="manifesto-seal">LISTEN<br />BEYOND<br />WORDS <span>✳</span></div></div></div><div className="process-row reveal"><div><small>01</small><b>CAPTURE</b><span>Your voice, naturally.</span></div><div><small>02</small><b>UNDERSTAND</b><span>AI finds the context.</span></div><div><small>03</small><b>GENERATE</b><span>Build the soundscape.</span></div><div><small>04</small><b>EXPERIENCE</b><span>Hear your world.</span></div></div></section>
    <section className="studio-section section-pad" id="studio"><div className="studio-heading reveal"><div><div className="eyebrow">[ YOUR CREATIVE SPACE ]</div><h2>THE <em>STUDIO.</em></h2></div><p>A few words are all it takes.<br />Let's build your atmosphere.</p></div><div className="studio-layout"><aside className="studio-rail"><span>WORKFLOW</span><a className="rail-active" href="#record">01 <i /> RECORD</a><a href="#understand">02 <i /> UNDERSTAND</a><a href="#generate">03 <i /> GENERATE</a><a href="#result">04 <i /> EXPERIENCE</a><small><span className="pulse" /> LOCAL AI PIPELINE<br />YOUR AUDIO WORKFLOW</small></aside><div className="studio-main">
      <section className="studio-card" id="record"><div className="card-top"><span>01 — INPUT / VOICE CAPTURE</span><span className="state"><i className={isRecording ? 'red-dot' : ''} /> {isRecording ? 'RECORDING' : 'READY'}</span></div><div className="card-heading"><div><h3>Start with your <em>voice.</em></h3><p>Speak naturally. Describe a place, a moment, or a feeling.</p></div><div className="timer">{formatTime(recordingSeconds)}<small>/ 02:00</small></div></div><div className="record-visual"><div className={`record-orb ${isRecording ? 'recording' : ''}`}><span /><button onClick={() => isRecording ? stopRecording() : void startRecording()} aria-label={isRecording ? 'Stop recording' : 'Start recording'}>{isRecording ? '■' : '●'}</button></div><div className="record-wave"><Waveform active={isRecording} /><small>{isRecording ? 'CAPTURING YOUR VOICE' : status.toUpperCase()}</small></div></div><div className="record-action-row"><button className="button record-start-button" onClick={() => void startRecording()} disabled={isRecording || isTranscribing || isGenerating}>● &nbsp; START RECORDING</button><button className="button record-stop-button" onClick={stopRecording} disabled={!isRecording}>■ &nbsp; STOP RECORDING</button></div><div className="record-controls"><div className="noise-control"><span>〰</span><div><b>NOISE SUPPRESSION</b><small>{noiseSuppression ? noiseEngineStatus : 'Browser + AI filters disabled'}</small></div><button className={`toggle ${noiseSuppression ? 'on' : ''}`} disabled={isRecording} onClick={() => setNoiseSuppression(value => !value)}>{noiseSuppression ? 'ON' : 'OFF'} <i /></button></div><button className="button lime-button" disabled={!recordingUrl || isTranscribing || isRecording} onClick={() => void transcribeRecording()}>{isTranscribing ? 'ANALYSING VOICE…' : 'TRANSCRIBE RECORDING'} <b>↗</b></button></div>{recordingUrl && <div className="audio-preview"><label>ORIGINAL RECORDING</label><audio controls src={recordingUrl} /></div>}<div className="card-foot"><span>MICROPHONE INPUT</span><span>MAX DURATION 02:00</span><span>NOISE REDUCTION {noiseSuppression ? 'ON' : 'OFF'}</span></div></section>
      <section className="studio-card" id="understand"><div className="card-top"><span>02 — INTELLIGENCE / CONTEXT DETECTION</span><span className="state">{transcript ? 'ANALYSED' : 'AWAITING INPUT'}</span></div><div className="card-heading"><div><h3>We hear the <em>meaning.</em></h3><p>Your speech becomes the blueprint for an environment.</p></div><strong className="step-ghost">02</strong></div><div className="transcript-box"><label>RECOGNISED TRANSCRIPT <span>WHISPER ENGINE</span></label><p>{transcript || 'Your words will appear here after transcription. Try describing a forest, rain, a busy city, or the ocean.'}</p></div><div className="context-heading"><div><b>DETECTED ENVIRONMENTS</b><small>SELECT THE ELEMENTS YOU WANT TO HEAR</small></div><span>{String(selectedContexts.length).padStart(2, '0')} SELECTED</span></div>{contexts.length ? <div className="context-grid">{contexts.map(context => <button key={context.name} className={`context-tile ${selectedContexts.includes(context.name) ? 'selected' : ''}`} onClick={() => toggleContext(context.name)}><span>{icons[context.name] || '✳'}</span><b>{context.name}</b><small>{context.confidence}% MATCH</small><i>{selectedContexts.includes(context.name) ? '✓' : '+'}</i></button>)}</div> : <div className="empty-context"><span>✳</span><b>YOUR SOUND WORLD WILL APPEAR HERE</b><small>Record and transcribe your voice to detect its environments.</small></div>}</section>
      <section className="studio-card" id="generate"><div className="card-top"><span>03 — CREATION / SOUND GENERATION</span><span className="state">MIRLI ENGINE</span></div><div className="card-heading"><div><h3>Make it <em>real.</em></h3><p>Shape the atmosphere. Your voice stays at the centre.</p></div><strong className="step-ghost">03</strong></div><label className="field-label" htmlFor="sound-prompt">DIRECT THE SOUND ENGINE <span>OPTIONAL</span></label><textarea id="sound-prompt" value={soundPrompt} onChange={event => setSoundPrompt(event.target.value)} placeholder="Describe the atmosphere… e.g. a calm forest with birds in the distance and a gentle breeze." /><div className="mix-controls"><div><label htmlFor="voice-volume">VOICE LEVEL <b>{voiceVolume}%</b></label><input id="voice-volume" type="range" min="0" max="150" value={voiceVolume} onChange={event => setVoiceVolume(Number(event.target.value))} /></div><div><label htmlFor="ambience-volume">AMBIENCE LEVEL <b>{ambienceVolume}%</b></label><input id="ambience-volume" type="range" min="0" max="50" value={ambienceVolume} onChange={event => setAmbienceVolume(Number(event.target.value))} /></div></div><button className="button lime-button generate-button" disabled={isGenerating || !recordingUrl || !transcript} onClick={() => void generateAndMix()}>{isGenerating ? '◌ CREATING YOUR SOUNDSCAPE…' : '✳ GENERATE & MIX YOUR WORLD'} <b>↗</b></button>{generationStatus && <div className="generation-status"><span className="pulse" />{generationStatus}</div>}{ambienceUrl && <div className="audio-preview"><label>GENERATED AMBIENCE PREVIEW</label><audio controls src={ambienceUrl} /></div>}</section>
      {finalReady && finalUrl && <section className="studio-card result-card" id="result"><div className="card-top"><span>04 — OUTPUT / YOUR SONICSYNC EXPERIENCE</span><span className="result-ready">● COMPLETE</span></div><div className="result-heading"><span>✳</span><div><h3>Your world, <em>in sound.</em></h3><p>Your voice and generated ambience are now one experience.</p></div></div><Waveform active /><audio className="final-audio" controls src={finalUrl} /><div className="result-actions"><a className="button lime-button" href={finalUrl} download="Final_SonicSync.wav">DOWNLOAD FINAL WAV ↓</a><button className="button outline-button" onClick={() => void rebuildMix()}>UPDATE MIX LEVELS ↗</button></div><div className="card-foot"><span>FORMAT WAV</span><span>VOICE + AMBIENCE</span><span>SONICSYNC AI</span></div></section>}
    </div></div>{error && <div className="error-banner" role="alert"><b>ATTENTION</b><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}</section>
    <section className="technology section-pad" id="technology"><div className="eyebrow reveal">[ UNDER THE SURFACE ]</div><div className="technology-grid reveal"><h2>ENGINEERED<br />TO <em>FEEL.</em></h2><p>Speech recognition meets generative audio. SonicSync connects what you say with the sounds that bring it to life.</p></div><div className="tech-tags"><span>VOICE RECOGNITION</span><span>CONTEXT INTELLIGENCE</span><span>GENERATIVE AUDIO</span><span>SPATIAL SOUND DESIGN</span></div></section>
    <footer><a className="brand" href="#top"><span className="brand-mark"><i /><i /><i /><i /></span><span>SONICSYNC<sup>®</sup><small>INTELLIGENT AUDIO STUDIO</small></span></a><span>© 2026 SONICSYNC AI</span><a href="#top">BACK TO TOP ↑</a></footer>
  </main>
}
