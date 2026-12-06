import React, { useEffect, useRef, useState } from 'react';
import { getApiEndpoint } from '../client/apiConfig.ts';
import { sfx } from '../client/sound.ts';
import { HERO_CLASSES, type HeroClassId, type UserProfile } from '../shared/types.ts';
import { PixelHeroPreview } from './PixelHeroPreview.tsx';
import { FullChangelogModal } from './FullChangelogModal.tsx';
import { CHANGELOG_DATA } from '../data/changelog.ts';
import {
  PixelCornerRivets,
  PixelRpgDialogBox,
  PixelScenicBackdrop,
  PixelScrollBanner,
} from './PixelUiChrome.tsx';

interface LoginScreenProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
  sessionNotice?: string | null;
}

type ScreenView = 'title' | 'login' | 'register';

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onAuthenticated,
  sessionNotice,
}) => {
  const [view, setView] = useState<ScreenView>('title');
  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem('beyond_last_username') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [preferredClass, setPreferredClass] = useState<HeroClassId>('vanguard');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFullChangelog, setShowFullChangelog] = useState(false);
  const [muted, setMuted] = useState(() => sfx.isMuted());

  const latestChangelog = CHANGELOG_DATA[0];
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Subtle floating square pixel embers
  useEffect(() => {
    const canvas = fxCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = (canvas.width = window.innerWidth);
    let h = (canvas.height = window.innerHeight);

    const onResize = () => {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const motes = Array.from({ length: 16 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 10,
      vy: -8 - Math.random() * 14,
      size: Math.random() < 0.4 ? 3 : 2,
      phase: Math.random() * Math.PI * 2,
    }));

    let rafId = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);

      for (const m of motes) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.y < -10) {
          m.y = h + 10;
          m.x = Math.random() * w;
        }
        if (m.x < -10) m.x = w + 10;
        if (m.x > w + 10) m.x = -10;

        const alpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(now * 0.003 + m.phase));
        ctx.fillStyle = `rgba(254, 215, 110, ${alpha.toFixed(3)})`;
        ctx.fillRect(Math.round(m.x), Math.round(m.y), m.size, m.size);
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const switchView = (next: ScreenView) => {
    sfx.playUiClick();
    setView(next);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    sfx.playUiClick();
    setErrorMsg(null);

    const trimmedUser = username.trim();
    if (trimmedUser.length < 2) {
      setErrorMsg('Enter a username (at least 2 characters).');
      return;
    }
    if (view === 'register') {
      if (password.length < 8) {
        setErrorMsg('Enter a password (at least 8 characters).');
        return;
      }
    } else if (!password) {
      setErrorMsg('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = view === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(getApiEndpoint(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: trimmedUser,
          password,
          preferredClass,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        sfx.playUiCancel();
        setErrorMsg(data.error || 'Authentication failed.');
        return;
      }

      sfx.playUiConfirm();
      try {
        localStorage.setItem('beyond_last_username', data.user.username);
      } catch {
        // ignore
      }
      onAuthenticated(data.token, data.user);
    } catch {
      sfx.playUiCancel();
      setErrorMsg('Unable to reach game server. Retrying shortly.');
    } finally {
      setLoading(false);
    }
  };

  const selectedHero = HERO_CLASSES[preferredClass];

  const dialogLines =
    view === 'title'
      ? [
          'The torches of the outer keep burn low...',
          'Delve 10 shifting floors solo or with up to 4 heroes.',
          'Sign in to continue, or create a new adventurer.',
        ]
      : view === 'login'
        ? [
            'Enter your adventurer name and password to return to the Sanctuary.',
            'Your hero oath, gold, relics, and progress wait inside.',
          ]
        : [
            `Hero Selected: ${selectedHero.name} (${selectedHero.title}) — ${selectedHero.weapon}`,
            `${selectedHero.passiveName}: ${selectedHero.passiveDesc}`,
            'Note: Each account permanently binds to 1 hero class.',
          ];

  return (
    <main className="relative h-[100dvh] w-screen overflow-y-auto overflow-x-hidden select-none bg-[#08070D] flex flex-col justify-between p-4 sm:p-6">
      <PixelScenicBackdrop variant="twilight" />

      {/* Subtle floating square pixel embers */}
      <canvas
        ref={fxCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-0"
      />

      {/* Quiet Top-Right Utility Button */}
      <div className="relative z-10 flex justify-end">
        <button
          type="button"
          onClick={() => {
            const next = sfx.toggleMute();
            setMuted(next);
            if (!next) sfx.playUiClick('confirm');
          }}
          className="stone-button stone-button-dark px-3 py-1.5 text-[11px] font-mono min-h-[38px]"
          title={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
        >
          {muted ? 'SFX: Off' : 'SFX: On'}
        </button>
      </div>

      {/* Center Stage: Scroll Banner + Focused 3-Button Menu OR Auth Plaque */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-7 sm:gap-9 py-2">
        <PixelScrollBanner
          title="BEYOND"
          subtitle="16-Bit Co-Op Dungeon RPG"
        />

        {sessionNotice && view === 'title' && (
          <div
            role="status"
            className="w-full max-w-[360px] px-3.5 py-2 text-xs font-mono border bg-[#2D1B14] border-[#D9AA52] text-[#FDE68A] text-center"
          >
            {sessionNotice}
          </div>
        )}

        {view === 'title' ? (
          <nav
            aria-label="Title Menu"
            className="flex flex-col items-center gap-3 w-full max-w-[260px]"
          >
            <button
              type="button"
              onClick={() => switchView('login')}
              className="pixel-rpg-btn pixel-rpg-btn-gold w-full h-12 text-lg"
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => switchView('register')}
              className="pixel-rpg-btn pixel-rpg-btn-crimson w-full h-12 text-lg"
            >
              New Adventurer
            </button>
            <button
              type="button"
              onClick={() => {
                sfx.playUiClick();
                setShowFullChangelog(true);
              }}
              className="pixel-rpg-btn pixel-rpg-btn-plum w-full h-11 text-base"
            >
              Patch Notes
            </button>
          </nav>
        ) : (
          <section
            aria-label={view === 'login' ? 'Log In' : 'Create Account'}
            className="pixel-banner-plaque relative w-full max-w-[400px] p-5 sm:p-6 space-y-4"
          >
            <PixelCornerRivets size="md" />

            <div className="flex items-center justify-between gap-3 border-b-2 border-[#14131C] pb-3">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#FCD34D] [text-shadow:2px_2px_0_#09080E]">
                {view === 'login' ? 'Log In' : 'Create Account'}
              </h1>
              <button
                type="button"
                onClick={() => switchView('title')}
                className="stone-button stone-button-dark px-3 py-1 text-xs min-h-[36px]"
              >
                Back
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              {(errorMsg || (view === 'login' && sessionNotice)) && (
                <div
                  role="status"
                  className="px-3 py-2 text-xs font-mono border bg-[#3D2429] border-[#9E424B] text-[#FECACA]"
                >
                  {errorMsg || sessionNotice}
                </div>
              )}

              <label className="stone-input flex items-center gap-3 px-3.5 h-11">
                <span className="sr-only">Username</span>
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  maxLength={20}
                  className="w-full bg-transparent font-display text-base text-[#F3F2F7] placeholder:text-[#9694A1] focus:outline-none"
                />
              </label>

              <label className="stone-input flex items-center gap-2 px-3.5 h-11">
                <span className="sr-only">Password</span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete={view === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={view === 'register' ? 'Password (8+ chars)' : 'Password'}
                  className="w-full bg-transparent font-display text-base text-[#F3F2F7] placeholder:text-[#9694A1] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    sfx.playUiClick();
                    setShowPassword((prev) => !prev);
                  }}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="text-xs font-mono text-[#AEACB8] hover:text-white px-2 min-h-[36px] cursor-pointer"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </label>

              {view === 'register' && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-[#FCD34D] font-bold">Choose Hero Class</span>
                    <span className="text-[#9E9CAE]">HP {selectedHero.maxHp} · DMG {selectedHero.damage}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(Object.keys(HERO_CLASSES) as HeroClassId[]).map((cid) => {
                      const c = HERO_CLASSES[cid];
                      const active = preferredClass === cid;
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() => {
                            sfx.playUiClick();
                            setPreferredClass(cid);
                          }}
                          className={`stone-button flex-col gap-1 py-2 px-1 h-auto ${
                            active ? 'stone-button-gold' : 'stone-button-dark'
                          }`}
                        >
                          <PixelHeroPreview heroClass={cid} size={32} />
                          <span className="text-[10px] leading-none truncate max-w-full">
                            {c.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="pixel-rpg-btn pixel-rpg-btn-gold w-full h-12 text-lg mt-2"
              >
                {loading
                  ? 'Connecting...'
                  : view === 'login'
                    ? 'Enter Sanctuary'
                    : 'Forge Adventurer'}
              </button>
            </form>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => switchView(view === 'login' ? 'register' : 'login')}
                className="text-xs font-mono text-[#D9AA52] hover:text-[#FEF08A] underline underline-offset-4 cursor-pointer"
              >
                {view === 'login' ? 'Need an account? Create one' : 'Already sworn? Log in'}
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Bottom Version Stamp + Signature Gold-Trimmed RPG Dialogue Box */}
      <footer className="relative z-10 w-full max-w-[920px] mx-auto space-y-2 pt-2">
        <div className="flex justify-end px-1">
          <button
            type="button"
            onClick={() => {
              sfx.playUiClick();
              setShowFullChangelog(true);
            }}
            className="font-mono text-xs text-[#E2E0EC]/80 hover:text-[#FCD34D] cursor-pointer [text-shadow:1px_1px_0_#07050A]"
          >
            Beyond {latestChangelog.version}
          </button>
        </div>

        <PixelRpgDialogBox lines={dialogLines} />
      </footer>

      <FullChangelogModal
        isOpen={showFullChangelog}
        onClose={() => setShowFullChangelog(false)}
      />
    </main>
  );
};
