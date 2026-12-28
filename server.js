/**
 * 《山河之旅》零依赖本地 & 家庭局域网联机服务器 (Node.js 原生标准库，安全加固版)
 * 安全特性：
 * - 密码学随机 4 位房间号 + 最大活跃房间容量上限 MAX_ROOMS = 100（淘汰最旧空闲房，彻底杜绝房号耗尽死循环）；
 * - 密码学安全随机 Token (crypto.randomBytes)，禁用无凭证同名接管，严防抢座；
 * - 严格校验 POST 请求 Content-Type: application/json 与同源 Origin，阻断跨站 CSRF / 本地端口刷房；
 * - 完整安全响应头 (X-Content-Type-Options, X-Frame-Options, Referrer-Policy) 与白名单静态文件后缀保护。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const HAS_PUBLIC_SUBDIR = fs.existsSync(path.join(__dirname, 'public', 'index.html'));
const PUBLIC_DIR = HAS_PUBLIC_SUBDIR ? path.resolve(__dirname, 'public') : path.resolve(__dirname);

require(path.join(PUBLIC_DIR, 'js', 'china-map.js'));
if (fs.existsSync(path.join(PUBLIC_DIR, 'js', 'world-map.js'))) {
  require(path.join(PUBLIC_DIR, 'js', 'world-map.js'));
}
if (fs.existsSync(path.join(PUBLIC_DIR, 'js', 'world-data.js'))) {
  require(path.join(PUBLIC_DIR, 'js', 'world-data.js'));
}
require(path.join(PUBLIC_DIR, 'js', 'data.js'));
require(path.join(PUBLIC_DIR, 'js', 'engine.js'));
require(path.join(PUBLIC_DIR, 'js', 'ai.js'));

const { GameData, GameEngine, GameAI } = globalThis;

const PORT = Number(process.env.PORT) || 3088;
const BIND_HOST = process.env.HOST || '0.0.0.0';
const MAX_ROOMS = 100;
const ALLOWED_AVATARS = new Set(['🎒', '🧭', '📷', '🐼', '🪁', '🚂', '🦊', '🐯', '🐉', '🌟', '🤖']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none';",
  'Referrer-Policy': 'no-referrer'
};

const rooms = new Map();

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    const lower = name.toLowerCase();
    const isVirtualName = /clash|meta|tun|tap|wsl|hyper-v|vethernet|vmware|vbox|loopback/.test(lower);
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      const ip = net.address;
      if (ip.startsWith('198.18.') || ip.startsWith('198.19.') || ip.startsWith('169.254.')) continue;
      let priority = isVirtualName ? 50 : 10;
      if (ip.startsWith('192.168.')) priority -= 5;
      else if (ip.startsWith('10.')) priority -= 3;
      candidates.push({ ip, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates.map((c) => c.ip);
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 48; attempt++) {
    const code = String(crypto.randomInt(1000, 10000));
    if (!rooms.has(code)) return code;
  }
  return null;
}

function ensureRoomCapacity() {
  if (rooms.size < MAX_ROOMS) return true;
  // 优先淘汰无活跃客户端且最久未更新的空房间
  let oldestEmptyCode = null;
  let oldestTime = Infinity;
  for (const [code, r] of rooms.entries()) {
    pruneDeadClients(r);
    if (r.clients.length === 0 && r.updatedAt < oldestTime) {
      oldestTime = r.updatedAt;
      oldestEmptyCode = code;
    }
  }
  if (oldestEmptyCode) {
    const victim = rooms.get(oldestEmptyCode);
    if (victim && victim.aiTimer) clearTimeout(victim.aiTimer);
    rooms.delete(oldestEmptyCode);
    return true;
  }
  return false;
}

function generateToken() {
  return 'tk_' + crypto.randomBytes(16).toString('hex');
}

function sanitizeAvatar(av, fallback) {
  return ALLOWED_AVATARS.has(av) ? av : fallback || '🎒';
}

function normalizeRoomCode(raw) {
  return String(raw || '')
    .replace(/\D/g, '')
    .slice(0, 4);
}

function sanitizeName(name, fallback) {
  const clean = String(name || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 12);
  return clean || fallback;
}

function isSameHostOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const oUrl = new URL(origin);
    const reqHost = req.headers.host || `localhost:${PORT}`;
    return oUrl.host === reqHost;
  } catch (_) {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (!ct.startsWith('application/json')) {
      return reject(new Error('Content-Type must be application/json'));
    }
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 32768) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(
    status,
    Object.assign({}, SECURITY_HEADERS, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    })
  );
  res.end(JSON.stringify(payload));
}

function pruneDeadClients(room) {
  room.clients = room.clients.filter((c) => c.res && !c.res.destroyed && !c.res.writableEnded);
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

function buildRoomSnapshotForToken(room, token) {
  pruneDeadClients(room);
  const ownedSeats = room.seats.filter((s) => !s.isAI && s.token && s.token === token);
  const myPlayerIds = ownedSeats.map((s) => s.id);
  const viewerPlayerId = myPlayerIds[0] || null;

  const tokenToDeviceNum = new Map();
  const tokenSeatCounts = new Map();
  let devSeq = 0;
  room.seats.forEach((s) => {
    if (!s.isAI && s.token) {
      if (!tokenToDeviceNum.has(s.token)) {
        devSeq += 1;
        tokenToDeviceNum.set(s.token, devSeq);
      }
      tokenSeatCounts.set(s.token, (tokenSeatCounts.get(s.token) || 0) + 1);
    }
  });

  return {
    transport: 'LAN',
    code: room.code,
    hostSeatId: room.hostSeatId,
    isHost: Boolean(token && token === room.hostToken),
    myPlayerId: viewerPlayerId,
    myPlayerIds,
    status: room.game ? room.game.status : 'LOBBY',
    config: room.config,
    seats: room.seats.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      accent: s.accent,
      avatar: s.avatar,
      isAI: s.isAI,
      controlledByMe: Boolean(!s.isAI && s.token && s.token === token),
      deviceNum: !s.isAI && s.token ? tokenToDeviceNum.get(s.token) || 1 : 0,
      deviceSeatCount: !s.isAI && s.token ? tokenSeatCounts.get(s.token) || 1 : 0,
      online: s.isAI ? true : room.clients.some((c) => c.token === s.token)
    })),
    game: room.game ? GameEngine.sanitizeStateForViewer(room.game, myPlayerIds) : null
  };
}

function broadcastRoom(room) {
  room.updatedAt = Date.now();
  pruneDeadClients(room);
  room.clients.forEach((client) => {
    try {
      const snap = buildRoomSnapshotForToken(room, client.token);
      client.res.write(`data: ${JSON.stringify(snap)}\n\n`);
    } catch (_) {}
  });
}

function scheduleRoomAIIfNeeded(room) {
  if (!room.game || room.game.status !== 'PLAYING') return;
  if (room.aiTimer) return;

  const curr = GameEngine.getCurrentPlayer(room.game);
  if (!curr || !curr.isAI) return;

  room.aiTimer = setTimeout(() => {
    room.aiTimer = null;
    if (!room.game || room.game.status !== 'PLAYING') return;
    const p = GameEngine.getCurrentPlayer(room.game);
    if (!p || !p.isAI) return;

    if (room.game.turnPhase === 'ROLL') {
      GameEngine.rollDice(room.game, p.id);
    } else if (room.game.turnPhase === 'PICK_GO') {
      const c = GameAI.decideGoColor(room.game, p);
      GameEngine.pickGoTicket(room.game, p.id, c);
    } else if (room.game.turnPhase === 'MOVE') {
      const steps = GameAI.decideMoveSteps(room.game, p);
      GameEngine.commitMove(room.game, p.id, steps);
    }
    broadcastRoom(room);
    scheduleRoomAIIfNeeded(room);
  }, 1050);
}

const server = http.createServer(async (req, res) => {
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (_) {
    res.writeHead(400, SECURITY_HEADERS);
    return res.end('Bad Request');
  }
  const pathname = parsedUrl.pathname;

  // 跨站 CSRF 防护：所有 POST /api/* 必须来自同源页面
  if (req.method === 'POST' && pathname.startsWith('/api/') && !isSameHostOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: '禁止跨站请求' });
  }

  if (req.method === 'GET' && pathname === '/api/info') {
    const remoteAddr = String((req.socket && req.socket.remoteAddress) || '');
    const isLoopback = remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
    const ips = isLoopback ? getLanAddresses() : [];
    return sendJson(res, 200, {
      ok: true,
      port: PORT,
      lanUrls: ips.map((ip) => `http://${ip}:${PORT}`),
      localUrl: `http://localhost:${PORT}`
    });
  }

  if (req.method === 'POST' && pathname === '/api/room/create') {
    try {
      const body = await readJsonBody(req);
      if (!ensureRoomCapacity()) {
        return sendJson(res, 429, { ok: false, error: '当前活跃房间已达上限，请稍后再试' });
      }
      const code = generateRoomCode();
      if (!code) {
        return sendJson(res, 503, { ok: false, error: '无法分配新房号' });
      }
      const token = generateToken();
      const preset = GameData.PLAYER_PRESETS[0];
      const hostPlayers = normalizeLocalPlayersInput(
        body.localPlayers,
        body.playerName || preset.name,
        body.avatar || preset.avatar
      );
      const initialSeats = hostPlayers.slice(0, 8).map((hp, idx) => {
        const pr = GameData.PLAYER_PRESETS[idx % GameData.PLAYER_PRESETS.length];
        return {
          id: `p_${idx + 1}`,
          token,
          name: sanitizeName(hp.name, pr.name),
          color: pr.color,
          accent: pr.accent,
          avatar: sanitizeAvatar(hp.avatar, idx === 0 ? body.avatar || pr.avatar : pr.avatar),
          isAI: false
        };
      });
      const hostSeat = initialSeats[0];
      const room = {
        code,
        hostSeatId: hostSeat.id,
        hostToken: token,
        kickedTokens: new Set(),
        config: {
          mapId: body.mapId === 'china' ? 'china' : 'world',
          targetScore: GameEngine.clampTargetScore(body.targetScore),
          stackingEnabled: body.stackingEnabled !== false,
          routeHintsEnabled: body.routeHintsEnabled !== false,
          goRule: body.goRule === 'pick' ? 'pick' : 'wild',
          bonusStartTicket: Boolean(body.bonusStartTicket)
        },
        seats: initialSeats,
        game: null,
        clients: [],
        aiTimer: null,
        updatedAt: Date.now()
      };
      rooms.set(code, room);
      return sendJson(res, 200, {
        ok: true,
        code,
        token,
        playerId: hostSeat.id,
        room: buildRoomSnapshotForToken(room, token)
      });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/room/join') {
    try {
      const body = await readJsonBody(req);
      const code = normalizeRoomCode(body.code);
      const room = rooms.get(code);
      if (!room) return sendJson(res, 404, { ok: false, error: '未找到该房间号，请检查 4 位数字房间号' });

      if (body.token && room.kickedTokens.has(body.token)) {
        return sendJson(res, 403, { ok: false, error: '你已被房主移出该房间' });
      }

      // 严格仅凭密码学 token 恢复该设备操控的全部既有座位
      if (typeof body.token === 'string' && body.token) {
        const existingSeats = room.seats.filter((s) => !s.isAI && s.token && s.token === body.token);
        if (existingSeats.length > 0) {
          return sendJson(res, 200, {
            ok: true,
            code,
            token: existingSeats[0].token,
            playerId: existingSeats[0].id,
            playerIds: existingSeats.map((s) => s.id),
            room: buildRoomSnapshotForToken(room, existingSeats[0].token)
          });
        }
      }

      if (room.game) {
        return sendJson(res, 400, { ok: false, error: '该房间对局已经开始并已锁门，无法中途加入' });
      }
      const reqPlayers = normalizeLocalPlayersInput(
        body.localPlayers,
        body.playerName || '小蓝航海家',
        body.avatar || '🧭'
      );
      const freeSlots = 8 - room.seats.length;
      if (freeSlots <= 0) {
        return sendJson(res, 400, { ok: false, error: '房间人数已满（最多8人）' });
      }
      if (reqPlayers.length > freeSlots) {
        return sendJson(res, 400, {
          ok: false,
          error: `房间当前仅剩 ${freeSlots} 个空位，无法一次加入 ${reqPlayers.length} 位同屏玩家（请将本机人数调至 ${freeSlots} 人以内）`
        });
      }

      const token = generateToken();
      const createdSeats = [];
      const usedColors = new Set(room.seats.map((s) => s.color));
      for (let i = 0; i < reqPlayers.length; i++) {
        const rp = reqPlayers[i];
        const preset =
          GameData.PLAYER_PRESETS.find((p) => !usedColors.has(p.color)) ||
          GameData.PLAYER_PRESETS[room.seats.length % GameData.PLAYER_PRESETS.length];
        usedColors.add(preset.color);
        const seat = {
          id: `p_${Date.now().toString(36).slice(-4)}_${room.seats.length + 1}_${i + 1}`,
          token,
          name: sanitizeName(rp.name, preset.name),
          color: preset.color,
          accent: preset.accent,
          avatar: sanitizeAvatar(rp.avatar, preset.avatar),
          isAI: false
        };
        room.seats.push(seat);
        createdSeats.push(seat);
      }
      broadcastRoom(room);

      return sendJson(res, 200, {
        ok: true,
        code,
        token,
        playerId: createdSeats[0].id,
        playerIds: createdSeats.map((s) => s.id),
        room: buildRoomSnapshotForToken(room, token)
      });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  if (req.method === 'GET' && pathname === '/api/room/stream') {
    const code = normalizeRoomCode(parsedUrl.searchParams.get('code'));
    const token = String(parsedUrl.searchParams.get('token') || '').trim();
    const room = rooms.get(code);
    if (!room || !token || !room.seats.some((s) => s.token === token)) {
      res.writeHead(404, SECURITY_HEADERS);
      return res.end('Room or seat not found');
    }

    res.writeHead(
      200,
      Object.assign({}, SECURITY_HEADERS, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      })
    );

    room.clients = room.clients.filter((c) => {
      if (c.token === token) {
        try {
          c.res.end();
        } catch (_) {}
        return false;
      }
      return true;
    });

    const client = { token, res };
    room.clients.push(client);
    broadcastRoom(room);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch (_) {}
    }, 18000);

    const cleanup = () => {
      clearInterval(heartbeat);
      room.clients = room.clients.filter((c) => c !== client);
      broadcastRoom(room);
    };
    req.on('close', cleanup);
    res.on('error', cleanup);
    return;
  }

  if (req.method === 'POST' && pathname === '/api/room/action') {
    try {
      const body = await readJsonBody(req);
      const code = normalizeRoomCode(body.code);
      const token = String(body.token || '').trim();
      const action = body.action;
      const room = rooms.get(code);
      if (!room) return sendJson(res, 404, { ok: false, error: '房间不存在' });

      const ownedSeats = room.seats.filter((s) => !s.isAI && s.token && s.token === token);
      if (ownedSeats.length === 0) return sendJson(res, 403, { ok: false, error: '无效的玩家身份凭证' });
      const isHost = token === room.hostToken;

      if (action === 'LEAVE_ROOM') {
        if (isHost) {
          room.clients.forEach((c) => {
            if (c.token !== room.hostToken) {
              try {
                c.res.write(`data: ${JSON.stringify({ kicked: true, reason: '房主已解散房间' })}\n\n`);
                c.res.end();
              } catch (_) {}
            }
          });
          if (room.aiTimer) clearTimeout(room.aiTimer);
          rooms.delete(code);
          return sendJson(res, 200, { ok: true });
        } else if (!room.game) {
          room.seats = room.seats.filter((s) => s.token !== token);
          broadcastRoom(room);
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'ADD_LOCAL_SEAT') {
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局已开始，无法新增座位' });
        if (room.seats.length >= 8) return sendJson(res, 400, { ok: false, error: '最多支持8名玩家' });
        const usedColors = new Set(room.seats.map((s) => s.color));
        const preset =
          GameData.PLAYER_PRESETS.find((p) => !usedColors.has(p.color)) ||
          GameData.PLAYER_PRESETS[room.seats.length % GameData.PLAYER_PRESETS.length];
        const baseName = ownedSeats[0] ? ownedSeats[0].name : '玩家';
        const newSeat = {
          id: `p_${Date.now().toString(36).slice(-4)}_${room.seats.length + 1}_${Math.floor(Math.random() * 90 + 10)}`,
          token,
          name: sanitizeName(body.name, `${baseName.slice(0, 7)}同伴${ownedSeats.length + 1}`),
          color: preset.color,
          accent: preset.accent,
          avatar: sanitizeAvatar(body.avatar, preset.avatar),
          isAI: false
        };
        let lastOwnedIdx = -1;
        for (let i = 0; i < room.seats.length; i++) {
          if (room.seats[i].token === token) lastOwnedIdx = i;
        }
        if (lastOwnedIdx >= 0) {
          room.seats.splice(lastOwnedIdx + 1, 0, newSeat);
        } else {
          room.seats.push(newSeat);
        }
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'UPDATE_SEAT') {
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局已开始，无法修改座位信息' });
        const target = room.seats.find((s) => s.id === body.seatId);
        if (!target || target.isAI || target.token !== token) {
          return sendJson(res, 403, { ok: false, error: '只能修改你本机操控的玩家信息' });
        }
        if (typeof body.name === 'string') {
          target.name = sanitizeName(body.name, target.name);
        }
        if (body.cycleAvatar) {
          const avList = Array.from(ALLOWED_AVATARS).filter((a) => a !== '🤖');
          const curIdx = avList.indexOf(target.avatar);
          target.avatar = avList[(curIdx + 1) % avList.length];
        } else if (body.avatar) {
          target.avatar = sanitizeAvatar(body.avatar, target.avatar);
        }
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'ADD_AI') {
        if (!isHost) return sendJson(res, 403, { ok: false, error: '仅房主可添加电脑旅伴' });
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局已开始' });
        if (room.seats.length >= 8) return sendJson(res, 400, { ok: false, error: '最多支持8名玩家' });
        const usedColors = new Set(room.seats.map((s) => s.color));
        const preset =
          GameData.PLAYER_PRESETS.find((p) => !usedColors.has(p.color)) ||
          GameData.PLAYER_PRESETS[room.seats.length % GameData.PLAYER_PRESETS.length];
        room.seats.push({
          id: `ai_${Date.now().toString(36).slice(-4)}_${room.seats.length + 1}`,
          token: null,
          name: `🤖 ${preset.name}`,
          color: preset.color,
          accent: preset.accent,
          avatar: '🤖',
          isAI: true
        });
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'REMOVE_SEAT') {
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局已开始' });
        const targetId = body.seatId;
        if (targetId === room.hostSeatId) return sendJson(res, 400, { ok: false, error: '不能移除房主自己' });
        const removed = room.seats.find((s) => s.id === targetId);
        if (!removed) return sendJson(res, 404, { ok: false, error: '未找到该座位' });

        const isSelfExtraSeat = removed.token === token && ownedSeats.length >= 2;
        if (!isHost && !isSelfExtraSeat) {
          return sendJson(res, 403, { ok: false, error: '无权移除该座位' });
        }

        room.seats = room.seats.filter((s) => s.id !== targetId);
        if (removed.token && removed.token !== room.hostToken) {
          const stillHasSeats = room.seats.some((s) => s.token === removed.token);
          if (!stillHasSeats && isHost && removed.token !== token) {
            room.kickedTokens.add(removed.token);
            room.clients = room.clients.filter((c) => {
              if (c.token === removed.token) {
                try {
                  c.res.write(`data: ${JSON.stringify({ kicked: true, reason: '你已被房主移出房间' })}\n\n`);
                  c.res.end();
                } catch (_) {}
                return false;
              }
              return true;
            });
          }
        }
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'UPDATE_CONFIG') {
        if (!isHost) return sendJson(res, 403, { ok: false, error: '仅房主可修改房间规则' });
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局进行中不可改规则' });
        if (body.mapId === 'world' || body.mapId === 'china') room.config.mapId = body.mapId;
        if (body.targetScore) room.config.targetScore = GameEngine.clampTargetScore(body.targetScore);
        if (typeof body.stackingEnabled === 'boolean') room.config.stackingEnabled = body.stackingEnabled;
        if (typeof body.routeHintsEnabled === 'boolean') room.config.routeHintsEnabled = body.routeHintsEnabled;
        if (body.goRule) room.config.goRule = body.goRule === 'pick' ? 'pick' : 'wild';
        if (typeof body.bonusStartTicket === 'boolean') room.config.bonusStartTicket = body.bonusStartTicket;
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'START_GAME' || action === 'RESTART_GAME') {
        if (!isHost) return sendJson(res, 403, { ok: false, error: '仅房主可开始对局' });
        if (room.seats.length < 2) {
          return sendJson(res, 400, { ok: false, error: '至少需要 2 名玩家（可添加电脑 AI 旅伴）' });
        }
        if (room.aiTimer) {
          clearTimeout(room.aiTimer);
          room.aiTimer = null;
        }
        room.game = GameEngine.createGame(room.seats, room.config);
        broadcastRoom(room);
        scheduleRoomAIIfNeeded(room);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'BACK_TO_LOBBY') {
        if (!isHost) return sendJson(res, 403, { ok: false, error: '仅房主可返回房间大厅' });
        if (room.aiTimer) {
          clearTimeout(room.aiTimer);
          room.aiTimer = null;
        }
        room.game = null;
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      }

      if (!room.game) {
        return sendJson(res, 400, { ok: false, error: '对局尚未开始' });
      }

      const currPlayer = GameEngine.getCurrentPlayer(room.game);
      const activeOwnedSeat = currPlayer && ownedSeats.find((s) => s.id === currPlayer.id);
      if (!activeOwnedSeat) {
        return sendJson(res, 403, { ok: false, error: '还没轮到你这台设备上的玩家行动' });
      }

      let result = { ok: false, error: '未知操作' };
      if (action === 'ROLL_DICE') {
        result = GameEngine.rollDice(room.game, activeOwnedSeat.id);
      } else if (action === 'PICK_GO') {
        result = GameEngine.pickGoTicket(room.game, activeOwnedSeat.id, body.color);
      } else if (action === 'COMMIT_MOVE') {
        result = GameEngine.commitMove(room.game, activeOwnedSeat.id, body.steps);
      }

      if (!result.ok) {
        return sendJson(res, 400, result);
      }

      broadcastRoom(room);
      scheduleRoomAIIfNeeded(room);
      return sendJson(res, 200, result);
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  let relPath = pathname === '/' ? '/index.html' : pathname;
  try {
    relPath = decodeURIComponent(relPath);
  } catch (_) {
    res.writeHead(400, Object.assign({}, SECURITY_HEADERS, { 'Content-Type': 'text/plain; charset=utf-8' }));
    return res.end('400 Bad Request');
  }
  const safePath = path.resolve(PUBLIC_DIR, '.' + relPath);
  const relFromPublic = path.relative(PUBLIC_DIR, safePath);
  const ext = path.extname(safePath).toLowerCase();
  if (
    relFromPublic.startsWith('..') ||
    path.isAbsolute(relFromPublic) ||
    !Object.prototype.hasOwnProperty.call(MIME_TYPES, ext) ||
    path.basename(safePath) === 'server.js' ||
    path.basename(safePath) === 'build-standalone.js' ||
    relFromPublic.startsWith('.')
  ) {
    res.writeHead(403, SECURITY_HEADERS);
    return res.end('Forbidden');
  }

  fs.stat(safePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, Object.assign({}, SECURITY_HEADERS, { 'Content-Type': 'text/plain; charset=utf-8' }));
      return res.end('404 Not Found');
    }
    res.writeHead(
      200,
      Object.assign({}, SECURITY_HEADERS, {
        'Content-Type': MIME_TYPES[ext],
        'Cache-Control': 'no-cache'
      })
    );
    fs.createReadStream(safePath).pipe(res);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    pruneDeadClients(room);
    if (room.clients.length === 0 && now - room.updatedAt > 2 * 3600 * 1000) {
      if (room.aiTimer) clearTimeout(room.aiTimer);
      rooms.delete(code);
    }
  }
}, 15 * 60 * 1000).unref();

server.listen(PORT, BIND_HOST, () => {
  const lanIps = getLanAddresses();
  console.log('====================================================');
  console.log('  🏔️  《山河之旅》多人桌面游戏服务已启动！');
  console.log(`  ▶ 本机游玩地址:   http://localhost:${PORT}`);
  lanIps.forEach((ip) => {
    console.log(`  ▶ 家庭局域网地址: http://${ip}:${PORT}`);
  });
  console.log('  ⚠️  安全提示：请仅在信任的家庭/私人网络开启局域网服务。');
  console.log('====================================================');
});
