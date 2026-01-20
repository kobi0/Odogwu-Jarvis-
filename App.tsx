
import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { ConnectionState, LogEntry, SpotifyState, HueState, SecurityState } from './types';
import { SYSTEM_INSTRUCTION, VOICE_NAME, TOOLS } from './constants';
import { createPcmBlob, decodeAudioData, base64ToUint8Array } from './utils/audioUtils';
import JarvisArc from './components/JarvisArc';
import { Mic, MicOff, Power, ShieldCheck, Camera, AlertTriangle, Monitor, MonitorOff } from 'lucide-react';

const App: React.FC = () => {
  const [connectionState, setConnectionState] = useState<ConnectionState>(ConnectionState.DISCONNECTED);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  
  // --- SMART HOME STATES ---
  const [spotify, setSpotify] = useState<SpotifyState>({ isPlaying: false, track: 'No Media', artist: 'Waiting...' });
  const [hue, setHue] = useState<HueState>({ isOn: true, color: 'cyan', brightness: 80 });
  const [security, setSecurity] = useState<SecurityState>({ isArmed: true, status: 'SAFE', lastScan: 'None' });
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Audio Contexts & Nodes
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  
  // Analysers for Visualizer
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  
  // Logic Refs
  const nextStartTimeRef = useRef<number>(0);
  const audioQueueRef = useRef<AudioBufferSourceNode[]>([]);
  const sessionPromiseRef = useRef<Promise<any> | null>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const connectionStateRef = useRef<ConnectionState>(ConnectionState.DISCONNECTED);
  const videoIntervalRef = useRef<number | null>(null);
  
  // Transcription Accumulators
  const currentInputTranscription = useRef<string>('');
  const currentOutputTranscription = useRef<string>('');

  const addLog = (sender: LogEntry['sender'], message: string) => {
    setLogs(prev => [...prev.slice(-50), { timestamp: new Date(), sender, message }]);
  };

  useEffect(() => {
    connectionStateRef.current = connectionState;
    // Start video streaming when connected
    if (connectionState === ConnectionState.CONNECTED) {
        startVideoStreaming();
    } else {
        stopVideoStreaming();
    }
  }, [connectionState]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize Default Camera
  useEffect(() => {
      initCamera();
      return () => {
          stopVideoStream();
      };
  }, []);

  const stopVideoStream = () => {
      if (videoStreamRef.current) {
          videoStreamRef.current.getTracks().forEach(t => t.stop());
      }
  };

  const initCamera = async () => {
      try {
          stopVideoStream();
          const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
          videoStreamRef.current = stream;
          if (videoRef.current) {
              videoRef.current.srcObject = stream;
          }
          setIsScreenSharing(false);
      } catch (e) {
          console.warn("Camera access denied or unavailable", e);
          addLog('system', 'Camera Access Denied. Visual Cortex Offline.');
      }
  };

  const toggleScreenShare = async () => {
      if (isScreenSharing) {
          // Switch back to camera
          await initCamera();
          addLog('system', 'Neural Link Disconnected. Reverting to Optical Sensors.');
      } else {
          // Switch to screen share
          try {
              stopVideoStream();
              // @ts-ignore - getDisplayMedia exists in modern browsers
              const stream = await navigator.mediaDevices.getDisplayMedia({ 
                  video: { width: 1280, height: 720, frameRate: 10 } 
              });
              
              // Handle user stopping share via browser UI
              stream.getVideoTracks()[0].onended = () => {
                  initCamera();
              };

              videoStreamRef.current = stream;
              if (videoRef.current) {
                  videoRef.current.srcObject = stream;
              }
              setIsScreenSharing(true);
              addLog('system', 'Neural Link Active. Visual Data Stream Optimized.');
          } catch (e) {
              console.error("Screen share failed", e);
              addLog('system', 'Neural Link Failed.');
              initCamera(); // Fallback
          }
      }
  };

  // --- VISUAL CORTEX (Video Streaming Loop) ---
  const startVideoStreaming = () => {
      if (videoIntervalRef.current) clearInterval(videoIntervalRef.current);

      // Send a frame every 1000ms (1 FPS) to save bandwidth but maintain context
      videoIntervalRef.current = setInterval(() => {
          if (!videoRef.current || !canvasRef.current || !sessionPromiseRef.current) return;

          const video = videoRef.current;
          const canvas = canvasRef.current;
          const ctx = canvas.getContext('2d');
          
          if (!ctx || video.videoWidth === 0) return;

          // Draw video frame to canvas (resized for API efficiency)
          const scale = 0.5; // Downscale
          canvas.width = video.videoWidth * scale;
          canvas.height = video.videoHeight * scale;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

          // Convert to Base64 JPEG
          const base64Data = canvas.toDataURL('image/jpeg', 0.6).split(',')[1];

          sessionPromiseRef.current.then(session => {
             session.sendRealtimeInput({ 
                 media: { mimeType: 'image/jpeg', data: base64Data } 
             });
          }).catch(e => {
              // Session might be reconnecting, ignore
          });

      }, 1000);
  };

  const stopVideoStreaming = () => {
      if (videoIntervalRef.current) {
          clearInterval(videoIntervalRef.current);
          videoIntervalRef.current = null;
      }
  };

  // --- GEMINI LIVE LOGIC ---
  const connect = async () => {
    try {
      setConnectionState(ConnectionState.CONNECTING);
      addLog('system', 'Initializing Odogwu Protocol...');

      // 1. Setup Audio Contexts
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      
      if (!inputCtxRef.current) {
         inputCtxRef.current = new AudioContextClass({ sampleRate: 16000 });
      }
      if (!outputCtxRef.current) {
         outputCtxRef.current = new AudioContextClass({ sampleRate: 24000 });
      }

      if (inputCtxRef.current.state === 'suspended') await inputCtxRef.current.resume();
      if (outputCtxRef.current.state === 'suspended') await outputCtxRef.current.resume();

      if (!outputAnalyserRef.current) {
         const analyser = outputCtxRef.current.createAnalyser();
         analyser.fftSize = 256;
         analyser.smoothingTimeConstant = 0.5;
         outputAnalyserRef.current = analyser;
      }
      
      // 2. Get Microphone
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setupAudioInput(stream);

      // 3. Initialize Gemini Live with TOOLS
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE_NAME } },
          },
          systemInstruction: SYSTEM_INSTRUCTION,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: TOOLS, 
        },
        callbacks: {
          onopen: () => {
            setConnectionState(ConnectionState.CONNECTED);
            addLog('system', 'Odogwu Online. Systems Active.');
          },
          onmessage: async (message: LiveServerMessage) => {
            handleServerMessage(message);
          },
          onclose: (e) => {
            addLog('system', 'Connection Closed.');
            setConnectionState(ConnectionState.DISCONNECTED);
          },
          onerror: (e) => {
            console.error(e);
            addLog('system', 'System Error. Retrying...');
            setConnectionState(ConnectionState.ERROR);
          }
        }
      });

      sessionPromiseRef.current = sessionPromise;

    } catch (err: any) {
      console.error(err);
      setConnectionState(ConnectionState.ERROR);
      addLog('system', `Init Failed: ${err.message}`);
    }
  };

  const setupAudioInput = (stream: MediaStream) => {
    if (!inputCtxRef.current) return;

    if (sourceRef.current) sourceRef.current.disconnect();
    if (processorRef.current) processorRef.current.disconnect();

    const source = inputCtxRef.current.createMediaStreamSource(stream);
    
    if (!inputAnalyserRef.current) {
      const analyser = inputCtxRef.current.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.5;
      inputAnalyserRef.current = analyser;
    }
    
    source.connect(inputAnalyserRef.current!);

    const processor = inputCtxRef.current.createScriptProcessor(4096, 1, 1);
    
    processor.onaudioprocess = (e) => {
      if (!isMicOn) return; 
      const inputData = e.inputBuffer.getChannelData(0);
      const pcmBlob = createPcmBlob(inputData);
      
      if (sessionPromiseRef.current) {
        sessionPromiseRef.current.then((session) => {
          session.sendRealtimeInput({ media: pcmBlob });
        });
      }
    };

    source.connect(processor);
    const muteGain = inputCtxRef.current.createGain();
    muteGain.gain.value = 0;
    processor.connect(muteGain);
    muteGain.connect(inputCtxRef.current.destination);

    sourceRef.current = source;
    processorRef.current = processor;
  };

  const handleServerMessage = async (message: LiveServerMessage) => {
    const outputCtx = outputCtxRef.current;
    
    // --- TOOL CALLING HANDLER ---
    if (message.toolCall) {
        const responses: any[] = [];
        for (const fc of message.toolCall.functionCalls) {
            addLog('odogwu', `Executing protocol: ${fc.name}`);
            
            let result = "Done";

            if (fc.name === 'control_spotify') {
                const action = fc.args['action'] as string;
                const track = fc.args['track'] as string || "Unknown Track";
                setSpotify(prev => ({
                    ...prev,
                    isPlaying: action === 'play',
                    track: action === 'play' ? track : (action === 'next' ? 'Skipping...' : prev.track),
                    artist: action === 'play' ? 'Now Playing' : prev.artist
                }));
                result = `Spotify ${action} executed for ${track}`;
            } else if (fc.name === 'control_hue') {
                const power = fc.args['power'] as string;
                const color = fc.args['color'] as string;
                const brightness = fc.args['brightness'] as number;
                setHue(prev => ({
                    isOn: power ? power === 'on' : prev.isOn,
                    color: color || prev.color,
                    brightness: brightness || prev.brightness
                }));
                result = `Hue Lights set to ${color || 'current'} at ${brightness || 'current'}%`;
            } else if (fc.name === 'system_security') {
                const cmd = fc.args['command'] as string;
                if (cmd === 'scan_face') {
                    setSecurity(prev => ({ ...prev, status: 'SCANNING', lastScan: 'Processing...' }));
                    setTimeout(() => {
                        setSecurity(prev => ({ ...prev, status: 'SAFE', lastScan: 'User Verified' }));
                    }, 5000); // Feed visible for 5 seconds
                } else if (cmd === 'arm') {
                    setSecurity(prev => ({ ...prev, isArmed: true, status: 'SAFE' }));
                } else if (cmd === 'disarm') {
                    setSecurity(prev => ({ ...prev, isArmed: false, status: 'SAFE' }));
                }
                result = `Security system ${cmd} executed.`;
            }

            responses.push({
                id: fc.id,
                name: fc.name,
                response: { result: result }
            });
        }
        
        sessionPromiseRef.current?.then(session => {
            session.sendToolResponse({ functionResponses: responses });
        });
        return; 
    }

    if (message.serverContent?.outputTranscription) {
      currentOutputTranscription.current += message.serverContent.outputTranscription.text;
    }
    if (message.serverContent?.inputTranscription) {
      currentInputTranscription.current += message.serverContent.inputTranscription.text;
    }
    
    if (message.serverContent?.turnComplete) {
      if (currentInputTranscription.current.trim()) {
        addLog('user', currentInputTranscription.current.trim());
        currentInputTranscription.current = '';
      }
      if (currentOutputTranscription.current.trim()) {
         addLog('odogwu', currentOutputTranscription.current.trim());
         currentOutputTranscription.current = '';
      }
    }

    if (!outputCtx || !outputAnalyserRef.current) return;

    if (message.serverContent?.interrupted) {
      addLog('system', 'Interrupted.');
      audioQueueRef.current.forEach(source => {
        try { source.stop(); } catch(e) {}
      });
      audioQueueRef.current = [];
      nextStartTimeRef.current = 0;
      setIsSpeaking(false);
      currentOutputTranscription.current = '';
      return;
    }

    const base64Audio = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      setIsSpeaking(true);
      const audioBytes = base64ToUint8Array(base64Audio);
      const audioBuffer = await decodeAudioData(audioBytes, outputCtx, 24000, 1);
      
      const now = outputCtx.currentTime;
      if (nextStartTimeRef.current < now) {
        nextStartTimeRef.current = now;
      }
      
      const source = outputCtx.createBufferSource();
      source.buffer = audioBuffer;
      
      source.connect(outputAnalyserRef.current);
      outputAnalyserRef.current.connect(outputCtx.destination);

      source.start(nextStartTimeRef.current);
      nextStartTimeRef.current += audioBuffer.duration;
      
      audioQueueRef.current.push(source);

      source.onended = () => {
         const index = audioQueueRef.current.indexOf(source);
         if (index > -1) {
            audioQueueRef.current.splice(index, 1);
         }
         if (audioQueueRef.current.length === 0) {
            setIsSpeaking(false);
         }
      };
    }
  };

  const disconnect = () => {
    setConnectionState(ConnectionState.DISCONNECTED);
    setIsSpeaking(false);
    stopVideoStreaming();
    
    streamRef.current?.getTracks().forEach(t => t.stop());
    sourceRef.current?.disconnect();
    processorRef.current?.disconnect();
    inputCtxRef.current?.close();
    outputCtxRef.current?.close();
    
    inputCtxRef.current = null;
    outputCtxRef.current = null;
    inputAnalyserRef.current = null;
    outputAnalyserRef.current = null;
    sessionPromiseRef.current = null;
    nextStartTimeRef.current = 0;
    audioQueueRef.current = [];
    addLog('system', 'Odogwu Shutdown Complete.');
  };

  const toggleMic = () => {
    setIsMicOn(prev => !prev);
    addLog('system', isMicOn ? 'Microphone Muted' : 'Microphone Active');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-cyan-50 flex flex-col font-tech relative overflow-hidden selection:bg-cyan-500/30">
      
      {/* Hidden Canvas for Frame Processing */}
      <canvas ref={canvasRef} className="hidden" />

      {/* HUD Header */}
      <div className="absolute top-0 left-0 w-full p-6 flex justify-between items-start z-50 pointer-events-none">
         <div className="flex flex-col">
             <h1 className="text-4xl font-black tracking-[0.2em] text-cyan-400 glow-text drop-shadow-[0_0_15px_rgba(34,211,238,0.8)]">ODOGWU<span className="text-sm font-normal align-top opacity-70 ml-2">OS</span></h1>
             <div className="flex items-center gap-2 text-xs text-cyan-600 mt-2 font-mono">
                 <ShieldCheck size={14} />
                 <span>ENCRYPTED CHANNEL // PROTOCOL V.2</span>
             </div>
         </div>
         <div className="flex flex-col items-end">
             <div className="flex items-center gap-2 px-3 py-1 rounded-full border border-cyan-900/50 bg-cyan-950/30 backdrop-blur-sm">
                 <div className={`w-2 h-2 rounded-full ${connectionState === ConnectionState.CONNECTED ? 'bg-cyan-400 shadow-[0_0_10px_#22d3ee]' : 'bg-red-500'}`}></div>
                 <span className="text-xs font-bold tracking-widest">{connectionState}</span>
             </div>
             {isScreenSharing && (
                 <div className="flex items-center gap-1 mt-1 text-[10px] text-amber-400 font-mono tracking-wider animate-pulse">
                     <Monitor size={10} /> NEURAL LINK ACTIVE
                 </div>
             )}
         </div>
      </div>

      {/* Floating Visual Input Feed (Security / Screen) */}
      <div className={`absolute top-24 right-6 w-64 z-40 transition-all duration-500 ease-out origin-top-right transform ${
          security.status !== 'SAFE' || isScreenSharing
            ? 'scale-100 opacity-100 pointer-events-auto' 
            : 'scale-0 opacity-0 pointer-events-none'
      }`}>
         <div className={`backdrop-blur-md border p-2 rounded-lg relative overflow-hidden group transition-colors duration-300 ${isScreenSharing ? 'bg-cyan-950/40 border-cyan-500/30' : 'bg-black/40 border-red-500/30'}`}>
              <div className={`flex items-center gap-2 mb-2 px-2 pt-1 ${isScreenSharing ? 'text-cyan-400' : 'text-red-400'}`}>
                  {isScreenSharing 
                     ? <Monitor size={16} className="animate-pulse" /> 
                     : (security.status === 'SCANNING' ? <AlertTriangle size={16} className="animate-pulse"/> : <Camera size={16} />)
                  }
                  <span className="text-sm font-bold tracking-wider">{isScreenSharing ? 'VISUAL CORTEX' : 'SECURITY FEED'}</span>
              </div>
              <div className="relative aspect-video bg-black rounded border border-white/5 overflow-hidden">
                  {/* Actual Video Source (Webcam or Screen) */}
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover opacity-60 grayscale contrast-125" />
                  
                  {/* Scanning Overlay (Only for Security Mode) */}
                  {security.status === 'SCANNING' && !isScreenSharing && (
                      <div className="absolute inset-0 bg-red-500/10 z-10 animate-pulse">
                          <div className="absolute top-0 left-0 w-full h-1 bg-red-500 shadow-[0_0_10px_red] animate-[scan_2s_ease-in-out_infinite]"></div>
                      </div>
                  )}

                   {/* Screen Share Overlay */}
                   {isScreenSharing && (
                      <div className="absolute inset-0 bg-cyan-500/5 z-10 pointer-events-none grid grid-cols-4 grid-rows-4">
                          <div className="border-r border-cyan-500/10 h-full"></div>
                          <div className="border-r border-cyan-500/10 h-full"></div>
                          <div className="border-r border-cyan-500/10 h-full"></div>
                          <div className="absolute w-full h-full border-t border-cyan-500/10 top-1/4"></div>
                          <div className="absolute w-full h-full border-t border-cyan-500/10 top-2/4"></div>
                          <div className="absolute w-full h-full border-t border-cyan-500/10 top-3/4"></div>
                      </div>
                   )}
                  
                  <div className="absolute bottom-1 right-2 text-[10px] font-mono font-bold bg-black/70 px-1 rounded text-white">
                      {isScreenSharing ? 'ANALYZING...' : (security.isArmed ? 'ARMED' : 'DISARMED')}
                  </div>
              </div>
              <div className="px-2 pb-1 mt-2 flex justify-between text-[10px] text-cyan-500/70 font-mono">
                  <span>SRC: {isScreenSharing ? 'DESKTOP-01' : 'ODOGWU-CAM-01'}</span>
                  <span>{security.lastScan}</span>
              </div>
          </div>
      </div>

      {/* Main Visualizer Area */}
      <div className="flex-1 flex flex-col items-center justify-center relative z-10 w-full">
        <div className="w-full h-[60vh] flex items-center justify-center">
            <JarvisArc 
                outputAnalyser={outputAnalyserRef.current} 
                inputAnalyser={inputAnalyserRef.current}
                connectionState={connectionState}
                isSpeaking={isSpeaking}
            />
        </div>

        {/* Action Controls */}
        <div className="flex gap-6 items-center mt-4 pointer-events-auto">
            {connectionState === ConnectionState.DISCONNECTED || connectionState === ConnectionState.ERROR ? (
                <button 
                    onClick={connect}
                    className="group relative flex items-center justify-center w-24 h-24 bg-transparent border-2 border-cyan-500/30 rounded-full hover:border-cyan-400 hover:shadow-[0_0_40px_rgba(34,211,238,0.4)] transition-all duration-500 cursor-pointer z-50"
                >
                     <div className="absolute inset-2 rounded-full border border-cyan-500/20 group-hover:inset-1 transition-all"></div>
                     <Power className="w-10 h-10 text-cyan-500 group-hover:text-cyan-100 group-hover:scale-110 transition-transform duration-300" />
                </button>
            ) : (
                <>
                     {/* Mic Toggle */}
                     <button 
                        onClick={toggleMic}
                        title="Toggle Microphone"
                        className={`w-14 h-14 rounded-full flex items-center justify-center border transition-all duration-300 z-50 cursor-pointer ${isMicOn ? 'border-cyan-500/50 bg-cyan-950/20 text-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.2)]' : 'border-red-500/50 bg-red-950/20 text-red-500'}`}
                    >
                        {isMicOn ? <Mic size={20} /> : <MicOff size={20} />}
                    </button>
                    
                     {/* Screen Share Toggle */}
                     <button 
                        onClick={toggleScreenShare}
                        title="Share Screen"
                        className={`w-14 h-14 rounded-full flex items-center justify-center border transition-all duration-300 z-50 cursor-pointer ${isScreenSharing ? 'border-amber-500 bg-amber-950/30 text-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.4)]' : 'border-cyan-500/30 text-cyan-600 hover:text-cyan-400 hover:border-cyan-400'}`}
                    >
                        {isScreenSharing ? <MonitorOff size={20} /> : <Monitor size={20} />}
                    </button>

                    {/* Disconnect */}
                    <button 
                        onClick={disconnect}
                        title="Disconnect"
                        className="w-14 h-14 rounded-full flex items-center justify-center border border-red-500/30 text-red-500 hover:bg-red-500/10 hover:border-red-500 hover:shadow-[0_0_15px_rgba(239,68,68,0.4)] transition-all duration-300 z-50 cursor-pointer"
                    >
                        <Power size={20} />
                    </button>
                </>
            )}
        </div>
      </div>
      
      {/* Logs Terminal */}
      <div className="h-40 w-full max-w-3xl mx-auto mb-6 p-4 border-t border-cyan-900/30 bg-black/40 backdrop-blur-md relative z-20 mask-image-linear-to-b">
         <div className="absolute top-[-10px] left-4 text-[10px] font-black tracking-widest text-cyan-800 uppercase bg-slate-950 px-2 border border-cyan-900/30">
            Command Stream
         </div>
         <div className="h-full overflow-y-auto px-2 text-xs font-mono space-y-2 opacity-80 hover:opacity-100 transition-opacity scrollbar-thin scrollbar-thumb-cyan-800 scrollbar-track-transparent">
            {logs.length === 0 && <div className="text-cyan-900 italic">System ready. Waiting for input...</div>}
            {logs.map((log, i) => (
                <div key={i} className="flex gap-3 animate-in fade-in slide-in-from-bottom-1 duration-300">
                    <span className="text-cyan-900 shrink-0">[{log.timestamp.toLocaleTimeString([], {hour12: false, hour:'2-digit', minute:'2-digit', second:'2-digit'})}]</span>
                    <span className={`uppercase font-bold shrink-0 w-16 text-right ${log.sender === 'odogwu' ? 'text-amber-500' : log.sender === 'system' ? 'text-cyan-600' : 'text-slate-400'}`}>
                        {log.sender}
                    </span>
                    <span className={`${log.sender === 'odogwu' ? 'text-amber-100' : 'text-cyan-100'}`}>
                       {log.sender === 'odogwu' ? `"${log.message}"` : log.message}
                    </span>
                </div>
            ))}
            <div ref={logsEndRef} />
         </div>
      </div>

      {/* Background Grid */}
      <div className="fixed inset-0 pointer-events-none z-0 opacity-[0.05]" style={{
          backgroundImage: `linear-gradient(#22d3ee 1px, transparent 1px), linear-gradient(90deg, #22d3ee 1px, transparent 1px)`,
          backgroundSize: '40px 40px'
      }}></div>
      
      {/* Scan Animation Keyframes */}
      <style>{`
        @keyframes scan {
          0% { top: 0%; opacity: 0; }
          10% { opacity: 1; }
          90% { opacity: 1; }
          100% { top: 100%; opacity: 0; }
        }
      `}</style>

    </div>
  );
};

export default App;
