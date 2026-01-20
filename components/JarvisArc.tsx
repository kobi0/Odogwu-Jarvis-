
import React, { useEffect, useRef } from 'react';
import { ConnectionState } from '../types';

interface JarvisArcProps {
  outputAnalyser: AnalyserNode | null;
  inputAnalyser: AnalyserNode | null;
  connectionState: ConnectionState;
  isSpeaking: boolean;
}

const JarvisArc: React.FC<JarvisArcProps> = ({ outputAnalyser, inputAnalyser, connectionState, isSpeaking }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let animationId: number;
    let rotation = 0;
    
    // Particle system
    const particles: { x: number; y: number; size: number; speed: number; angle: number; radius: number; alpha: number }[] = [];
    for (let i = 0; i < 60; i++) {
      particles.push({
        x: 0,
        y: 0,
        size: Math.random() * 2,
        speed: 0.002 + Math.random() * 0.005,
        angle: Math.random() * Math.PI * 2,
        radius: 120 + Math.random() * 150,
        alpha: Math.random()
      });
    }

    const draw = () => {
      // Data Gathering
      const activeAnalyser = connectionState === ConnectionState.CONNECTED 
          ? (isSpeaking ? outputAnalyser : inputAnalyser) 
          : null;
          
      const bufferLength = activeAnalyser ? activeAnalyser.frequencyBinCount : 0;
      const dataArray = activeAnalyser ? new Uint8Array(bufferLength) : new Uint8Array(0);
      
      if (activeAnalyser) {
        activeAnalyser.getByteFrequencyData(dataArray);
      }

      // Calculate Average Volume (Energy)
      let average = 0;
      if (dataArray.length > 0) {
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        average = sum / dataArray.length;
      }

      // Configuration
      const centerX = canvas.width / 2;
      const centerY = canvas.height / 2;
      const baseRadius = 130;
      // Pulse effect
      const pulse = average * 0.3; 
      
      // Determine Color Palette
      // User Listening: Cyan/Electric Blue
      // Odogwu Speaking: Amber/Gold
      // Error: Red
      // Idle: Slate/Dim Blue
      let r = 0, g = 200, b = 255; // Default Cyan
      
      if (connectionState === ConnectionState.CONNECTED) {
          if (isSpeaking) {
              // Gold/Amber
              r = 255; g = 140; b = 0;
          } else {
              // Electric Blue
              r = 0; g = 220; b = 255;
          }
      } else if (connectionState === ConnectionState.ERROR) {
          r = 255; g = 0; b = 0;
      } else {
          // Disconnected
          r = 50; g = 70; b = 90;
      }

      const colorString = `${r}, ${g}, ${b}`;

      // --- RENDER PASS ---
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      // We use 'lighter' (additive blending) for that neon glow look
      ctx.globalCompositeOperation = 'lighter';

      rotation += 0.005 + (average * 0.00005);

      // 1. CORE GLOW (Radial Gradient)
      const gradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, baseRadius * 1.5);
      gradient.addColorStop(0, `rgba(${colorString}, ${0.1 + (average/400)})`);
      gradient.addColorStop(0.4, `rgba(${colorString}, ${0.05 + (average/600)})`);
      gradient.addColorStop(1, `rgba(${colorString}, 0)`);
      
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 2, 0, Math.PI * 2);
      ctx.fill();

      // 2. INNER REACTOR (Solid Core)
      ctx.shadowBlur = 40;
      ctx.shadowColor = `rgba(${colorString}, 0.8)`;
      ctx.fillStyle = `rgba(${255}, ${255}, ${255}, ${0.8})`; // White hot center
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 0.15 + (pulse * 0.1), 0, Math.PI * 2);
      ctx.fill();
      
      // Colored halo around white core
      ctx.fillStyle = `rgba(${colorString}, 0.6)`;
      ctx.beginPath();
      ctx.arc(centerX, centerY, baseRadius * 0.2 + (pulse * 0.15), 0, Math.PI * 2);
      ctx.fill();

      // 3. INNER SPINNING RING (Fast)
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(rotation * 2);
      ctx.strokeStyle = `rgba(${colorString}, 0.8)`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius * 0.5, 0, Math.PI * 2);
      ctx.stroke();
      
      // Add mechanical details to inner ring
      for(let i=0; i<3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.fillStyle = `rgba(${colorString}, 0.9)`;
        ctx.fillRect(baseRadius * 0.45, -4, 15, 8);
      }
      ctx.restore();

      // 4. MAIN FREQUENCY RINGS
      ctx.save();
      ctx.translate(centerX, centerY);
      
      if (connectionState === ConnectionState.CONNECTED && dataArray.length > 0) {
          // Draw audio reactive ring
          ctx.strokeStyle = `rgba(${colorString}, 0.6)`;
          ctx.lineWidth = 2;
          const barCount = 48;
          const step = (Math.PI * 2) / barCount;
          
          for (let i = 0; i < barCount; i++) {
             const val = dataArray[i % dataArray.length];
             const height = baseRadius * 0.8 + (val * 0.4);
             
             ctx.rotate(step);
             ctx.beginPath();
             ctx.moveTo(baseRadius * 0.8, 0);
             ctx.lineTo(height, 0);
             ctx.stroke();
             
             // Glowing tip
             ctx.fillStyle = `rgba(${colorString}, 1)`;
             ctx.beginPath();
             ctx.arc(height, 0, 1.5, 0, Math.PI * 2);
             ctx.fill();
          }
      } else {
          // Idle ring
          ctx.beginPath();
          ctx.arc(0, 0, baseRadius * 0.8, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${colorString}, 0.3)`;
          ctx.lineWidth = 1;
          ctx.stroke();
      }
      ctx.restore();

      // 5. OUTER SHELL (Counter-rotating)
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(-rotation * 0.8);
      ctx.strokeStyle = `rgba(${colorString}, 0.5)`;
      ctx.lineWidth = 8;
      
      // Draw segmented arc
      const segments = 6;
      for (let i = 0; i < segments; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, baseRadius * 1.1 + (pulse * 0.05), (Math.PI * 2 * i) / segments, (Math.PI * 2 * i) / segments + 0.6);
        ctx.stroke();
      }
      ctx.restore();

      // 6. OUTER HUD RING (Static-ish)
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(rotation * 0.2);
      ctx.strokeStyle = `rgba(${colorString}, 0.2)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      
      // HUD Markers
      for(let i=0; i<8; i++) {
         ctx.rotate(Math.PI / 4);
         ctx.beginPath();
         ctx.moveTo(baseRadius * 1.35, 0);
         ctx.lineTo(baseRadius * 1.45, 0);
         ctx.stroke();
      }
      ctx.restore();
      
      // 7. PARTICLES (Floating Energy)
      ctx.shadowBlur = 5; 
      particles.forEach(p => {
          p.angle += p.speed;
          // React to bass
          const r = p.radius + (average * 0.5); 
          const px = centerX + Math.cos(p.angle) * r;
          const py = centerY + Math.sin(p.angle) * r;
          
          ctx.fillStyle = `rgba(${colorString}, ${p.alpha})`;
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
      });

      animationId = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      cancelAnimationFrame(animationId);
    };
  }, [outputAnalyser, inputAnalyser, connectionState, isSpeaking]);

  return (
    <div className="relative w-full h-full flex items-center justify-center">
       <canvas 
          ref={canvasRef} 
          width={800} 
          height={800}
          className="w-full max-w-[600px] h-auto object-contain"
          style={{ filter: 'drop-shadow(0 0 10px rgba(0,0,0,0.5))' }}
       />
    </div>
  );
};

export default JarvisArc;
