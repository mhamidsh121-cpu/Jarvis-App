import React, {useEffect, useMemo, useRef} from 'react';
import {ConversationMode, JarvisMood} from '../types';
import {detectDeviceRuntimeProfile} from '../utils/devicePerformance';

interface JarvisFaceProps {
  mood: JarvisMood;
  conversationMode?: ConversationMode;
  audioLevel: number;
  activeSecondsLeft?: number;
  assistantName?: string;
  paused?: boolean;
  onTap: () => void;
}

interface SphereNode {
  x: number;
  y: number;
  z: number;
  shell: 'outer' | 'inner';
  phase: number;
  size: number;
}

interface ProjectedNode {
  sx: number;
  sy: number;
  z: number;
  scale: number;
  shell: 'outer' | 'inner';
  phase: number;
  size: number;
}

interface LatticeEdge {
  a: number;
  b: number;
  shell: 'outer' | 'inner' | 'bridge';
}

/**
 * Deterministic Fibonacci-sphere neural lattice for the volumetric J.A.R.V.I.S. core.
 * Outer shell forms the translucent holographic neural cage; inner nucleus glows golden/cyan.
 */
function buildNeuralLattice(): {nodes: SphereNode[]; edges: LatticeEdge[]} {
  const nodes: SphereNode[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  const outerCount = 60;
  for (let i = 0; i < outerCount; i++) {
    const y = 1 - (i / (outerCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    nodes.push({
      x: Math.cos(theta) * r * 1.0,
      y: y * 1.0,
      z: Math.sin(theta) * r * 1.0,
      shell: 'outer',
      phase: (i * 0.73) % (Math.PI * 2),
      size: 1.6 + (i % 3) * 0.45,
    });
  }

  const innerCount = 30;
  for (let i = 0; i < innerCount; i++) {
    const y = 1 - (i / (innerCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i * 1.37 + 0.6;
    nodes.push({
      x: Math.cos(theta) * r * 0.56,
      y: y * 0.56,
      z: Math.sin(theta) * r * 0.56,
      shell: 'inner',
      phase: (i * 1.19) % (Math.PI * 2),
      size: 1.9 + (i % 2) * 0.55,
    });
  }

  // Precompute 3D geodesic neural edges ONCE (eliminates O(N^2) per-frame work & prevents flickering)
  const edges: LatticeEdge[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const na = nodes[i];
      const nb = nodes[j];
      const dx = na.x - nb.x;
      const dy = na.y - nb.y;
      const dz = na.z - nb.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (na.shell === 'outer' && nb.shell === 'outer' && dist < 0.57) {
        edges.push({a: i, b: j, shell: 'outer'});
      } else if (na.shell === 'inner' && nb.shell === 'inner' && dist < 0.44) {
        edges.push({a: i, b: j, shell: 'inner'});
      } else if (na.shell !== nb.shell && dist < 0.52 && (i + j) % 5 === 0) {
        edges.push({a: i, b: j, shell: 'bridge'});
      }
    }
  }

  return {nodes, edges};
}

const {nodes: NEURAL_LATTICE, edges: NEURAL_EDGES} = buildNeuralLattice();

/**
 * Real Movie-Style J.A.R.V.I.S. 3D Volumetric Hologram Core.
 * - Real-time 3D-projected neural sphere + precomputed geodesic synaptic filaments on crisp DPR canvas
 * - Counter-rotating precision SVG holographic azimuth calibration rings
 * - Tilted 3D equatorial hologram orbit rings + volumetric floor projection emitter base
 * - Audio-reactive pulse & mood-driven Stark Hologram palette (Cyan / Amber-Gold / Emerald)
 */
export const JarvisFace: React.FC<JarvisFaceProps> = ({
  mood,
  conversationMode = 'sleep',
  audioLevel,
  activeSecondsLeft = 0,
  assistantName = 'Jarvis',
  paused = false,
  onTap,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const moodRef = useRef<JarvisMood>(mood);
  const audioRef = useRef<number>(0);

  const isListening = mood === 'listening';
  const isThinking = mood === 'thinking';
  const isSpeaking = mood === 'speaking';
  const isActive = mood === 'active';
  const isStandby = mood === 'standby';

  const normalizedLevel = useMemo(() => {
    const raw = audioLevel > 1 ? audioLevel / 100 : audioLevel;
    return Math.min(1, Math.max(0, raw));
  }, [audioLevel]);

  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    audioRef.current = normalizedLevel;
  }, [normalizedLevel]);

  // 3D Volumetric Hologram Neural Sphere Renderer (Ultra-light ~30fps Canvas, pauses cleanly when obscured)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const runtime = detectDeviceRuntimeProfile();
    const isLite = runtime.tier === 'lite';
    const frameIntervalMs = Math.max(32, Math.round(1000 / runtime.targetFps));
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let angleY = 0.45;
    let angleX = 0.28;
    let smoothAudio = 0;
    let lastDraw = 0;
    let lastTs = performance.now();

    const drawFrame = (now: number) => {
      const dt = Math.min(0.06, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      const dpr = Math.min(runtime.maxCanvasDpr, window.devicePixelRatio || 1);
      const cssSize = canvas.clientWidth || 256;
      const targetPx = Math.round(cssSize * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssSize, cssSize);

      const isDark = document.documentElement.classList.contains('dark');
      const curMood = moodRef.current;
      const targetAudio = audioRef.current;
      smoothAudio += (targetAudio - smoothAudio) * Math.min(1, dt * 10);

      const speedMul =
        curMood === 'thinking'
          ? 2.3
          : curMood === 'listening'
            ? 1.45 + smoothAudio * 1.3
            : curMood === 'speaking'
              ? 1.35 + smoothAudio * 1.15
              : curMood === 'active'
                ? 1.05
                : 0.48;

      if (!reducedMotion && !paused) {
        angleY += dt * 0.52 * speedMul;
        angleX += dt * 0.19 * speedMul;
      }

      // Authentic Stark Hologram Palette per state & Light/Dark contrast
      let outerRgb = isDark ? '0, 224, 255' : '2, 132, 199'; // Electric Hologram Cyan / Sapphire
      let innerRgb = isDark ? '255, 184, 48' : '217, 119, 6'; // Stark J.A.R.V.I.S. Amber-Gold Core
      let accentRgb = isDark ? '124, 238, 255' : '14, 165, 233';

      if (curMood === 'thinking') {
        outerRgb = isDark ? '255, 190, 64' : '217, 119, 6';
        innerRgb = isDark ? '56, 224, 255' : '2, 132, 199';
        accentRgb = isDark ? '255, 225, 148' : '245, 158, 11';
      } else if (curMood === 'listening') {
        outerRgb = isDark ? '34, 238, 255' : '2, 132, 199';
        innerRgb = isDark ? '110, 245, 255' : '14, 165, 233';
        accentRgb = isDark ? '255, 200, 80' : '217, 119, 6';
      } else if (curMood === 'speaking') {
        outerRgb = isDark ? '0, 238, 220' : '13, 148, 136';
        innerRgb = isDark ? '255, 196, 72' : '217, 119, 6';
        accentRgb = isDark ? '100, 255, 230' : '20, 184, 166';
      }

      const cx = cssSize / 2;
      const cy = cssSize / 2;
      const baseRadius = cssSize * 0.345;
      const breath = reducedMotion
        ? 0
        : Math.sin(now * 0.0024) * 0.025 + smoothAudio * 0.11;
      const radius = baseRadius * (1 + breath);

      // 1. Volumetric Inner Core Glow (Stark Plasma Nucleus)
      const coreGlow = ctx.createRadialGradient(
        cx,
        cy,
        radius * 0.04,
        cx,
        cy,
        radius * 1.14
      );
      coreGlow.addColorStop(
        0,
        `rgba(${innerRgb}, ${isDark ? 0.44 + smoothAudio * 0.24 : 0.28 + smoothAudio * 0.18})`
      );
      coreGlow.addColorStop(
        0.35,
        `rgba(${outerRgb}, ${isDark ? 0.22 + smoothAudio * 0.14 : 0.14 + smoothAudio * 0.1})`
      );
      coreGlow.addColorStop(0.72, `rgba(${outerRgb}, ${isDark ? 0.06 : 0.04})`);
      coreGlow.addColorStop(1, `rgba(${outerRgb}, 0)`);
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.14, 0, Math.PI * 2);
      ctx.fill();

      // 2. Project 3D Neural Lattice Nodes
      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);
      const fov = 3.1;

      const projected: ProjectedNode[] = NEURAL_LATTICE.map((n) => {
        const pulseAmt =
          n.shell === 'inner'
            ? 0.06 * Math.sin(now * 0.0038 + n.phase) + smoothAudio * 0.13
            : 0.028 * Math.sin(now * 0.0024 + n.phase) + smoothAudio * 0.09;
        const nx = n.x * (1 + pulseAmt);
        const ny = n.y * (1 + pulseAmt);
        const nz = n.z * (1 + pulseAmt);

        const x1 = nx * cosY - nz * sinY;
        const z1 = nx * sinY + nz * cosY;
        const y2 = ny * cosX - z1 * sinX;
        const z2 = ny * sinX + z1 * cosX;

        const scale = fov / (fov - z2);
        return {
          sx: cx + x1 * radius * scale,
          sy: cy + y2 * radius * scale,
          z: z2,
          scale,
          shell: n.shell,
          phase: n.phase,
          size: n.size,
        };
      });

      // 3. Draw Precomputed 3D Geodesic Synaptic Filaments (lightweight stride on low-end phones)
      ctx.lineWidth = isDark ? 0.85 : 0.95;
      const moodBoost = curMood === 'standby' ? 0.78 : 1.0;
      const edgeStep = isLite ? 2 : 1;
      for (let ei = 0; ei < NEURAL_EDGES.length; ei += edgeStep) {
        const edge = NEURAL_EDGES[ei];
        const a = projected[edge.a];
        const b = projected[edge.b];
        const depthAlpha = Math.max(0.14, ((a.z + b.z) * 0.5 + 1.2) / 2.2);
        const baseAlpha =
          edge.shell === 'inner' ? 0.44 : edge.shell === 'bridge' ? 0.24 : 0.3;
        const rgb = edge.shell === 'inner' ? innerRgb : outerRgb;
        ctx.strokeStyle = `rgba(${rgb}, ${(depthAlpha * baseAlpha * moodBoost).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }

      // 4. Audio-Reactive Holographic Acoustic Wave Rings (Speaking / Listening / Thinking)
      if (curMood === 'speaking' || curMood === 'listening' || curMood === 'thinking') {
        for (let w = 0; w < 3; w++) {
          const phase = (now * 0.001 + w / 3) % 1;
          const waveR = radius * (0.48 + phase * (0.68 + smoothAudio * 0.22));
          const waveAlpha = (1 - phase) * (0.34 + smoothAudio * 0.3);
          ctx.strokeStyle = `rgba(${w % 2 === 0 ? accentRgb : innerRgb}, ${waveAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.2 - phase * 0.65;
          ctx.beginPath();
          ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 5. Render 3D Depth-Sorted Holographic Nodes
      const sorted = [...projected].sort((a, b) => a.z - b.z);
      for (const p of sorted) {
        const depth = Math.max(0.24, (p.z + 1.15) / 2.15);
        const nodeR = p.size * p.scale * (0.72 + smoothAudio * 0.34);
        const rgb = p.shell === 'inner' ? innerRgb : outerRgb;
        const alpha = depth * (curMood === 'standby' ? 0.8 : 0.98);

        if (p.z > 0.25) {
          ctx.fillStyle = `rgba(${rgb}, ${(alpha * 0.24).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, nodeR * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.9, nodeR), 0, Math.PI * 2);
        ctx.fill();
      }

      // 6. Central Equatorial Precision Scan Ring
      ctx.strokeStyle = `rgba(${outerRgb}, ${isDark ? 0.28 : 0.24})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.07, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const tick = (now: number) => {
      // Adaptive FPS cap (30fps standard, 18fps on low-end / older Android phones for zero lag)
      if (now - lastDraw >= frameIntervalMs) {
        lastDraw = now;
        drawFrame(now);
      }
      if (!reducedMotion && !paused && !document.hidden) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    drawFrame(performance.now());
    if (!reducedMotion && !paused && !document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    const handleVisibility = () => {
      if (!document.hidden && !reducedMotion && !paused) {
        lastTs = performance.now();
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(tick);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.cancelAnimationFrame(rafId);
    };
  }, [paused]);

  const displayName =
    assistantName.trim().toLowerCase() === 'jarvis'
      ? 'J.A.R.V.I.S.'
      : assistantName.trim().toUpperCase();

  const stateCaption = isListening
    ? 'LISTENING'
    : isThinking
      ? 'PROCESSING'
      : isSpeaking
        ? 'SPEAKING'
        : isActive && activeSecondsLeft > 0
          ? `ACTIVE · ${activeSecondsLeft}s`
          : conversationMode === 'active'
            ? 'ACTIVE'
            : null;

  const primaryStroke = isThinking
    ? 'text-[#D97706] dark:text-[#FBBF24]'
    : isSpeaking
      ? 'text-[#0D9488] dark:text-[#2DD4BF]'
      : 'text-[#0284C7] dark:text-[#00D8FF]';

  const outerSpinClass = isThinking || isListening
    ? 'holo-spin-fast'
    : 'holo-spin-slow';

  const innerSpinClass = isThinking || isSpeaking
    ? 'holo-spin-reverse-fast'
    : 'holo-spin-reverse';

  return (
    <div className="relative flex flex-col items-center justify-center">
      <button
        type="button"
        data-voice-control="true"
        data-testid="jarvis-core-button"
        data-mood={mood}
        onClick={onTap}
        aria-label={
          isListening
            ? 'Jarvis hologram core is listening — tap to finish'
            : isSpeaking
              ? 'Jarvis is speaking — tap to interrupt'
              : 'Tap Jarvis Hologram Core to speak'
        }
        className="group relative flex h-[252px] w-[252px] sm:h-[296px] sm:w-[296px] items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00D8FF] focus-visible:ring-offset-4 focus-visible:ring-offset-[#F2F6FB] dark:focus-visible:ring-offset-[#030812] cursor-pointer select-none transition-transform duration-200 active:scale-[0.97]"
        style={{perspective: '900px'}}
      >
        {/* Ambient Holographic Field Halo */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-4 rounded-full blur-3xl transition-opacity duration-500 holo-breathe ${
            isThinking
              ? 'bg-[radial-gradient(circle,rgba(251,191,36,0.32),rgba(0,216,255,0.12)_55%,transparent_75%)]'
              : isSpeaking
                ? 'bg-[radial-gradient(circle,rgba(45,212,191,0.34),rgba(251,191,36,0.14)_55%,transparent_75%)]'
                : 'bg-[radial-gradient(circle,rgba(0,216,255,0.28),rgba(251,191,36,0.12)_52%,transparent_75%)]'
          } ${isStandby ? 'opacity-50 dark:opacity-65' : 'opacity-85 dark:opacity-100'}`}
        />

        {/* Tilted 3D Perspective Equatorial Hologram Orbit Ring A */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-[-6%] rounded-full border border-dashed border-[#0284C7]/40 dark:border-[#00D8FF]/45 ${
            isThinking || isListening ? 'holo-orbit-fast' : 'holo-orbit-a'
          }`}
        >
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-[#0284C7] dark:bg-[#7CEEFF] shadow-[0_0_12px_#00D8FF]" />
        </span>

        {/* Tilted 3D Perspective Equatorial Hologram Orbit Ring B */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[2%] rounded-full border border-[#D97706]/35 dark:border-[#FBBF24]/40 holo-orbit-b"
        >
          <span className="absolute -bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[#D97706] dark:bg-[#FBBF24] shadow-[0_0_10px_#FBBF24]" />
        </span>

        {/* Outer Precision Stark Holographic Azimuth Ring (SVG) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 300 300"
          className={`pointer-events-none absolute inset-0 h-full w-full ${primaryStroke} ${outerSpinClass} transition-colors duration-300`}
        >
          {/* Outer segmented telemetry arcs */}
          <circle
            cx="150"
            cy="150"
            r="142"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeDasharray="34 14 8 14 58 18"
            opacity="0.55"
          />
          {/* Fine 360-degree holographic tick dial */}
          <circle
            cx="150"
            cy="150"
            r="134"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeDasharray="1.5 8.2"
            opacity="0.32"
          />
          {/* Highlighted quadrant calliper arcs */}
          <circle
            cx="150"
            cy="150"
            r="146"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray="24 205"
            opacity="0.88"
          />
        </svg>

        {/* Counter-Rotating Inner Holographic Geometry Ring (SVG) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 300 300"
          className={`pointer-events-none absolute inset-[9%] h-[82%] w-[82%] text-[#D97706] dark:text-[#FBBF24] ${innerSpinClass} transition-colors duration-300`}
        >
          <circle
            cx="150"
            cy="150"
            r="132"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeDasharray="18 22 46 28"
            opacity="0.52"
          />
          <circle
            cx="150"
            cy="150"
            r="122"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="3 16"
            opacity="0.4"
          />
        </svg>

        {/* Real-Time 3D-Projected Volumetric Neural Sphere Canvas */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none relative z-10 h-[84%] w-[84%] rounded-full"
        />

        {/* Crisp Centered Holographic Core Identity Overlay */}
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center">
          <span
            className="font-display text-sm sm:text-base font-bold tracking-[0.26em] text-[#0F172A] dark:text-[#ECFAFF] drop-shadow-[0_0_12px_rgba(0,216,255,0.65)] pl-[0.26em]"
          >
            {displayName}
          </span>
          {stateCaption && (
            <span className="mt-1 font-mono text-[10px] font-semibold tracking-[0.18em] tabular-nums text-[#0369A1] dark:text-[#7CEEFF] pl-[0.18em]">
              {stateCaption}
            </span>
          )}
        </div>
      </button>

      {/* Volumetric Hologram Projector Light Cone & Emitter Base */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative -mt-2 flex flex-col items-center"
      >
        <div
          className="h-8 w-36 sm:w-44 holo-beam"
          style={{
            background:
              'linear-gradient(180deg, rgba(0,216,255,0.22) 0%, rgba(251,191,36,0.08) 55%, rgba(0,216,255,0) 100%)',
            clipPath: 'polygon(22% 0%, 78% 0%, 100% 100%, 0% 100%)',
          }}
        />
        <div className="-mt-1 h-[2px] w-28 sm:w-36 rounded-full bg-gradient-to-r from-transparent via-[#0284C7]/60 dark:via-[#00D8FF]/80 to-transparent shadow-[0_0_16px_rgba(0,216,255,0.75)]" />
        <div className="mt-1 h-[1px] w-16 sm:w-20 rounded-full bg-gradient-to-r from-transparent via-[#D97706]/50 dark:via-[#FBBF24]/70 to-transparent" />
      </div>
    </div>
  );
};
