
export enum ConnectionState {
  DISCONNECTED = 'DISCONNECTED',
  STANDBY = 'STANDBY', // Waiting for wake word
  CONNECTING = 'CONNECTING',
  CONNECTED = 'CONNECTED',
  ERROR = 'ERROR'
}

export interface AudioVisualizerData {
  volume: number;
  frequencyData: Uint8Array;
}

export interface LogEntry {
  timestamp: Date;
  sender: 'user' | 'odogwu' | 'system';
  message: string;
}

export interface SpotifyState {
  isPlaying: boolean;
  track: string;
  artist: string;
  coverArt?: string; // Placeholder for UI
}

export interface HueState {
  isOn: boolean;
  color: string;
  brightness: number;
}

export interface SecurityState {
  isArmed: boolean;
  status: 'SAFE' | 'SCANNING' | 'ALERT';
  lastScan: string;
}
