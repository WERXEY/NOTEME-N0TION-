export {
  WHISPER_MODELS,
  WHISPER_LANGUAGES,
  type WhisperModelId,
  type WhisperLanguage,
  type WhisperModelDef,
  type TranscriptionOutputMode,
  type WhisperStatus,
  type WhisperDownloadProgress,
  type WhisperTranscribeProgress,
  type WhisperPickedFile,
  type WhisperTranscribeResult,
  type WhisperDesktopBridge,
} from './types';

export {
  computeRmsEnergy,
  isSpeechDetected,
  downsampleTo16k,
  encodePcm16Wav,
  concatFloat32Chunks,
  parseWhisperProgress,
  formatDuration,
  formatBytes,
  describeMicError,
} from './audioUtils';

export { getWhisperBridge, isDesktopWhisperAvailable } from './whisperClient';
export { useLiveMicTranscription, type MicStatus } from './useLiveMicTranscription';
export { VoiceTranscriptionModal } from './VoiceTranscriptionModal';
