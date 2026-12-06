import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DungeonRunView } from './components/DungeonRunView.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import { PartyLobbyView } from './components/PartyLobbyView.tsx';
import { SanctuaryLobby } from './components/SanctuaryLobby.tsx';
import { getApiEndpoint, getWsUrl } from './client/apiConfig.ts';
import {
  buildLobbyRoomsKey,
  buildSnapshotHudKey,
  CLIENT_PING_INTERVAL_ACTIVE_MS,
  CLIENT_WS_BACKPRESSURE_LIMIT_BYTES,
  HUD_MAX_STALE_MS,
  PingTracker,
  ReliableInputDispatcher,
  type PingDiagnostics,
} from './client/networkStats.ts';
import { applySnapshotDelta } from './shared/snapshotDelta.ts';
import type {
  ChatMessage,
  ClientMessage,
  DifficultyTier,
  DungeonMap,
  GameSnapshot,
  HeroClassId,
  PlayerInputState,
  PlayerNpcDialogueState,
  RoomSummary,
  ServerMessage,
  UserProfile,
} from './shared/types.ts';

type ScreenState = 'AUTH' | 'LOBBY' | 'PLAYING';
export type WsConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

const SESSION_TOKEN_KEY = 'beyond_session_token';
const ACTIVE_ROOM_KEY = 'beyond_active_room_id';

function normalizeHeroClass(heroClass: unknown): HeroClassId {
  return heroClass === 'vanguard' ||
    heroClass === 'ranger' ||
    heroClass === 'arcanist' ||
    heroClass === 'cleric'
    ? heroClass
    : 'vanguard';
}

function describeRoomLabel(roomId: string): string {
  const code = roomId.trim().toUpperCase();
  if (code === 'TAVERN-HUB') return 'Tavern Hub';
  if (code === 'OPEN-WORLD') return 'Open World';
  return code ? `Expedition ${code}` : 'Expedition';
}

