import React, { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Square, Volume2 } from 'lucide-react';

interface AudioPlayerProps {
  src: string;
  title?: string;
  subtitle?: string;
  onRegenerate?: () => void;
  externalSeekSec?: number | null;
  onTimeUpdate?: (timeSec: number) => void;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  src,
  title,
  subtitle,
  onRegenerate,
  externalSeekSec,
  onTimeUpdate,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(0.9);
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(src, { credentials: 'include' });
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const ctx = new AudioContext();
        try {
          const decoded = await ctx.decodeAudioData(buf);
          if (cancelled) return;
          const ch = decoded.getChannelData(0);
          const bars = 64;
          const block = Math.max(1, Math.floor(ch.length / bars));
          const computed: number[] = [];
          for (let i = 0; i < bars; i++) {
            let max = 0;
            const start = i * block;
            const end = Math.min(ch.length, start + block);
            for (let j = start; j < end; j += Math.max(1, Math.floor(block / 16))) {
              const v = Math.abs(ch[j]);
              if (v > max) max = v;
            }
            computed.push(Math.max(0.08, Math.min(1, max)));
          }
          setPeaks(computed);
        } finally {
          await ctx.close();
        }
      } catch {
        setPeaks(Array.from({ length: 64 }, (_, i) => 0.25 + 0.45 * Math.abs(Math.sin(i * 0.45))));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    if (typeof externalSeekSec === 'number' && audioRef.current) {
      audioRef.current.currentTime = externalSeekSec;
      setCurrentTime(externalSeekSec);
    }
  }, [externalSeekSec]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const bars = peaks.length > 0 ? peaks : Array.from({ length: 64 }, () => 0.2);
    const ratio = duration > 0 ? currentTime / duration : 0;
    const barW = width / bars.length;

    bars.forEach((amp, idx) => {
      const x = idx * barW + 1;
      const w = Math.max(2, barW - 2);
      const h = Math.max(4, amp * (height - 8));
      const y = (height - h) / 2;
      const barPos = (idx + 0.5) / bars.length;
      ctx.fillStyle = barPos <= ratio ? '#22D3EE' : 'rgba(161, 161, 170, 0.32)';
      ctx.fillRect(x, y, w, h);
    });
  }, [peaks, currentTime, duration]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      await el.play();
      setPlaying(true);
    }
  };

  const handleStop = () => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setCurrentTime(0);
    setPlaying(false);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
    }
    setCurrentTime(val);
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!duration || !canvasRef.current || !audioRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    audioRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-4 space-y-3">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setCurrentTime(t);
          onTimeUpdate?.(t);
        }}
        onEnded={() => setPlaying(false)}
      />

      {(title || subtitle) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {title && <p className="text-sm font-medium text-zinc-100">{title}</p>}
            {subtitle && <p className="text-xs text-zinc-400">{subtitle}</p>}
          </div>
          <span className="font-mono text-xs tabular-nums text-zinc-400">
            {formatClock(currentTime)} / {formatClock(duration)}
          </span>
        </div>
      )}

      <canvas
        ref={canvasRef}
        width={640}
        height={48}
        onClick={handleCanvasClick}
        className="w-full h-12 rounded-lg bg-[#09090B] border border-white/[0.06] cursor-pointer"
        aria-label="Audio waveform scrubber"
      />

      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.05}
        value={currentTime}
        onChange={handleSeek}
        aria-label="Seek audio position"
        className="w-full accent-indigo-500 h-1.5 bg-zinc-800 rounded-lg cursor-pointer"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? 'Pause audio' : 'Play audio'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={handleStop}
            aria-label="Stop audio"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Stop</span>
          </button>
          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Regenerate</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <span>Speed</span>
            <select
              value={playbackRate}
              onChange={(e) => {
                const next = Number(e.target.value);
                setPlaybackRate(next);
                if (audioRef.current) audioRef.current.playbackRate = next;
              }}
              className="bg-[#09090B] border border-white/10 rounded-md px-2 py-1 text-xs text-zinc-200 font-mono tabular-nums"
            >
              <option value={0.75}>0.75x</option>
              <option value={1}>1.0x</option>
              <option value={1.25}>1.25x</option>
              <option value={1.5}>1.5x</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
            <Volume2 className="w-3.5 h-3.5" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                if (audioRef.current) audioRef.current.volume = v;
              }}
              aria-label="Audio volume"
              className="w-20 accent-cyan-400"
            />
          </label>

          <a
            href={src}
            download
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 hover:bg-white/5 text-zinc-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </a>
        </div>
      </div>
    </div>
  );
};
