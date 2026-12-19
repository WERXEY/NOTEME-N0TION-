export type WhisperModelId = 'tiny' | 'base' | 'small' | 'medium';

export type WhisperLanguage =
  | 'auto'
  | 'fr'
  | 'en'
  | 'es'
  | 'de'
  | 'it'
  | 'pt'
  | 'nl'
  | 'ja'
  | 'zh';

export type TranscriptionOutputMode = 'plain' | 'structured_blocks';

export interface WhisperModelDef {
  id: WhisperModelId;
  label: string;
  sizeLabel: string;
  hint: string;
}

export const WHISPER_MODELS: readonly WhisperModelDef[] = [
  { id: 'tiny', label: 'Tiny', sizeLabel: '75 Mo', hint: 'Ultra rapide, idéal pour le direct' },
  { id: 'base', label: 'Base', sizeLabel: '142 Mo', hint: 'Bon équilibre vitesse / qualité' },
  { id: 'small', label: 'Small', sizeLabel: '466 Mo', hint: 'Très bon en français' },
  { id: 'medium', label: 'Medium', sizeLabel: '1,5 Go', hint: 'Haute précision (PC puissant)' },
] as const;

export const WHISPER_LANGUAGES: ReadonlyArray<{ id: WhisperLanguage; label: string }> = [
  { id: 'auto', label: 'Détection automatique' },
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'Anglais' },
  { id: 'es', label: 'Espagnol' },
  { id: 'de', label: 'Allemand' },
  { id: 'it', label: 'Italien' },
  { id: 'pt', label: 'Portugais' },
  { id: 'nl', label: 'Néerlandais' },
  { id: 'ja', label: 'Japonais' },
  { id: 'zh', label: 'Chinois' },
];

export interface WhisperStatus {
  available: boolean;
  binaryPath: string | null;
  ffmpegAvailable: boolean;
  modelsDir: string;
  userBinDir: string;
  downloadedModels: WhisperModelId[];
  downloadingModel: WhisperModelId | null;
  busy: boolean;
}

export interface WhisperDownloadProgress {
  modelId: WhisperModelId;
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  done: boolean;
}

export interface WhisperTranscribeProgress {
  percent: number;
  status: 'transcribing' | 'done';
}

export interface WhisperPickedFile {
  filePath: string;
  fileName: string;
  size: number;
}

export interface WhisperTranscribeResult {
  text: string;
  durationMs: number;
}

export interface WhisperDesktopBridge {
  getStatus: () => Promise<WhisperStatus>;
  downloadModel: (modelId: WhisperModelId) => Promise<{ ok: boolean; modelId: WhisperModelId; path: string }>;
  cancelDownload: () => Promise<{ ok: boolean }>;
  deleteModel: (modelId: WhisperModelId) => Promise<{ ok: boolean }>;
  pickAudioFile: () => Promise<WhisperPickedFile | null>;
  transcribeBuffer: (payload: {
    bytes: ArrayBuffer;
    fileName: string;
    modelId: WhisperModelId;
    language: WhisperLanguage;
    isLiveChunk?: boolean;
  }) => Promise<WhisperTranscribeResult>;
  transcribePath: (payload: {
    filePath: string;
    modelId: WhisperModelId;
    language: WhisperLanguage;
  }) => Promise<WhisperTranscribeResult>;
  cancelTranscription: () => Promise<{ ok: boolean }>;
  onDownloadProgress: (cb: (data: WhisperDownloadProgress) => void) => () => void;
  onTranscribeProgress: (cb: (data: WhisperTranscribeProgress) => void) => () => void;
}

declare global {
  interface Window {
    atelierDesktop?: {
      isDesktop: boolean;
      platform: string;
      whisper?: WhisperDesktopBridge;
      webclip?: {
        fetchUrl: (url: string) => Promise<{ ok: boolean; html?: string; error?: string }>;
      };
    };
  }
}
