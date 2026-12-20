import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeRmsEnergy,
  concatFloat32Chunks,
  describeMicError,
  downsampleTo16k,
  encodePcm16Wav,
} from './audioUtils';
import type { WhisperLanguage, WhisperModelId } from './types';
import { getWhisperBridge } from './whisperClient';

export type MicStatus = 'idle' | 'recording' | 'paused' | 'processing' | 'error';

interface UseLiveMicOptions {
  modelId: WhisperModelId;
  language: WhisperLanguage;
  onChunkTranscript: (text: string) => void;
}

const VAD_THRESHOLD = 0.015;
const MAX_CHUNK_SECONDS = 5.5;
const SILENCE_FLUSH_MS = 1100;
const MIN_SPEECH_SAMPLES_16K = 16000 * 0.45; // au moins ~0,45 s de parole

/**
 * Enregistrement micro en direct avec détection d'activité vocale (VAD)
 * et envoi séquentiel des morceaux WAV 16 kHz vers Whisper local (process principal Electron).
 */
export function useLiveMicTranscription({
  modelId,
  language,
  onChunkTranscript,
}: UseLiveMicOptions) {
  const [status, setStatus] = useState<MicStatus>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [pendingChunks, setPendingChunks] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const timerRef = useRef<number | null>(null);
  const statusRef = useRef<MicStatus>('idle');
  const modelRef = useRef(modelId);
  const langRef = useRef(language);
  const onChunkRef = useRef(onChunkTranscript);

  const speechBuffersRef = useRef<Float32Array[]>([]);
  const speechSamplesCountRef = useRef(0);
  const lastVoiceAtRef = useRef(0);
  const queueRef = useRef<ArrayBuffer[]>([]);
  const workerBusyRef = useRef(false);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    modelRef.current = modelId;
  }, [modelId]);
  useEffect(() => {
    langRef.current = language;
  }, [language]);
  useEffect(() => {
    onChunkRef.current = onChunkTranscript;
  }, [onChunkTranscript]);

  const drainQueue = useCallback(async () => {
    if (workerBusyRef.current) return;
    const bridge = getWhisperBridge();
    if (!bridge) {
      queueRef.current = [];
      setPendingChunks(0);
      return;
    }

    workerBusyRef.current = true;
    while (queueRef.current.length > 0) {
      const wavBuffer = queueRef.current.shift()!;
      setPendingChunks(queueRef.current.length + 1);
      try {
        const res = await bridge.transcribeBuffer({
          bytes: wavBuffer,
          fileName: `live-${Date.now()}.wav`,
          modelId: modelRef.current,
          language: langRef.current,
          isLiveChunk: true,
        });
        if (res.text.trim()) {
          onChunkRef.current(res.text.trim());
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur lors de la transcription du segment.');
        statusRef.current = 'error';
        setStatus('error');
        queueRef.current = [];
        break;
      }
    }
    workerBusyRef.current = false;
    setPendingChunks(0);
    if (statusRef.current === 'processing') {
      setStatus('idle');
    }
  }, []);

  const flushSpeechBuffer = useCallback(
    (sampleRate: number) => {
      if (speechBuffersRef.current.length === 0) return;
      const merged = concatFloat32Chunks(speechBuffersRef.current);
      speechBuffersRef.current = [];
      speechSamplesCountRef.current = 0;

      const resampled = downsampleTo16k(merged, sampleRate);
      if (resampled.length < MIN_SPEECH_SAMPLES_16K) return;

      const wav = encodePcm16Wav(resampled, 16000);
      queueRef.current.push(wav);
      setPendingChunks(queueRef.current.length);
      void drainQueue();
    },
    [drainQueue]
  );

  const releaseAudio = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    processorRef.current?.disconnect();
    processorRef.current = null;
    gainRef.current?.disconnect();
    gainRef.current = null;
    if (ctxRef.current) {
      void ctxRef.current.close();
      ctxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setAudioLevel(0);
    setIsSpeaking(false);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Votre environnement ne permet pas l’accès au microphone.');
      statusRef.current = 'error';
      setStatus('error');
      return;
    }
    if (!getWhisperBridge()) {
      setError(
        'Le moteur Whisper local s’exécute dans la version bureau (.exe). Installez ou lancez Atelier Notes Desktop pour transcrire en direct.'
      );
      statusRef.current = 'error';
      setStatus('error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      speechBuffersRef.current = [];
      speechSamplesCountRef.current = 0;
      lastVoiceAtRef.current = 0;
      setElapsedSeconds(0);
      statusRef.current = 'recording';
      setStatus('recording');

      processor.onaudioprocess = (ev) => {
        if (statusRef.current !== 'recording') return;
        const input = ev.inputBuffer.getChannelData(0);
        const rms = computeRmsEnergy(input);
        const level = Math.min(1, rms * 10);
        setAudioLevel(level);

        const now = Date.now();
        const speakingNow = rms >= VAD_THRESHOLD;
        setIsSpeaking(speakingNow);

        if (speakingNow) {
          lastVoiceAtRef.current = now;
          speechBuffersRef.current.push(input.slice());
          speechSamplesCountRef.current += input.length;
        } else if (speechBuffersRef.current.length > 0) {
          // Conserver un court silence de fin de phrase
          speechBuffersRef.current.push(input.slice());
          speechSamplesCountRef.current += input.length;
        }

        const chunkDurationSec = speechSamplesCountRef.current / ctx.sampleRate;
        const silenceElapsed = lastVoiceAtRef.current > 0 ? now - lastVoiceAtRef.current : 0;

        if (
          speechBuffersRef.current.length > 0 &&
          (chunkDurationSec >= MAX_CHUNK_SECONDS ||
            (!speakingNow && silenceElapsed >= SILENCE_FLUSH_MS))
        ) {
          flushSpeechBuffer(ctx.sampleRate);
        }
      };

      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      gainRef.current = silentGain;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      timerRef.current = window.setInterval(() => {
        if (statusRef.current === 'recording') {
          setElapsedSeconds((prev) => prev + 1);
        }
      }, 1000);
    } catch (err) {
      releaseAudio();
      setError(describeMicError(err));
      statusRef.current = 'error';
      setStatus('error');
    }
  }, [flushSpeechBuffer, releaseAudio]);

  const togglePause = useCallback(() => {
    setStatus((prev) => {
      if (prev === 'recording') {
        if (ctxRef.current) flushSpeechBuffer(ctxRef.current.sampleRate);
        return 'paused';
      }
      if (prev === 'paused') return 'recording';
      return prev;
    });
  }, [flushSpeechBuffer]);

  const stop = useCallback(() => {
    const rate = ctxRef.current?.sampleRate ?? 16000;
    flushSpeechBuffer(rate);
    releaseAudio();
    const nextStatus: MicStatus =
      queueRef.current.length > 0 || workerBusyRef.current ? 'processing' : 'idle';
    statusRef.current = nextStatus;
    setStatus(nextStatus);
  }, [flushSpeechBuffer, releaseAudio]);

  useEffect(() => {
    return () => {
      queueRef.current = [];
      releaseAudio();
    };
  }, [releaseAudio]);

  return {
    status,
    elapsedSeconds,
    audioLevel,
    isSpeaking,
    pendingChunks,
    error,
    start,
    togglePause,
    stop,
  };
}
