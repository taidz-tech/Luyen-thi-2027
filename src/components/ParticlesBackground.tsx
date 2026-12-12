import React from 'react';

/**
 * Lightweight GPU-composited ambient backdrop.
 * Eliminates the heavy 60fps JS canvas redraw loop so file uploads,
 * PDF E-book rendering, and exam navigation stay silky fast on all devices.
 */
export const ParticlesBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none -z-10 overflow-hidden bg-slate-950"
    >
      {/* Soft radial atmosphere */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 80% 55% at 50% 10%, rgba(30, 41, 59, 0.55) 0%, rgba(15, 23, 42, 0.85) 55%, rgba(2, 6, 23, 1) 100%)',
        }}
      />
      {/* Subtle architectural grid */}
      <div className="absolute inset-0 bg-grid-pattern opacity-40" />
      {/* Static warm gold & sapphire ambient glows */}
      <div className="absolute -top-24 left-1/4 w-[32rem] h-[32rem] rounded-full bg-amber-500/[0.06] blur-3xl" />
      <div className="absolute top-1/3 right-0 w-[28rem] h-[28rem] rounded-full bg-sky-500/[0.05] blur-3xl" />
      <div className="absolute bottom-0 left-0 w-[26rem] h-[26rem] rounded-full bg-indigo-500/[0.05] blur-3xl" />
    </div>
  );
};
