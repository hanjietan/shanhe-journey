/**
 * 《山河之旅》双手机免电脑 WebRTC P2P 安全加固联机模块 (基于 PeerJS)
 * 安全机制：
 * 1. 10.7 亿组合 (32^6) 密码学高熵 6 位防扫描房间码（crypto.getRandomValues 生成，彻底免疫自动化扫号机）；
 * 2. 128-bit 密码学随机身份凭证 Token，禁用无凭证同名接管，杜绝断线抢座；
 * 3. 连接门禁：开局后立即拒止外部陌生连接并秒断、限制最大并发连接数、未握手连接 5 秒自动超时掐断、单包大小与频率限流；
 * 4. 严格的字段白名单与类型清洗，杜绝恶意节点注入非法头像或样式属性。
 */
(function (global) {
  'use strict';

  const PEER_PREFIX = 'shanhe26-sec-';
  // 32 个无歧义大写字母与数字（剔除 0/O/1/I），32^6 = 1,073,741,824（超 10.7 亿种组合，免疫盲扫）
  const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;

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
    const bytes = secureRandomBytes(6);
    let out = '';
    for (let i = 0; i < 6; i++) {
      out += CODE_ALPHABET[bytes[i] & 31];
    }
    return out;
  }

  function normalizeRoomCode(raw) {
    return String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-HJ-NP-Z2-9]/g, '')
      .slice(0, 6);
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

    function buildSnapshotForToken(token) {
      if (!hostRoom) return null;
      const seat = hostRoom.seats.find((s) => s.token === token);
      const viewerId = seat ? seat.id : null;
      return {
        transport: 'P2P',
        code: hostRoom.code,
        hostSeatId: hostRoom.hostSeatId,
        myPlayerId: viewerId,
        status: hostRoom.game ? hostRoom.game.status : 'LOBBY',
        config: hostRoom.config,
        seats: hostRoom.seats.map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          accent: s.accent,
          avatar: s.avatar,
          isAI: s.isAI,
          online: s.isAI
            ? true
            : s.id === hostRoom.hostSeatId
            ? true
            : Boolean(guestConns.get(s.token) && guestConns.get(s.token).open)
        })),
        game: hostRoom.game
          ? global.GameEngine.sanitizeStateForViewer(hostRoom.game, viewerId)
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
      const seat = hostRoom.seats.find((s) => s.token === actorToken);
      if (!seat) return { ok: false, error: '无效的玩家身份' };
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
        if (!isHost) return { ok: false, error: '仅房主可移除座位' };
        if (hostRoom.game) return { ok: false, error: '对局已开始' };
        if (payload.seatId === hostRoom.hostSeatId) return { ok: false, error: '不能移除房主' };
        const removed = hostRoom.seats.find((s) => s.id === payload.seatId);
        hostRoom.seats = hostRoom.seats.filter((s) => s.id !== payload.seatId);
        if (removed && removed.token) {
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
        hostBroadcast();
        return { ok: true };
      }

      if (action === 'UPDATE_CONFIG') {
        if (!isHost || hostRoom.game) return { ok: false, error: '无法修改规则' };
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

      let res = { ok: false, error: '未知操作' };
      if (action === 'ROLL_DICE') {
        res = GE.rollDice(hostRoom.game, seat.id);
      } else if (action === 'PICK_GO') {
        res = GE.pickGoTicket(hostRoom.game, seat.id, payload.color);
      } else if (action === 'COMMIT_MOVE') {
        res = GE.commitMove(hostRoom.game, seat.id, payload.steps);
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
          emitStatus('📡 正在建立加密双机直连房间…', false);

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
              emitStatus(`🟢 双机房间 ${roomCode} 信令连接已恢复`, false);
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
            const hostSeat = {
              id: 'p_1',
              token: myToken,
              name: sanitizeName(options && options.playerName, preset.name),
              color: sanitizeColor(preset.color, '#E63946'),
              accent: sanitizeColor(preset.accent, '#FFD6D9'),
              avatar: sanitizeAvatar(options && options.avatar, preset.avatar),
              isAI: false
            };
            myPlayerId = hostSeat.id;
            hostRoom = {
              code: roomCode,
              hostSeatId: hostSeat.id,
              kickedTokens: new Set(),
              config: {
                targetScore: GE.clampTargetScore(options && options.targetScore),
                stackingEnabled: !options || options.stackingEnabled !== false,
                routeHintsEnabled: !options || options.routeHintsEnabled !== false,
                goRule: options && options.goRule === 'pick' ? 'pick' : 'wild',
                bonusStartTicket: false
              },
              seats: [hostSeat],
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

              // 严格仅凭 128-bit 密码学 token 恢复既有座位（彻底移除无凭证同名抢座漏洞！）
              const existing = hostRoom.seats.find((s) => s.token && s.token === reqToken);

              if (existing) {
                clearTimeout(authTimer);
                boundToken = existing.token;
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
                  playerId: existing.id,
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

              if (hostRoom.seats.length >= 8) {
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

              const usedColors = new Set(hostRoom.seats.map((s) => s.color));
              const preset =
                GD.PLAYER_PRESETS.find((pr) => !usedColors.has(pr.color)) ||
                GD.PLAYER_PRESETS[hostRoom.seats.length % GD.PLAYER_PRESETS.length];

              clearTimeout(authTimer);
              boundToken = reqToken;
              const seat = {
                id: `p_${Date.now().toString(36).slice(-3)}_${hostRoom.seats.length + 1}`,
                token: boundToken,
                name: sanitizeName(msg.playerName, preset.name),
                color: sanitizeColor(preset.color, '#1D78DC'),
                accent: sanitizeColor(preset.accent, '#D6EBFF'),
                avatar: sanitizeAvatar(msg.avatar, preset.avatar),
                isAI: false
              };
              hostRoom.seats.push(seat);
              guestConns.set(boundToken, conn);

              conn.send({
                type: 'WELCOME',
                ok: true,
                code: roomCode,
                token: boundToken,
                playerId: seat.id,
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
          return reject(new Error('请输入正确的 6 位房间码（字母与数字组合，如 K8M3P9）'));
        }
        role = 'GUEST';
        roomCode = code;
        myToken =
          options && typeof options.token === 'string' && /^ptk_[0-9a-f]{32}$/.test(options.token)
            ? options.token
            : genSecureToken();
        guestProfile = {
          playerName: sanitizeName(options && options.playerName, '小蓝航海家'),
          avatar: sanitizeAvatar(options && options.avatar, '🧭')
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
                ? `未找到房间 ${code}，请核对 6 位房间码并确保房主手机未锁屏`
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
          avatar: guestProfile.avatar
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
