/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * NEXVORA: Cash Flow Catcher — Offline HTML5 Canvas Mini-Game
 * Sleek corporate dark-themed catching game activated when offline.
 */

import React, { useEffect, useRef, useState } from 'react';
import { WifiOff, Play, RotateCcw, Trophy, Heart, Shield, Zap, ArrowLeft, ArrowRight, X } from 'lucide-react';

interface FallingItem {
  id: number;
  x: number;
  y: number;
  speed: number;
  type: 'revenue' | 'expense' | 'ai_chip';
  label: string;
  value: number;
  width: number;
  height: number;
  wobble: number;
}

interface FloatingText {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
  alpha: number;
}

const CANVAS_WIDTH = 480;
const CANVAS_HEIGHT = 340;
const DRONE_Y = 296;

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const radius = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export const OfflineGame: React.FC<{ forceShow?: boolean; onCloseTest?: () => void }> = ({
  forceShow = false,
  onCloseTest,
}) => {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [skipped, setSkipped] = useState<boolean>(false);
  const [gameState, setGameState] = useState<'start' | 'playing' | 'gameover'>('start');
  const [score, setScore] = useState<number>(0);
  const [highScore, setHighScore] = useState<number>(0);
  const [lives, setLives] = useState<number>(3);
  const [shieldActive, setShieldActive] = useState<boolean>(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const requestRef = useRef<number>(0);
  const lastSpawnRef = useRef<number>(0);
  const shieldTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpeedLabelRef = useRef<number>(1);

  // Game entities refs for canvas loop
  const playerRef = useRef({ x: 208, y: DRONE_Y, width: 64, height: 28, speed: 7 });
  const itemsRef = useRef<FallingItem[]>([]);
  const floatTextsRef = useRef<FloatingText[]>([]);
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const scoreRef = useRef<number>(0);
  const livesRef = useRef<number>(3);
  const shieldRef = useRef<boolean>(false);

  // Load high score from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('nexvora_cash_flow_high_score');
      if (saved) setHighScore(parseInt(saved, 10) || 0);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Monitor browser online/offline status strictly
  useEffect(() => {
    const syncNetworkStatus = () => {
      const offline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
      setIsOffline(offline);
      if (offline) {
        setSkipped(false);
      }
    };

    const handleOnline = () => {
      setIsOffline(false);
    };
    const handleOffline = () => {
      setIsOffline(true);
      setSkipped(false);
    };

    syncNetworkStatus();
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Reset skip state whenever test preview is explicitly opened
  useEffect(() => {
    if (forceShow) {
      setSkipped(false);
    }
  }, [forceShow]);

  // Keyboard controls
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = true;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = true;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = false;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);

  // Cleanup shield timer on unmount
  useEffect(() => {
    return () => {
      if (shieldTimeoutRef.current) {
        clearTimeout(shieldTimeoutRef.current);
      }
    };
  }, []);

  const isVisible = (isOffline || forceShow) && !skipped;

  const handleSkipGame = () => {
    if (requestRef.current) {
      cancelAnimationFrame(requestRef.current);
      requestRef.current = 0;
    }
    if (shieldTimeoutRef.current) {
      clearTimeout(shieldTimeoutRef.current);
      shieldTimeoutRef.current = null;
    }
    setSkipped(true);
    setGameState('start');
    if (forceShow && onCloseTest) {
      onCloseTest();
    }
  };

  const startGame = () => {
    if (shieldTimeoutRef.current) {
      clearTimeout(shieldTimeoutRef.current);
      shieldTimeoutRef.current = null;
    }
    scoreRef.current = 0;
    livesRef.current = 3;
    shieldRef.current = false;
    lastSpeedLabelRef.current = 1;
    lastSpawnRef.current = 0;
    setScore(0);
    setLives(3);
    setShieldActive(false);
    setSpeedMultiplier(1);
    itemsRef.current = [];
    floatTextsRef.current = [];
    playerRef.current.x = (CANVAS_WIDTH - playerRef.current.width) / 2;
    playerRef.current.y = DRONE_Y;
    setGameState('playing');
  };

  // Main Canvas Game Loop (runs strictly while visible and playing)
  useEffect(() => {
    if (!isVisible || gameState !== 'playing') return;

    let lastTime = performance.now();

    const updateGame = (time: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dt = Math.min((time - lastTime) / 1000, 0.1);
      const frameScale = dt * 60;
      lastTime = time;

      // 1. Move Player Data Drone
      const p = playerRef.current;
      if (keysRef.current.left) {
        p.x -= p.speed * 1.4 * frameScale;
      }
      if (keysRef.current.right) {
        p.x += p.speed * 1.4 * frameScale;
      }
      p.x = Math.max(10, Math.min(canvas.width - p.width - 10, p.x));

      // 2. Spawn falling business items
      if (time - lastSpawnRef.current > Math.max(380, 1050 - scoreRef.current * 0.06)) {
        lastSpawnRef.current = time;
        const rand = Math.random();
        let type: 'revenue' | 'expense' | 'ai_chip' = 'revenue';
        let label = '₹ Invoice';
        let value = 100;

        if (rand < 0.48) {
          type = 'revenue';
          const amounts = [500, 1000, 2500, 5000];
          value = amounts[Math.floor(Math.random() * amounts.length)];
          label = `+₹${value}`;
        } else if (rand < 0.85) {
          type = 'expense';
          const penalties = ['Tax Notice', 'GST Audit', 'Overdue Bill', 'Vendor Cost'];
          label = penalties[Math.floor(Math.random() * penalties.length)];
          value = -1;
        } else {
          type = 'ai_chip';
          label = '⚡ AI Quota';
          value = 500;
        }

        const itemWidth = type === 'ai_chip' ? 54 : 68;
        itemsRef.current.push({
          id: Math.random(),
          x: Math.random() * (canvas.width - itemWidth - 12) + 6,
          y: -36,
          speed: (2.2 + Math.random() * 2.2) * (1 + Math.min(scoreRef.current * 0.00015, 1.5)),
          type,
          label,
          value,
          width: itemWidth,
          height: 28,
          wobble: Math.random() * Math.PI * 2,
        });
      }

      // 3. Update items and throttle HUD speed readout updates
      const currentSpeedMultiplier = Math.min(4.0, 1 + scoreRef.current * 0.0002);
      const roundedSpeed = Math.round(currentSpeedMultiplier * 10) / 10;
      if (roundedSpeed !== lastSpeedLabelRef.current) {
        lastSpeedLabelRef.current = roundedSpeed;
        setSpeedMultiplier(roundedSpeed);
      }

      for (let i = itemsRef.current.length - 1; i >= 0; i--) {
        const item = itemsRef.current[i];
        item.y += item.speed * currentSpeedMultiplier * frameScale;
        item.wobble += 0.05 * frameScale;
        item.x = Math.max(
          4,
          Math.min(canvas.width - item.width - 4, item.x + Math.sin(item.wobble) * 0.65 * frameScale)
        );

        // Check collision with player drone
        const hit =
          item.x + item.width > p.x &&
          item.x < p.x + p.width &&
          item.y + item.height > p.y &&
          item.y < p.y + p.height;

        if (hit) {
          if (item.type === 'revenue') {
            scoreRef.current += item.value;
            setScore(scoreRef.current);
            floatTextsRef.current.push({
              id: Math.random(),
              text: `+₹${item.value}`,
              x: item.x + item.width / 2,
              y: item.y,
              color: '#34d399',
              alpha: 1.0,
            });
          } else if (item.type === 'ai_chip') {
            scoreRef.current += 500;
            setScore(scoreRef.current);
            shieldRef.current = true;
            setShieldActive(true);
            if (shieldTimeoutRef.current) {
              clearTimeout(shieldTimeoutRef.current);
            }
            shieldTimeoutRef.current = setTimeout(() => {
              shieldRef.current = false;
              setShieldActive(false);
            }, 6000);
            floatTextsRef.current.push({
              id: Math.random(),
              text: '⚡ SHIELD +500',
              x: item.x + item.width / 2,
              y: item.y,
              color: '#fbbf24',
              alpha: 1.0,
            });
          } else {
            // Expense / Tax notice
            if (shieldRef.current) {
              floatTextsRef.current.push({
                id: Math.random(),
                text: '🛡️ Shield Blocked!',
                x: item.x + item.width / 2,
                y: item.y,
                color: '#60a5fa',
                alpha: 1.0,
              });
            } else {
              livesRef.current -= 1;
              setLives(livesRef.current);
              floatTextsRef.current.push({
                id: Math.random(),
                text: '💥 -1 LIFE',
                x: item.x + item.width / 2,
                y: item.y,
                color: '#f87171',
                alpha: 1.0,
              });

              if (livesRef.current <= 0) {
                setHighScore((prev) => {
                  const newHigh = Math.max(prev, scoreRef.current);
                  try {
                    localStorage.setItem('nexvora_cash_flow_high_score', String(newHigh));
                  } catch {
                    // Ignore storage error
                  }
                  return newHigh;
                });
                setGameState('gameover');
                return;
              }
            }
          }
          itemsRef.current.splice(i, 1);
          continue;
        }

        // Remove if off screen
        if (item.y > canvas.height + 50) {
          itemsRef.current.splice(i, 1);
        }
      }

      // 4. Update floating texts
      for (let j = floatTextsRef.current.length - 1; j >= 0; j--) {
        const ft = floatTextsRef.current[j];
        ft.y -= 1.2 * frameScale;
        ft.alpha -= 0.025 * frameScale;
        if (ft.alpha <= 0) {
          floatTextsRef.current.splice(j, 1);
        }
      }

      // 5. Render to Canvas
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Background grid lines
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.4)';
      ctx.lineWidth = 1;
      for (let x = 0; x < canvas.width; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
      }
      for (let y = 0; y < canvas.height; y += 40) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
      }

      // Render Falling Items
      itemsRef.current.forEach((item) => {
        ctx.save();
        ctx.shadowBlur = 12;
        if (item.type === 'revenue') {
          ctx.fillStyle = '#065f46';
          ctx.shadowColor = '#34d399';
          ctx.strokeStyle = '#34d399';
        } else if (item.type === 'ai_chip') {
          ctx.fillStyle = '#78350f';
          ctx.shadowColor = '#fbbf24';
          ctx.strokeStyle = '#fbbf24';
        } else {
          ctx.fillStyle = '#7f1d1d';
          ctx.shadowColor = '#f87171';
          ctx.strokeStyle = '#f87171';
        }
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        drawRoundedRectPath(ctx, item.x, item.y, item.width, item.height, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '10px Inter, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(item.label, item.x + item.width / 2, item.y + 18);
        ctx.restore();
      });

      // Render Player Data Drone
      ctx.save();
      ctx.shadowBlur = 18;
      ctx.shadowColor = shieldRef.current ? '#60a5fa' : '#34d399';
      ctx.fillStyle = shieldRef.current ? '#1e3a8a' : '#064e3b';
      ctx.strokeStyle = shieldRef.current ? '#60a5fa' : '#10b981';
      ctx.lineWidth = 2;

      // Drone Body (Futuristic Wedge)
      ctx.beginPath();
      ctx.moveTo(p.x + p.width / 2, p.y);
      ctx.lineTo(p.x + p.width, p.y + p.height);
      ctx.lineTo(p.x, p.y + p.height);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Core engine glow
      ctx.fillStyle = shieldRef.current ? '#93c5fd' : '#34d399';
      ctx.beginPath();
      ctx.arc(p.x + p.width / 2, p.y + p.height - 6, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Render Floating Texts
      floatTextsRef.current.forEach((ft) => {
        ctx.save();
        ctx.globalAlpha = Math.max(0, ft.alpha);
        ctx.fillStyle = ft.color;
        ctx.font = 'bold 12px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      });

      requestRef.current = requestAnimationFrame(updateGame);
    };

    requestRef.current = requestAnimationFrame(updateGame);
    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [gameState, isVisible]);

  if (!isVisible) {
    return null;
  }

  return (
    <aside
      aria-label="Offline Mini-Game Notification"
      className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
    >
      <div className="bg-[#080c15] border border-slate-800 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col text-slate-100">
        {/* Offline Banner Header */}
        <div className="bg-[#0b101b] border-b border-slate-800/80 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/30 shrink-0">
              <WifiOff className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-mono font-semibold tracking-wider text-amber-400 uppercase">
                Connection Lost · Offline Mode
              </h2>
              <p className="text-[11px] text-slate-400">
                You are offline. Enjoy a quick break with NEXVORA: Cash Flow Catcher!
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSkipGame}
              className="px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-md cursor-pointer transition-colors inline-flex items-center gap-1"
            >
              <X className="w-3 h-3" />
              <span>{forceShow && onCloseTest ? 'Close Test' : 'Skip Game'}</span>
            </button>
          </div>
        </div>

        {/* Game Container */}
        <div className="p-5 flex flex-col items-center space-y-4">
          {/* Top Game HUD */}
          <div className="w-full flex items-center justify-between bg-slate-900/90 border border-slate-800 rounded-lg px-4 py-2.5 text-xs font-mono">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1 text-emerald-400 font-bold">
                <span>SCORE:</span>
                <span className="tabular-nums text-sm">{score}</span>
              </div>
              <div className="flex items-center gap-1 text-amber-400">
                <Trophy className="w-3.5 h-3.5" />
                <span>HIGH:</span>
                <span className="tabular-nums">{highScore}</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 text-rose-400">
                <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                <span>{lives}</span>
              </div>
              {shieldActive && (
                <div className="flex items-center gap-1 text-sky-400 bg-sky-950/60 px-2 py-0.5 rounded border border-sky-800 animate-pulse">
                  <Shield className="w-3 h-3" />
                  <span>SHIELD</span>
                </div>
              )}
            </div>
          </div>

          {/* Canvas or Start / Game Over Overlay */}
          <div className="relative w-[480px] h-[340px] max-w-full bg-[#05080f] border border-slate-800 rounded-lg overflow-hidden flex flex-col items-center justify-center">
            {gameState === 'start' && (
              <div className="absolute inset-0 bg-[#080c15]/95 flex flex-col items-center justify-center p-6 text-center space-y-4 z-10">
                <div className="p-3 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  <Zap className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold font-brand text-white tracking-wide">
                    NEXVORA: CASH FLOW CATCHER
                  </h3>
                  <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                    Pilot your Data Drone to catch green Invoices and golden AI Chips. Dodge red Tax Notices & Expenses!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={startGame}
                  className="px-5 py-2.5 rounded-md text-xs font-bold uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg inline-flex items-center gap-2 cursor-pointer transition-all"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Start Game</span>
                </button>
              </div>
            )}

            {gameState === 'gameover' && (
              <div className="absolute inset-0 bg-[#080c15]/95 flex flex-col items-center justify-center p-6 text-center space-y-4 z-10">
                <div className="p-3 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/30">
                  <Heart className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold font-brand text-white tracking-wide">
                    CASH FLOW DRAINED — GAME OVER
                  </h3>
                  <p className="text-xs text-slate-400">
                    Final Score: <span className="text-emerald-400 font-mono font-bold">{score}</span> | High Score:{' '}
                    <span className="text-amber-400 font-mono font-bold">{highScore}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={startGame}
                  className="px-5 py-2.5 rounded-md text-xs font-bold uppercase tracking-wider bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg inline-flex items-center gap-2 cursor-pointer transition-all"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Play Again</span>
                </button>
              </div>
            )}

            {/* HTML5 Canvas */}
            <canvas
              ref={canvasRef}
              width={480}
              height={340}
              className="w-full h-full block cursor-crosshair touch-none"
              onPointerMove={(e) => {
                if (gameState !== 'playing') return;
                const rect = e.currentTarget.getBoundingClientRect();
                const clickX = e.clientX - rect.left;
                const scaleX = 480 / rect.width;
                playerRef.current.x = Math.max(10, Math.min(480 - 64, clickX * scaleX - 32));
              }}
              onTouchMove={(e) => {
                if (gameState !== 'playing' || !e.touches[0]) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const touchX = e.touches[0].clientX - rect.left;
                const scaleX = 480 / rect.width;
                playerRef.current.x = Math.max(10, Math.min(480 - 64, touchX * scaleX - 32));
              }}
            />
          </div>

          {/* Controls Footer */}
          <div className="w-full flex items-center justify-between text-[11px] text-slate-400 font-mono px-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 bg-slate-900 px-2 py-1 rounded border border-slate-800">
                <ArrowLeft className="w-3 h-3 text-slate-400" /> / <ArrowRight className="w-3 h-3 text-slate-400" /> or A / D
              </span>
              <span>Move Drone</span>
            </div>
            <div>Speed: {speedMultiplier.toFixed(1)}x</div>
          </div>
        </div>
      </div>
    </aside>
  );
};
