/**
 * 《山河之旅》双手机免电脑 WebRTC P2P 安全加固联机模块 (基于 PeerJS)
 * 安全机制：
 * 1. 密码学随机 4 位数字房间号（crypto.getRandomValues 无偏采样 1000~9999，配合独立安全命名空间与开局自动落锁门禁）；
 * 2. 128-bit 密码学随机身份凭证 Token，禁用无凭证同名接管，杜绝断线抢座；
 * 3. 连接门禁：开局后立即拒止外部陌生连接并秒断、限制最大并发连接数、未握手连接 5 秒自动超时掐断、单包大小与频率限流；
 * 4. 严格的字段白名单与类型清洗，杜绝恶意节点注入非法头像或样式属性。
 */
(function (global) {
  'use strict';

  const PEER_PREFIX = 'shanhe26-sec4-';
  const ROOM_CODE_REGEX = /^\d{4}$/;

  const ALLOWED_AVATARS = new Set(['🎒', '🧭', '📷', '🐼', '🪁', '🚂', '🦊', '🐯', '🐉', '🌟', '🤖']);
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  const ICE_SERVERS = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.miwifi.com:3478' },
    { urls: 'stun:stun.qq.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' }
  ];

  function secureRandomBytes(len) {
    const arr = new Uint8Array(len);
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      global.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return arr;
  }

  function genSecureToken() {
    const bytes = secureRandomBytes(16);
    let hex = 'ptk_';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
  }

  function generateSecureRoomCode() {
    for (let i = 0; i < 16; i++) {
      const bytes = secureRandomBytes(2);
      const val = (bytes[0] << 8) | bytes[1];
      if (val < 63000) {
        return String(1000 + (val % 9000));
      }
    }
    const fb = secureRandomBytes(2);
    return String(1000 + (((fb[0] << 8) | fb[1]) % 9000));
  }

  function normalizeRoomCode(raw) {
    return String(raw || '')
      .replace(/\D/g, '')
      .slice(0, 4);
  }

  function sanitizeAvatar(av, fallback) {
    return ALLOWED_AVATARS.has(av) ? av : fallback || '🎒';
  }

  function sanitizeColor(col, fallback) {
    return typeof col === 'string' && HEX_COLOR_RE.test(col) ? col : fallback || '#E63946';
  }

  function sanitizeName(name, fallback) {
    const clean = String(name || '')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .trim()
      .slice(0, 12);
    return clean || fallback || '旅行伙伴';
  }

  function createP2PController(callbacks) {
    const cb = callbacks || {};
    let role = null; // 'HOST' | 'GUEST'
    let peer = null;
    let pendingPeer = null;
    let roomCode = null;
    let myToken = null;
    let myPlayerId = null;
    let destroyed = false;

    let hostRoom = null;
    let hostSignalingTimer = null;
    const guestConns = new Map();
    let rawOpenConns = 0;

    let hostConn = null;
    let reconnectTimer = null;
    let connectWatchdog = null;
    let guestProfile = null;

    function emitStatus(msg, isErr) {
      if (cb.onStatus) cb.onStatus(msg, Boolean(isErr));
    }

    function normalizeLocalPlayersInput(rawList, fallbackName, fallbackAvatar) {
      const valid = Array.isArray(rawList)
        ? rawList.filter((it) => it && typeof it === 'object').slice(0, 8)
        : [];
      if (valid.length > 0) {
        return valid.map((it, idx) => ({
          name: sanitizeName(it.name, idx === 0 ? fallbackName : `${fallbackName || '旅行家'}同伴${idx + 1}`),
          avatar: it.avatar ? sanitizeAvatar(it.avatar) : null
        }));
      }
      return [
        {
          name: sanitizeName(fallbackName, '旅行伙伴'),
          avatar: fallbackAvatar ? sanitizeAvatar(fallbackAvatar) : null
        }
      ];
    }

    function buildSnapshotForToken(token) {
      if (!hostRoom) return null;
      const ownedSeats = hostRoom.seats.filter((s) => !s.isAI && s.token && s.token === token);
      const myPlayerIds = ownedSeats.map((s) => s.id);
      const viewerId = myPlayerIds[0] || null;

      const tokenToDeviceNum = new Map();
      const tokenSeatCounts = new Map();
      let devSeq = 0;
      hostRoom.seats.forEach((s) => {
        if (!s.isAI && s.token) {
          if (!tokenToDeviceNum.has(s.token)) {
            devSeq += 1;
            tokenToDeviceNum.set(s.token, devSeq);
          }
          tokenSeatCounts.set(s.token, (tokenSeatCounts.get(s.token) || 0) + 1);
        }
      });

      return {
        transport: 'P2P',
        code: hostRoom.code,
        hostSeatId: hostRoom.hostSeatId,
        isHost: Boolean(token && token === myToken),
        myPlayerId: viewerId,
        myPlayerIds,
        status: hostRoom.game ? hostRoom.game.status : 'LOBBY',
        config: hostRoom.config,
        seats: hostRoom.seats.map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          accent: s.accent,
          avatar: s.avatar,
          isAI: s.isAI,
          controlledByMe: Boolean(!s.isAI && s.token && s.token === token),
          deviceNum: !s.isAI && s.token ? tokenToDeviceNum.get(s.token) || 1 : 0,
          deviceSeatCount: !s.isAI && s.token ? tokenSeatCounts.get(s.token) || 1 : 0,
          online: s.isAI
            ? true
            : s.token === myToken
            ? true
            : Boolean(guestConns.get(s.token) && guestConns.get(s.token).open)
        })),
        game: hostRoom.game
          ? global.GameEngine.sanitizeStateForViewer(hostRoom.game, myPlayerIds)
          : null
      };
    }

    function hostBroadcast() {
      if (!hostRoom || destroyed) return;
      const hostSnap = buildSnapshotForToken(myToken);
      if (cb.onSnapshot) cb.onSnapshot(hostSnap);

      for (const [tk, conn] of guestConns.entries()) {
        if (conn && conn.open) {
          try {
            conn.send({
              type: 'SNAPSHOT',
              room: buildSnapshotForToken(tk)
            });
          } catch (_) {}
        }
      }
    }

    function hostScheduleAIIfNeeded() {
      if (!hostRoom || !hostRoom.game || hostRoom.game.status !== 'PLAYING') return;
      if (hostRoom.aiTimer) return;
      const GE = global.GameEngine;
      const GAI = global.GameAI;
      const curr = GE.getCurrentPlayer(hostRoom.game);
      if (!curr || !curr.isAI) return;

      hostRoom.aiTimer = setTimeout(() => {
        hostRoom.aiTimer = null;
        if (destroyed || !hostRoom || !hostRoom.game || hostRoom.game.status !== 'PLAYING') return;
        const p = GE.getCurrentPlayer(hostRoom.game);
        if (!p || !p.isAI) return;

        if (hostRoom.game.turnPhase === 'ROLL') {
          GE.rollDice(hostRoom.game, p.id);
        } else if (hostRoom.game.turnPhase === 'PICK_GO') {
          const col = GAI.decideGoColor(hostRoom.game, p);
          GE.pickGoTicket(hostRoom.game, p.id, col);
        } else if (hostRoom.game.turnPhase === 'MOVE') {
          const steps = GAI.decideMoveSteps(hostRoom.game, p);
          GE.commitMove(hostRoom.game, p.id, steps);
        }
        hostBroadcast();
        hostScheduleAIIfNeeded();
      }, 960);
    }

    function scheduleHostSignalingReconnect(p) {
      if (destroyed || !p || p.destroyed) return;
      if (hostSignalingTimer) clearTimeout(hostSignalingTimer);
      hostSignalingTimer = setTimeout(() => {
        hostSignalingTimer = null;
        if (!destroyed && p && !p.destroyed && p.disconnected) {
          try {
            p.reconnect();
          } catch (_) {}
        }
      }, 2500);
    }

    function hostHandleAction(actorToken, payload) {
      if (!hostRoom) return { ok: false, error: '房间未初始化' };
      const GD = global.GameData;
      const GE = global.GameEngine;
      const ownedSeats = hostRoom.seats.filter((s) => !s.isAI && s.token && s.token === actorToken);
      if (ownedSeats.length === 0) return { ok: false, error: '无效的玩家身份' };
      const isHost = actorToken === myToken;
      const action = payload && payload.action;

      if (action === 'LEAVE_ROOM') {
        if (!isHost && !hostRoom.game) {
          hostRoom.seats = hostRoom.seats.filter((s) => s.token !== actorToken);
          guestConns.delete(actorToken);
          hostBroadcast();
        }
        return { ok: true };
      }

      if (action === 'ADD_LOCAL_SEAT') {
        if (hostRoom.game) return { ok: false, error: '对局已开始，无法新增座位' };
        if (hostRoom.seats.length >= 8) return { ok: false, error: '房间已满（最多支持 8 名玩家）' };
        const used = new Set(hostRoom.seats.map((s) => s.color));
        const preset =
          GD.PLAYER_PRESETS.find((p) => !used.has(p.color)) ||
          GD.PLAYER_PRESETS[hostRoom.seats.length % GD.PLAYER_PRESETS.length];
        const baseName = ownedSeats[0] ? ownedSeats[0].name : '玩家';
        const newSeat = {
          id: `p_${Date.now().toString(36).slice(-3)}_${hostRoom.seats.length + 1}_${Math.floor(Math.random() * 90 + 10)}`,
          token: actorToken,
          name: sanitizeName(payload.name, `${baseName.slice(0, 7)}同伴${ownedSeats.length + 1}`),
          color: sanitizeColor(preset.color, '#2A9D8F'),
          accent: sanitizeColor(preset.accent, '#D4F5EF'),
          avatar: sanitizeAvatar(payload.avatar, preset.avatar),
          isAI: false
        };
        // 插入到同一台设备最后一个座位的紧后方，方便同屏玩家按顺序轮流操作
        let lastOwnedIdx = -1;
        for (let i = 0; i < hostRoom.seats.length; i++) {
          if (hostRoom.seats[i].token === actorToken) lastOwnedIdx = i;
        }
        if (lastOwnedIdx >= 0) {
          hostRoom.seats.splice(lastOwnedIdx + 1, 0, newSeat);
        } else {
          hostRoom.seats.push(newSeat);
        }
        hostBroadcast();
        return { ok: true };
      }

      if (action === 'UPDATE_SEAT') {
        if (hostRoom.game) return { ok: false, error: '对局已开始，无法修改座位信息' };
        const target = hostRoom.seats.find((s) => s.id === payload.seatId);
        if (!target || target.isAI || target.token !== actorToken) {
          return { ok: false, error: '只能修改你本机操控的玩家信息' };
        }
        if (typeof payload.name === 'string') {
          target.name = sanitizeName(payload.name, target.name);
        }
        if (payload.cycleAvatar) {
          const avList = Array.from(ALLOWED_AVATARS).filter((a) => a !== '🤖');
          const curIdx = avList.indexOf(target.avatar);
          target.avatar = avList[(curIdx + 1) % avList.length];
        } else if (payload.avatar) {
          target.avatar = sanitizeAvatar(payload.avatar, target.avatar);
        }
        hostBroadcast();
        return { ok: true };
      }

      if (action === 'ADD_AI') {
        if (!isHost) return { ok: false, error: '仅房主可添加电脑AI' };
        if (hostRoom.game) return { ok: false, error: '对局已开始' };
        if (hostRoom.seats.length >= 8) return { ok: false, error: '最多支持 8 名玩家同场对战' };
        const used = new Set(hostRoom.seats.map((s) => s.color));
        const preset =
          GD.PLAYER_PRESETS.find((p) => !used.has(p.color)) ||
          GD.PLAYER_PRESETS[hostRoom.seats.length % GD.PLAYER_PRESETS.length];
        hostRoom.seats.push({
          id: `ai_${Date.now().toString(36).slice(-3)}_${hostRoom.seats.length + 1}`,
          token: null,
          name: `🤖 ${preset.name}`,
          color: preset.color,
          accent: preset.accent,
          avatar: '🤖',
          isAI: true
        });
        hostBroadcast();
        return { ok: true };
      }

      if (action === 'REMOVE_SEAT') {
        if (hostRoom.game) return { ok: false, error: '对局已开始' };
        if (payload.seatId === hostRoom.hostSeatId) return { ok: false, error: '不能移除房主主座位' };
        const removed = hostRoom.seats.find((s) => s.id === payload.seatId);
        if (!removed) return { ok: false, error: '未找到该座位' };

        const isSelfExtraSeat = removed.token === actorToken && ownedSeats.length >= 2;
        if (!isHost && !isSelfExtraSeat) {
          return { ok: false, error: '无权移除该座位' };
        }

        hostRoom.seats = hostRoom.seats.filter((s) => s.id !== payload.seatId);
        // 仅当房主移除了某台客机设备上的【最后一位】玩家时，才踢出并断开该客机连接！
        if (removed.token && removed.token !== myToken) {
          const stillHasSeats = hostRoom.seats.some((s) => s.token === removed.token);
          if (!stillHasSeats && isHost && removed.token !== actorToken) {
            hostRoom.kickedTokens.add(removed.token);
            const c = guestConns.get(removed.token);
            guestConns.delete(removed.token);
            if (c) {
              try {
                c.send({ type: 'KICKED', reason: '你已被房主移出房间' });
              } catch (_) {}
              setTimeout(() => {
                try {
                  c.close();
                } catch (_) {}
              }, 300);
            }
          }
        }
        hostBroadcast();
        return { ok: true };
      }

      if (action === 'UPDATE_CONFIG') {
        if (!isHost || hostRoom.game) return { ok: false, error: '无法修改规则' };
        if (payload.mapId === 'world' || payload.mapId === 'china') {
          hostRoom.config.mapId = payload.mapId;
        }
        if (payload.targetScore) {
          hostRoom.config.targetScore = GE.clampTargetScore(payload.targetScore);
        }
        if (typeof payload.stackingEnabled === 'boolean') {
          hostRoom.config.stackingEnabled = payload.stackingEnabled;
        }
        if (typeof payload.routeHintsEnabled === 'boolean') {
          hostRoom.config.routeHintsEnabled = payload.routeHintsEnabled;
        }
        if (payload.goRule) hostRoom.config.goRule = payload.goRule === 'pick' ? 'pick' : 'wild';
        hostBroadcast();
        return { ok: true };
      }

      if (action === 'START_GAME' || action === 'RESTART_GAME') {
        if (!isHost) return { ok: false, error: '仅房主可开始游戏' };
        if (hostRoom.seats.length < 2) {
          return { ok: false, error: '至少需要 2 名玩家才能发车（可等好友加入或点 +添加电脑AI）' };
        }
        if (hostRoom.aiTimer) {
          clearTimeout(hostRoom.aiTimer);
          hostRoom.aiTimer = null;
        }
        hostRoom.game = GE.createGame(hostRoom.seats, hostRoom.config);
        hostBroadcast();
        hostScheduleAIIfNeeded();
        return { ok: true };
      }

      if (action === 'BACK_TO_LOBBY') {
        if (!isHost) return { ok: false, error: '仅房主可返回房间等候室' };
        if (hostRoom.aiTimer) {
          clearTimeout(hostRoom.aiTimer);
          hostRoom.aiTimer = null;
        }
        hostRoom.game = null;
        hostBroadcast();
        return { ok: true };
      }

      if (!hostRoom.game) return { ok: false, error: '对局尚未开始' };

      const currPlayer = GE.getCurrentPlayer(hostRoom.game);
      const activeOwnedSeat = currPlayer && ownedSeats.find((s) => s.id === currPlayer.id);
      if (!activeOwnedSeat) {
        return { ok: false, error: '还没轮到你这台设备上的玩家行动' };
      }

      let res = { ok: false, error: '未知操作' };
      if (action === 'ROLL_DICE') {
        res = GE.rollDice(hostRoom.game, activeOwnedSeat.id);
      } else if (action === 'PICK_GO') {
        res = GE.pickGoTicket(hostRoom.game, activeOwnedSeat.id, payload.color);
      } else if (action === 'COMMIT_MOVE') {
        res = GE.commitMove(hostRoom.game, activeOwnedSeat.id, payload.steps);
      }

      if (res.ok) {
        hostBroadcast();
        hostScheduleAIIfNeeded();
      }
      return res;
    }

    function createRoom(options) {
      return new Promise((resolve, reject) => {
        if (!global.Peer) {
          return reject(new Error('当前环境未加载联机组件，请使用同机多人模式'));
        }
        role = 'HOST';
        myToken = genSecureToken();
        const GD = global.GameData;
        const GE = global.GameEngine;
        const preset = GD.PLAYER_PRESETS[0];

        let attempts = 0;
        let createSettled = false;

        const createTimeout = setTimeout(() => {
          if (!createSettled) {
            createSettled = true;
            const toClose = peer || pendingPeer;
            pendingPeer = null;
            if (toClose) {
              try {
                toClose.destroy();
              } catch (_) {}
            }
            reject(new Error('创建房间连接超时，请检查手机 4G/5G 或 Wi-Fi 网络后重试'));
          }
        }, 12000);

        function tryCreateWithRandomCode() {
          if (destroyed || createSettled) return;
          attempts += 1;
          const candidateCode = generateSecureRoomCode();
          const peerId = PEER_PREFIX + candidateCode;
          emitStatus('📡 正在建立加密多人直连房间…', false);

          const p = new global.Peer(peerId, {
            debug: 0,
            config: { iceServers: ICE_SERVERS }
          });
          pendingPeer = p;

          p.on('open', () => {
            if (destroyed) {
              try {
                p.destroy();
              } catch (_) {}
              return;
            }
            if (p === peer) {
              emitStatus(`🟢 多人房间 ${roomCode} 信令连接已恢复`, false);
              return;
            }
            if (createSettled) {
              try {
                p.destroy();
              } catch (_) {}
              return;
            }
            createSettled = true;
            clearTimeout(createTimeout);
            peer = p;
            pendingPeer = null;
            roomCode = candidateCode;
            const hostPlayers = normalizeLocalPlayersInput(
              options && options.localPlayers,
              (options && options.playerName) || preset.name,
              (options && options.avatar) || preset.avatar
            );
            const initialSeats = hostPlayers.slice(0, 8).map((hp, idx) => {
              const pr = GD.PLAYER_PRESETS[idx % GD.PLAYER_PRESETS.length];
              return {
                id: `p_${idx + 1}`,
                token: myToken,
                name: sanitizeName(hp.name, pr.name),
                color: sanitizeColor(pr.color, '#E63946'),
                accent: sanitizeColor(pr.accent, '#FFD6D9'),
                avatar: sanitizeAvatar(hp.avatar, idx === 0 ? (options && options.avatar) || pr.avatar : pr.avatar),
                isAI: false
              };
            });
            const hostSeat = initialSeats[0];
            myPlayerId = hostSeat.id;
            hostRoom = {
              code: roomCode,
              hostSeatId: hostSeat.id,
              kickedTokens: new Set(),
              config: {
                mapId: options && options.mapId === 'china' ? 'china' : 'world',
                targetScore: GE.clampTargetScore(options && options.targetScore),
                stackingEnabled: !options || options.stackingEnabled !== false,
                routeHintsEnabled: !options || options.routeHintsEnabled !== false,
                goRule: options && options.goRule === 'pick' ? 'pick' : 'wild',
                bonusStartTicket: false
              },
              seats: initialSeats,
              game: null,
              aiTimer: null
            };

            emitStatus(`🔒 加密房间 ${roomCode} 已就绪（开局后将自动锁门拒止任何陌生连接）`, false);
            setupHostListeners(p);
            resolve({
              ok: true,
              code: roomCode,
              token: myToken,
              playerId: myPlayerId,
              room: buildSnapshotForToken(myToken)
            });
          });

          p.on('error', (err) => {
            if (!roomCode) {
              try {
                p.destroy();
              } catch (_) {}
              if (err && err.type === 'unavailable-id' && attempts < 6 && !createSettled) {
                tryCreateWithRandomCode();
                return;
              }
              if (!createSettled) {
                createSettled = true;
                clearTimeout(createTimeout);
                reject(new Error('无法连接联机信令服务，请确认手机已开启 4G/5G 或 Wi-Fi 网络'));
              }
              return;
            }
            if (p.disconnected && !p.destroyed) {
              scheduleHostSignalingReconnect(p);
            }
          });
        }

        tryCreateWithRandomCode();
      });
    }

    function rejectAndDropConn(conn, payload, onDrop) {
      if (typeof onDrop === 'function') onDrop();
      try {
        if (payload) conn.send(payload);
      } catch (_) {}
      setTimeout(() => {
        try {
          conn.close();
        } catch (_) {}
      }, 220);
    }

    function setupHostListeners(p) {
      p.on('disconnected', () => {
        if (!destroyed && p && !p.destroyed) {
          scheduleHostSignalingReconnect(p);
        }
      });

      p.on('connection', (conn) => {
        // 门禁 1：限制最大同时打开连接数（适配最多 8 人房间 + 重连余量），防连接洪泛耗尽内存
        if (rawOpenConns >= 14) {
          try {
            conn.close();
          } catch (_) {}
          return;
        }
        rawOpenConns += 1;
        let counted = true;
        const decCount = () => {
          if (counted) {
            counted = false;
            rawOpenConns = Math.max(0, rawOpenConns - 1);
          }
        };

        let boundToken = null;
        let msgWindowStart = Date.now();
        let msgCountInWindow = 0;

        // 门禁 2：5 秒内未完成合法 HELLO_JOIN 握手则自动物理断开并回收连接计数
        const authTimer = setTimeout(() => {
          if (!boundToken) {
            decCount();
            try {
              conn.close();
            } catch (_) {}
          }
        }, 5000);

        conn.on('data', (msg) => {
          try {
            // 门禁 3：频率与单包体积限流（每秒不超过 20 条指令，单包 JSON 不超过 16KB）
            const now = Date.now();
            if (now - msgWindowStart > 1000) {
              msgWindowStart = now;
              msgCountInWindow = 0;
            }
            msgCountInWindow += 1;
            if (msgCountInWindow > 20) {
              clearTimeout(authTimer);
              decCount();
              try {
                conn.close();
              } catch (_) {}
              return;
            }
            if (!msg || typeof msg !== 'object' || !hostRoom) return;
            if (JSON.stringify(msg).length > 16384) {
              clearTimeout(authTimer);
              decCount();
              try {
                conn.close();
              } catch (_) {}
              return;
            }

            if (msg.type === 'HELLO_JOIN') {
              const GD = global.GameData;
              const reqToken =
                typeof msg.token === 'string' && /^ptk_[0-9a-f]{32}$/.test(msg.token)
                  ? msg.token
                  : genSecureToken();

              if (hostRoom.kickedTokens.has(reqToken)) {
                clearTimeout(authTimer);
                rejectAndDropConn(conn, { type: 'KICKED', reason: '你已被房主移出该房间' }, decCount);
                return;
              }

              // 严格仅凭 128-bit 密码学 token 恢复该设备操控的全部既有座位（支持单设备多同屏玩家断线重连）
              const existingSeats = hostRoom.seats.filter((s) => !s.isAI && s.token && s.token === reqToken);

              if (existingSeats.length > 0) {
                clearTimeout(authTimer);
                boundToken = existingSeats[0].token;
                const oldConn = guestConns.get(boundToken);
                if (oldConn && oldConn !== conn) {
                  try {
                    oldConn.close();
                  } catch (_) {}
                }
                guestConns.set(boundToken, conn);
                conn.send({
                  type: 'WELCOME',
                  ok: true,
                  code: roomCode,
                  token: boundToken,
                  playerId: existingSeats[0].id,
                  playerIds: existingSeats.map((s) => s.id),
                  room: buildSnapshotForToken(boundToken)
                });
                hostBroadcast();
                return;
              }

              // 门禁 4：开局后房间自动落锁！任何非本局持牌玩家的外部连接立即拒绝并断开！
              if (hostRoom.game) {
                clearTimeout(authTimer);
                rejectAndDropConn(
                  conn,
                  {
                    type: 'WELCOME',
                    ok: false,
                    error: '该房间对局已开始并已自动锁门，无法中途加入'
                  },
                  decCount
                );
                return;
              }

              const reqPlayers = normalizeLocalPlayersInput(
                msg.localPlayers,
                msg.playerName || '小蓝航海家',
                msg.avatar || '🧭'
              );
              const freeSlots = 8 - hostRoom.seats.length;
              if (freeSlots <= 0) {
                clearTimeout(authTimer);
                rejectAndDropConn(
                  conn,
                  {
                    type: 'WELCOME',
                    ok: false,
                    error: '房间已满（最多8人）'
                  },
                  decCount
                );
                return;
              }
              if (reqPlayers.length > freeSlots) {
                clearTimeout(authTimer);
                rejectAndDropConn(
                  conn,
                  {
                    type: 'WELCOME',
                    ok: false,
                    error: `房间当前仅剩 ${freeSlots} 个空位，无法一次加入 ${reqPlayers.length} 位同屏玩家（请将本机人数调至 ${freeSlots} 人以内）`
                  },
                  decCount
                );
                return;
              }

              clearTimeout(authTimer);
              boundToken = reqToken;
              const createdSeats = [];
              const usedColors = new Set(hostRoom.seats.map((s) => s.color));
              for (let i = 0; i < reqPlayers.length; i++) {
                const rp = reqPlayers[i];
                const preset =
                  GD.PLAYER_PRESETS.find((pr) => !usedColors.has(pr.color)) ||
                  GD.PLAYER_PRESETS[hostRoom.seats.length % GD.PLAYER_PRESETS.length];
                usedColors.add(preset.color);
                const seat = {
                  id: `p_${Date.now().toString(36).slice(-3)}_${hostRoom.seats.length + 1}_${i + 1}`,
                  token: boundToken,
                  name: sanitizeName(rp.name, preset.name),
                  color: sanitizeColor(preset.color, '#1D78DC'),
                  accent: sanitizeColor(preset.accent, '#D6EBFF'),
                  avatar: sanitizeAvatar(rp.avatar, preset.avatar),
                  isAI: false
                };
                hostRoom.seats.push(seat);
                createdSeats.push(seat);
              }
              guestConns.set(boundToken, conn);

              conn.send({
                type: 'WELCOME',
                ok: true,
                code: roomCode,
                token: boundToken,
                playerId: createdSeats[0].id,
                playerIds: createdSeats.map((s) => s.id),
                room: buildSnapshotForToken(boundToken)
              });
              hostBroadcast();
              return;
            }

            if (msg.type === 'ACTION' && boundToken) {
              const res = hostHandleAction(boundToken, msg.payload || {});
              if (!res.ok) {
                conn.send({ type: 'ACTION_ERROR', error: res.error || '操作无效' });
              }
            }
          } catch (_) {
            try {
              conn.send({ type: 'ACTION_ERROR', error: '指令处理异常' });
            } catch (_e) {}
          }
        });

        conn.on('close', () => {
          clearTimeout(authTimer);
          decCount();
          hostBroadcast();
        });
        conn.on('error', () => {
          clearTimeout(authTimer);
          decCount();
          hostBroadcast();
        });
      });
    }

    function joinRoom(options) {
      return new Promise((resolve, reject) => {
        if (!global.Peer) {
          return reject(new Error('当前未加载联机组件或无网络连接'));
        }
        const code = normalizeRoomCode(options && options.code);
        if (!ROOM_CODE_REGEX.test(code)) {
          return reject(new Error('请输入正确的 4 位数字房间号（如 3826）'));
        }
        role = 'GUEST';
        roomCode = code;
        myToken =
          options && typeof options.token === 'string' && /^ptk_[0-9a-f]{32}$/.test(options.token)
            ? options.token
            : genSecureToken();
        guestProfile = {
          playerName: sanitizeName(options && options.playerName, '小蓝航海家'),
          avatar: sanitizeAvatar(options && options.avatar, '🧭'),
          localPlayers: normalizeLocalPlayersInput(
            options && options.localPlayers,
            (options && options.playerName) || '小蓝航海家',
            (options && options.avatar) || '🧭'
          )
        };

        emitStatus(`📡 正在连接加密房间 ${code}…`, false);

        const p = new global.Peer({
          debug: 0,
          config: { iceServers: ICE_SERVERS }
        });

        let settled = false;
        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            try {
              p.destroy();
            } catch (_) {}
            reject(
              new Error(
                '连接超时：请确认房主手机保持在房间画面未锁屏；若户外双 4G/5G 受运营商网络限制，让其中一部手机开启「个人热点」供另一部连接即可秒连！'
              )
            );
          }
        }, 12500);

        p.on('open', () => {
          if (destroyed) {
            try {
              p.destroy();
            } catch (_) {}
            return;
          }
          peer = p;
          if (!settled) {
            connectToHostPeer((welcomeMsg) => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              if (!welcomeMsg.ok) {
                try {
                  p.destroy();
                } catch (_) {}
                reject(new Error(welcomeMsg.error || '加入房间失败'));
              } else {
                myToken = welcomeMsg.token;
                myPlayerId = welcomeMsg.playerId;
                emitStatus(`🟢 已安全直连房间 ${code}`, false);
                resolve(welcomeMsg);
              }
            });
          } else if (!hostConn || !hostConn.open) {
            connectToHostPeer(null);
          }
        });

        p.on('disconnected', () => {
          if (!destroyed && p && !p.destroyed) {
            try {
              p.reconnect();
            } catch (_) {}
          }
        });

        p.on('error', (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            const friendly =
              err && err.type === 'peer-unavailable'
                ? `未找到房间 ${code}，请核对 4 位房间号并确保房主手机未锁屏`
                : '网络连接异常：' + ((err && (err.message || err.type)) || '未知错误');
            try {
              p.destroy();
            } catch (_) {}
            reject(new Error(friendly));
          } else {
            emitStatus('⚠️ 连接波动，正在自动恢复…', true);
            scheduleGuestReconnect(2200);
          }
        });
      });
    }

    function scheduleGuestReconnect(delayMs) {
      if (destroyed || role !== 'GUEST') return;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!destroyed && role === 'GUEST' && (!hostConn || !hostConn.open)) {
          connectToHostPeer(null);
        }
      }, delayMs || 1800);
    }

    function connectToHostPeer(onFirstWelcome) {
      if (destroyed || !peer || peer.destroyed) return;

      if (peer.disconnected) {
        try {
          peer.reconnect();
        } catch (_) {}
        scheduleGuestReconnect(1200);
        return;
      }

      if (!peer.open) {
        peer.once('open', () => connectToHostPeer(onFirstWelcome));
        return;
      }

      if (hostConn) {
        const old = hostConn;
        hostConn = null;
        try {
          old.close();
        } catch (_) {}
      }

      const targetPeerId = PEER_PREFIX + roomCode;
      let conn = null;
      try {
        conn = peer.connect(targetPeerId, { reliable: true });
      } catch (_) {}

      if (!conn) {
        scheduleGuestReconnect(1800);
        return;
      }

      hostConn = conn;
      if (connectWatchdog) clearTimeout(connectWatchdog);
      connectWatchdog = setTimeout(() => {
        if (hostConn === conn && !conn.open && !destroyed) {
          try {
            conn.close();
          } catch (_) {}
          scheduleGuestReconnect(1600);
        }
      }, 8000);

      conn.on('open', () => {
        if (conn !== hostConn || destroyed) return;
        if (connectWatchdog) clearTimeout(connectWatchdog);
        emitStatus(`🟢 已连接加密房间 ${roomCode}`, false);
        conn.send({
          type: 'HELLO_JOIN',
          token: myToken,
          playerName: guestProfile.playerName,
          avatar: guestProfile.avatar,
          localPlayers: guestProfile.localPlayers
        });
      });

      conn.on('data', (msg) => {
        if (conn !== hostConn || destroyed || !msg || typeof msg !== 'object') return;
        if (msg.type === 'WELCOME') {
          if (onFirstWelcome) {
            const fn = onFirstWelcome;
            onFirstWelcome = null;
            fn(msg);
          } else if (msg.ok && msg.room && cb.onSnapshot) {
            cb.onSnapshot(msg.room);
          }
        } else if (msg.type === 'SNAPSHOT' && msg.room) {
          if (cb.onSnapshot) cb.onSnapshot(msg.room);
        } else if (msg.type === 'ACTION_ERROR') {
          emitStatus('⚠️ ' + String(msg.error || '').slice(0, 80), true);
          if (cb.onActionError) cb.onActionError(String(msg.error || ''));
        } else if (msg.type === 'KICKED') {
          destroy(true);
          if (cb.onClose) cb.onClose(String(msg.reason || '已离开房间').slice(0, 80));
        }
      });

      conn.on('close', () => {
        if (conn !== hostConn || destroyed) return;
        emitStatus('🔄 与房主连接中断，正在自动重连…', true);
        scheduleGuestReconnect(1800);
      });

      conn.on('error', () => {
        if (conn !== hostConn || destroyed) return;
        scheduleGuestReconnect(2000);
      });
    }

    function onVisibilityChange() {
      if (destroyed || document.visibilityState !== 'visible') return;
      if (peer && peer.disconnected && !peer.destroyed) {
        try {
          peer.reconnect();
        } catch (_) {}
      }
      if (role === 'GUEST' && (!hostConn || !hostConn.open)) {
        scheduleGuestReconnect(400);
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    async function sendAction(payload) {
      if (role === 'HOST') {
        return hostHandleAction(myToken, payload);
      }
      if (role === 'GUEST') {
        if (!hostConn || !hostConn.open) {
          scheduleGuestReconnect(300);
          return { ok: false, error: '正在重连房主手机，请稍候 1 秒再试' };
        }
        try {
          hostConn.send({ type: 'ACTION', payload });
          return { ok: true };
        } catch (_) {
          scheduleGuestReconnect(300);
          return { ok: false, error: '发送失败，正在自动重连' };
        }
      }
      return { ok: false, error: '未加入房间' };
    }

    function destroy(skipNotify) {
      if (destroyed) return;
      if (!skipNotify) {
        if (role === 'HOST' && guestConns.size > 0) {
          for (const conn of guestConns.values()) {
            try {
              if (conn && conn.open) {
                conn.send({ type: 'KICKED', reason: '房主已解散房间' });
              }
            } catch (_) {}
          }
        } else if (role === 'GUEST' && hostConn && hostConn.open) {
          try {
            hostConn.send({ type: 'ACTION', payload: { action: 'LEAVE_ROOM' } });
          } catch (_) {}
        }
      }

      destroyed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (connectWatchdog) clearTimeout(connectWatchdog);
      if (hostSignalingTimer) clearTimeout(hostSignalingTimer);
      if (hostRoom && hostRoom.aiTimer) clearTimeout(hostRoom.aiTimer);

      const connsToClose = Array.from(guestConns.values());
      guestConns.clear();
      const hc = hostConn;
      hostConn = null;
      const p = peer;
      const pp = pendingPeer;
      peer = null;
      pendingPeer = null;

      setTimeout(() => {
        connsToClose.forEach((c) => {
          try {
            c.close();
          } catch (_) {}
        });
        if (hc) {
          try {
            hc.close();
          } catch (_) {}
        }
        if (p) {
          try {
            p.destroy();
          } catch (_) {}
        }
        if (pp && pp !== p) {
          try {
            pp.destroy();
          } catch (_) {}
        }
      }, skipNotify ? 0 : 220);
    }

    return {
      ROOM_CODE_REGEX,
      ALLOWED_AVATARS,
      sanitizeAvatar,
      sanitizeColor,
      sanitizeName,
      normalizeRoomCode,
      createRoom,
      joinRoom,
      sendAction,
      destroy,
      getRole: () => role,
      getCode: () => roomCode,
      getToken: () => myToken
    };
  }

  global.P2PRoom = {
    ROOM_CODE_REGEX,
    ALLOWED_AVATARS,
    sanitizeAvatar,
    sanitizeColor,
    sanitizeName,
    normalizeRoomCode,
    createP2PController
  };
})(typeof window !== 'undefined' ? window : globalThis);
