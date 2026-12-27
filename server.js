/**
 * 《山河之旅》零依赖本地 & 局域网联机服务器 (Node.js 原生标准库)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const HAS_PUBLIC_SUBDIR = fs.existsSync(path.join(__dirname, 'public', 'index.html'));
const PUBLIC_DIR = HAS_PUBLIC_SUBDIR ? path.resolve(__dirname, 'public') : path.resolve(__dirname);

require(path.join(PUBLIC_DIR, 'js', 'china-map.js'));
require(path.join(PUBLIC_DIR, 'js', 'data.js'));
require(path.join(PUBLIC_DIR, 'js', 'engine.js'));
require(path.join(PUBLIC_DIR, 'js', 'ai.js'));

const { GameData, GameEngine, GameAI } = globalThis;

const PORT = Number(process.env.PORT) || 3088;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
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
  let code = '';
  do {
    code = String(Math.floor(1000 + Math.random() * 9000));
  } while (rooms.has(code));
  return code;
}

function generateToken() {
  return 'tk_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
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
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function pruneDeadClients(room) {
  room.clients = room.clients.filter((c) => c.res && !c.res.destroyed && !c.res.writableEnded);
}

function buildRoomSnapshotForToken(room, token) {
  pruneDeadClients(room);
  const seat = room.seats.find((s) => s.token === token);
  const viewerPlayerId = seat ? seat.id : null;
  return {
    transport: 'LAN',
    code: room.code,
    hostSeatId: room.hostSeatId,
    myPlayerId: viewerPlayerId,
    status: room.game ? room.game.status : 'LOBBY',
    config: room.config,
    seats: room.seats.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      accent: s.accent,
      avatar: s.avatar,
      isAI: s.isAI,
      online: s.isAI ? true : room.clients.some((c) => c.token === s.token)
    })),
    game: room.game ? GameEngine.sanitizeStateForViewer(room.game, viewerPlayerId) : null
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
    res.writeHead(400);
    return res.end('Bad Request');
  }
  const pathname = parsedUrl.pathname;

  if (req.method === 'GET' && pathname === '/api/info') {
    const ips = getLanAddresses();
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
      const code = generateRoomCode();
      const token = generateToken();
      const preset = GameData.PLAYER_PRESETS[0];
      const hostSeat = {
        id: 'p_1',
        token,
        name: String(body.playerName || preset.name).trim().slice(0, 14) || preset.name,
        color: preset.color,
        accent: preset.accent,
        avatar: body.avatar || preset.avatar,
        isAI: false
      };
      const room = {
        code,
        hostSeatId: hostSeat.id,
        hostToken: token,
        kickedTokens: new Set(),
        config: {
          targetScore: GameEngine.clampTargetScore(body.targetScore),
          stackingEnabled: body.stackingEnabled !== false,
          goRule: body.goRule === 'pick' ? 'pick' : 'wild',
          bonusStartTicket: Boolean(body.bonusStartTicket)
        },
        seats: [hostSeat],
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
      const code = String(body.code || '').trim();
      const room = rooms.get(code);
      if (!room) return sendJson(res, 404, { ok: false, error: '未找到该房间号，请检查4位数字房间码' });

      if (body.token && room.kickedTokens.has(body.token)) {
        return sendJson(res, 403, { ok: false, error: '你已被房主移出该房间' });
      }

      if (body.token) {
        const existing = room.seats.find((s) => s.token === body.token);
        if (existing) {
          return sendJson(res, 200, {
            ok: true,
            code,
            token: existing.token,
            playerId: existing.id,
            room: buildRoomSnapshotForToken(room, existing.token)
          });
        }
      }

      // 对局进行中支持同名离线玩家断线重连恢复座位
      if (room.game && body.playerName) {
        pruneDeadClients(room);
        const cleanName = String(body.playerName).trim();
        const offlineSeat = room.seats.find(
          (s) => !s.isAI && s.name === cleanName && !room.clients.some((c) => c.token === s.token)
        );
        if (offlineSeat) {
          return sendJson(res, 200, {
            ok: true,
            code,
            token: offlineSeat.token,
            playerId: offlineSeat.id,
            room: buildRoomSnapshotForToken(room, offlineSeat.token)
          });
        }
      }

      if (room.game) {
        return sendJson(res, 400, { ok: false, error: '该房间对局已经开始，无法中途新加入' });
      }
      if (room.seats.length >= 5) {
        return sendJson(res, 400, { ok: false, error: '房间人数已满（最多5人）' });
      }

      const usedColors = new Set(room.seats.map((s) => s.color));
      const preset =
        GameData.PLAYER_PRESETS.find((p) => !usedColors.has(p.color)) ||
        GameData.PLAYER_PRESETS[room.seats.length % GameData.PLAYER_PRESETS.length];

      const token = generateToken();
      const nextId = `p_${Date.now().toString(36).slice(-4)}_${room.seats.length + 1}`;
      const seat = {
        id: nextId,
        token,
        name: String(body.playerName || preset.name).trim().slice(0, 14) || preset.name,
        color: preset.color,
        accent: preset.accent,
        avatar: body.avatar || preset.avatar,
        isAI: false
      };
      room.seats.push(seat);
      broadcastRoom(room);

      return sendJson(res, 200, {
        ok: true,
        code,
        token,
        playerId: seat.id,
        room: buildRoomSnapshotForToken(room, token)
      });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  if (req.method === 'GET' && pathname === '/api/room/stream') {
    const code = String(parsedUrl.searchParams.get('code') || '').trim();
    const token = String(parsedUrl.searchParams.get('token') || '').trim();
    const room = rooms.get(code);
    if (!room || !room.seats.some((s) => s.token === token)) {
      res.writeHead(404);
      return res.end('Room or seat not found');
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    });

    // 关闭该 token 旧残留连接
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
      const code = String(body.code || '').trim();
      const token = String(body.token || '').trim();
      const action = body.action;
      const room = rooms.get(code);
      if (!room) return sendJson(res, 404, { ok: false, error: '房间不存在' });

      const actorSeat = room.seats.find((s) => s.token === token);
      if (!actorSeat) return sendJson(res, 403, { ok: false, error: '无效的玩家身份凭证' });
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

      if (action === 'ADD_AI') {
        if (!isHost) return sendJson(res, 403, { ok: false, error: '仅房主可添加电脑旅伴' });
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局已开始' });
        if (room.seats.length >= 5) return sendJson(res, 400, { ok: false, error: '最多支持5名玩家' });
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
        if (!isHost) return sendJson(res, 403, { ok: false, error: '仅房主可移除座位' });
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局已开始' });
        const targetId = body.seatId;
        if (targetId === room.hostSeatId) return sendJson(res, 400, { ok: false, error: '不能移除房主自己' });
        const removed = room.seats.find((s) => s.id === targetId);
        room.seats = room.seats.filter((s) => s.id !== targetId);
        if (removed && removed.token) {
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
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'UPDATE_CONFIG') {
        if (!isHost) return sendJson(res, 403, { ok: false, error: '仅房主可修改房间规则' });
        if (room.game) return sendJson(res, 400, { ok: false, error: '对局进行中不可改规则' });
        if (body.targetScore) room.config.targetScore = GameEngine.clampTargetScore(body.targetScore);
        if (typeof body.stackingEnabled === 'boolean') room.config.stackingEnabled = body.stackingEnabled;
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

      let result = { ok: false, error: '未知操作' };
      if (action === 'ROLL_DICE') {
        result = GameEngine.rollDice(room.game, actorSeat.id);
      } else if (action === 'PICK_GO') {
        result = GameEngine.pickGoTicket(room.game, actorSeat.id, body.color);
      } else if (action === 'COMMIT_MOVE') {
        result = GameEngine.commitMove(room.game, actorSeat.id, body.steps);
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

  // 安全静态文件托管（防畸形编码 URIError 与同名前缀目录穿越）
  let relPath = pathname === '/' ? '/index.html' : pathname;
  try {
    relPath = decodeURIComponent(relPath);
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('400 Bad Request');
  }
  const safePath = path.resolve(PUBLIC_DIR, '.' + relPath);
  const relFromPublic = path.relative(PUBLIC_DIR, safePath);
  if (
    relFromPublic.startsWith('..') ||
    path.isAbsolute(relFromPublic) ||
    path.basename(safePath) === 'server.js' ||
    relFromPublic.startsWith('.git')
  ) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(safePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(safePath).pipe(res);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    pruneDeadClients(room);
    if (room.clients.length === 0 && now - room.updatedAt > 12 * 3600 * 1000) {
      if (room.aiTimer) clearTimeout(room.aiTimer);
      rooms.delete(code);
    }
  }
}, 30 * 60 * 1000).unref();

server.listen(PORT, '0.0.0.0', () => {
  const lanIps = getLanAddresses();
  console.log('====================================================');
  console.log('  🏔️  《山河之旅》多人桌面游戏服务已启动！');
  console.log(`  ▶ 本机游玩地址:   http://localhost:${PORT}`);
  lanIps.forEach((ip) => {
    console.log(`  ▶ 局域网联机地址: http://${ip}:${PORT}`);
  });
  console.log('====================================================');
});
