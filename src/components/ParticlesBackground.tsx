import React from 'react';

/**
 * Lightweight GPU-composited ambient backdrop supporting both Light & Dark themes.
 * Eliminates heavy 60fps JS canvas loops so uploads, PDF rendering, and navigation stay fast.
 */
export const ParticlesBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none -z-10 overflow-hidden bg-slate-50 dark:bg-slate-950 transition-colors duration-300"
    >
      {/* Light mode soft architectural daylight gradient */}
      <div
        className="absolute inset-0 dark:hidden"
        style={{
          background:
            'radial-gradient(ellipse 85% 60% at 50% 0%, rgba(254, 243, 199, 0.55) 0%, rgba(241, 245, 249, 0.85) 55%, rgba(248, 250, 252, 1) 100%)',
        }}
      />
      {/* Dark mode soft radial atmosphere */}
      <div
        className="absolute inset-0 hidden dark:block"
        style={{
          background:
            'radial-gradient(ellipse 80% 55% at 50% 10%, rgba(30, 41, 59, 0.55) 0%, rgba(15, 23, 42, 0.85) 55%, rgba(2, 6, 23, 1) 100%)',
        }}
      />
      {/* Subtle architectural grid */}
      <div className="absolute inset-0 bg-grid-pattern opacity-70 dark:opacity-40" />
      {/* Static warm gold & sapphire ambient glows */}
      <div className="absolute -top-24 left-1/4 w-[32rem] h-[32rem] rounded-full bg-amber-400/[0.14] dark:bg-amber-500/[0.06] blur-3xl" />
      <div className="absolute top-1/3 right-0 w-[28rem] h-[28rem] rounded-full bg-sky-400/[0.12] dark:bg-sky-500/[0.05] blur-3xl" />
      <div className="absolute bottom-0 left-0 w-[26rem] h-[26rem] rounded-full bg-indigo-400/[0.10] dark:bg-indigo-500/[0.05] blur-3xl" />
    </div>
  );
};
