import React, {useState} from 'react';
import {FlashlightOff} from 'lucide-react';

interface ScreenTorchOverlayProps {
  open: boolean;
  onClose: () => void;
}

export const ScreenTorchOverlay: React.FC<ScreenTorchOverlayProps> = ({
  open,
  onClose,
}) => {
  const [intensity, setIntensity] = useState(100);

  if (!open) return null;

  const opacity = Math.max(0.25, intensity / 100);

  return (
    <div
      role="dialog"
      aria-label="Screen Flashlight"
      className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-black"
    >
      <div
        className="pointer-events-none absolute inset-0 bg-white transition-opacity"
        style={{opacity}}
      />

      <div className="relative z-10 mb-10 flex w-full max-w-xs flex-col items-center gap-4 rounded-2xl border border-zinc-300 bg-zinc-950/90 p-5 text-white shadow-xl backdrop-blur-md">
        <div className="flex w-full items-center justify-between text-xs text-zinc-300">
          <span>Screen Light Brightness</span>
          <span className="font-mono tabular-nums">{intensity}%</span>
        </div>

        <input
          type="range"
          min={25}
          max={100}
          value={intensity}
          onChange={(e) => setIntensity(Number(e.target.value))}
          aria-label="Screen light brightness"
          className="w-full accent-[#E5A23C]"
        />

        <button
          type="button"
          onClick={onClose}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E5A23C] px-5 py-3 text-sm font-semibold text-zinc-950 hover:bg-[#D4912B] transition-colors"
        >
          <FlashlightOff className="h-4 w-4" />
          <span>Turn Off Flashlight</span>
        </button>
      </div>
    </div>
  );
};