function saveActiveRoomId(roomId: string | null): void {
  try {
    if (roomId && roomId !== 'TAVERN-HUB' && roomId !== 'OPEN-WORLD') {
      sessionStorage.setItem(ACTIVE_ROOM_KEY, roomId);
    } else {
      sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function loadSavedActiveRoomId(): string | null {
  try {
    return sessionStorage.getItem(ACTIVE_ROOM_KEY);
  } catch {
    return null;
  }
}

export function App() {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(SESSION_TOKEN_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<UserProfile | null>(null);
  const [screen, setScreen] = useState<ScreenState>('AUTH');
  const [selectedClass, setSelectedClass] = useState<HeroClassId>('vanguard');

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');
  const [joiningRoomLabel, setJoiningRoomLabel] = useState<string | null>(null);

  const [playerId, setPlayerId] = useState<string>('');
  const [dungeonMap, setDungeonMap] = useState<DungeonMap | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const pingTrackerRef = useRef<PingTracker>(new PingTracker(10));
  const [pingDiagnostics, setPingDiagnostics] = useState<PingDiagnostics>(() =>
    pingTrackerRef.current.getDiagnostics()
  );

  const latestSnapshotRef = useRef<GameSnapshot | null>(null);
  const snapshotSeqRef = useRef<number>(0);
  const lastResyncRequestAtRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const wsAuthenticatedRef = useRef<boolean>(false);
  const useSubprotocolRef = useRef<boolean>(true);
  const pendingRoomCmdRef = useRef<ClientMessage | null>(null);
  const forceReconnectRef = useRef<(() => void) | null>(null);
  const joinTimeoutRef = useRef<number | null>(null);
  const activeRoomIdRef = useRef<string | null>(loadSavedActiveRoomId());
  const activePlayerIdRef = useRef<string>('');
  const dungeonMapRef = useRef<DungeonMap | null>(null);
  const privateNpcDialogueRef = useRef<PlayerNpcDialogueState | null>(null);
  const lastHudKeyRef = useRef<string>('');
  const lastHudSyncAtRef = useRef<number>(0);
  const lastLobbyKeyRef = useRef<string>('');
  const inputDispatcherRef = useRef<ReliableInputDispatcher>(new ReliableInputDispatcher());
  const latestInputSeqRef = useRef<number>(0);
  const pingMsRef = useRef<number>(pingDiagnostics.pingMs);
  const screenRef = useRef<ScreenState>(screen);
  screenRef.current = screen;
  const inputFlushTimerRef = useRef<number | null>(null);
  const selectedClassRef = useRef<HeroClassId>(selectedClass);
  selectedClassRef.current = normalizeHeroClass(selectedClass);

  const clearJoinProgress = useCallback(() => {
    if (joinTimeoutRef.current !== null) {
      window.clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
    pendingRoomCmdRef.current = null;
    setJoiningRoomLabel(null);
  }, []);

  const applyIncomingSnapshot = useCallback((nextSnapRaw: GameSnapshot) => {
    const privateDlg = privateNpcDialogueRef.current;
    const pid = activePlayerIdRef.current;
    const needsDialoguePatch =
      Boolean(pid) &&
      (Boolean(privateDlg) ||
        nextSnapRaw.players.some((p) => Boolean(p.npcDialogue)));
    const nextSnap = needsDialoguePatch
      ? {
          ...nextSnapRaw,
          players: nextSnapRaw.players.map((p) =>
            p.id === pid
              ? { ...p, npcDialogue: privateDlg }
              : p.npcDialogue
                ? { ...p, npcDialogue: null }
                : p
          ),
        }
      : nextSnapRaw;

    // Canvas always consumes latest 40Hz snapshot via ref with zero React re-render overhead
    latestSnapshotRef.current = nextSnap;
    const now = performance.now();
    const nextHudKey = buildSnapshotHudKey(
      nextSnap,
      pid,
      dungeonMapRef.current
    );
    if (
      nextHudKey !== lastHudKeyRef.current ||
      now - lastHudSyncAtRef.current >= HUD_MAX_STALE_MS
    ) {
      lastHudKeyRef.current = nextHudKey;
      lastHudSyncAtRef.current = now;
      setSnapshot(nextSnap);
    }
  }, []);

  const sendWs = useCallback((msg: ClientMessage): boolean => {
    if (msg.type === 'player:dialogue_close') {
      privateNpcDialogueRef.current = null;
      const curSnap = latestSnapshotRef.current;
      if (curSnap) {
        applyIncomingSnapshot(curSnap);
      }
    }
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !wsAuthenticatedRef.current) return false;
    if (
      (msg.type === 'player:input' || msg.type === 'ping') &&
      ws.bufferedAmount > CLIENT_WS_BACKPRESSURE_LIMIT_BYTES
    ) {
      return false;
    }
    ws.send(JSON.stringify(msg));
    return true;
  }, [applyIncomingSnapshot]);

  // Restore session if token exists in sessionStorage
  useEffect(() => {
    if (!token || user) return;
    let cancelled = false;
    fetch(getApiEndpoint('/api/auth/me'), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Invalid session');
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const normalizedClass = normalizeHeroClass(
          data.user?.preferredClass || data.user?.lockedClass
        );
        setUser(data.user);
        setSelectedClass(normalizedClass);
        setSessionNotice(null);
        setScreen('LOBBY');
      })
      .catch(() => {
        if (cancelled) return;
        try {
          sessionStorage.removeItem(SESSION_TOKEN_KEY);
        } catch {
          // ignore
        }
        activeRoomIdRef.current = null;
        saveActiveRoomId(null);
        setToken(null);
        setScreen('AUTH');
      });
    return () => {
      cancelled = true;
    };
  }, [token, user]);

  // Connect & auto-reconnect WebSocket whenever authenticated
  useEffect(() => {
    if (!token || !user) {
      setWsStatus('disconnected');
      forceReconnectRef.current = null;
      return;
    }

    let disposed = false;
    let reconnectTimer: number | undefined;
    let consecutiveHandshakeFailures = 0;
    pingTrackerRef.current.reset();

    const sendPingProbe = () => {
      const ws = wsRef.current;
      if (
        ws &&
        ws.readyState === WebSocket.OPEN &&
        wsAuthenticatedRef.current &&
        ws.bufferedAmount <= CLIENT_WS_BACKPRESSURE_LIMIT_BYTES
      ) {
        ws.send(
          JSON.stringify({
            type: 'ping',
            t: performance.now(),
          } satisfies ClientMessage)
        );
      }
    };

    const connect = () => {
      if (disposed) return;
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }

      const existing = wsRef.current;
      if (
        existing &&
        (existing.readyState === WebSocket.OPEN ||
          existing.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      setWsStatus((prev) => (prev === 'reconnecting' ? 'reconnecting' : 'connecting'));
      const wsUrl = getWsUrl();
      const usingSubprotocol = useSubprotocolRef.current;
      let ws: WebSocket;
      try {
        ws = usingSubprotocol ? new WebSocket(wsUrl, [token]) : new WebSocket(wsUrl);
      } catch {
        if (usingSubprotocol) {
          useSubprotocolRef.current = false;
          try {
            ws = new WebSocket(wsUrl);
          } catch {
            setWsStatus('error');
            setErrorBanner('Unable to open live WebSocket connection.');
            return;
          }
        } else {
          setWsStatus('error');
          setErrorBanner('Unable to open live WebSocket connection.');
          return;
        }
      }

      let openedBeforeClose = false;
      wsRef.current = ws;
      wsAuthenticatedRef.current = false;

      ws.onopen = () => {
        if (disposed || wsRef.current !== ws) {
          ws.close();
          return;
        }
        openedBeforeClose = true;
        consecutiveHandshakeFailures = 0;
        setWsStatus('connected');
        setErrorBanner(null);

        if (!usingSubprotocol) {
          ws.send(JSON.stringify({ type: 'auth', token } satisfies ClientMessage));
        }
        wsAuthenticatedRef.current = true;

        sendPingProbe();
        ws.send(JSON.stringify({ type: 'lobby:subscribe' } satisfies ClientMessage));

        const queuedRoomCmd = pendingRoomCmdRef.current;
        if (queuedRoomCmd) {
          pendingRoomCmdRef.current = null;
          ws.send(JSON.stringify(queuedRoomCmd));
        } else if (activeRoomIdRef.current) {
          // Rejoin active room seamlessly on reconnect
          ws.send(
            JSON.stringify({
              type: 'room:join',
              roomId: activeRoomIdRef.current,
              heroClass: normalizeHeroClass(selectedClassRef.current),
            } satisfies ClientMessage)
          );
        }
      };

      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(ev.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'lobby:rooms') {
          const lobbyKey = buildLobbyRoomsKey(msg.rooms, msg.onlineCount);
          if (lobbyKey !== lastLobbyKeyRef.current) {
            lastLobbyKeyRef.current = lobbyKey;
            setRooms(msg.rooms);
            setOnlineCount(msg.onlineCount);
          }
        } else if (msg.type === 'room:joined') {
          clearJoinProgress();
          activeRoomIdRef.current = msg.roomId;
          saveActiveRoomId(msg.roomId);
          activePlayerIdRef.current = msg.playerId;
          dungeonMapRef.current = msg.map;
          privateNpcDialogueRef.current = null;
          snapshotSeqRef.current = 0;
          lastResyncRequestAtRef.current = 0;
          const sanitizedSnapshot: GameSnapshot = {
            ...msg.snapshot,
            players: msg.snapshot.players.map((p) =>
              p.npcDialogue ? { ...p, npcDialogue: null } : p
            ),
          };
          lastHudKeyRef.current = buildSnapshotHudKey(sanitizedSnapshot, msg.playerId, msg.map);
          lastHudSyncAtRef.current = performance.now();
          inputDispatcherRef.current.reset();
          latestInputSeqRef.current = 0;
          if (inputFlushTimerRef.current !== null) {
            window.clearTimeout(inputFlushTimerRef.current);
            inputFlushTimerRef.current = null;
          }
          setPlayerId(msg.playerId);
          setDungeonMap(msg.map);
          latestSnapshotRef.current = sanitizedSnapshot;
          setSnapshot(sanitizedSnapshot);
          setChatMessages(msg.chat);
          setErrorBanner(null);
          setScreen('PLAYING');
          sendPingProbe();
        } else if (msg.type === 'room:map') {
          dungeonMapRef.current = msg.map;
          snapshotSeqRef.current = 0;
          lastResyncRequestAtRef.current = 0;
          lastHudKeyRef.current = '';
          setDungeonMap(msg.map);
        } else if (msg.type === 'room:tick') {
          snapshotSeqRef.current = typeof msg.seq === 'number' ? msg.seq : 0;
          lastResyncRequestAtRef.current = 0;
          applyIncomingSnapshot(msg.snapshot);
        } else if (msg.type === 'room:delta') {
          const prevSnap = latestSnapshotRef.current;
          if (
            prevSnap &&
            snapshotSeqRef.current > 0 &&
            msg.delta.baseSeq === snapshotSeqRef.current
          ) {
            const reconstructed = applySnapshotDelta(prevSnap, msg.delta);
            snapshotSeqRef.current = msg.delta.seq;
            applyIncomingSnapshot(reconstructed);
          } else {
            const now = performance.now();
            if (
              snapshotSeqRef.current > 0 &&
              now - lastResyncRequestAtRef.current > 180
            ) {
              lastResyncRequestAtRef.current = now;
              if (ws.readyState === WebSocket.OPEN && wsAuthenticatedRef.current) {
                ws.send(JSON.stringify({ type: 'room:resync' } satisfies ClientMessage));
              }
            }
          }
        } else if (msg.type === 'npc:dialogue') {
          privateNpcDialogueRef.current = msg.dialogue ?? null;
          const curSnap = latestSnapshotRef.current;
          if (curSnap) {
            applyIncomingSnapshot(curSnap);
          }
        } else if (msg.type === 'chat:message') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.message.id)) return prev;
            return [...prev.slice(-39), msg.message];
          });
        } else if (msg.type === 'room:left') {
          clearJoinProgress();
          activeRoomIdRef.current = null;
          saveActiveRoomId(null);
          activePlayerIdRef.current = '';
          dungeonMapRef.current = null;
          privateNpcDialogueRef.current = null;
          snapshotSeqRef.current = 0;
          lastResyncRequestAtRef.current = 0;
          lastHudKeyRef.current = '';
          latestSnapshotRef.current = null;
          inputDispatcherRef.current.reset();
          latestInputSeqRef.current = 0;
          if (inputFlushTimerRef.current !== null) {
            window.clearTimeout(inputFlushTimerRef.current);
            inputFlushTimerRef.current = null;
          }
          setSnapshot(null);
          setDungeonMap(null);
          setScreen('LOBBY');
          // Refresh user career stats
          fetch(getApiEndpoint('/api/auth/me'), {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.user) setUser(d.user);
            })
            .catch(() => {});
        } else if (msg.type === 'error') {
          clearJoinProgress();
          setErrorBanner(msg.message);
          if (
            msg.message.includes('was not found or has closed') &&
            screenRef.current !== 'PLAYING'
          ) {
            activeRoomIdRef.current = null;
            saveActiveRoomId(null);
            if (ws.readyState === WebSocket.OPEN && wsAuthenticatedRef.current) {
              ws.send(JSON.stringify({ type: 'lobby:subscribe' } satisfies ClientMessage));
            }
          }
        } else if (msg.type === 'pong') {
          const rtt = performance.now() - msg.t;
          if (Number.isFinite(rtt) && rtt >= 0 && rtt < 15000) {
            const diag = pingTrackerRef.current.recordSample(rtt, msg.tickMs);
            pingMsRef.current = diag.pingMs;
            setPingDiagnostics((prev) => {
              const prevHighJitter = prev.jitterMs >= 15;
              const nextHighJitter = diag.jitterMs >= 15;
              if (
                prev.samples >= 3 &&
                Math.abs(diag.pingMs - prev.pingMs) < 3 &&
                prev.quality === diag.quality &&
                prevHighJitter === nextHighJitter &&
                (!nextHighJitter || Math.abs(diag.jitterMs - prev.jitterMs) < 4) &&
                Math.abs((diag.serverTickMs ?? 0) - (prev.serverTickMs ?? 0)) < 2
              ) {
                return prev;
              }
              return diag;
            });
          }
        }
      };

      ws.onclose = (ev) => {
        if (disposed) return;
        if (wsRef.current === ws) {
          wsRef.current = null;
          wsAuthenticatedRef.current = false;
        }

        if (ev.code === 4001) {
          // Verify whether the server session expired (e.g. server restart) vs proxy subprotocol issue
          fetch(getApiEndpoint('/api/auth/me'), {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then((res) => {
              if (disposed) return;
              if (!res.ok) {
                clearJoinProgress();
                try {
                  sessionStorage.removeItem(SESSION_TOKEN_KEY);
                } catch {
                  // ignore
                }
                activeRoomIdRef.current = null;
                saveActiveRoomId(null);
                setErrorBanner(null);
                setSessionNotice('Your session expired. Please log in again.');
                setWsStatus('disconnected');
                setToken(null);
                setUser(null);
                setScreen('AUTH');
                return;
              }
              if (useSubprotocolRef.current) {
                useSubprotocolRef.current = false;
              }
              setWsStatus('reconnecting');
              reconnectTimer = window.setTimeout(connect, 250);
            })
            .catch(() => {
              if (disposed) return;
              setWsStatus('reconnecting');
              reconnectTimer = window.setTimeout(connect, 1500);
            });
          return;
        }

        if (ev.code === 4003) {
          clearJoinProgress();
          setWsStatus('error');
          setErrorBanner('Live server connection blocked (origin policy).');
          return;
        }

        if (!openedBeforeClose) {
          if (usingSubprotocol) {
            useSubprotocolRef.current = false;
            setWsStatus('reconnecting');
            reconnectTimer = window.setTimeout(connect, 150);
            return;
          }
          consecutiveHandshakeFailures++;
          if (consecutiveHandshakeFailures >= 2) {
            setErrorBanner('Unable to reach live game server. Retrying connection...');
          }
          setWsStatus('reconnecting');
          reconnectTimer = window.setTimeout(connect, 1500);
          return;
        }

        setWsStatus('reconnecting');
        reconnectTimer = window.setTimeout(connect, 800);
      };
    };

    forceReconnectRef.current = () => {
      if (disposed) return;
      connect();
    };

    connect();

    let pingCycle = 0;
    const pingInterval = window.setInterval(() => {
      pingCycle++;
      if (screenRef.current === 'PLAYING' || pingCycle % 2 === 0) {
        sendPingProbe();
      }
    }, CLIENT_PING_INTERVAL_ACTIVE_MS);

    return () => {
      disposed = true;
      forceReconnectRef.current = null;
      window.clearInterval(pingInterval);
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (joinTimeoutRef.current !== null) {
        window.clearTimeout(joinTimeoutRef.current);
        joinTimeoutRef.current = null;
      }
      if (inputFlushTimerRef.current !== null) {
        window.clearTimeout(inputFlushTimerRef.current);
        inputFlushTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      wsAuthenticatedRef.current = false;
    };
  }, [token, user?.id, applyIncomingSnapshot, clearJoinProgress]);

  const handleAuthenticated = (newToken: string, profile: UserProfile) => {
    try {
      sessionStorage.setItem(SESSION_TOKEN_KEY, newToken);
    } catch {
      // ignore
    }
    useSubprotocolRef.current = true;
    clearJoinProgress();
    setErrorBanner(null);
    setSessionNotice(null);
    setToken(newToken);
    setUser(profile);
    setSelectedClass(normalizeHeroClass(profile.preferredClass || profile.lockedClass));
    setScreen('LOBBY');
  };

  const handleLogout = () => {
    if (token) {
      fetch(getApiEndpoint('/api/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    try {
      sessionStorage.removeItem(SESSION_TOKEN_KEY);
    } catch {
      // ignore
    }
    clearJoinProgress();
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    wsAuthenticatedRef.current = false;
    activeRoomIdRef.current = null;
    saveActiveRoomId(null);
    setErrorBanner(null);
    setSessionNotice(null);
    setWsStatus('disconnected');
    setToken(null);
    setUser(null);
    setScreen('AUTH');
  };

  const dispatchRoomCommand = useCallback(
    (msg: ClientMessage, label: string) => {
      setErrorBanner(null);
      setJoiningRoomLabel(label);
      if (joinTimeoutRef.current !== null) {
        window.clearTimeout(joinTimeoutRef.current);
      }
      joinTimeoutRef.current = window.setTimeout(() => {
        joinTimeoutRef.current = null;
        setJoiningRoomLabel((current) => {
          if (current) {
            setErrorBanner(`Connection timed out entering ${current}. Retrying live connection...`);
            forceReconnectRef.current?.();
          }
          return null;
        });
      }, 8000);

      const ws = wsRef.current;
      if (
        ws &&
        ws.readyState === WebSocket.OPEN &&
        wsAuthenticatedRef.current &&
        ws.bufferedAmount <= CLIENT_WS_BACKPRESSURE_LIMIT_BYTES
      ) {
        pendingRoomCmdRef.current = null;
        ws.send(JSON.stringify(msg));
        return;
      }

      pendingRoomCmdRef.current = msg;
      forceReconnectRef.current?.();
    },
    []
  );

  const handleCreateRoom = useCallback(
    (opts: {
      name: string;
      difficulty: DifficultyTier;
      seed?: number;
      heroClass: HeroClassId;
    }) => {
      const safeClass = normalizeHeroClass(opts.heroClass);
      dispatchRoomCommand(
        {
          type: 'room:create',
          ...opts,
          heroClass: safeClass,
        },
        'Party Lobby'
      );
    },
    [dispatchRoomCommand]
  );

  const handleJoinRoom = useCallback(
    (roomId: string, heroClass: HeroClassId) => {
      const safeClass = normalizeHeroClass(heroClass);
      dispatchRoomCommand(
        {
          type: 'room:join',
          roomId,
          heroClass: safeClass,
        },
        describeRoomLabel(roomId)
      );
    },
    [dispatchRoomCommand]
  );

  const handleSendInput = useCallback(
    (rawInput: PlayerInputState) => {
      const scheduleFlush = (delayMs: number) => {
        if (inputFlushTimerRef.current !== null) return;
        inputFlushTimerRef.current = window.setTimeout(function retryFlush() {
          inputFlushTimerRef.current = null;
          const flushRes = inputDispatcherRef.current.flushPending(performance.now(), (pkt) => {
            const ok = sendWs(pkt);
            if (ok) {
              latestInputSeqRef.current = pkt.seq;
            }
            return ok;
          });
          if (!flushRes.sent && flushRes.retryDelayMs !== undefined) {
            inputFlushTimerRef.current = window.setTimeout(retryFlush, flushRes.retryDelayMs);
          }
        }, delayMs);
      };

      const res = inputDispatcherRef.current.submit(rawInput, performance.now(), (pkt) => {
        const ok = sendWs(pkt);
        if (ok) {
          latestInputSeqRef.current = pkt.seq;
        }
        return ok;
      });

      if (res.status === 'sent') {
        if (inputFlushTimerRef.current !== null) {
          window.clearTimeout(inputFlushTimerRef.current);
          inputFlushTimerRef.current = null;
        }
      } else if (res.retryDelayMs !== undefined) {
        scheduleFlush(res.retryDelayMs);
      }
    },
    [sendWs]
  );

  const handleTriggerAction = useCallback(
    (
      action: 'tactical' | 'ult' | 'potion' | 'interact' | 'dash',
      aimAngle: number,
      opts?: { aimDistance?: number; explicitAim?: boolean }
    ) => {
      sendWs({
        type: 'player:action',
        action,
        aimAngle,
        ...(opts?.aimDistance !== undefined ? { aimDistance: opts.aimDistance } : {}),
        ...(opts?.explicitAim ? { explicitAim: true } : {}),
      });
    },
    [sendWs]
  );

  const handleSelectRelic = useCallback(
    (relicId: string) => {
      sendWs({ type: 'player:select_relic', relicId });
    },
    [sendWs]
  );

  const handleCloseChest = useCallback(() => {
    sendWs({ type: 'player:close_chest' });
  }, [sendWs]);

  const handleChangeClass = useCallback(
    (heroClass: HeroClassId) => {
      const safeClass = normalizeHeroClass(heroClass);
      setSelectedClass(safeClass);
      sendWs({ type: 'player:change_class', heroClass: safeClass });
    },
    [sendWs]
  );

  const handleSendPing = useCallback(
    (label: string, x: number, y: number) => {
      sendWs({ type: 'player:ping', label, x, y });
    },
    [sendWs]
  );

  const handleSendChat = useCallback(
    (text: string) => {
      sendWs({ type: 'chat:send', text });
    },
    [sendWs]
  );

  const handleStartExpedition = useCallback(() => {
    setErrorBanner(null);
    sendWs({ type: 'room:start' });
  }, [sendWs]);

  const handleToggleReady = useCallback(
    (ready?: boolean) => {
      setErrorBanner(null);
      sendWs({
        type: 'room:set_ready',
        ...(ready !== undefined ? { ready } : {}),
      });
    },
    [sendWs]
  );

  const handleReturnToPartyLobby = useCallback(() => {
    setErrorBanner(null);
    sendWs({ type: 'room:return_to_lobby' });
  }, [sendWs]);

  const handleRestartRun = useCallback(() => {
    setErrorBanner(null);
    sendWs({ type: 'room:restart' });
  }, [sendWs]);

  const handleLeaveRoom = useCallback(() => {
    setErrorBanner(null);
    clearJoinProgress();
    if (!sendWs({ type: 'room:leave' })) {
      activeRoomIdRef.current = null;
      saveActiveRoomId(null);
      setSnapshot(null);
      setDungeonMap(null);
      setScreen('LOBBY');
    }
  }, [clearJoinProgress, sendWs]);

  const handleDismissError = useCallback(() => {
    setErrorBanner(null);
  }, []);

  if (screen === 'AUTH' || !user) {
    return (
      <LoginScreen
        onAuthenticated={handleAuthenticated}
        sessionNotice={sessionNotice}
      />
    );
  }

  if (screen === 'PLAYING' && dungeonMap && snapshot) {
    if (
      snapshot.roomId !== 'TAVERN-HUB' &&
      snapshot.roomId !== 'OPEN-WORLD' &&
      snapshot.status === 'waiting'
    ) {
      return (
        <PartyLobbyView
          playerId={playerId}
          snapshot={snapshot}
          chatMessages={chatMessages}
          errorBanner={errorBanner}
          onDismissError={handleDismissError}
          onStartExpedition={handleStartExpedition}
          onToggleReady={handleToggleReady}
          onLeaveRoom={handleLeaveRoom}
          onReturnToTavern={() => handleJoinRoom('TAVERN-HUB', selectedClass)}
          onSendChat={handleSendChat}
          onSendCommand={sendWs}
        />
      );
    }

    return (
      <DungeonRunView
        authToken={token || ''}
        playerId={playerId}
        map={dungeonMap}
        snapshot={snapshot}
        latestSnapshotRef={latestSnapshotRef}
        chatMessages={chatMessages}
        onSendInput={handleSendInput}
        onTriggerAction={handleTriggerAction}
        onSelectRelic={handleSelectRelic}
        onCloseChest={handleCloseChest}
        onChangeClass={handleChangeClass}
        onSendPing={handleSendPing}
        onSendChat={handleSendChat}
        onRestartRun={handleRestartRun}
        onLeaveRoom={handleLeaveRoom}
        onReturnToPartyLobby={handleReturnToPartyLobby}
        onSendAdminCommand={sendWs}
        pingMs={pingDiagnostics.pingMs}
        pingDiagnostics={pingDiagnostics}
        latestInputSeqRef={latestInputSeqRef}
        pingMsRef={pingMsRef}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onReturnToTavern={() => handleJoinRoom('TAVERN-HUB', selectedClass)}
        errorBanner={errorBanner}
        onDismissError={handleDismissError}
        rooms={rooms}
      />
    );
  }

  return (
    <SanctuaryLobby
      user={user}
      authToken={token || ''}
      onUserUpdated={setUser}
      rooms={rooms}
      onlineCount={onlineCount}
      selectedClass={normalizeHeroClass(selectedClass)}
      onSelectClass={setSelectedClass}
      onCreateRoom={handleCreateRoom}
      onJoinRoom={handleJoinRoom}
      onLogout={handleLogout}
      errorBanner={errorBanner}
      wsStatus={wsStatus}
      joiningRoomLabel={joiningRoomLabel}
    />
  );
}

export default App;
