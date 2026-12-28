/**
 * 《山河之旅》全平台主交互控制器（支持 2~8 人同机/联机、醒目规则大开关、自己算步数模式、三大抽卡高清揭晓）
 */
(function () {
  'use strict';

  const { ChinaMap, GameData, GameEngine, GameAI, SoundFX, P2PRoom } = window;
  const AVATAR_CHOICES = ['🎒', '🧭', '📷', '🐼', '🪁', '🚂', '🦊', '🐯', '🐉', '🌟'];
  const VALID_AVATAR_SET = new Set(AVATAR_CHOICES.concat(['🤖']));
  const VALID_LOG_TYPES = new Set(['system', 'dice', 'ticket', 'move', 'stay', 'checkin', 'win']);
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  const ROOM_CODE_RE = /^\d{4}$/;
  const SESSION_KEY = 'shanhe_room_session_v2';

  // 不带人模式下同城多枚棋子的并排扇形散开偏移量（最多 8 人固定方位且避开下方城市名牌与邻城）
  const SIDE_BY_SIDE_OFFSETS = [
    [16, -10],
    [-16, -10],
    [18, 11],
    [-18, 11],
    [0, -21],
    [22, -22],
    [-22, -22],
    [0, 32]
  ];

  function isCompactMobileScreen() {
    return typeof window !== 'undefined' && (window.innerWidth <= 920 || window.innerHeight <= 520);
  }

  function isHttpOrigin() {
    return typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol);
  }

  function isStaticHostingDomain() {
    if (!isHttpOrigin()) return true;
    return /\.github\.io$|\.netlify\.app$|\.vercel\.app$|\.pages\.dev$/i.test(window.location.hostname);
  }

  const isMobileInit = isCompactMobileScreen();

  // ==================== 全局前端状态 ====================
  const app = {
    mode: 'LOCAL', // 'LOCAL' | 'ONLINE'
    onlineTransport: 'P2P', // 'P2P' | 'LAN'
    showTargetPins: true,
    passScreenEnabled: isMobileInit,
    // 同机多人规则开关状态
    localMapId: 'world', // 'world' | 'china'
    localStackingEnabled: true,
    localRouteHintsEnabled: true,
    // 房主建房前预选的核心规则开关状态
    hostPreMapId: 'world', // 'world' | 'china'
    hostPreStackingEnabled: true,
    hostPreRouteHintsEnabled: true,
    currentRenderedMapId: null,
    atlasMapId: 'world',
    localSeats: isMobileInit
      ? [
          { id: 'p_1', name: '玩家1 · 小红', color: '#E63946', accent: '#FFD6D9', avatar: '🎒', isAI: false },
          { id: 'p_2', name: '玩家2 · 小蓝', color: '#1D78DC', accent: '#D6EBFF', avatar: '🧭', isAI: false }
        ]
      : [
          { id: 'p_1', name: '玩家1 · 小红', color: '#E63946', accent: '#FFD6D9', avatar: '🎒', isAI: false },
          { id: 'p_2', name: '玩家2 · 小蓝', color: '#1D78DC', accent: '#D6EBFF', avatar: '🧭', isAI: false },
          { id: 'p_3', name: '电脑 · 小黄', color: '#E89B0C', accent: '#FFF1CC', avatar: '🤖', isAI: true }
        ],
    serverAvailable: false,
    lanUrl: isHttpOrigin() ? window.location.origin : '',
    hostAvatar: '🎒',
    // 联机模式下单台设备同屏多人预配置（例如电脑A 1人，电脑B 3人）
    hostExtraPlayers: [], // Array<{ name, avatar }>（除房主第1人外的本机同屏同伴）
    joinExtraPlayers: [], // Array<{ name, avatar }>（除加入者第1人外的本机同屏同伴）
    online: {
      transport: 'P2P',
      code: null,
      token: null,
      myPlayerId: null,
      myPlayerIds: [],
      roomSnap: null,
      es: null,
      p2pCtrl: null,
      nameSyncTimer: null
    },
    game: null,
    reachableMap: {},
    fullTurnReachableMap: {},
    plannedSteps: [],
    peekingSecret: false,
    focusedCityId: null,
    activeDrawerTab: null,
    lastHandledEventTs: 0,
    lastAnnouncedTurnKey: '',
    // 抽卡清晰化追踪状态
    seenInitialSecretByPlayer: {}, // playerId -> boolean（记录每位玩家开局是否已弹窗看过秘密终点大卡）
    justGainedTickets: null, // { playerId, counts: { red: 1, ... } }
    latestNewPublicCardId: null, // 最新从牌堆翻出的那张公共目标卡 ID
    goTrayMinimized: false, // GO! 选色托盘是否临时折叠看大图
    aiCheckinNotifications: [], // Array<{ id, html, timerId }> 机器人打卡顶部轻量提醒队列
    drawOverlayTimer: null,
    aiTimer: null,
    rollTimer: null,
    tooltipTimer: null,
    rollingAnim: false,
    onlineActionPending: false,
    onlineActionTimer: null,
    camera: {
      scale: 1,
      tx: 0,
      ty: 0,
      dragging: false,
      startX: 0,
      startY: 0,
      moved: false,
      lastDragEndAt: 0,
      pinching: false,
      pinchStartDist: 1,
      pinchStartScale: 1,
      pinchWorldX: 640,
      pinchWorldY: 450
    }
  };

  let activePeekCleanup = null;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeAvatar(av) {
    return VALID_AVATAR_SET.has(av) ? av : '🎒';
  }

  function safeColor(col, fallback) {
    return typeof col === 'string' && HEX_COLOR_RE.test(col) ? col : fallback || '#E63946';
  }

  function safeLogType(t) {
    return VALID_LOG_TYPES.has(t) ? t : 'system';
  }

  function getActiveMapPack(g) {
    const mid =
      (g && g.config && g.config.mapId) ||
      (app.game && app.game.config && app.game.config.mapId) ||
      app.currentRenderedMapId ||
      'world';
    return GameData.getMapPack(mid);
  }

  function hasCity(cid, g) {
    const pack = getActiveMapPack(g);
    return typeof cid === 'string' && Object.prototype.hasOwnProperty.call(pack.CITY_MAP, cid);
  }

  function getCity(cid, g) {
    const pack = getActiveMapPack(g);
    return typeof cid === 'string' && Object.prototype.hasOwnProperty.call(pack.CITY_MAP, cid)
      ? pack.CITY_MAP[cid]
      : null;
  }

  function ensureBaseMapRendered(mapId) {
    const pack = GameData.getMapPack(mapId);
    const resolvedId = pack.id || 'china';
    if ($('legendRouteTypes')) {
      $('legendRouteTypes').textContent =
        resolvedId === 'world' ? '⚓虚线轮渡 · ✈️×2越洋快线(耗2票)' : '⚓虚线为海上轮渡';
    }
    if (app.currentRenderedMapId === resolvedId) return pack;
    app.currentRenderedMapId = resolvedId;
    app.focusedCityId = null;
    const vw = pack.viewWidth || 1280;
    const vh = pack.viewHeight || 900;
    $('boardSvg').setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    $('baseMapLayer').innerHTML =
      resolvedId === 'world' && window.WorldMap
        ? window.WorldMap.buildBaseMapSVG()
        : ChinaMap.buildBaseMapSVG();
    $('previewRouteLayer').innerHTML = '';
    $('citiesLayer').innerHTML = '';
    $('targetPinsLayer').innerHTML = '';
    $('meeplesLayer').innerHTML = '';
    if ($('portalsLayer')) $('portalsLayer').innerHTML = '';
    renderStaticRoutes(pack);
    return pack;
  }

  function getStepTicketsList(step) {
    if (!step) return [];
    if (Array.isArray(step.ticketsList) && step.ticketsList.length > 0) return step.ticketsList;
    return step.ticketUsed ? [step.ticketUsed] : [];
  }

  function hasTicketType(key) {
    return typeof key === 'string' && Object.prototype.hasOwnProperty.call(GameData.TICKET_TYPES, key);
  }

  function cleanRoomCodeInput(raw) {
    if (P2PRoom && typeof P2PRoom.normalizeRoomCode === 'function') {
      return P2PRoom.normalizeRoomCode(raw);
    }
    return String(raw || '')
      .replace(/\D/g, '')
      .slice(0, 4);
  }

  /**
   * 零信任清洗远端房间与游戏快照
   */
  function sanitizeIncomingSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return null;
    snap.isHost = Boolean(snap.isHost);
    if (Array.isArray(snap.myPlayerIds)) {
      snap.myPlayerIds = snap.myPlayerIds
        .map((id) => String(id || '').slice(0, 32))
        .filter(Boolean)
        .slice(0, 8);
    } else {
      snap.myPlayerIds = snap.myPlayerId ? [String(snap.myPlayerId).slice(0, 32)] : [];
    }
    snap.myPlayerId = snap.myPlayerIds[0] || (snap.myPlayerId ? String(snap.myPlayerId).slice(0, 32) : null);

    if (Array.isArray(snap.seats)) {
      snap.seats = snap.seats.filter((s) => s && typeof s === 'object').slice(0, 8);
      snap.seats.forEach((s) => {
        s.id = String(s.id || '').slice(0, 32);
        s.name = String(s.name || '').slice(0, 16);
        s.avatar = safeAvatar(s.avatar);
        s.color = safeColor(s.color, '#E63946');
        s.accent = safeColor(s.accent, '#FFD6D9');
        s.isAI = Boolean(s.isAI);
        s.controlledByMe = Boolean(s.controlledByMe || snap.myPlayerIds.includes(s.id));
        s.deviceNum = Math.max(0, Math.floor(Number(s.deviceNum) || 0));
        s.deviceSeatCount = Math.max(1, Math.floor(Number(s.deviceSeatCount) || 1));
      });
    }
    if (snap.config && typeof snap.config === 'object') {
      snap.config.mapId = snap.config.mapId === 'china' ? 'china' : GameData.normalizeMapId(snap.config.mapId);
      snap.config.targetScore = GameEngine.clampTargetScore(snap.config.targetScore);
      snap.config.goRule = snap.config.goRule === 'pick' ? 'pick' : 'wild';
      snap.config.stackingEnabled = snap.config.stackingEnabled !== false;
      snap.config.routeHintsEnabled = snap.config.routeHintsEnabled !== false;
    }
    const g = snap.game;
    if (g && typeof g === 'object') {
      g.status = g.status === 'FINISHED' ? 'FINISHED' : 'PLAYING';
      g.turnPhase = ['ROLL', 'PICK_GO', 'MOVE'].includes(g.turnPhase) ? g.turnPhase : 'ROLL';
      g.round = Math.max(1, Math.floor(Number(g.round) || 1));
      g.currentPlayerIndex = Math.max(0, Math.floor(Number(g.currentPlayerIndex) || 0));
      g.pendingGoPicks = Math.max(0, Math.floor(Number(g.pendingGoPicks) || 0));
      if (!g.config || typeof g.config !== 'object') g.config = {};
      const fallbackMapId = (snap.config && snap.config.mapId) || 'china';
      const rawMapId = g.config.mapId || fallbackMapId;
      g.config.mapId = rawMapId === 'china' ? 'china' : GameData.normalizeMapId(rawMapId);
      g.config.targetScore = GameEngine.clampTargetScore(g.config.targetScore);
      g.config.goRule = g.config.goRule === 'pick' ? 'pick' : 'wild';
      g.config.stackingEnabled = g.config.stackingEnabled !== false;
      g.config.routeHintsEnabled = g.config.routeHintsEnabled !== false;

      const snapPack = GameData.getMapPack(g.config.mapId);
      const hasPackCity = (cid) =>
        typeof cid === 'string' && Object.prototype.hasOwnProperty.call(snapPack.CITY_MAP, cid);

      if (Array.isArray(g.lastDice)) {
        g.lastDice = g.lastDice.slice(0, 2).map((f) => (hasTicketType(f) ? f : null));
      } else {
        g.lastDice = null;
      }
      if (g.lastEvent && typeof g.lastEvent === 'object') {
        if (Array.isArray(g.lastEvent.dice)) {
          g.lastEvent.dice = g.lastEvent.dice.slice(0, 2).map((f) => (hasTicketType(f) ? f : null));
        }
        if (g.lastEvent.chosenColor && !hasTicketType(g.lastEvent.chosenColor)) {
          g.lastEvent.chosenColor = null;
        }
        ['checkedInCardId', 'newPublicCardId', 'startCityId', 'finalCityId'].forEach((k) => {
          if (g.lastEvent[k] && !hasPackCity(g.lastEvent[k])) g.lastEvent[k] = null;
        });
      }
      g.deck = Array.isArray(g.deck) ? g.deck.filter(hasPackCity) : [];
      g.deckCount = Number.isFinite(g.deckCount) ? Math.max(0, Math.floor(g.deckCount)) : g.deck.length;
      if (Array.isArray(g.publicCards)) {
        g.publicCards = g.publicCards
          .filter((cid) => hasPackCity(cid))
          .slice(0, snapPack.publicTargetCount || 5);
      } else {
        g.publicCards = [];
      }
      if (Array.isArray(g.players)) {
        g.players = g.players.filter((p) => p && typeof p === 'object').slice(0, 8);
        g.players.forEach((p, idx) => {
          if (typeof p.index !== 'number') p.index = idx;
          p.id = String(p.id || '').slice(0, 32);
          p.name = String(p.name || '').slice(0, 16);
          p.avatar = safeAvatar(p.avatar);
          p.color = safeColor(p.color, '#E63946');
          p.accent = safeColor(p.accent, '#FFD6D9');
          p.isAI = Boolean(p.isAI);
          p.score = Math.max(0, Math.floor(Number(p.score) || 0));
          p.cityId = hasPackCity(p.cityId) ? p.cityId : 'beijing';
          p.secretCityId = p.secretCityId && hasPackCity(p.secretCityId) ? p.secretCityId : null;
          p.collectedCards = Array.isArray(p.collectedCards) ? p.collectedCards.filter(hasPackCity) : [];
          p.visitedCities = Array.isArray(p.visitedCities) ? p.visitedCities.filter(hasPackCity) : ['beijing'];
          const cleanTk = GameEngine.createEmptyTickets();
          if (p.tickets && typeof p.tickets === 'object') {
            GameEngine.TICKET_KEYS.forEach((k) => {
              cleanTk[k] = Math.max(0, Math.floor(Number(p.tickets[k]) || 0));
            });
          }
          p.tickets = cleanTk;
        });
      }
      if (g.cityStacks && typeof g.cityStacks === 'object') {
        const cleanStacks = Object.create(null);
        snapPack.CITIES.forEach((c) => {
          const rawArr = g.cityStacks[c.id];
          cleanStacks[c.id] = Array.isArray(rawArr)
            ? rawArr.map((id) => String(id || '').slice(0, 32))
            : [];
        });
        g.cityStacks = cleanStacks;
      }
      if (Array.isArray(g.logs)) {
        g.logs = g.logs.slice(-80).map((it) => ({
          id: Number(it && it.id) || 0,
          round: Math.max(1, Math.floor(Number(it && it.round) || 1)),
          type: safeLogType(it && it.type),
          text: String((it && it.text) || '').slice(0, 300)
        }));
      } else {
        g.logs = [];
      }
    }
    return snap;
  }

  function showNotice(msg) {
    $('noticeModalText').textContent = msg;
    $('noticeModal').classList.remove('hidden');
  }

  function saveRoomSession(data) {
    try {
      if (data) {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
    } catch (_) {}
  }

  function loadRoomSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function lockOnlineAction() {
    app.onlineActionPending = true;
    if (app.onlineActionTimer) clearTimeout(app.onlineActionTimer);
    app.onlineActionTimer = setTimeout(() => {
      app.onlineActionPending = false;
      app.onlineActionTimer = null;
      if (app.game) renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
    }, 2600);
  }

  function unlockOnlineAction() {
    app.onlineActionPending = false;
    if (app.onlineActionTimer) {
      clearTimeout(app.onlineActionTimer);
      app.onlineActionTimer = null;
    }
  }

  function clearRollTimer() {
    if (app.rollTimer) {
      clearTimeout(app.rollTimer);
      app.rollTimer = null;
    }
    app.rollingAnim = false;
  }

  function hideTicketDrawOverlay() {
    if (app.drawOverlayTimer) {
      clearTimeout(app.drawOverlayTimer);
      app.drawOverlayTimer = null;
    }
    $('ticketDrawOverlay').classList.add('hidden');
  }

  function renderAiCheckinToast() {
    const el = $('aiCheckinToast');
    if (!el) return;
    if (!app.aiCheckinNotifications || app.aiCheckinNotifications.length === 0) {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }
    el.innerHTML = app.aiCheckinNotifications
      .map((item) => `<div class="ai-checkin-pill">${item.html}</div>`)
      .join('');
    el.classList.remove('hidden');
  }

  function clearAiCheckinToasts() {
    if (Array.isArray(app.aiCheckinNotifications)) {
      app.aiCheckinNotifications.forEach((item) => {
        if (item.timerId) clearTimeout(item.timerId);
      });
    }
    app.aiCheckinNotifications = [];
    renderAiCheckinToast();
  }

  function showAiCheckinTopToast(player, cityId, newPublicCardId) {
    const city = getCity(cityId, app.game);
    if (!player || !city) return;
    const newCity = newPublicCardId ? getCity(newPublicCardId, app.game) : null;
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const html =
      `🤖 <span style="color:#ffe28a">${escapeHtml(player.name)}</span> 到达【${city.icon}${city.name}】打卡 ` +
      `<span style="color:#ffd166">+${city.points}分</span>（累计 ${player.score} 分）` +
      (newCity ? ` · 🆕新目标【${newCity.icon}${newCity.name} +${newCity.points}分】` : '');

    if (app.aiCheckinNotifications.length >= 2) {
      const oldest = app.aiCheckinNotifications.shift();
      if (oldest && oldest.timerId) clearTimeout(oldest.timerId);
    }
    const timerId = setTimeout(() => {
      app.aiCheckinNotifications = app.aiCheckinNotifications.filter((it) => it.id !== id);
      renderAiCheckinToast();
    }, 4600);

    app.aiCheckinNotifications.push({ id, html, timerId });
    renderAiCheckinToast();
  }

  function stopSecretPeek(shouldRender) {
    if (activePeekCleanup) {
      activePeekCleanup();
      activePeekCleanup = null;
    }
    $('mobileSecretToast').classList.add('hidden');
    if (!app.peekingSecret) return;
    app.peekingSecret = false;
    if (shouldRender && app.game) {
      const curr = GameEngine.getCurrentPlayer(app.game);
      renderSecretCardPanel(app.game, curr);
      renderBoardDynamicLayers(app.game, curr);
    }
  }

  function isAnyModalOrDrawerOpen() {
    return [
      'secretDrawModal',
      'passPhoneModal',
      'checkinModal',
      'victoryModal',
      'rulesModal',
      'atlasModal',
      'phoneGuideModal',
      'noticeModal',
      'mobileDrawerBackdrop'
    ].some((id) => {
      const el = $(id);
      return el && !el.classList.contains('hidden');
    });
  }

  function isBlockingTurnModalOpen() {
    return ['secretDrawModal', 'checkinModal', 'passPhoneModal', 'victoryModal'].some((id) => {
      const el = $(id);
      return el && !el.classList.contains('hidden');
    });
  }

  // ==================== 联机单设备多同屏玩家辅助函数 ====================
  function isMyOnlinePlayer(playerId) {
    if (!playerId) return false;
    if (Array.isArray(app.online.myPlayerIds) && app.online.myPlayerIds.length > 0) {
      return app.online.myPlayerIds.includes(playerId);
    }
    return playerId === app.online.myPlayerId;
  }

  function isOnlineHost() {
    if (app.mode !== 'ONLINE' || !app.online.roomSnap) return false;
    return Boolean(app.online.roomSnap.isHost || isMyOnlinePlayer(app.online.roomSnap.hostSeatId));
  }

  function getMyOnlinePlayers(g) {
    if (!g || !Array.isArray(g.players)) return [];
    return g.players.filter((p) => !p.isAI && isMyOnlinePlayer(p.id));
  }

  function isOnlineMultiLocal(g) {
    return app.mode === 'ONLINE' && getMyOnlinePlayers(g).length >= 2;
  }

  function getNextMyOnlinePlayer(g) {
    const mine = getMyOnlinePlayers(g);
    if (mine.length === 0) return null;
    if (!g || !Array.isArray(g.players) || g.players.length === 0) return mine[0];
    const startIdx = Math.max(0, g.currentPlayerIndex || 0);
    for (let offset = 0; offset < g.players.length; offset++) {
      const candidate = g.players[(startIdx + offset) % g.players.length];
      if (candidate && isMyOnlinePlayer(candidate.id)) return candidate;
    }
    return mine[0];
  }

  function renderPreCoplaySetup(kind) {
    const isHostSide = kind === 'host';
    const extraArr = isHostSide ? app.hostExtraPlayers : app.joinExtraPlayers;
    const totalCount = 1 + extraArr.length;
    const bar = $(isHostSide ? 'hostLocalCountBar' : 'joinLocalCountBar');
    const listEl = $(isHostSide ? 'hostExtraPlayersList' : 'joinExtraPlayersList');
    const firstLabel = $(isHostSide ? 'hostNicknameLabel' : 'joinNicknameLabel');

    if (bar) {
      bar.querySelectorAll('.coplay-pill').forEach((btn) => {
        const val = btn.dataset.cnt;
        if (val === 'more') {
          btn.classList.toggle('active', totalCount > 4);
          btn.textContent = totalCount > 4 ? `${totalCount}人 (+)` : '+更多';
          btn.disabled = totalCount >= 7;
        } else {
          btn.classList.toggle('active', Number(val) === totalCount);
        }
      });
    }

    if (firstLabel) {
      if (isHostSide) {
        firstLabel.textContent =
          totalCount >= 2 ? `本机第 1 位玩家（房主）昵称与头像` : '房主昵称与棋子头像';
      } else {
        firstLabel.textContent =
          totalCount >= 2 ? `本机第 1 位玩家昵称` : '你的旅行家昵称';
      }
    }

    if (!listEl) return;
    if (extraArr.length === 0) {
      listEl.classList.add('hidden');
      listEl.innerHTML = '';
      return;
    }

    listEl.classList.remove('hidden');
    listEl.innerHTML = extraArr
      .map(
        (ep, idx) => `
        <div class="extra-coplayer-row">
          <span class="extra-coplayer-tag">本机第 ${idx + 2} 位</span>
          <button type="button" class="seat-avatar-btn" data-coplay-av="${idx}" title="点击切换头像">${safeAvatar(ep.avatar)}</button>
          <input type="text" class="seat-name-input" maxlength="12" data-coplay-name="${idx}" value="${escapeHtml(ep.name)}" placeholder="输入同屏伙伴昵称" />
          <button type="button" class="seat-remove-btn" data-coplay-del="${idx}" title="移除该同屏座位">✕</button>
        </div>
      `
      )
      .join('');
  }

  function setPreCoplayCount(kind, targetTotal) {
    const isHostSide = kind === 'host';
    const arr = isHostSide ? app.hostExtraPlayers : app.joinExtraPlayers;
    const clamped = Math.max(1, Math.min(7, targetTotal));
    const neededExtra = clamped - 1;
    const defaultNames = isHostSide
      ? ['小红同伴2', '小红同伴3', '小红同伴4', '小红同伴5', '小红同伴6', '小红同伴7']
      : ['小绿旅行家', '小紫冒险家', '小橙背包客', '小青漫游家', '小粉摄影师', '小黄航海家'];

    while (arr.length < neededExtra) {
      const i = arr.length;
      const avOffset = isHostSide ? i + 1 : i + 2;
      arr.push({
        name: defaultNames[i] || `本机玩家${i + 2}`,
        avatar: AVATAR_CHOICES[avOffset % AVATAR_CHOICES.length]
      });
    }
    while (arr.length > neededExtra) {
      arr.pop();
    }
    renderPreCoplaySetup(kind);
  }

  function bindPreCoplayControls(kind) {
    const isHostSide = kind === 'host';
    const bar = $(isHostSide ? 'hostLocalCountBar' : 'joinLocalCountBar');
    const listEl = $(isHostSide ? 'hostExtraPlayersList' : 'joinExtraPlayersList');
    const arr = isHostSide ? app.hostExtraPlayers : app.joinExtraPlayers;

    if (bar) {
      bar.addEventListener('click', (e) => {
        const pill = e.target.closest('button[data-cnt]');
        if (!pill) return;
        if (pill.dataset.cnt === 'more') {
          setPreCoplayCount(kind, 1 + arr.length + 1);
        } else {
          setPreCoplayCount(kind, Number(pill.dataset.cnt) || 1);
        }
      });
    }

    if (listEl) {
      listEl.addEventListener('click', (e) => {
        const avBtn = e.target.closest('button[data-coplay-av]');
        if (avBtn) {
          const idx = Number(avBtn.dataset.coplayAv);
          if (arr[idx]) {
            const cur = AVATAR_CHOICES.indexOf(arr[idx].avatar);
            arr[idx].avatar = AVATAR_CHOICES[(cur + 1) % AVATAR_CHOICES.length];
            renderPreCoplaySetup(kind);
          }
          return;
        }
        const delBtn = e.target.closest('button[data-coplay-del]');
        if (delBtn) {
          const idx = Number(delBtn.dataset.coplayDel);
          if (arr[idx]) {
            arr.splice(idx, 1);
            renderPreCoplaySetup(kind);
          }
        }
      });

      listEl.addEventListener('input', (e) => {
        const inp = e.target.closest('input[data-coplay-name]');
        if (!inp) return;
        const idx = Number(inp.dataset.coplayName);
        if (arr[idx]) arr[idx].name = inp.value;
      });
    }

    renderPreCoplaySetup(kind);
  }

  // ==================== 双选大开关辅助函数 ====================
  function setSegToggleValue(containerId, boolVal, disabled) {
    const box = $(containerId);
    if (!box) return;
    const targetStr = String(Boolean(boolVal));
    box.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.val === targetStr);
      btn.disabled = Boolean(disabled);
    });
  }

  function bindSegToggle(containerId, onChange) {
    const box = $(containerId);
    if (!box) return;
    box.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.disabled) return;
      const val = btn.dataset.val === 'true';
      setSegToggleValue(containerId, val, false);
      onChange(val);
    });
  }

  function setSegChoiceValue(containerId, strVal, disabled) {
    const box = $(containerId);
    if (!box) return;
    box.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.val === strVal);
      btn.disabled = Boolean(disabled);
    });
  }

  function bindSegChoice(containerId, onChange) {
    const box = $(containerId);
    if (!box) return;
    box.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.disabled) return;
      const val = btn.dataset.val;
      setSegChoiceValue(containerId, val, false);
      onChange(val);
    });
  }

  // ==================== 初始化 ====================
  function init() {
    app.localMapId = GameData.normalizeMapId(app.localMapId);
    app.hostPreMapId = GameData.normalizeMapId(app.hostPreMapId);
    app.atlasMapId = app.localMapId;
    ensureBaseMapRendered(app.localMapId);

    $('localPassScreen').checked = app.passScreenEnabled;

    bindLobbyEvents();
    bindTopbarAndModals();
    bindMapInteractions();
    bindMobileDrawers();

    renderLocalSeats();
    renderHostAvatarPicker();
    renderAtlasModal('全部', app.atlasMapId);

    upgradeAppleTouchIconToPng();
    checkEnvironmentAndUrlParams();
    registerServiceWorker();
  }

  function upgradeAppleTouchIconToPng() {
    try {
      const link = document.querySelector('link[rel="apple-touch-icon"]');
      if (!link) return;
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 180;
          canvas.height = 180;
          const c2d = canvas.getContext('2d');
          if (c2d) {
            c2d.drawImage(img, 0, 0, 180, 180);
            link.href = canvas.toDataURL('image/png');
          }
        } catch (_) {}
      };
      img.src = link.getAttribute('href');
    } catch (_) {}
  }

  function registerServiceWorker() {
    if (window.__SHANHE_STANDALONE__) return;
    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
    ) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  async function checkEnvironmentAndUrlParams() {
    let params = new URLSearchParams('');
    try {
      params = new URLSearchParams(window.location.search);
    } catch (_) {}

    const p2pCode = params.get('p2p');
    const lanCode = params.get('room');
    const savedSess = loadRoomSession();

    if (p2pCode) {
      switchLobbyTab('ONLINE');
      setTransportRadio('P2P');
      $('joinRoomCode').value = cleanRoomCodeInput(p2pCode);
      if (savedSess && savedSess.playerName) $('joinNickname').value = savedSess.playerName;
    } else if (lanCode) {
      switchLobbyTab('ONLINE');
      $('joinRoomCode').value = cleanRoomCodeInput(lanCode);
      if (savedSess && savedSess.playerName) $('joinNickname').value = savedSess.playerName;
    }

    if (isHttpOrigin() && !window.__SHANHE_STANDALONE__ && !isStaticHostingDomain()) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 1500) : null;
      try {
        const resp = await fetch('./api/info', ctrl ? { signal: ctrl.signal } : undefined);
        if (timer) clearTimeout(timer);
        const data = await resp.json();
        if (data && data.ok) {
          app.serverAvailable = true;
          app.lanUrl = (data.lanUrls && data.lanUrls[0]) || data.localUrl || window.location.origin;
          $('lanTransportOption').classList.remove('hidden');
          if (lanCode && !p2pCode) {
            setTransportRadio('LAN');
          }
        }
      } catch (_) {
        if (timer) clearTimeout(timer);
        app.serverAvailable = false;
      }
    }
  }

  function setTransportRadio(val) {
    app.onlineTransport = val;
    document.querySelectorAll('input[name="onlineTransport"]').forEach((r) => {
      r.checked = r.value === val;
    });
  }

  function setP2PStatusBanner(text, isErr) {
    const el = $('p2pStatusBanner');
    if (!text) {
      el.classList.add('hidden');
      return;
    }
    el.textContent = text;
    el.classList.toggle('is-err', Boolean(isErr));
    el.classList.remove('hidden');
    if (!$('gameScreen').classList.contains('hidden')) {
      showBanner(text);
    }
  }

  // ==================== 大厅交互（支持 2~8 人 + 醒目大开关） ====================
  function switchLobbyTab(mode) {
    app.mode = mode;
    $('tabLocal').classList.toggle('active', mode === 'LOCAL');
    $('tabOnline').classList.toggle('active', mode === 'ONLINE');
    $('panelLocal').classList.toggle('hidden', mode !== 'LOCAL');
    $('panelOnline').classList.toggle('hidden', mode !== 'ONLINE');
  }

  function renderLocalSeats() {
    $('localSeatsList').innerHTML = app.localSeats
      .map((seat, idx) => {
        return `
        <div class="seat-row" style="border-left-color:${safeColor(seat.color)}">
          <button type="button" class="seat-avatar-btn" data-act="cycle-avatar" data-idx="${idx}" title="点击更换头像">
            ${safeAvatar(seat.avatar)}
          </button>
          <input class="seat-name-input" data-act="edit-name" data-idx="${idx}"
                 maxlength="12" value="${escapeHtml(seat.name)}" />
          <button type="button" class="seat-type-btn ${seat.isAI ? 'is-ai' : ''}" data-act="toggle-ai" data-idx="${idx}">
            ${seat.isAI ? '🤖 电脑AI' : '👤 真人'}
          </button>
          ${
            app.localSeats.length > 2
              ? `<button type="button" class="seat-remove-btn" data-act="remove-seat" data-idx="${idx}">✕</button>`
              : ''
          }
        </div>
      `;
      })
      .join('');
    $('btnAddLocalPlayer').disabled = app.localSeats.length >= 8;
    $('btnAddLocalPlayer').textContent =
      app.localSeats.length >= 8 ? '已满 8 人' : `+ 添加玩家 / AI (${app.localSeats.length}/8)`;
  }

  function renderHostAvatarPicker() {
    $('hostAvatarPicker').innerHTML = AVATAR_CHOICES.slice(0, 8)
      .map(
        (av) =>
          `<button type="button" class="avatar-opt ${app.hostAvatar === av ? 'selected' : ''}" data-av="${av}">${av}</button>`
      )
      .join('');
  }

  function getInviteShareUrl(code, transport) {
    if (!isHttpOrigin()) {
      return `房间号：${code}`;
    }
    const param = transport === 'LAN' ? 'room' : 'p2p';
    const rawBase =
      transport === 'LAN' ? app.lanUrl || window.location.origin : window.location.href;
    const u = new URL(rawBase, window.location.href);
    u.hash = '';
    u.search = '';
    u.searchParams.set(param, code);
    return u.toString();
  }

  function renderInviteQRCode(urlText) {
    const box = $('qrCodeBox');
    if (!window.qrcode || !isHttpOrigin()) {
      box.classList.add('hidden');
      return;
    }
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(urlText);
      qr.make();
      $('qrCodeSvgWrap').innerHTML = qr.createSvgTag({ cellSize: 3, margin: 1, scalable: true });
      $('displayInviteUrlText').textContent = urlText;
      box.classList.remove('hidden');
    } catch (_) {
      box.classList.add('hidden');
    }
  }

  function sendOnlineConfigUpdate() {
    const mapBtn = $('onlineMapToggle') ? $('onlineMapToggle').querySelector('.seg-btn.active') : null;
    const stBtn = $('onlineStackingToggle').querySelector('.seg-btn.active');
    const htBtn = $('onlineHintsToggle').querySelector('.seg-btn.active');
    sendOnlineAction({
      action: 'UPDATE_CONFIG',
      mapId: mapBtn && mapBtn.dataset.val === 'china' ? 'china' : 'world',
      targetScore: Number($('onlineTargetScore').value) || 10,
      goRule: $('onlineGoRule').value,
      stackingEnabled: stBtn ? stBtn.dataset.val === 'true' : true,
      routeHintsEnabled: htBtn ? htBtn.dataset.val === 'true' : true
    });
  }

  function bindLobbyEvents() {
    $('tabLocal').addEventListener('click', () => switchLobbyTab('LOCAL'));
    $('tabOnline').addEventListener('click', () => switchLobbyTab('ONLINE'));

    // 绑定版图范围开关（世界大版图 vs 经典中国版）
    bindSegChoice('localMapToggle', (val) => {
      app.localMapId = val === 'china' ? 'china' : 'world';
    });
    bindSegChoice('hostPreMapToggle', (val) => {
      app.hostPreMapId = val === 'china' ? 'china' : 'world';
    });
    bindSegChoice('onlineMapToggle', () => sendOnlineConfigUpdate());

    // 绑定同机多人双选大开关
    bindSegToggle('localStackingToggle', (val) => {
      app.localStackingEnabled = val;
    });
    bindSegToggle('localHintsToggle', (val) => {
      app.localRouteHintsEnabled = val;
    });

    // 绑定房主建房页预选双选大开关
    bindSegToggle('hostPreStackingToggle', (val) => {
      app.hostPreStackingEnabled = val;
    });
    bindSegToggle('hostPreHintsToggle', (val) => {
      app.hostPreRouteHintsEnabled = val;
    });

    // 绑定房间等候室内双选大开关（实时同步全房）
    bindSegToggle('onlineStackingToggle', () => sendOnlineConfigUpdate());
    bindSegToggle('onlineHintsToggle', () => sendOnlineConfigUpdate());

    document.querySelectorAll('input[name="onlineTransport"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        app.onlineTransport = radio.value;
        setP2PStatusBanner('', false);
      });
    });

    $('btnAddLocalPlayer').addEventListener('click', () => {
      if (app.localSeats.length >= 8) return;
      const usedColors = new Set(app.localSeats.map((s) => s.color));
      const preset =
        GameData.PLAYER_PRESETS.find((p) => !usedColors.has(p.color)) ||
        GameData.PLAYER_PRESETS[app.localSeats.length % GameData.PLAYER_PRESETS.length];
      const idx = app.localSeats.length + 1;
      app.localSeats.push({
        id: `p_${Date.now().toString(36).slice(-3)}_${idx}`,
        name: `玩家${idx} · ${preset.badge}`,
        color: preset.color,
        accent: preset.accent,
        avatar: preset.avatar,
        isAI: false
      });
      renderLocalSeats();
    });

    $('localSeatsList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const idx = Number(btn.dataset.idx);
      const seat = app.localSeats[idx];
      if (!seat) return;

      if (btn.dataset.act === 'cycle-avatar') {
        const cur = AVATAR_CHOICES.indexOf(seat.avatar);
        seat.avatar = AVATAR_CHOICES[(cur + 1) % AVATAR_CHOICES.length];
        renderLocalSeats();
      } else if (btn.dataset.act === 'toggle-ai') {
        seat.isAI = !seat.isAI;
        if (seat.isAI) {
          seat.avatar = '🤖';
        } else if (seat.avatar === '🤖') {
          seat.avatar = AVATAR_CHOICES[idx % AVATAR_CHOICES.length];
        }
        renderLocalSeats();
      } else if (btn.dataset.act === 'remove-seat') {
        if (app.localSeats.length <= 2) return;
        app.localSeats.splice(idx, 1);
        renderLocalSeats();
      }
    });

    $('localSeatsList').addEventListener('input', (e) => {
      const inp = e.target.closest('input[data-act="edit-name"]');
      if (!inp) return;
      const idx = Number(inp.dataset.idx);
      if (app.localSeats[idx]) app.localSeats[idx].name = inp.value;
    });

    $('btnStartLocalGame').addEventListener('click', () => startLocalGame());

    $('hostAvatarPicker').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-av]');
      if (!btn) return;
      app.hostAvatar = btn.dataset.av;
      renderHostAvatarPicker();
    });

    bindPreCoplayControls('host');
    bindPreCoplayControls('join');

    // 房主创建房间（直接带入建房面板上醒目选定的所有核心规则 + 本机同屏多位玩家！）
    $('btnCreateRoom').addEventListener('click', async () => {
      const name = $('hostNickname').value.trim() || '小红探险家';
      const preTarget = Number($('hostPreTargetScore').value) || 10;
      const preGo = $('hostPreGoRule').value;
      const preMapId = app.hostPreMapId === 'china' ? 'china' : 'world';
      const preStack = app.hostPreStackingEnabled;
      const preHints = app.hostPreRouteHintsEnabled;
      const hostLocalPlayers = [{ name, avatar: app.hostAvatar }].concat(
        app.hostExtraPlayers.map((ep, idx) => ({
          name: (ep.name || '').trim() || `本机同伴${idx + 2}`,
          avatar: ep.avatar
        }))
      );

      const btn = $('btnCreateRoom');
      btn.disabled = true;

      try {
        if (app.onlineTransport === 'P2P') {
          if (app.online.p2pCtrl) app.online.p2pCtrl.destroy(true);
          const ctrl = P2PRoom.createP2PController({
            onSnapshot: (snap) => applyOnlineSnapshot(snap),
            onStatus: (txt, err) => setP2PStatusBanner(txt, err),
            onActionError: () => {
              unlockOnlineAction();
              if (app.game) renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
            },
            onClose: (reason) => {
              leaveOnlineRoom(true);
              showNotice(reason);
            }
          });
          app.online.p2pCtrl = ctrl;
          const res = await ctrl.createRoom({
            playerName: name,
            avatar: app.hostAvatar,
            localPlayers: hostLocalPlayers,
            mapId: preMapId,
            targetScore: preTarget,
            goRule: preGo,
            stackingEnabled: preStack,
            routeHintsEnabled: preHints
          });
          enterOnlineWaitingUI('P2P', res.code, res.token, res.playerId, name, res.room);
        } else {
          const resp = await postJson('./api/room/create', {
            playerName: name,
            avatar: app.hostAvatar,
            localPlayers: hostLocalPlayers,
            mapId: preMapId,
            targetScore: preTarget,
            goRule: preGo,
            stackingEnabled: preStack,
            routeHintsEnabled: preHints
          });
          if (!resp.ok) throw new Error(resp.error || '创建房间失败');
          enterOnlineWaitingUI('LAN', resp.code, resp.token, resp.playerId, name, resp.room);
        }
      } catch (err) {
        setP2PStatusBanner(err.message, true);
        showNotice(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    $('joinRoomCode').addEventListener('input', () => {
      $('joinRoomCode').value = cleanRoomCodeInput($('joinRoomCode').value);
    });

    $('btnJoinRoom').addEventListener('click', async () => {
      const code = cleanRoomCodeInput($('joinRoomCode').value);
      $('joinRoomCode').value = code;
      const name = $('joinNickname').value.trim() || '小蓝航海家';
      if (!ROOM_CODE_RE.test(code)) {
        showNotice('请输入正确的 4 位数字房间号（例如 3826）');
        return;
      }
      const joinLocalPlayers = [{ name, avatar: '🧭' }].concat(
        app.joinExtraPlayers.map((ep, idx) => ({
          name: (ep.name || '').trim() || `本机玩家${idx + 2}`,
          avatar: ep.avatar
        }))
      );
      const btn = $('btnJoinRoom');
      btn.disabled = true;

      const saved = loadRoomSession();
      // 若用户此次主动选择了多位同屏玩家新进房，仅在同房重连且未改动人数或需要恢复既有座位时携带 token
      const resumeToken =
        saved && saved.code === code && saved.transport === app.onlineTransport ? saved.token : undefined;

      try {
        if (app.onlineTransport === 'P2P') {
          if (app.online.p2pCtrl) app.online.p2pCtrl.destroy(true);
          const ctrl = P2PRoom.createP2PController({
            onSnapshot: (snap) => applyOnlineSnapshot(snap),
            onStatus: (txt, err) => setP2PStatusBanner(txt, err),
            onActionError: () => {
              unlockOnlineAction();
              if (app.game) renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
            },
            onClose: (reason) => {
              leaveOnlineRoom(true);
              showNotice(reason);
            }
          });
          app.online.p2pCtrl = ctrl;
          const res = await ctrl.joinRoom({
            code,
            playerName: name,
            localPlayers: joinLocalPlayers,
            token: resumeToken
          });
          enterOnlineWaitingUI('P2P', res.code, res.token, res.playerId, name, res.room);
          if (res.room && !res.room.game && Array.isArray(res.room.myPlayerIds)) {
            for (let k = res.room.myPlayerIds.length; k < joinLocalPlayers.length; k++) {
              await sendOnlineAction({
                action: 'ADD_LOCAL_SEAT',
                name: joinLocalPlayers[k].name,
                avatar: joinLocalPlayers[k].avatar
              });
            }
          }
        } else {
          const resp = await postJson('./api/room/join', {
            code,
            playerName: name,
            localPlayers: joinLocalPlayers,
            token: resumeToken
          });
          if (!resp.ok) throw new Error(resp.error || '加入房间失败');
          enterOnlineWaitingUI('LAN', resp.code, resp.token, resp.playerId, name, resp.room);
          if (resp.room && !resp.room.game && Array.isArray(resp.room.myPlayerIds)) {
            for (let k = resp.room.myPlayerIds.length; k < joinLocalPlayers.length; k++) {
              await sendOnlineAction({
                action: 'ADD_LOCAL_SEAT',
                name: joinLocalPlayers[k].name,
                avatar: joinLocalPlayers[k].avatar
              });
            }
          }
        }
      } catch (err) {
        setP2PStatusBanner(err.message, true);
        showNotice(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    $('btnNativeShare').addEventListener('click', async () => {
      const url = getInviteShareUrl(app.online.code, app.online.transport);
      const shareData = {
        title: `山河之旅 · 多人房间码 ${app.online.code}`,
        text: `快来加入《山河之旅》多人对战（支持2~8人）！房间码：${app.online.code}`,
        url: isHttpOrigin() ? url : undefined
      };
      if (navigator.share) {
        try {
          await navigator.share(shareData);
          return;
        } catch (_) {}
      }
      copyInviteText(url);
    });

    $('btnCopyInvite').addEventListener('click', () => {
      copyInviteText(getInviteShareUrl(app.online.code, app.online.transport));
    });

    $('btnLeaveRoom').addEventListener('click', () => leaveOnlineRoom(false));
    if ($('btnOnlineAddLocal')) {
      $('btnOnlineAddLocal').addEventListener('click', () => sendOnlineAction({ action: 'ADD_LOCAL_SEAT' }));
    }
    $('btnOnlineAddAI').addEventListener('click', () => sendOnlineAction({ action: 'ADD_AI' }));

    $('onlineSeatsList').addEventListener('click', (e) => {
      const avBtn = e.target.closest('button[data-online-cycle-av]');
      if (avBtn) {
        sendOnlineAction({ action: 'UPDATE_SEAT', seatId: avBtn.dataset.onlineCycleAv, cycleAvatar: true });
        return;
      }
      const btn = e.target.closest('button[data-remove-seat]');
      if (btn) sendOnlineAction({ action: 'REMOVE_SEAT', seatId: btn.dataset.removeSeat });
    });

    const commitOnlineSeatName = (inp) => {
      if (!inp || !inp.dataset.onlineNameSeat) return;
      if (app.online.nameSyncTimer) {
        clearTimeout(app.online.nameSyncTimer);
        app.online.nameSyncTimer = null;
      }
      sendOnlineAction({
        action: 'UPDATE_SEAT',
        seatId: inp.dataset.onlineNameSeat,
        name: inp.value.trim()
      });
    };

    $('onlineSeatsList').addEventListener('change', (e) => {
      const inp = e.target.closest('input[data-online-name-seat]');
      if (inp) commitOnlineSeatName(inp);
    });

    $('onlineSeatsList').addEventListener('keydown', (e) => {
      const inp = e.target.closest('input[data-online-name-seat]');
      if (inp && e.key === 'Enter') {
        e.preventDefault();
        inp.blur();
      }
    });

    ['onlineTargetScore', 'onlineGoRule'].forEach((id) => {
      $(id).addEventListener('change', () => sendOnlineConfigUpdate());
    });

    $('btnStartOnlineGame').addEventListener('click', () => sendOnlineAction({ action: 'START_GAME' }));
  }

  function copyInviteText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        $('btnCopyInvite').textContent = '✅ 已复制';
        setTimeout(() => ($('btnCopyInvite').textContent = '📋 复制链接'), 1800);
      });
    } else {
      showNotice(`房间邀请信息：${text}`);
    }
  }

  async function postJson(url, payload) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return await r.json();
    } catch (e) {
      return { ok: false, error: '网络请求失败: ' + e.message };
    }
  }

  function enterOnlineWaitingUI(transport, code, token, playerId, playerName, initialSnap) {
    app.mode = 'ONLINE';
    app.online.transport = transport;
    app.online.code = code;
    app.online.token = token;
    app.online.myPlayerId = playerId;
    saveRoomSession({ transport, code, token, playerName });

    $('onlineEntryBox').classList.add('hidden');
    $('onlineWaitingRoom').classList.remove('hidden');
    $('displayRoomCode').textContent = code;

    renderInviteQRCode(getInviteShareUrl(code, transport));

    if (initialSnap) applyOnlineSnapshot(initialSnap);

    if (transport === 'LAN') {
      if (app.online.es) app.online.es.close();
      const es = new EventSource(
        `./api/room/stream?code=${encodeURIComponent(code)}&token=${encodeURIComponent(token)}`
      );
      app.online.es = es;
      es.onmessage = (ev) => {
        try {
          applyOnlineSnapshot(JSON.parse(ev.data));
        } catch (_) {}
      };
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED && app.online.code) {
          setP2PStatusBanner('⚠️ 与局域网房间服务器的连接已断开', true);
        }
      };
    }
  }

  function leaveOnlineRoom(skipRemoteNotify) {
    clearRollTimer();
    unlockOnlineAction();
    stopSecretPeek(false);
    hideTicketDrawOverlay();
    saveRoomSession(null);

    if (!skipRemoteNotify && app.online.transport === 'LAN' && app.online.code && app.online.token) {
      postJson('./api/room/action', {
        code: app.online.code,
        token: app.online.token,
        action: 'LEAVE_ROOM'
      }).catch(() => {});
    }

    if (app.online.es) {
      app.online.es.close();
      app.online.es = null;
    }
    if (app.online.p2pCtrl) {
      app.online.p2pCtrl.destroy(Boolean(skipRemoteNotify));
      app.online.p2pCtrl = null;
    }
    app.online.code = null;
    app.online.token = null;
    app.online.myPlayerId = null;
    app.online.myPlayerIds = [];
    app.online.roomSnap = null;
    app.game = null;
    setP2PStatusBanner('', false);
    $('onlineEntryBox').classList.remove('hidden');
    $('onlineWaitingRoom').classList.add('hidden');
    showLobbyScreen();
  }

  async function sendOnlineAction(payload) {
    if (app.online.transport === 'P2P' && app.online.p2pCtrl) {
      const res = await app.online.p2pCtrl.sendAction(payload);
      if (res && !res.ok && res.error) showBanner(`⚠️ ${res.error}`);
      return res;
    }
    if (!app.online.code || !app.online.token) return { ok: false, error: '未加入房间' };
    const res = await postJson(
      './api/room/action',
      Object.assign({ code: app.online.code, token: app.online.token }, payload)
    );
    if (!res.ok && res.error) showBanner(`⚠️ ${res.error}`);
    return res;
  }

  function applyOnlineSnapshot(rawSnap) {
    if (!rawSnap) return;
    if (rawSnap.kicked || !rawSnap.myPlayerId) {
      leaveOnlineRoom(true);
      showNotice(String(rawSnap.reason || '房间已关闭或你已离开房间').slice(0, 80));
      return;
    }
    const snap = sanitizeIncomingSnapshot(rawSnap);
    if (!snap) return;

    unlockOnlineAction();
    const prevSeatSignature =
      app.online.roomSnap && Array.isArray(app.online.roomSnap.seats)
        ? app.online.roomSnap.seats.map((s) => `${s.id}:${s.avatar}:${s.online}`).join('|')
        : '';
    app.online.roomSnap = snap;
    app.online.myPlayerId = snap.myPlayerId;
    app.online.myPlayerIds = snap.myPlayerIds || (snap.myPlayerId ? [snap.myPlayerId] : []);
    const isHost = Boolean(snap.isHost || isMyOnlinePlayer(snap.hostSeatId));
    const myLocalSeatCount = snap.seats.filter((s) => s.controlledByMe).length;

    $('onlineSeatsHeading').textContent = `👥 已进房玩家 (${snap.seats.length} / 8)`;
    const nextSeatSignature = snap.seats.map((s) => `${s.id}:${s.avatar}:${s.online}`).join('|');
    const activeEl = document.activeElement;
    const isFocusedOwnNameInput =
      activeEl &&
      activeEl.dataset &&
      activeEl.dataset.onlineNameSeat &&
      $('onlineSeatsList').contains(activeEl);

    if (!(isFocusedOwnNameInput && prevSeatSignature === nextSeatSignature)) {
      const draftEdit = isFocusedOwnNameInput
        ? {
            seatId: activeEl.dataset.onlineNameSeat,
            val: activeEl.value,
            selStart: activeEl.selectionStart,
            selEnd: activeEl.selectionEnd
          }
        : null;

      let mySeq = 0;
      $('onlineSeatsList').innerHTML = snap.seats
        .map((s) => {
          const isMine = Boolean(s.controlledByMe);
          if (isMine) mySeq += 1;
          const isSeatHost = s.id === snap.hostSeatId;
          const canRemove =
            !snap.game && ((isHost && !isSeatHost) || (isMine && !isSeatHost && myLocalSeatCount >= 2));

          const deviceBadge = s.isAI
            ? ''
            : isMine
            ? `<span class="mini-badge" style="background:#ffe8cc;color:#b85d00;">🖥️ 本机${
                myLocalSeatCount >= 2 ? `(${mySeq}/${myLocalSeatCount})` : ''
              }</span>`
            : `<span class="mini-badge" style="background:#e8f1ff;color:#1d5bb8;">💻 设备${s.deviceNum || '?'}${
                s.deviceSeatCount >= 2 ? `(${s.deviceSeatCount}人)` : ''
              }</span>`;

          const avatarHtml =
            isMine && !snap.game
              ? `<button type="button" class="seat-avatar-btn" data-online-cycle-av="${escapeHtml(s.id)}" title="点击切换头像">${safeAvatar(s.avatar)}</button>`
              : `<span class="seat-avatar-btn">${safeAvatar(s.avatar)}</span>`;

          const dispVal = draftEdit && draftEdit.seatId === s.id ? draftEdit.val : s.name;
          const nameHtml =
            isMine && !snap.game
              ? `<input type="text" class="seat-name-input online-own-name-input" maxlength="12" data-online-name-seat="${escapeHtml(s.id)}" value="${escapeHtml(dispVal)}" title="点击修改昵称" />`
              : `<span>${escapeHtml(s.name)}</span>`;

          return `
          <div class="seat-row" style="border-left-color:${safeColor(s.color)}">
            ${avatarHtml}
            <div style="flex:1;display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-weight:800;font-size:13.5px;min-width:0;">
              ${nameHtml}
              ${deviceBadge}
              ${isSeatHost ? '<span class="mini-badge">房主</span>' : ''}
            </div>
            <span class="mini-badge">${s.isAI ? '🤖 电脑AI' : s.online ? '🟢 在线' : '⚪ 离线'}</span>
            ${
              canRemove
                ? `<button type="button" class="seat-remove-btn" data-remove-seat="${escapeHtml(s.id)}" title="移除该座位">✕</button>`
                : ''
            }
          </div>
        `;
        })
        .join('');

      if (draftEdit) {
        const restored = Array.from($('onlineSeatsList').querySelectorAll('input[data-online-name-seat]')).find(
          (el) => el.dataset.onlineNameSeat === draftEdit.seatId
        );
        if (restored) {
          restored.focus();
          try {
            if (typeof draftEdit.selStart === 'number') {
              restored.setSelectionRange(draftEdit.selStart, draftEdit.selEnd);
            }
          } catch (_) {}
        }
      }
    }

    $('onlineTargetScore').value = String(snap.config.targetScore);
    $('onlineGoRule').value = snap.config.goRule;
    setSegChoiceValue('onlineMapToggle', snap.config.mapId === 'china' ? 'china' : 'world', !isHost);
    setSegToggleValue('onlineStackingToggle', snap.config.stackingEnabled !== false, !isHost);
    setSegToggleValue('onlineHintsToggle', snap.config.routeHintsEnabled !== false, !isHost);
    $('onlineTargetScore').disabled = !isHost;
    $('onlineGoRule').disabled = !isHost;
    if ($('btnOnlineAddLocal')) {
      $('btnOnlineAddLocal').disabled = snap.seats.length >= 8;
    }
    $('btnOnlineAddAI').classList.toggle('hidden', !isHost);
    $('btnOnlineAddAI').disabled = snap.seats.length >= 8;
    $('btnStartOnlineGame').classList.toggle('hidden', !isHost);
    $('onlineWaitHostHint').classList.toggle('hidden', isHost);

    if (snap.game) {
      const prevGameId = app.game ? app.game.id : null;
      const prevTurnKey = app.game
        ? `${app.game.id}_${app.game.round}_${app.game.currentPlayerIndex}_${app.game.turnPhase}`
        : '';

      app.game = snap.game;
      ensureBaseMapRendered(app.game.config && app.game.config.mapId);
      const nextTurnKey = `${app.game.id}_${app.game.round}_${app.game.currentPlayerIndex}_${app.game.turnPhase}`;

      if (prevGameId !== app.game.id) {
        $('victoryModal').classList.add('hidden');
        $('checkinModal').classList.add('hidden');
        $('passPhoneModal').classList.add('hidden');
        $('goPickModal').classList.add('hidden');
        $('secretDrawModal').classList.add('hidden');
        stopSecretPeek(false);
        hideTicketDrawOverlay();
        clearAiCheckinToasts();
        app.plannedSteps = [];
        app.justGainedTickets = null;
        app.latestNewPublicCardId = null;
        app.seenInitialSecretByPlayer = {};
        app.lastHandledEventTs = 0;
        resetMapCamera();
      }

      if (prevTurnKey !== nextTurnKey) {
        stopSecretPeek(false);
        app.plannedSteps = [];
        recomputeReachableForActive();
      }
      showGameScreen();
      renderAllGameUI();
      handleIncomingGameEvents(app.game);

      maybePromptInitialSecretCardOnline();
    } else {
      if (app.mode === 'ONLINE') app.game = null;
      if (!$('gameScreen').classList.contains('hidden') && app.mode === 'ONLINE') {
        showLobbyScreen();
      }
    }
  }

  // ==================== 启动本地同机多人对局 ====================
  function startLocalGame(fromReplayButton) {
    if (app.aiTimer) {
      clearTimeout(app.aiTimer);
      app.aiTimer = null;
    }
    clearRollTimer();
    stopSecretPeek(false);
    hideTicketDrawOverlay();
    clearAiCheckinToasts();
    closeMobileDrawer();
    app.focusedCityId = null;
    if (app.mode === 'LOCAL') {
      app.game = null;
    }
    $('cityTooltip').classList.add('hidden');
    $('goPickModal').classList.add('hidden');
    $('secretDrawModal').classList.add('hidden');

    app.mode = 'LOCAL';
    app.passScreenEnabled = $('localPassScreen').checked;
    const chosenMapId = GameData.normalizeMapId(app.localMapId);
    ensureBaseMapRendered(chosenMapId);
    const options = {
      mapId: chosenMapId,
      targetScore: Number($('localTargetScore').value) || 10,
      goRule: $('localGoRule').value,
      stackingEnabled: app.localStackingEnabled,
      routeHintsEnabled: app.localRouteHintsEnabled,
      bonusStartTicket: $('localBonusTicket').checked
    };
    app.game = GameEngine.createGame(app.localSeats, options);
    app.plannedSteps = [];
    app.focusedCityId = null;
    app.justGainedTickets = null;
    app.latestNewPublicCardId = null;
    app.seenInitialSecretByPlayer = {};
    app.lastHandledEventTs = 0;
    app.lastAnnouncedTurnKey = fromReplayButton ? '' : `${app.game.round}_0`;
    resetMapCamera();
    recomputeReachableForActive();
    showGameScreen();
    renderAllGameUI();
    if (fromReplayButton) {
      maybePromptPassPhone();
    }
    maybePromptInitialSecretCardLocal();
    scheduleLocalAIIfNeeded();
  }

  function showGameScreen() {
    $('lobbyScreen').classList.add('hidden');
    $('gameScreen').classList.remove('hidden');
    $('topGameStatus').classList.remove('hidden');
    $('btnBackMenu').classList.remove('hidden');
  }

  function showLobbyScreen() {
    if (app.aiTimer) {
      clearTimeout(app.aiTimer);
      app.aiTimer = null;
    }
    clearRollTimer();
    unlockOnlineAction();
    stopSecretPeek(false);
    hideTicketDrawOverlay();
    clearAiCheckinToasts();
    closeMobileDrawer();
    app.focusedCityId = null;
    if (app.mode === 'LOCAL') {
      app.game = null;
    }
    $('cityTooltip').classList.add('hidden');
    $('secretDrawModal').classList.add('hidden');
    $('goPickModal').classList.add('hidden');
    $('passPhoneModal').classList.add('hidden');
    $('victoryModal').classList.add('hidden');
    $('checkinModal').classList.add('hidden');
    $('gameScreen').classList.add('hidden');
    $('topGameStatus').classList.add('hidden');
    $('btnBackMenu').classList.add('hidden');
    $('lobbyScreen').classList.remove('hidden');
  }

  // ==================== 🎴 秘密终点抽卡高清大卡揭晓弹窗 ====================
  function maybePromptInitialSecretCardOnline() {
    if (app.mode !== 'ONLINE' || !app.game || app.game.status !== 'PLAYING') return;
    if (
      !$('checkinModal').classList.contains('hidden') ||
      !$('secretDrawModal').classList.contains('hidden')
    ) {
      return;
    }
    const myPlayers = getMyOnlinePlayers(app.game);
    if (myPlayers.length === 1) {
      const onlyMe = myPlayers[0];
      if (onlyMe && onlyMe.secretCityId && !app.seenInitialSecretByPlayer[onlyMe.id]) {
        app.seenInitialSecretByPlayer[onlyMe.id] = true;
        openSecretDrawModal(onlyMe, false);
      }
    } else if (myPlayers.length >= 2) {
      // 本机有 2~7 人共用屏幕：轮到本机某位玩家第 1 次行动时，自动弹出防偷看卡背供该玩家翻看自己的底牌！
      const curr = GameEngine.getCurrentPlayer(app.game);
      if (
        curr &&
        isMyOnlinePlayer(curr.id) &&
        curr.secretCityId &&
        app.game.turnPhase === 'ROLL' &&
        !app.seenInitialSecretByPlayer[curr.id]
      ) {
        app.seenInitialSecretByPlayer[curr.id] = true;
        openSecretDrawModal(curr, true);
      }
    }
  }

  function maybePromptInitialSecretCardLocal() {
    if (app.mode !== 'LOCAL' || !app.game || app.game.status !== 'PLAYING') return;
    if (!$('passPhoneModal').classList.contains('hidden') || !$('checkinModal').classList.contains('hidden')) {
      return;
    }
    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr || curr.isAI || app.game.turnPhase !== 'ROLL') return;
    if (app.seenInitialSecretByPlayer[curr.id]) return;

    app.seenInitialSecretByPlayer[curr.id] = true;
    const humanCount = app.game.players.filter((p) => !p.isAI).length;
    // 若只有 1 位真人（其余全是电脑 AI），直接正面翻开大卡；若多位真人同机，先展示卡背防旁人误看，点一下翻开大卡！
    openSecretDrawModal(curr, humanCount >= 2);
  }

  function openMultiLocalSecretChooserModal(players) {
    if (!Array.isArray(players) || players.length === 0 || !app.game) return;
    $('secretDrawBody').innerHTML = `
      <div class="postcard-ribbon">🖥️ 本机同屏玩家私密查牌</div>
      <h3 style="font-size:18px;color:#3f2a12;margin-bottom:6px;">请选择你是本机哪位玩家？</h3>
      <p style="font-size:12.5px;color:#7b6952;margin-bottom:12px;">点击你的名字进入防偷看遮罩，再翻开查看你自己的秘密终点城市卡：</p>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
        ${players
          .map(
            (mp) => `
            <button type="button" class="btn-primary" style="background:${safeColor(mp.color)};padding:10px 14px;font-size:14px;" data-choose-secret-seat="${escapeHtml(mp.id)}">
              ${safeAvatar(mp.avatar)} 翻看【${escapeHtml(mp.name)}】的秘密终点卡
            </button>
          `
          )
          .join('')}
      </div>
      <button type="button" id="btnCancelSecretChooser" class="btn-small" style="width:100%;padding:8px;">关闭</button>
    `;
    $('secretDrawModal').classList.remove('hidden');
    $('secretDrawBody').querySelectorAll('button[data-choose-secret-seat]').forEach((b) => {
      b.addEventListener('click', () => {
        const target = GameEngine.getPlayerById(app.game, b.dataset.chooseSecretSeat);
        if (target) openSecretDrawModal(target, true);
      });
    });
    if ($('btnCancelSecretChooser')) {
      $('btnCancelSecretChooser').addEventListener('click', () => $('secretDrawModal').classList.add('hidden'));
    }
  }

  function openSecretDrawModal(player, startFaceDown) {
    if (!player || !player.secretCityId || !app.game) return;
    const g = app.game;
    const city = getCity(player.secretCityId, g);
    if (!city) return;

    if (startFaceDown) {
      $('secretDrawBody').innerHTML = `
        <div class="postcard-ribbon">🎴 秘密终点城市抽卡</div>
        <h3 style="font-size:19px;color:${safeColor(player.color)};margin-bottom:4px;">
          ${safeAvatar(player.avatar)} ${escapeHtml(player.name)} 的专属底牌
        </h3>
        <div class="secret-card-back-box">
          <div style="font-size:44px;margin-bottom:6px;">🂠</div>
          <div style="font-size:15px;font-weight:900;margin-bottom:6px;">你已抽到 1 张秘密终点城市卡！</div>
          <p style="font-size:12.5px;color:#e9dcfb;line-height:1.5;">
            请确认身旁其他玩家没有看屏幕，然后点击下方按钮翻开查看你的秘密终点城市：
          </p>
        </div>
        <button type="button" id="btnFlipSecretNow" class="btn-primary btn-lg">
          ✨ 周围没人偷看 · 点击翻开终点大卡
        </button>
      `;
      $('secretDrawModal').classList.remove('hidden');
      $('btnFlipSecretNow').addEventListener('click', () => {
        SoundFX.checkIn();
        openSecretDrawModal(player, false);
      });
      return;
    }

    const totalIfArrive = player.score + city.points;
    const needMore = Math.max(0, g.config.targetScore - totalIfArrive);

    $('secretDrawBody').innerHTML = `
      <div class="postcard-ribbon">🎴 你抽到的秘密终点城市卡</div>
      <div style="font-size:12.5px;font-weight:800;color:${safeColor(player.color)};">
        ${safeAvatar(player.avatar)} ${escapeHtml(player.name)} 专属秘密终点（请勿泄露给对手）
      </div>
      <div class="big-city-card-showcase">
        <div style="font-size:54px;line-height:1.1;margin-bottom:6px;">${city.icon}</div>
        <div style="display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;">
          <span style="font-size:26px;font-weight:900;color:#3d260e;">${city.name}</span>
          <span class="ct-prov" style="font-size:12.5px;padding:2px 8px;">${city.province} · ${city.region}</span>
          <span class="pts-medal" style="font-size:14px;padding:3px 11px;">终点卡 +${city.points} 分</span>
        </div>
        <div style="font-size:13px;font-weight:800;color:#b56c09;margin:7px 0 8px;">📍 地标：${city.landmark}</div>
        <div class="big-goal-formula">
          ${
            needMore > 0
              ? `🏆 <strong>夺冠目标</strong>：你需要先在途中打卡公共城市拿满 <strong>${needMore} 分</strong>（加上这张终点卡的 <strong>${city.points} 分</strong> 凑够 <strong>${g.config.targetScore} 分</strong>），最后停留在<strong>【${city.name}】</strong>即可获胜！`
              : `✅ <strong>积分已满 ${totalIfArrive}/${g.config.targetScore} 分</strong>！现在只要前往并停留在<strong>【${city.name}】</strong>即可直接夺冠！`
          }
        </div>
        <div style="font-size:12.5px;line-height:1.55;color:#5a462e;text-align:left;background:#faf5ea;padding:9px 11px;border-radius:10px;">
          ${escapeHtml(city.fact)}
        </div>
      </div>
      <button type="button" id="btnCloseSecretDraw" class="btn-primary btn-lg">
        ${
          app.mode === 'ONLINE' && !isOnlineMultiLocal(g)
            ? `🗺️ 我看清了 · 在地图上标出【${city.name}】`
            : '🔒 我记住了 · 合上底牌继续游戏'
        }
      </button>
    `;
    $('secretDrawModal').classList.remove('hidden');

    $('btnCloseSecretDraw').addEventListener('click', () => {
      $('secretDrawModal').classList.add('hidden');
      if (app.mode === 'ONLINE' && !isOnlineMultiLocal(g)) {
        panToCity(city.id, isCompactMobileScreen() ? 1.55 : 1.25);
      } else {
        stopSecretPeek(true);
      }
      scheduleLocalAIIfNeeded();
    });
  }

  // ==================== 🎫 掷骰抽车票高清大卡浮层 & GO! 万能选票弹窗 ====================
  function showTicketDrawOverlay(playerName, diceFaces, goRule) {
    if (!Array.isArray(diceFaces) || diceFaces.length === 0) return;
    const overlay = $('ticketDrawOverlay');
    const cardsHtml = diceFaces
      .map((face) => {
        if (!face || !hasTicketType(face)) return '';
        const t = GameData.TICKET_TYPES[face];
        const isPickWild = face === 'wild' && goRule === 'pick';
        return `
          <div class="drawn-ticket-big" style="background:${t.lightBg};border-color:${t.color};color:${t.border}">
            <span class="dt-sym" style="color:${t.color}">${t.symbol}</span>
            <span class="dt-name">${isPickWild ? 'GO! 任选色票' : t.name}</span>
            <span class="dt-plus">${isPickWild ? '待选色' : '+1 张'}</span>
          </div>
        `;
      })
      .join('');

    overlay.innerHTML = `
      <div class="draw-overlay-title">🎫 【${escapeHtml(playerName)}】抽到了 2 张旅行车票：</div>
      <div class="draw-overlay-cards">${cardsHtml}</div>
    `;
    overlay.classList.remove('hidden');

    if (app.drawOverlayTimer) clearTimeout(app.drawOverlayTimer);
    app.drawOverlayTimer = setTimeout(() => {
      overlay.classList.add('hidden');
    }, 3100);
  }

  function syncGoPickModal(g, curr) {
    const tray = $('goPickModal');
    if (!g || g.status !== 'PLAYING' || g.turnPhase !== 'PICK_GO' || !isLocalPlayerTurn()) {
      tray.classList.add('hidden');
      return;
    }
    tray.classList.toggle('minimized', Boolean(app.goTrayMinimized));
    $('goPickModalTitle').textContent = `自选领取 ${g.pendingGoPicks} 张车票（可随时拖动查看上方地图与目标）`;

    const pack = getActiveMapPack(g);
    const currCity = curr ? getCity(curr.cityId, g) : null;
    const adjColors = new Set();
    if (curr && pack.ADJACENCY[curr.cityId]) {
      pack.ADJACENCY[curr.cityId].forEach((e) => adjColors.add(e.color));
    }
    const adjDots = ['red', 'yellow', 'blue', 'green', 'purple']
      .filter((c) => adjColors.has(c))
      .map((c) => GameData.TICKET_TYPES[c].emoji)
      .join('');
    if ($('goPickLocHint')) {
      $('goPickLocHint').textContent = currCity
        ? `📍 当前在【${currCity.name}】· 出发线 ${adjDots}`
        : '';
    }
    if ($('btnGoToggleTray')) {
      $('btnGoToggleTray').textContent = app.goTrayMinimized ? '🔼 展开选票大卡' : '🔽 收起看大图';
    }

    const busy = app.onlineActionPending;
    $('goPickCardsGrid').innerHTML = ['red', 'yellow', 'blue', 'green', 'purple']
      .map((c) => {
        const t = GameData.TICKET_TYPES[c];
        const have = (curr && curr.tickets[c]) || 0;
        const hasDirectLine = adjColors.has(c);
        return `
          <button type="button" class="go-pick-big-card"
                  style="background:${t.lightBg};border-color:${t.color};color:${t.border}"
                  data-modal-pick-go="${c}" ${busy ? 'disabled' : ''}>
            <div class="go-card-top-line">
              <span style="font-size:17px;font-weight:900;color:${t.color}">${t.symbol}</span>
              <strong style="font-size:12.5px;">${t.shortName}</strong>
            </div>
            ${hasDirectLine ? `<span class="go-adj-tag">当前城相连</span>` : `<span style="font-size:9.5px;color:#9b8870;">已有 ${have} 张</span>`}
            ${hasDirectLine ? `<span style="font-size:10px;color:#6e5a42;">手牌已有 ${have}</span>` : ''}
            <span class="pts-medal" style="background:${t.color};font-size:10.5px;padding:1px 7px;margin-top:1px;">+1 领取</span>
          </button>
        `;
      })
      .join('');
    tray.classList.remove('hidden');
  }

  // ==================== 同机多人“换人传手机”提醒 ====================
  function maybePromptPassPhone() {
    if (app.mode !== 'LOCAL' || !app.passScreenEnabled || !app.game || app.game.status !== 'PLAYING') {
      return;
    }
    const humanCount = app.game.players.filter((p) => !p.isAI).length;
    if (humanCount < 2) return;

    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr || curr.isAI || app.game.turnPhase !== 'ROLL') return;

    const turnKey = `${app.game.round}_${app.game.currentPlayerIndex}`;
    if (turnKey === app.lastAnnouncedTurnKey) return;
    app.lastAnnouncedTurnKey = turnKey;

    stopSecretPeek(false);
    closeMobileDrawer();

    $('passPhoneBody').innerHTML = `
      <div class="postcard-icon">${safeAvatar(curr.avatar)}</div>
      <div class="postcard-title" style="color:${safeColor(curr.color)}">${escapeHtml(curr.name)}</div>
      <p style="font-size:13.5px;color:#634f37;margin:10px 0 16px;line-height:1.55;">
        轮到 <strong>${escapeHtml(curr.name)}</strong> 的回合啦！<br/>请将设备交给TA（秘密底牌已自动保护隐藏）。
      </p>
    `;
    $('passPhoneModal').classList.remove('hidden');
  }

  // ==================== 静态地图路线绘制 ====================
  function getRouteCurveControl(a, b, curveOffset) {
    if (!curveOffset) return null;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      cx: +(mx + (-dy / len) * curveOffset).toFixed(1),
      cy: +(my + (dx / len) * curveOffset).toFixed(1)
    };
  }

  function buildRouteRenderSpec(route, packOverride) {
    const pack = packOverride || getActiveMapPack();
    const a = pack.CITY_MAP[route.from];
    const b = pack.CITY_MAP[route.to];
    if (!a || !b) return { paths: [], midPoint: null, portals: [] };

    const vw = pack.viewWidth || 1280;
    const cost = route.cost || 1;

    if (route.wrap === 'atlantic') {
      const leftCity = a.x <= b.x ? a : b;
      const rightCity = a.x <= b.x ? b : a;
      const leftDrop = leftCity.x < 130 ? 38 : -10;
      const rightDrop = vw - rightCity.x < 130 ? 38 : -10;
      const ly = +(leftCity.y + leftDrop + (route.curve || 0) * 0.25).toFixed(1);
      const ry = +(rightCity.y + rightDrop - (route.curve || 0) * 0.25).toFixed(1);
      return {
        paths: [`M ${leftCity.x} ${leftCity.y} L 6 ${ly}`, `M ${rightCity.x} ${rightCity.y} L ${vw - 6} ${ry}`],
        midPoint: null,
        portals: [
          {
            side: 'left',
            x: 6,
            y: ly,
            fromId: leftCity.id,
            targetId: rightCity.id,
            text: `✈️→${rightCity.name}${cost > 1 ? `×${cost}` : ''}`
          },
          {
            side: 'right',
            x: vw - 6,
            y: ry,
            fromId: rightCity.id,
            targetId: leftCity.id,
            text: `${cost > 1 ? `${cost}×` : ''}${leftCity.name}←✈️`
          }
        ]
      };
    }

    if (route.curve) {
      const cp = getRouteCurveControl(a, b, route.curve);
      const midX = +(0.25 * a.x + 0.5 * cp.cx + 0.25 * b.x).toFixed(1);
      const midY = +(0.25 * a.y + 0.5 * cp.cy + 0.25 * b.y).toFixed(1);
      return {
        paths: [`M ${a.x} ${a.y} Q ${cp.cx} ${cp.cy} ${b.x} ${b.y}`],
        midPoint: { x: midX, y: midY },
        portals: []
      };
    }

    return {
      paths: [`M ${a.x} ${a.y} L ${b.x} ${b.y}`],
      midPoint: { x: +((a.x + b.x) / 2).toFixed(1), y: +((a.y + b.y) / 2).toFixed(1) },
      portals: []
    };
  }

  function renderStaticRoutes(packOverride) {
    const pack = packOverride || getActiveMapPack();
    const portalItems = [];
    $('routesLayer').innerHTML = pack.ROUTES.map((r) => {
      const spec = buildRouteRenderSpec(r, pack);
      if (spec.paths.length === 0) return '';
      const col = GameData.TICKET_TYPES[r.color].color;
      const isFerry = r.type === 'ferry';
      const isAir = r.type === 'air';
      const cost = r.cost || 1;
      const lineCls = isAir ? 'route-air' : isFerry ? 'route-ferry' : '';

      const pathsSvg = spec.paths
        .map(
          (d) => `
          <path d="${d}" class="route-casing" />
          <path d="${d}" class="route-line ${lineCls}" stroke="${col}" />
          ${!isFerry && !isAir ? `<path d="${d}" class="route-ties" />` : ''}
        `
        )
        .join('');

      const costBadgeSvg =
        cost > 1 && spec.midPoint
          ? `<g transform="translate(${spec.midPoint.x}, ${spec.midPoint.y})" pointer-events="none">
               <rect x="-21" y="-8.5" width="42" height="17" rx="8.5" fill="${col}" stroke="#FFFFFF" stroke-width="1.6" />
               <text x="0" y="3.5" text-anchor="middle" font-size="9.5" font-weight="900" fill="#FFFFFF">✈️×${cost}</text>
             </g>`
          : '';

      spec.portals.forEach((pt) => {
        const w = Math.max(76, pt.text.length * 9.5 + 14);
        const rx = pt.side === 'right' ? -w : 0;
        const tx = pt.side === 'right' ? -w / 2 : w / 2;
        portalItems.push(`
          <g class="atlantic-portal-pill" data-from="${escapeHtml(pt.fromId || '')}" data-city="${escapeHtml(pt.targetId)}" transform="translate(${pt.x}, ${pt.y})">
            <rect x="${rx}" y="-9.5" width="${w}" height="19" rx="9.5" fill="${col}" stroke="#FFFFFF" stroke-width="1.8" />
            <text x="${tx}" y="3.5" text-anchor="middle" font-size="9.8" font-weight="900" fill="#FFFFFF">${escapeHtml(pt.text)}</text>
          </g>
        `);
      });

      return `<g data-edge="${r.id}">${pathsSvg}${costBadgeSvg}</g>`;
    }).join('');
    if ($('portalsLayer')) {
      $('portalsLayer').innerHTML = portalItems.join('');
    }
  }

  // ==================== 路线规划与点击选城（支持智能提示 & 自己算步数双模式！） ====================
  function isLocalPlayerTurn() {
    if (!app.game || app.game.status !== 'PLAYING') return false;
    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr || curr.isAI) return false;
    if (app.mode === 'ONLINE') return isMyOnlinePlayer(curr.id);
    return true;
  }

  function getRemainingTicketsAfterPlan() {
    if (!app.game) return GameEngine.createEmptyTickets();
    const curr = GameEngine.getCurrentPlayer(app.game);
    const rem = Object.assign({}, curr.tickets);
    app.plannedSteps.forEach((s) => {
      getStepTicketsList(s).forEach((tk) => {
        if ((rem[tk] || 0) > 0) rem[tk] -= 1;
      });
    });
    return rem;
  }

  function getPlanEndpointCityId() {
    if (!app.game) return 'beijing';
    const curr = GameEngine.getCurrentPlayer(app.game);
    if (app.plannedSteps.length === 0) return curr.cityId;
    return app.plannedSteps[app.plannedSteps.length - 1].to;
  }

  function recomputeReachableForActive() {
    app.reachableMap = {};
    app.fullTurnReachableMap = {};
    if (!app.game || app.game.status !== 'PLAYING' || app.game.turnPhase !== 'MOVE') return;
    // 在「🧠 自己算步数」模式下，前端完全不预计算也不剧透可达城市集合！
    if (app.game.config.routeHintsEnabled === false) return;

    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr) return;
    const mapId = app.game.config && app.game.config.mapId;

    app.fullTurnReachableMap = GameEngine.computeReachablePaths(curr.cityId, curr.tickets, 12, null, mapId);

    const blocked = {};
    if (app.plannedSteps.length > 0) {
      blocked[curr.cityId] = true;
      for (let i = 0; i < app.plannedSteps.length - 1; i++) {
        blocked[app.plannedSteps[i].to] = true;
      }
    }
    const maxRemSteps = Math.max(0, 12 - app.plannedSteps.length);
    app.reachableMap = GameEngine.computeReachablePaths(
      getPlanEndpointCityId(),
      getRemainingTicketsAfterPlan(),
      maxRemSteps,
      blocked,
      mapId
    );
  }

  function onCityClicked(cityId) {
    const pack = getActiveMapPack(app.game);
    const city = getCity(cityId, app.game);
    if (!city) return;
    showCityTooltip(city);

    if (!isLocalPlayerTurn() || app.game.turnPhase !== 'MOVE' || app.onlineActionPending) return;

    const curr = GameEngine.getCurrentPlayer(app.game);
    const endpoint = getPlanEndpointCityId();
    const hintsOn = app.game.config.routeHintsEnabled !== false;

    if (cityId === endpoint) return;

    // 点击起点城市清空当前规划，或点击任意已途经城市直接截断回该站（两种模式通用）
    if (app.plannedSteps.length > 0) {
      if (cityId === curr.cityId) {
        app.plannedSteps = [];
        SoundFX.stepClick();
        recomputeReachableForActive();
        renderAllGameUI();
        return;
      }
      const existIdx = app.plannedSteps.findIndex((s) => s.to === cityId);
      if (existIdx !== -1 && existIdx < app.plannedSteps.length - 1) {
        app.plannedSteps = app.plannedSteps.slice(0, existIdx + 1);
        SoundFX.stepClick();
        recomputeReachableForActive();
        renderAllGameUI();
        return;
      }
    }

    // ===== 模式 A：「🧠 自己算步数」（无发光提示，兼容 1 票陆海线与 2 票越洋快线！） =====
    if (!hintsOn) {
      const visitedInPlan = new Set([curr.cityId]);
      app.plannedSteps.forEach((s) => visitedInPlan.add(s.to));
      if (visitedInPlan.has(cityId)) {
        showBanner(`⚠️ 单次行程不能重复折返经过【${city.name}】（如需改道请点“退一步”或“重选”）`);
        return;
      }

      const adjEdges = (pack.ADJACENCY[endpoint] || []).filter((e) => e.to === cityId);
      if (adjEdges.length === 0) {
        const endCityObj = getCity(endpoint, app.game);
        const endName = endCityObj ? endCityObj.name : endpoint;
        showBanner(`🧠 当前为「自己算步数」模式：请从【${endName}】出发，沿着相连线路一站一站点击相邻城市！`);
        return;
      }

      const rem = getRemainingTicketsAfterPlan();
      let chosenEdge = null;
      let ticketsList = null;

      for (let i = 0; i < adjEdges.length; i++) {
        const e = adjEdges[i];
        const cost = e.cost || 1;
        const pureTake = Math.min(cost, rem[e.color] || 0);
        const wildNeed = cost - pureTake;
        if ((rem.wild || 0) >= wildNeed) {
          chosenEdge = e;
          ticketsList = [];
          for (let k = 0; k < pureTake; k++) ticketsList.push(e.color);
          for (let k = 0; k < wildNeed; k++) ticketsList.push('wild');
          break;
        }
      }

      if (!chosenEdge || !ticketsList) {
        const e0 = adjEdges[0];
        const reqInfo = GameData.TICKET_TYPES[e0.color];
        const cost0 = e0.cost || 1;
        const endCityObj = getCity(endpoint, app.game);
        const endName = endCityObj ? endCityObj.name : endpoint;
        showBanner(
          cost0 > 1
            ? `✈️ 越洋航线 [${endName} → ${city.name}] 需消耗 ${cost0} 张【${reqInfo.emoji}${reqInfo.shortName}】(可用 GO! 抵扣)，当前手牌不足！`
            : `🎫 手牌缺少【${reqInfo.emoji}${reqInfo.name}】，无法通过 [${endName} → ${city.name}]！`
        );
        return;
      }

      app.plannedSteps.push({
        from: endpoint,
        to: cityId,
        edgeColor: chosenEdge.color,
        cost: chosenEdge.cost || 1,
        ticketUsed: ticketsList[0],
        ticketsList,
        edgeId: chosenEdge.edgeId
      });
      SoundFX.stepClick();
      renderAllGameUI();
      return;
    }

    // ===== 模式 B：「✨ 智能提示能走到哪」（支持一键点击远端可达城市自动连线） =====
    if (app.reachableMap[cityId] && app.reachableMap[cityId].steps.length > 0) {
      app.plannedSteps = app.plannedSteps.concat(app.reachableMap[cityId].steps);
      SoundFX.stepClick();
      recomputeReachableForActive();
      renderAllGameUI();
      return;
    }

    if (app.fullTurnReachableMap[cityId] && app.fullTurnReachableMap[cityId].steps.length > 0) {
      app.plannedSteps = app.fullTurnReachableMap[cityId].steps.slice();
      SoundFX.stepClick();
      recomputeReachableForActive();
      renderAllGameUI();
      return;
    }

    showBanner(`🎫 当前车票暂不足以前往【${city.name}】，可走近一点或原地攒票`);
  }

  // ==================== 全面渲染主游戏视图 ====================
  function renderAllGameUI() {
    if (!app.game) return;
    const g = app.game;
    ensureBaseMapRendered(g.config && g.config.mapId);
    const curr = GameEngine.getCurrentPlayer(g);

    const isWorld = g.config && g.config.mapId === 'world';
    const mapTag = isWorld ? '🌍世界版' : '🇨🇳中国版';
    const stackTag = g.config.stackingEnabled !== false ? '🎒可带人' : '🚫不带人';
    const hintTag = g.config.routeHintsEnabled !== false ? '✨路线提示' : '🧠自己算步';

    $('badgeMode').textContent =
      app.mode === 'ONLINE'
        ? `${app.online.transport === 'P2P' ? '📲 房间' : '🏠 局域'} ${app.online.code}`
        : '📱 同机多人';
    $('badgeRound').textContent = isCompactMobileScreen()
      ? `${isWorld ? '🌍' : '🇨🇳'}R${g.round}·${g.config.targetScore}分·${g.config.stackingEnabled !== false ? '🎒' : '🚫'}${g.config.routeHintsEnabled !== false ? '✨' : '🧠'}`
      : `第 ${g.round} 回合`;
    $('badgeRules').textContent = `${mapTag} · ${stackTag} · ${hintTag}`;
    $('badgeGoal').textContent = `🏆 ${g.config.targetScore}分+终点`;
    const deckCnt = typeof g.deckCount === 'number' ? g.deckCount : g.deck.length;
    $('deckRemainingBadge').textContent = `牌堆余 ${deckCnt} 张`;
    if ($('publicTargetsHeading')) {
      $('publicTargetsHeading').textContent = `🎯 公共目标城市（${g.publicCards.length}张）`;
    }
    if ($('btnMobileDrawerTargets')) {
      $('btnMobileDrawerTargets').textContent = `🎯 目标卡(${g.publicCards.length})`;
    }

    renderScoreboard(g, curr);
    renderSecretCardPanel(g, curr);
    renderPublicCards(g);
    renderMobileTargetStrip(g);
    renderCollectedAlbum(g, curr);
    renderLogs(g);
    renderBoardDynamicLayers(g, curr);
    renderActionDock(g, curr);
    syncGoPickModal(g, curr);
    if (app.activeDrawerTab) renderMobileDrawerContent();
  }

  function buildScoreboardHtml(g, curr) {
    const onlineSeats = app.mode === 'ONLINE' && app.online.roomSnap ? app.online.roomSnap.seats : null;
    return g.players
      .map((p) => {
        const isTurn = curr && curr.id === p.id && g.status === 'PLAYING';
        const city = getCity(p.cityId, g);
        const seatMeta = onlineSeats ? onlineSeats.find((s) => s.id === p.id) : null;
        const isOffline = seatMeta && !seatMeta.isAI && !seatMeta.online;
        const isMineOnline = app.mode === 'ONLINE' && isMyOnlinePlayer(p.id);

        const tkHtml = ['red', 'yellow', 'blue', 'green', 'purple', 'wild']
          .filter((k) => (p.tickets[k] || 0) > 0)
          .map((k) => {
            const t = GameData.TICKET_TYPES[k];
            return `<span class="mini-tk" style="background:${t.color}" title="${t.name}">${k === 'wild' ? 'GO' : ''}${p.tickets[k]}</span>`;
          })
          .join('');

        return `
        <div class="player-row-card ${isTurn ? 'active-turn' : ''}" style="border-left-color:${safeColor(p.color)}">
          <div class="p-row-top">
            <div class="p-ident">
              <span>${safeAvatar(p.avatar)}</span>
              <span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</span>
              ${isMineOnline ? '<span class="mini-badge" style="background:#ffe8cc;color:#b85d00;">本机</span>' : ''}
              ${isTurn ? '<span class="p-turn-dot">行动中</span>' : ''}
              ${isOffline ? '<span class="mini-badge">⚪离线</span>' : ''}
            </div>
            <span class="p-score-badge">🏅 ${p.score} 分</span>
          </div>
          <div class="p-row-meta">
            <span>📍 ${city ? city.name : ''} · 已打卡 ${p.collectedCards.length} 城</span>
            <div class="p-mini-tickets">${tkHtml || '<span>无车票</span>'}</div>
          </div>
        </div>
      `;
      })
      .join('');
  }

  function renderScoreboard(g, curr) {
    $('playersScoreboard').innerHTML = buildScoreboardHtml(g, curr);
  }

  function getOnlineActiveOrNextViewer(g, curr) {
    if (curr && isMyOnlinePlayer(curr.id)) return curr;
    return getNextMyOnlinePlayer(g) || GameEngine.getPlayerById(g, app.online.myPlayerId);
  }

  function getSecretViewerPlayer(g, curr) {
    if (app.mode === 'ONLINE') {
      return getOnlineActiveOrNextViewer(g, curr);
    }
    return curr;
  }

  function buildRevealedSecretHtml(viewer, g, showExpandBtn) {
    const secretCity = getCity(viewer.secretCityId, g);
    if (!secretCity) return '';
    const totalIfArrive = viewer.score + secretCity.points;
    const gap = Math.max(0, g.config.targetScore - totalIfArrive);
    const ready = gap === 0;
    return `
      <div class="secret-revealed-card">
        <div class="secret-city-head">
          <span class="secret-city-title">${secretCity.icon} ${secretCity.name} <small style="font-size:12px;color:#876b46;">(${secretCity.province})</small></span>
          <span class="pts-medal">+${secretCity.points} 分</span>
        </div>
        <div style="font-size:11.8px;color:#7a5b2b;font-weight:700;">📍 ${secretCity.landmark}</div>
        <div class="secret-progress-tip ${ready ? 'ready-win' : ''}">
          ${
            ready
              ? `✅ 积分已满（公开 ${viewer.score} + 终点 ${secretCity.points} = ${totalIfArrive} 分）！前往【${secretCity.name}】即获胜！`
              : `📊 公开 ${viewer.score} 分 + 终点 ${secretCity.points} 分 = ${totalIfArrive}/${g.config.targetScore} 分（还需打卡 ${gap} 分）`
          }
        </div>
        ${
          showExpandBtn
            ? `<button type="button" id="btnOpenFullSecretCard" class="btn-small" style="width:100%;margin-top:6px;">🔍 放大查看终点大卡 & 地图定位</button>`
            : ''
        }
      </div>
    `;
  }

  function bindHoldToPeekEvents(btnElement) {
    if (!btnElement) return;
    btnElement.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      stopSecretPeek(false);
      app.peekingSecret = true;

      const onEnd = () => stopSecretPeek(true);
      const onVis = () => {
        if (document.hidden) stopSecretPeek(true);
      };
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      window.addEventListener('blur', onEnd);
      document.addEventListener('visibilitychange', onVis);

      activePeekCleanup = () => {
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        window.removeEventListener('blur', onEnd);
        document.removeEventListener('visibilitychange', onVis);
      };

      const g = app.game;
      if (!g) return;
      const curr = GameEngine.getCurrentPlayer(g);
      const viewer = getSecretViewerPlayer(g, curr);
      if (viewer && viewer.secretCityId) {
        const toast = $('mobileSecretToast');
        toast.innerHTML = buildRevealedSecretHtml(viewer, g, false);
        toast.classList.remove('hidden');
      }
      renderSecretCardPanel(g, curr);
      renderBoardDynamicLayers(g, curr);
    });
    btnElement.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function renderSecretCardPanel(g, curr) {
    const container = $('secretCardContainer');
    const viewer = getSecretViewerPlayer(g, curr);

    if (!viewer) {
      container.innerHTML = `<div class="secret-masked-box"><p>观战视角</p></div>`;
      return;
    }

    // 联机且本机有 2~7 位同屏玩家（如电脑B 3人同玩）：启用同屏防偷看保护！
    if (app.mode === 'ONLINE' && isOnlineMultiLocal(g) && g.status !== 'FINISHED') {
      const mine = getMyOnlinePlayers(g);
      if (curr && isMyOnlinePlayer(curr.id)) {
        $('secretOwnerTag').textContent = `${curr.name} 专属（本机同屏）`;
        if (!app.peekingSecret) {
          container.innerHTML = `
            <div class="secret-masked-box">
              <p>🖥️ 本机 ${mine.length} 人同屏防偷看已隐藏，请【${escapeHtml(curr.name)}】确认旁人未看后翻看：</p>
              <div style="display:flex;gap:6px;flex-direction:column;">
                <button type="button" id="btnOpenSecretModalOnlineMulti" class="btn-peek-secret">🎴 点击翻开【${escapeHtml(curr.name)}】终点大卡</button>
                <button type="button" id="btnHoldPeek" class="btn-small" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.3);">👁️ 或按住快速偷看一眼</button>
              </div>
            </div>
          `;
          $('btnOpenSecretModalOnlineMulti').addEventListener('click', () => {
            openSecretDrawModal(curr, true);
          });
          bindHoldToPeekEvents($('btnHoldPeek'));
          return;
        }
        container.innerHTML =
          buildRevealedSecretHtml(curr, g, false) ||
          `<div class="secret-masked-box"><p>保密中</p></div>`;
        return;
      }

      // 正在等待远端其他电脑/AI行动时，提供本机每位玩家的独立防偷看翻牌按钮
      $('secretOwnerTag').textContent = `本机 ${mine.length} 人防偷看`;
      container.innerHTML = `
        <div class="secret-masked-box">
          <p>🖥️ 本机 ${mine.length} 人同屏：点各自名字可私密翻看自己的终点底牌：</p>
          <div style="display:flex;gap:5px;flex-direction:column;">
            ${mine
              .map(
                (mp) =>
                  `<button type="button" class="btn-peek-secret" data-peek-my-seat="${escapeHtml(mp.id)}" style="padding:6px 10px;font-size:12px;">🎴 翻看【${escapeHtml(mp.name)}】终点卡</button>`
              )
              .join('')}
          </div>
        </div>
      `;
      container.querySelectorAll('button[data-peek-my-seat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const targetP = GameEngine.getPlayerById(g, btn.dataset.peekMySeat);
          if (targetP) openSecretDrawModal(targetP, true);
        });
      });
      return;
    }

    $('secretOwnerTag').textContent =
      app.mode === 'ONLINE' ? `${viewer.name} 的底牌` : `${viewer.name} 专属`;

    if (app.mode === 'LOCAL' && viewer.isAI && g.status !== 'FINISHED') {
      container.innerHTML = `
        <div class="secret-masked-box">
          <p>🤖 <strong>${escapeHtml(viewer.name)}</strong> 正在思考路线…<br/>AI 的秘密终点对所有人保密！</p>
        </div>
      `;
      return;
    }

    if (app.mode === 'LOCAL' && !app.peekingSecret && g.status !== 'FINISHED') {
      container.innerHTML = `
        <div class="secret-masked-box">
          <p>同机对战防偷看已隐藏，确认旁人未看屏幕后可翻看：</p>
          <div style="display:flex;gap:6px;flex-direction:column;">
            <button type="button" id="btnOpenSecretModalLocal" class="btn-peek-secret">🎴 点击翻开终点高清大卡</button>
            <button type="button" id="btnHoldPeek" class="btn-small" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.3);">👁️ 或按住快速偷看一眼</button>
          </div>
        </div>
      `;
      $('btnOpenSecretModalLocal').addEventListener('click', () => {
        const humanCount = g.players.filter((p) => !p.isAI).length;
        openSecretDrawModal(viewer, humanCount >= 2);
      });
      bindHoldToPeekEvents($('btnHoldPeek'));
      return;
    }

    container.innerHTML =
      buildRevealedSecretHtml(viewer, g, app.mode === 'ONLINE') ||
      `<div class="secret-masked-box"><p>保密中</p></div>`;

    if ($('btnOpenFullSecretCard')) {
      $('btnOpenFullSecretCard').addEventListener('click', () => {
        openSecretDrawModal(viewer, false);
      });
    }
  }

  function buildPublicCardsHtml(g) {
    const hintsOn = g.config.routeHintsEnabled !== false;
    const canAct = hintsOn && isLocalPlayerTurn() && g.turnPhase === 'MOVE';
    const fullReach = canAct ? app.fullTurnReachableMap : {};

    return g.publicCards
      .map((cid) => {
        const c = getCity(cid, g);
        if (!c) return '';
        const reachNow = Boolean(fullReach[cid]);
        const isNew = app.latestNewPublicCardId === cid;
        return `
        <div class="city-target-card ${reachNow ? 'reachable-now' : ''}" data-focus-city="${escapeHtml(c.id)}">
          <div class="ct-top">
            <div class="ct-name">
              <span>${c.icon}</span>
              <span>${c.name}</span>
              <span class="ct-prov">${c.province}</span>
              ${isNew ? '<span class="new-card-badge">🆕新抽卡</span>' : ''}
            </div>
            <span class="pts-medal">${c.points} 分</span>
          </div>
          <div class="ct-landmark">📍 ${c.landmark}</div>
          <div class="ct-fact">${escapeHtml(c.fact)}</div>
          ${reachNow ? `<span class="ct-reach-tag">✨ 本回合可直接抵达打卡！（点击规划）</span>` : ''}
        </div>
      `;
      })
      .join('');
  }

  function renderPublicCards(g) {
    $('publicCardsList').innerHTML = buildPublicCardsHtml(g);
  }

  function renderMobileTargetStrip(g) {
    const hintsOn = g.config.routeHintsEnabled !== false;
    const canAct = hintsOn && isLocalPlayerTurn() && g.turnPhase === 'MOVE';
    const fullReach = canAct ? app.fullTurnReachableMap : {};

    $('mobileTargetStrip').innerHTML = g.publicCards
      .map((cid) => {
        const c = getCity(cid, g);
        if (!c) return '';
        const reachNow = Boolean(fullReach[cid]);
        const isNew = app.latestNewPublicCardId === cid;
        return `
        <button type="button" class="m-target-chip ${reachNow ? 'reachable-now' : ''}" data-mobile-target="${escapeHtml(c.id)}">
          <span class="m-chip-name">${isNew ? '🆕' : '🎯'}${c.icon}${c.name}</span>
          <span class="m-chip-pts">+${c.points}</span>
        </button>
      `;
      })
      .join('');
  }

  function buildCollectedHtml(g, curr) {
    const viewer = app.mode === 'ONLINE' ? getOnlineActiveOrNextViewer(g, curr) || curr : curr;
    if (!viewer || viewer.collectedCards.length === 0) {
      return `<p class="hint-text" style="margin-top:4px;">暂未打卡公共目标城市，快沿着五色铁路出发吧！</p>`;
    }
    return viewer.collectedCards
      .map((cid) => {
        const c = getCity(cid, g);
        if (!c) return '';
        return `
        <div class="collected-mini-card" data-focus-city="${escapeHtml(cid)}">
          <span><strong>${c.icon} ${c.name}</strong> <small style="color:#857055">(${c.province})</small></span>
          <span class="pts-medal">+${c.points}分</span>
        </div>
      `;
      })
      .join('');
  }

  function renderCollectedAlbum(g, curr) {
    const viewer = app.mode === 'ONLINE' ? getOnlineActiveOrNextViewer(g, curr) || curr : curr;
    if (!viewer) return;
    $('collectedTitle').textContent = `📸 ${viewer.name} 的打卡相册 (${viewer.collectedCards.length})`;
    $('collectedCardsList').innerHTML = buildCollectedHtml(g, curr);
  }

  function buildLogsHtml(g) {
    return g.logs
      .slice()
      .reverse()
      .map((item) => {
        return `<div class="log-item log-${safeLogType(item.type)}"><small style="color:#9a8467">[R${item.round}]</small> ${escapeHtml(item.text)}</div>`;
      })
      .join('');
  }

  function renderLogs(g) {
    $('gameLogList').innerHTML = buildLogsHtml(g);
  }

  // ==================== 棋盘动态层渲染 ====================
  function renderBoardDynamicLayers(g, curr) {
    const pack = getActiveMapPack(g);
    const hintsOn = g.config.routeHintsEnabled !== false;
    const stackingOn = g.config.stackingEnabled !== false;
    const canMove = isLocalPlayerTurn() && g.turnPhase === 'MOVE';
    const endpoint = getPlanEndpointCityId();
    const remTickets = canMove ? getRemainingTicketsAfterPlan() : null;

    if (app.plannedSteps.length > 0) {
      $('previewRouteLayer').innerHTML = app.plannedSteps
        .map((st, idx) => {
          const routeObj = pack.ROUTES.find((r) => r.id === st.edgeId) || { from: st.from, to: st.to };
          const spec = buildRouteRenderSpec(routeObj, pack);
          const dest = pack.CITY_MAP[st.to];
          if (!dest) return '';
          const glowAndCore = spec.paths
            .map(
              (d) => `
              <path d="${d}" class="preview-route-glow" />
              <path d="${d}" class="preview-route-core" />
            `
            )
            .join('');
          return `
          ${glowAndCore}
          <g transform="translate(${dest.x}, ${dest.y - 22})">
            <circle cx="0" cy="0" r="10" fill="#FF4500" stroke="#FFF" stroke-width="2" />
            <text x="0" y="3.5" text-anchor="middle" font-size="11" font-weight="900" fill="#FFF">${idx + 1}</text>
          </g>
        `;
        })
        .join('');
    } else {
      $('previewRouteLayer').innerHTML = '';
    }

    const oneStepNeighbors = new Set();
    // 仅在开启「提示能走到哪 (hintsOn === true)」时才计算并显示可达城市发光圈！
    if (hintsOn && canMove && remTickets && app.plannedSteps.length < 12) {
      const blockedInPlan = {};
      if (curr && app.plannedSteps.length > 0) {
        blockedInPlan[curr.cityId] = true;
        for (let i = 0; i < app.plannedSteps.length - 1; i++) {
          blockedInPlan[app.plannedSteps[i].to] = true;
        }
      }
      (pack.ADJACENCY[endpoint] || []).forEach((e) => {
        if (blockedInPlan[e.to]) return;
        const cost = e.cost || 1;
        if ((remTickets[e.color] || 0) + (remTickets.wild || 0) >= cost) {
          oneStepNeighbors.add(e.to);
        }
      });
    }

    const publicSet = new Set(g.publicCards);
    const viewer = getSecretViewerPlayer(g, curr);
    const multiLocalOnline = isOnlineMultiLocal(g);
    const showSecretCityId =
      viewer &&
      ((app.mode === 'ONLINE' && !multiLocalOnline && viewer.secretCityId) ||
        (app.mode === 'ONLINE' && multiLocalOnline && app.peekingSecret && curr && isMyOnlinePlayer(curr.id)) ||
        (app.mode === 'LOCAL' && app.peekingSecret && !viewer.isAI) ||
        g.status === 'FINISHED')
        ? viewer.secretCityId
        : null;

    $('citiesLayer').innerHTML = pack.CITIES.map((c) => {
      const isStart = Boolean(c.isStart);
      const isPublic = publicSet.has(c.id);
      const isAdj = hintsOn && oneStepNeighbors.has(c.id);
      const isMultiReach =
        hintsOn && canMove && !isAdj && c.id !== endpoint && Boolean(app.reachableMap[c.id]);
      const isFocused = app.focusedCityId === c.id;

      const r = isStart ? 11.5 : isPublic ? 9.5 : 7.2;
      const fill = isStart ? '#E63946' : isPublic ? '#FFB703' : '#FFFDF7';
      const stroke = isStart ? '#FFF3B0' : isPublic ? '#B85D00' : '#5C4730';
      const labelW = c.name.length * 12.5 + (isStart ? 20 : 10);

      return `
        <g class="city-node" data-city="${c.id}" transform="translate(${c.x}, ${c.y})">
          <circle cx="0" cy="0" r="20" class="city-hit-area" />
          ${isAdj ? `<circle cx="0" cy="0" r="16" class="city-adjacent-halo" />` : ''}
          ${isMultiReach ? `<circle cx="0" cy="0" r="14" class="city-reachable-halo" />` : ''}
          ${
            isFocused
              ? `<circle cx="0" cy="0" r="24" fill="none" stroke="#FF2A55" stroke-width="4" stroke-dasharray="6,4" />`
              : ''
          }
          <circle cx="0" cy="0" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${isStart ? 3.2 : 2.6}" class="city-circle" />
          ${isStart ? `<text x="0" y="4" text-anchor="middle" font-size="11" fill="#FFF">★</text>` : ''}
          <rect x="${-labelW / 2}" y="${r + 3}" width="${labelW}" height="15" class="city-label-bg" />
          <text x="0" y="${r + 14.2}" class="city-label ${isStart ? 'is-start' : ''}">${isStart ? '★北京' : c.name}</text>
        </g>
      `;
    }).join('');

    const pinsHtml = [];
    if (app.showTargetPins) {
      g.publicCards.forEach((cid) => {
        const c = pack.CITY_MAP[cid];
        if (!c) return;
        const isNew = app.latestNewPublicCardId === cid;
        const prefix = isNew ? '🆕' : '🎯';
        const boxW = Math.max(68, c.name.length * 12 + 38);
        pinsHtml.push(`
          <g transform="translate(${c.x}, ${c.y - 22})" pointer-events="none">
            <g class="target-pin-bob">
              <rect x="${-boxW / 2}" y="-17" width="${boxW}" height="21" rx="10.5" fill="${isNew ? '#FF5722' : '#FF9800'}" stroke="#FFFFFF" stroke-width="2" />
              <polygon points="-5,4 5,4 0,11" fill="${isNew ? '#FF5722' : '#FF9800'}" />
              <text x="0" y="-2.5" text-anchor="middle" font-size="11" font-weight="900" fill="#FFFFFF">${prefix}${c.name}+${c.points}</text>
            </g>
          </g>
        `);
      });
    }

    if (showSecretCityId) {
      const sc = pack.CITY_MAP[showSecretCityId];
      if (sc) {
        const boxW = Math.max(84, sc.name.length * 12 + 50);
        pinsHtml.push(`
          <g transform="translate(${sc.x}, ${sc.y - 26})" pointer-events="none">
            <g class="target-pin-bob">
              <rect x="${-boxW / 2}" y="-18" width="${boxW}" height="22" rx="11" fill="#7B2CBF" stroke="#FFD166" stroke-width="2.2" />
              <polygon points="-5,4 5,4 0,11" fill="#7B2CBF" />
              <text x="0" y="-3" text-anchor="middle" font-size="11" font-weight="900" fill="#FFFFFF">🔒终点:${sc.name}+${sc.points}</text>
            </g>
          </g>
        `);
      }
    }
    $('targetPinsLayer').innerHTML = pinsHtml.join('');

    // 棋子渲染：允许带人时渲染垂直叠放层塔 (1..N)；不能带人时并排扇形散开不叠放！
    const meepleGroups = [];
    Object.keys(g.cityStacks).forEach((cid) => {
      const stack = g.cityStacks[cid];
      if (!stack || stack.length === 0) return;
      const city = pack.CITY_MAP[cid];
      if (!city) return;

      const orderedEntries = stack.map((pid, layerIdx) => ({ pid, layerIdx }));
      if (!stackingOn && curr && g.status === 'PLAYING') {
        orderedEntries.sort((a, b) => (a.pid === curr.id ? 1 : 0) - (b.pid === curr.id ? 1 : 0));
      }

      const tokensSvg = orderedEntries
        .map(({ pid, layerIdx }) => {
          const p = GameEngine.getPlayerById(g, pid);
          if (!p) return '';
          const isCurr = curr && curr.id === p.id && g.status === 'PLAYING';
          let ox = 16;
          let oy = -6 - layerIdx * 12;
          if (!stackingOn) {
            const slotIdx = (typeof p.index === 'number' ? p.index : layerIdx) % SIDE_BY_SIDE_OFFSETS.length;
            const pair = SIDE_BY_SIDE_OFFSETS[slotIdx];
            ox = pair[0];
            oy = pair[1];
          }
          return `
            <g transform="translate(${ox}, ${oy})">
              ${isCurr ? `<circle cx="0" cy="0" r="14.5" fill="none" stroke="#FFD166" stroke-width="3" />` : ''}
              <circle cx="0" cy="2" r="11.5" fill="rgba(0,0,0,0.22)" />
              <circle cx="0" cy="0" r="11.5" fill="${safeColor(p.color)}" stroke="#FFFFFF" stroke-width="2.4" />
              <text x="0" y="4" text-anchor="middle" font-size="12.5">${safeAvatar(p.avatar)}</text>
              ${
                stackingOn && stack.length > 1
                  ? `<circle cx="10" cy="-7" r="6" fill="#2F2418" />
                     <text x="10" y="-4" text-anchor="middle" font-size="8.5" font-weight="900" fill="#FFF">${layerIdx + 1}</text>`
                  : ''
              }
            </g>
          `;
        })
        .join('');

      meepleGroups.push(`
        <g class="meeple-stack" data-city="${cid}" transform="translate(${city.x}, ${city.y})" style="${stackingOn ? 'cursor:pointer' : 'pointer-events:none'}">
          ${tokensSvg}
        </g>
      `);
    });
    $('meeplesLayer').innerHTML = meepleGroups.join('');

    if ($('portalsLayer')) {
      $('portalsLayer').querySelectorAll('.atlantic-portal-pill').forEach((el) => {
        const isPortalReachable =
          hintsOn &&
          canMove &&
          ((el.dataset.from === endpoint && oneStepNeighbors.has(el.dataset.city)) ||
            Boolean(app.reachableMap[el.dataset.city]));
        el.classList.toggle('portal-reachable', isPortalReachable);
      });
    }

    updateBoardBanner(g, curr);
  }

  function updateBoardBanner(g, curr) {
    const banner = $('boardBanner');
    if (g.status === 'FINISHED') {
      const w = GameEngine.getPlayerById(g, g.winnerId);
      const sc = w ? getCity(w.secretCityId, g) : null;
      const byExhausted = g.winReason === 'DECK_EXHAUSTED' || (g.lastEvent && g.lastEvent.winReason === 'DECK_EXHAUSTED');
      banner.textContent = w
        ? byExhausted
          ? `🏆 公共城市卡已全部打卡完毕！恭喜 ${w.name} 以最高总分夺得总冠军！`
          : `🏆 恭喜 ${w.name} 抵达秘密终点【${sc ? sc.name : ''}】夺得总冠军！`
        : '🏆 游戏圆满结束！';
      return;
    }
    if (!curr) return;
    if (curr.isAI) {
      banner.textContent = `🤖 电脑旅伴【${curr.name}】正在规划路线…`;
      return;
    }
    if (app.mode === 'ONLINE' && !isMyOnlinePlayer(curr.id)) {
      banner.textContent = `⏳ 轮到其他设备上的【${curr.name}】行动中，请观察TA的路线`;
      return;
    }
    if (g.turnPhase === 'ROLL') {
      banner.textContent =
        app.mode === 'ONLINE' && isOnlineMultiLocal(g)
          ? `🎮 请本机【${curr.name}】操作：点击下方「掷骰抽 2 张车票」！`
          : `🎲 轮到【${curr.name}】：请点下方「投掷骰子抽车票」！`;
    } else if (g.turnPhase === 'PICK_GO') {
      banner.textContent = `🌈 抽到 GO! 万能骰，请挑选 ${g.pendingGoPicks} 张需要的车票卡！`;
    } else if (g.turnPhase === 'MOVE') {
      const hintsOn = g.config.routeHintsEnabled !== false;
      const currCityObj = getCity(curr.cityId, g);
      if (app.plannedSteps.length === 0) {
        banner.textContent = hintsOn
          ? `🚂 点击地图发光可达城市规划路线（可连走多步），或原地攒票`
          : `🧠 自己算步数模式：请看手牌颜色，从【${currCityObj ? currCityObj.name : ''}】一站一站点击相邻城市走！`;
      } else {
        const dest = getCity(getPlanEndpointCityId(), g);
        banner.textContent = `✨ 已选前往【${dest ? dest.name : ''}】(${app.plannedSteps.length}步)，可继续点下一站，或点「确认」出发！`;
      }
    }
  }

  function showBanner(msg) {
    $('boardBanner').textContent = msg;
  }

  // ==================== 底部操作船坞渲染 ====================
  function renderActionDock(g, curr) {
    if (!curr) return;
    const city = getCity(curr.cityId, g);
    const carriedIds = GameEngine.getCarriedPlayersAbove(g, curr.id);
    const carriedText =
      carriedIds.length > 0 ? `<span class="piggyback-hint">🎒 带走${carriedIds.length}人</span>` : '';

    $('dockPlayerInfo').innerHTML = `
      <div class="dock-avatar" style="border-color:${safeColor(curr.color)};background:${safeColor(curr.accent, '#FFF')}">
        ${safeAvatar(curr.avatar)}
      </div>
      <span class="dock-p-name" style="color:${safeColor(curr.color)}">${escapeHtml(curr.name)}</span>
      <span class="dock-p-loc">📍<strong>${city ? city.name : ''}</strong>·🏅${curr.score}</span>
      ${carriedText}
    `;

    const secretInline = $('dockSecretInline');
    const viewer = getSecretViewerPlayer(g, curr);
    const multiLocalOnline = isOnlineMultiLocal(g);
    if (app.mode === 'ONLINE' && !multiLocalOnline && viewer && viewer.secretCityId) {
      const sc = getCity(viewer.secretCityId, g);
      if (sc) {
        secretInline.innerHTML = `<button type="button" id="btnMobileLocateSecret" class="btn-inline-secret-own">🎴终点:${sc.name}(+${sc.points})</button>`;
        $('btnMobileLocateSecret').addEventListener('click', () => openSecretDrawModal(viewer, false));
      } else {
        secretInline.innerHTML = '';
      }
    } else if (
      ((app.mode === 'LOCAL' && curr && !curr.isAI) ||
        (app.mode === 'ONLINE' && multiLocalOnline)) &&
      g.status === 'PLAYING'
    ) {
      if (!$('btnMobileOpenSecretModal')) {
        secretInline.innerHTML = `<button type="button" id="btnMobileOpenSecretModal" class="btn-inline-peek">🎴 翻看终点卡</button>`;
        $('btnMobileOpenSecretModal').addEventListener('click', () => {
          if (!app.game) return;
          const nowCurr = GameEngine.getCurrentPlayer(app.game);
          if (app.mode === 'ONLINE') {
            if (isOnlineMultiLocal(app.game) && (!nowCurr || !isMyOnlinePlayer(nowCurr.id))) {
              openMultiLocalSecretChooserModal(getMyOnlinePlayers(app.game));
              return;
            }
            const targetP =
              nowCurr && isMyOnlinePlayer(nowCurr.id)
                ? nowCurr
                : getNextMyOnlinePlayer(app.game);
            if (targetP) openSecretDrawModal(targetP, isOnlineMultiLocal(app.game));
            return;
          }
          if (!nowCurr || nowCurr.isAI) return;
          const humanCount = app.game.players.filter((p) => !p.isAI).length;
          openSecretDrawModal(nowCurr, humanCount >= 2);
        });
      }
    } else {
      secretInline.innerHTML = '';
    }

    const routeChain = [city ? city.name : curr.cityId]
      .concat(
        app.plannedSteps.map((s) => {
          const dc = getCity(s.to, g);
          return dc ? dc.name : s.to;
        })
      )
      .join(' → ');
    const hintsOn = g.config.routeHintsEnabled !== false;

    $('dockRoutePreview').textContent =
      g.turnPhase === 'MOVE'
        ? app.plannedSteps.length > 0
          ? `🚂 拟行进路线：${routeChain}`
          : hintsOn
          ? '💡 点击地图发光城市可连续走多步，也可原地攒票'
          : '🧠 自己算步数：请对照手牌颜色一站一站点击相邻城市'
        : '';

    const mobRoute = $('mobileRoutePreview');
    if (g.turnPhase === 'MOVE' && app.plannedSteps.length > 0) {
      mobRoute.textContent = `🚂 路线：${routeChain}`;
      mobRoute.classList.remove('hidden');
    } else {
      mobRoute.classList.add('hidden');
    }

    const spentCounts = { red: 0, yellow: 0, blue: 0, green: 0, purple: 0, wild: 0 };
    app.plannedSteps.forEach((s) => {
      getStepTicketsList(s).forEach((tk) => {
        spentCounts[tk] = (spentCounts[tk] || 0) + 1;
      });
    });

    const mySeat = app.mode === 'ONLINE' ? getOnlineActiveOrNextViewer(g, curr) : null;
    const ticketOwner = mySeat || curr;
    const showGainHighlight =
      app.justGainedTickets &&
      app.justGainedTickets.playerId === ticketOwner.id &&
      app.plannedSteps.length === 0 &&
      (g.turnPhase === 'MOVE' || g.turnPhase === 'PICK_GO');

    $('dockTickets').innerHTML = ['red', 'yellow', 'blue', 'green', 'purple', 'wild']
      .map((k) => {
        const t = GameData.TICKET_TYPES[k];
        const total = ticketOwner.tickets[k] || 0;
        const spent = ticketOwner.id === curr.id ? spentCounts[k] || 0 : 0;
        const left = total - spent;
        const gained = showGainHighlight ? app.justGainedTickets.counts[k] || 0 : 0;
        return `
        <div class="ticket-card ${total > 0 ? 'has-ticket' : 'zero'} ${gained > 0 ? 'just-gained' : ''}"
             style="background:${t.lightBg};border-color:${t.color};color:${t.border}"
             title="${t.name}">
          ${gained > 0 ? `<span class="ticket-gained-badge">+${gained}</span>` : ''}
          ${spent > 0 ? `<span class="ticket-spent-badge">-${spent}</span>` : ''}
          <span class="ticket-symbol" style="color:${t.color}">${t.symbol}</span>
          <span class="ticket-label">${k === 'wild' ? 'GO万能' : t.shortName}</span>
          <span class="ticket-count">${left}</span>
        </div>
      `;
      })
      .join('');

    const controls = $('dockControls');
    const diceHtml = renderDiceBoxes(g.lastDice);
    const busy = app.rollingAnim || app.onlineActionPending;

    if (g.status === 'FINISHED') {
      controls.innerHTML = `<button type="button" id="btnShowVictory" class="btn-primary">🏆 查看夺冠榜</button>`;
      $('btnShowVictory').addEventListener('click', () => openVictoryModal(g));
      return;
    }

    if (!isLocalPlayerTurn()) {
      controls.innerHTML = `
        ${diceHtml}
        <span style="font-size:12.5px;font-weight:800;color:#7b6952;">
          ${curr.isAI ? '🤖 AI思考中…' : `等待 ${escapeHtml(curr.name)}…`}
        </span>
      `;
      return;
    }

    if (g.turnPhase === 'ROLL') {
      controls.innerHTML = `
        ${diceHtml}
        <button type="button" id="btnRollDice" class="btn-primary" ${busy ? 'disabled' : ''}>
          🎲 掷骰抽 2 张车票
        </button>
      `;
      $('btnRollDice').addEventListener('click', triggerRollDice);
    } else if (g.turnPhase === 'PICK_GO') {
      if (app.goTrayMinimized) {
        const pickBtns = ['red', 'yellow', 'blue', 'green', 'purple']
          .map((c) => {
            const t = GameData.TICKET_TYPES[c];
            return `<button type="button" class="btn-color-pick" style="background:${t.color}" data-pick-go="${c}" ${busy ? 'disabled' : ''}>+${t.shortName}</button>`;
          })
          .join('');
        controls.innerHTML = `<div class="go-pick-bar"><span style="font-size:12px;font-weight:900;">🌈选票:</span>${pickBtns}</div>`;
        controls.querySelectorAll('button[data-pick-go]').forEach((b) => {
          b.addEventListener('click', () => triggerPickGo(b.dataset.pickGo));
        });
      } else {
        controls.innerHTML = `
          ${diceHtml}
          <span style="font-size:12px;font-weight:800;color:#6a359c;">👆 看地图选上方色卡</span>
        `;
      }
    } else if (g.turnPhase === 'MOVE') {
      controls.innerHTML = `
        ${diceHtml}
        <div class="move-btns">
          ${
            app.plannedSteps.length > 0
              ? `<button type="button" id="btnUndoStep" class="btn-small" ${busy ? 'disabled' : ''}>↩️退一步</button>
                 <button type="button" id="btnResetPlan" class="btn-small" ${busy ? 'disabled' : ''}>🔄重选</button>
                 <button type="button" id="btnConfirmMove" class="btn-green" ${busy ? 'disabled' : ''}>🚂 确认 (${app.plannedSteps.length}步)</button>`
              : `<button type="button" id="btnStayPut" class="btn-accent" ${busy ? 'disabled' : ''}>🛑 原地停留攒票</button>`
          }
        </div>
      `;

      if (app.plannedSteps.length > 0) {
        $('btnUndoStep').addEventListener('click', () => {
          if (app.onlineActionPending) return;
          app.plannedSteps.pop();
          recomputeReachableForActive();
          renderAllGameUI();
        });
        $('btnResetPlan').addEventListener('click', () => {
          if (app.onlineActionPending) return;
          app.plannedSteps = [];
          recomputeReachableForActive();
          renderAllGameUI();
        });
        $('btnConfirmMove').addEventListener('click', () => triggerCommitMove(app.plannedSteps.slice()));
      } else {
        $('btnStayPut').addEventListener('click', () => triggerCommitMove([]));
      }
    }
  }

  function renderDiceBoxes(lastDice) {
    const faces = lastDice || [null, null];
    return `
      <div class="dice-pair">
        ${faces
          .map((f) => {
            if (!f || !hasTicketType(f)) {
              return `<div class="die-box ${app.rollingAnim ? 'rolling' : ''}" style="color:#9e8b70">🎲</div>`;
            }
            const t = GameData.TICKET_TYPES[f];
            return `
              <div class="die-box ${app.rollingAnim ? 'rolling' : ''}"
                   style="background:${t.lightBg};border-color:${t.color};color:${t.color}">
                <span>${t.symbol}</span>
                <small style="font-size:9px">${f === 'wild' ? '万能' : t.shortName}</small>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  // ==================== 玩家动作提交 ====================
  function triggerRollDice() {
    if (!isLocalPlayerTurn() || app.rollingAnim || app.onlineActionPending) return;
    if (!app.game || app.game.turnPhase !== 'ROLL') return;

    app.rollingAnim = true;
    SoundFX.diceRoll();
    renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));

    app.rollTimer = setTimeout(async () => {
      app.rollTimer = null;
      app.rollingAnim = false;
      if (!app.game || !isLocalPlayerTurn() || app.game.turnPhase !== 'ROLL') {
        if (app.game) renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
        return;
      }

      if (app.mode === 'ONLINE') {
        lockOnlineAction();
        renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
        const res = await sendOnlineAction({ action: 'ROLL_DICE' });
        if (!res || !res.ok) {
          unlockOnlineAction();
          if (app.game) renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
        }
      } else {
        const curr = GameEngine.getCurrentPlayer(app.game);
        GameEngine.rollDice(app.game, curr.id);
        app.plannedSteps = [];
        recomputeReachableForActive();
        handleIncomingGameEvents(app.game);
        renderAllGameUI();
      }
    }, 340);
  }

  async function triggerPickGo(color) {
    if (!isLocalPlayerTurn() || app.onlineActionPending) return;
    SoundFX.stepClick();
    if (app.mode === 'ONLINE') {
      lockOnlineAction();
      renderAllGameUI();
      const res = await sendOnlineAction({ action: 'PICK_GO', color });
      if (!res || !res.ok) {
        unlockOnlineAction();
        if (app.game) renderAllGameUI();
      }
    } else {
      const curr = GameEngine.getCurrentPlayer(app.game);
      GameEngine.pickGoTicket(app.game, curr.id, color);
      recomputeReachableForActive();
      handleIncomingGameEvents(app.game);
      renderAllGameUI();
    }
  }

  async function triggerCommitMove(steps) {
    if (!isLocalPlayerTurn() || app.onlineActionPending) return;
    stopSecretPeek(false);
    hideTicketDrawOverlay();
    $('cityTooltip').classList.add('hidden');

    if (app.mode === 'ONLINE') {
      lockOnlineAction();
      renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
      const res = await sendOnlineAction({ action: 'COMMIT_MOVE', steps });
      if (!res || !res.ok) {
        unlockOnlineAction();
        if (app.game) renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
        return;
      }
    } else {
      app.plannedSteps = [];
      app.justGainedTickets = null;
      const curr = GameEngine.getCurrentPlayer(app.game);
      GameEngine.commitMove(app.game, curr.id, steps);
      recomputeReachableForActive();
      handleIncomingGameEvents(app.game);
      renderAllGameUI();
      if (!isBlockingTurnModalOpen()) {
        maybePromptPassPhone();
        maybePromptInitialSecretCardLocal();
        scheduleLocalAIIfNeeded();
      }
    }
  }

  function scheduleLocalAIIfNeeded() {
    if (app.mode !== 'LOCAL' || !app.game || app.game.status !== 'PLAYING') return;
    if (isBlockingTurnModalOpen()) return;
    if (app.aiTimer) clearTimeout(app.aiTimer);

    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr || !curr.isAI) return;

    app.aiTimer = setTimeout(() => {
      app.aiTimer = null;
      if (!app.game || app.game.status !== 'PLAYING' || isBlockingTurnModalOpen()) return;
      const p = GameEngine.getCurrentPlayer(app.game);
      if (!p || !p.isAI) return;

      if (app.game.turnPhase === 'ROLL') {
        SoundFX.diceRoll();
        GameEngine.rollDice(app.game, p.id);
        handleIncomingGameEvents(app.game);
        renderAllGameUI();
        scheduleLocalAIIfNeeded();
      } else if (app.game.turnPhase === 'PICK_GO') {
        const col = GameAI.decideGoColor(app.game, p);
        GameEngine.pickGoTicket(app.game, p.id, col);
        handleIncomingGameEvents(app.game);
        renderAllGameUI();
        scheduleLocalAIIfNeeded();
      } else if (app.game.turnPhase === 'MOVE') {
        const steps = GameAI.decideMoveSteps(app.game, p);
        GameEngine.commitMove(app.game, p.id, steps);
        recomputeReachableForActive();
        handleIncomingGameEvents(app.game);
        renderAllGameUI();
        if (!isBlockingTurnModalOpen()) {
          maybePromptPassPhone();
          maybePromptInitialSecretCardLocal();
          scheduleLocalAIIfNeeded();
        }
      }
    }, 900);
  }

  // ==================== 事件反馈（抽车票揭晓浮层、打卡+新抽公共卡双展示、夺冠弹窗） ====================
  function handleIncomingGameEvents(g) {
    const ev = g.lastEvent;
    if (!ev || !ev.ts || ev.ts === app.lastHandledEventTs) return;
    app.lastHandledEventTs = ev.ts;

    if (ev.type === 'DICE_ROLLED') {
      app.goTrayMinimized = false;
      const roller = GameEngine.getPlayerById(g, ev.playerId);
      const counts = { red: 0, yellow: 0, blue: 0, green: 0, purple: 0, wild: 0 };
      (ev.dice || []).forEach((f) => {
        if (f && !(f === 'wild' && g.config.goRule === 'pick')) {
          counts[f] = (counts[f] || 0) + 1;
        }
      });
      app.justGainedTickets = { playerId: ev.playerId, counts };
      if (roller) {
        showTicketDrawOverlay(roller.name, ev.dice, g.config.goRule);
      }
      return;
    }

    if (ev.type === 'GO_PICKED') {
      if (!app.justGainedTickets || app.justGainedTickets.playerId !== ev.playerId) {
        app.justGainedTickets = {
          playerId: ev.playerId,
          counts: { red: 0, yellow: 0, blue: 0, green: 0, purple: 0, wild: 0 }
        };
      }
      if (ev.chosenColor) {
        app.justGainedTickets.counts[ev.chosenColor] =
          (app.justGainedTickets.counts[ev.chosenColor] || 0) + 1;
      }
      return;
    }

    if (ev.type === 'MOVE_COMPLETED' || ev.type === 'GAME_WON') {
      app.justGainedTickets = null;
      hideTicketDrawOverlay();
      if (ev.newPublicCardId) {
        app.latestNewPublicCardId = ev.newPublicCardId;
      }

      if (ev.carriedIds && ev.carriedIds.length > 0) {
        SoundFX.piggyback();
      } else if (ev.steps && ev.steps.length > 0) {
        SoundFX.trainMove(ev.steps.length);
      }

      if (ev.checkedInCardId && !ev.won) {
        SoundFX.checkIn();
        const checker = GameEngine.getPlayerById(g, ev.playerId);
        const seatMeta =
          app.mode === 'ONLINE' && app.online.roomSnap && Array.isArray(app.online.roomSnap.seats)
            ? app.online.roomSnap.seats.find((s) => s.id === ev.playerId)
            : null;
        const isRobot = Boolean((checker && checker.isAI) || (seatMeta && seatMeta.isAI));
        if (isRobot) {
          showAiCheckinTopToast(checker, ev.checkedInCardId, ev.newPublicCardId);
        } else {
          openCheckinPostcard(ev.playerId, ev.checkedInCardId, ev.newPublicCardId);
        }
      }

      if (ev.won || g.status === 'FINISHED') {
        SoundFX.victory();
        openVictoryModal(g);
      }
    }
  }

  function openCheckinPostcard(playerId, cityId, newPublicCardId) {
    const player = GameEngine.getPlayerById(app.game, playerId);
    const city = getCity(cityId, app.game);
    if (!city || !player) return;

    const newCity = newPublicCardId ? getCity(newPublicCardId, app.game) : null;
    const newCardHtml = newCity
      ? `
        <div class="new-public-drawn-box">
          <div style="font-weight:900;margin-bottom:3px;">🃏 牌堆新翻出的公共目标城市卡：</div>
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span style="font-size:14.5px;font-weight:900;">${newCity.icon} ${newCity.name} <small style="color:#5c7c9c;">(${newCity.province} · ${newCity.landmark})</small></span>
            <span class="pts-medal">+${newCity.points} 分</span>
          </div>
        </div>
      `
      : '';

    $('checkinModalBody').innerHTML = `
      <div class="postcard-icon">${city.icon}</div>
      <div class="postcard-title">${city.name} <span class="pts-medal">+${city.points} 分</span></div>
      <div class="postcard-landmark">${city.province} · ${city.landmark}</div>
      <p style="font-size:13px;font-weight:800;color:${safeColor(player.color)};margin-bottom:8px;">
        🎉 ${escapeHtml(player.name)} 成功拿下该城市卡，累计公开积分 ${player.score} 分！
      </p>
      <div class="postcard-fact">${escapeHtml(city.fact)}</div>
      ${newCardHtml}
    `;
    $('checkinModal').classList.remove('hidden');
  }

  function openVictoryModal(g) {
    const winner = GameEngine.getPlayerById(g, g.winnerId);
    if (!winner) return;
    const secretCity = getCity(winner.secretCityId, g);
    const winnerTotal = winner.score + (secretCity ? secretCity.points : 0);

    const sorted = g.players.slice().sort((a, b) => {
      if (a.id === g.winnerId) return -1;
      if (b.id === g.winnerId) return 1;
      const aSc = a.score + (getCity(a.secretCityId, g)?.points || 0);
      const bSc = b.score + (getCity(b.secretCityId, g)?.points || 0);
      return bSc - aSc;
    });

    const rowsHtml = sorted
      .map((p, idx) => {
        const sc = getCity(p.secretCityId, g);
        const total = p.score + (sc ? sc.points : 0);
        const isWin = p.id === g.winnerId;
        return `
        <div class="standing-row ${isWin ? 'winner-row' : ''}">
          <div>
            <strong>${isWin ? '👑 冠军' : `#${idx + 1}`} ${safeAvatar(p.avatar)} ${escapeHtml(p.name)}</strong>
            <div style="font-size:11.8px;color:#786348;margin-top:2px;">
              终点：${sc ? `${sc.icon}${sc.name}(+${sc.points})` : '保密'} ｜ 打卡 ${p.collectedCards.length} 城 ｜ 足迹 ${p.visitedCities.length} 站
            </div>
          </div>
          <span class="pts-medal">共 ${total} 分</span>
        </div>
      `;
      })
      .join('');

    const isOnlineGuest = app.mode === 'ONLINE' && !isOnlineHost();

    const isDeckExhaustedWin =
      g.winReason === 'DECK_EXHAUSTED' || (g.lastEvent && g.lastEvent.winReason === 'DECK_EXHAUSTED');

    $('victoryModalBody').innerHTML = `
      <div style="font-size:44px;">🏆🎉</div>
      <h2 style="font-size:21px;color:#b8321a;margin:4px 0;">
        恭喜 ${escapeHtml(winner.name)} 荣膺“山河大旅行家”！
      </h2>
      <p style="font-size:13px;color:#665138;">
        ${
          isDeckExhaustedWin
            ? `${g.config && g.config.mapId === 'world' ? '全球' : '全国'}公共城市卡已全部游历完毕，含秘密终点卡 <strong>${secretCity ? `${secretCity.icon} ${secretCity.name}` : ''}</strong> 总积分 <strong>${winnerTotal} 分</strong> 全场最高！`
            : `抵达秘密终点 <strong>${secretCity ? `${secretCity.icon} ${secretCity.name}` : ''}</strong>，总分 <strong>${winnerTotal} 分</strong>！`
        }
      </p>
      <div class="victory-standings">${rowsHtml}</div>
      ${isOnlineGuest ? '<p class="hint-text" style="margin-bottom:8px;">⏳ 等待房主开启下一局，或点击下方退出房间</p>' : ''}
    `;

    $('btnPlayAgain').classList.toggle('hidden', Boolean(isOnlineGuest));
    $('btnVictoryLobby').textContent = isOnlineGuest ? '🚪 退出房间' : '🏠 返回大厅';

    $('secretDrawModal').classList.add('hidden');
    $('goPickModal').classList.add('hidden');
    $('passPhoneModal').classList.add('hidden');
    $('checkinModal').classList.add('hidden');
    $('victoryModal').classList.remove('hidden');
  }

  // ==================== 地图缩放、iPhone 防抖触控与双指世界锚点捏合（动态适配世界/中国版图尺寸） ====================
  function getBoardViewDims() {
    const pack = getActiveMapPack();
    return {
      vw: pack.viewWidth || 1280,
      vh: pack.viewHeight || 900,
      maxScale: pack.id === 'world' ? 5.2 : 4.0
    };
  }

  function clampCamera() {
    const { vw, vh, maxScale } = getBoardViewDims();
    const s = Math.max(0.85, Math.min(maxScale, app.camera.scale));
    app.camera.scale = s;
    const maxPanX = vw * s * 0.65;
    const maxPanY = vh * s * 0.65;
    app.camera.tx = Math.max(vw - vw * s - maxPanX, Math.min(maxPanX, app.camera.tx));
    app.camera.ty = Math.max(vh - vh * s - maxPanY, Math.min(maxPanY, app.camera.ty));
  }

  function applyCameraTransform() {
    clampCamera();
    const { scale, tx, ty } = app.camera;
    $('mapZoomGroup').setAttribute(
      'transform',
      `translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${scale.toFixed(3)})`
    );
  }

  function resetMapCamera() {
    app.camera.scale = 1;
    app.camera.tx = 0;
    app.camera.ty = 0;
    applyCameraTransform();
  }

  function zoomMapAroundSvgPoint(factor, svgX, svgY) {
    const { maxScale } = getBoardViewDims();
    const prev = app.camera.scale;
    const next = Math.max(0.85, Math.min(maxScale, prev * factor));
    app.camera.tx = svgX - ((svgX - app.camera.tx) / prev) * next;
    app.camera.ty = svgY - ((svgY - app.camera.ty) / prev) * next;
    app.camera.scale = next;
    applyCameraTransform();
  }

  function panToCity(cityId, targetScale) {
    const city = getCity(cityId);
    if (!city) return;
    const { vw, vh } = getBoardViewDims();
    const s = targetScale || Math.max(app.camera.scale, isCompactMobileScreen() ? 1.85 : 1.35);
    app.camera.scale = s;
    app.camera.tx = vw / 2 - city.x * s;
    app.camera.ty = vh / 2 - city.y * s;
    applyCameraTransform();
    focusCityOnMap(cityId);
  }

  function clientToSvgCoords(clientX, clientY) {
    const { vw, vh } = getBoardViewDims();
    const svg = $('boardSvg');
    const rect = svg.getBoundingClientRect();
    const scaleX = vw / Math.max(1, rect.width);
    const scaleY = vh / Math.max(1, rect.height);
    const s = Math.max(scaleX, scaleY);
    const renderedW = vw / s;
    const renderedH = vh / s;
    const offsetX = (rect.width - renderedW) / 2;
    const offsetY = (rect.height - renderedH) / 2;
    return {
      x: (clientX - rect.left - offsetX) * s,
      y: (clientY - rect.top - offsetY) * s,
      ratio: s
    };
  }

  function showCityTooltip(city) {
    const tt = $('cityTooltip');
    tt.innerHTML = `
      <div class="tt-head">
        <span class="tt-title">${city.icon} ${city.name} <small style="font-size:11px;color:#8a7254;">(${city.province})</small></span>
        <span class="pts-medal">${city.isStart ? '起点 ★' : `${city.points} 分`}</span>
      </div>
      <div class="tt-landmark">📍 ${city.landmark}</div>
      <div class="tt-fact">${escapeHtml(city.fact)}</div>
    `;
    tt.classList.remove('hidden');

    if (app.tooltipTimer) clearTimeout(app.tooltipTimer);
    if (isCompactMobileScreen()) {
      app.tooltipTimer = setTimeout(() => {
        tt.classList.add('hidden');
      }, 4200);
    }
  }

  function focusCityOnMap(cityId) {
    const city = getCity(cityId);
    if (!city) return;
    app.focusedCityId = cityId;
    showCityTooltip(city);
    if (app.game) renderBoardDynamicLayers(app.game, GameEngine.getCurrentPlayer(app.game));
    setTimeout(() => {
      if (app.focusedCityId === cityId) {
        app.focusedCityId = null;
        if (app.game) renderBoardDynamicLayers(app.game, GameEngine.getCurrentPlayer(app.game));
      }
    }, 2600);
  }

  function bindMapInteractions() {
    const viewport = $('mapViewport');

    $('boardSvg').addEventListener('click', (e) => {
      if (app.camera.moved || Date.now() - app.camera.lastDragEndAt < 80) return;
      const node = e.target.closest('[data-city]');
      if (node) {
        onCityClicked(node.dataset.city);
      } else {
        $('cityTooltip').classList.add('hidden');
      }
    });

    $('boardSvg').addEventListener('mouseover', (e) => {
      if (isCompactMobileScreen()) return;
      const node = e.target.closest('.city-node[data-city]');
      if (node) {
        const c = getCity(node.dataset.city);
        if (c) showCityTooltip(c);
      }
    });

    viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const pt = clientToSvgCoords(e.clientX, e.clientY);
        zoomMapAroundSvgPoint(e.deltaY < 0 ? 1.15 : 0.87, pt.x, pt.y);
      },
      { passive: false }
    );

    viewport.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target.closest('.map-controls, button')) return;
      app.camera.dragging = true;
      app.camera.moved = false;
      app.camera.startX = e.clientX;
      app.camera.startY = e.clientY;
      viewport.classList.add('dragging');
    });

    window.addEventListener('mousemove', (e) => {
      if (!app.camera.dragging) return;
      const dx = e.clientX - app.camera.startX;
      const dy = e.clientY - app.camera.startY;
      if (!app.camera.moved && Math.hypot(dx, dy) <= 5) return;
      app.camera.moved = true;
      const pt = clientToSvgCoords(e.clientX, e.clientY);
      app.camera.tx += dx * pt.ratio;
      app.camera.ty += dy * pt.ratio;
      app.camera.startX = e.clientX;
      app.camera.startY = e.clientY;
      applyCameraTransform();
    });

    window.addEventListener('mouseup', () => {
      if (app.camera.dragging) {
        if (app.camera.moved) app.camera.lastDragEndAt = Date.now();
        app.camera.dragging = false;
        app.camera.moved = false;
        viewport.classList.remove('dragging');
      }
    });

    let touchOriginX = 0;
    let touchOriginY = 0;

    viewport.addEventListener(
      'touchstart',
      (e) => {
        if (e.target.closest('.map-controls, button')) return;
        if (e.touches.length === 1) {
          app.camera.pinching = false;
          app.camera.dragging = true;
          app.camera.moved = false;
          touchOriginX = e.touches[0].clientX;
          touchOriginY = e.touches[0].clientY;
          app.camera.startX = touchOriginX;
          app.camera.startY = touchOriginY;
        } else if (e.touches.length === 2) {
          app.camera.dragging = false;
          app.camera.pinching = true;
          app.camera.moved = true;
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          app.camera.pinchStartDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
          app.camera.pinchStartScale = app.camera.scale;
          const mid = clientToSvgCoords((t0.clientX + t1.clientX) / 2, (t0.clientY + t1.clientY) / 2);
          app.camera.pinchWorldX = (mid.x - app.camera.tx) / app.camera.scale;
          app.camera.pinchWorldY = (mid.y - app.camera.ty) / app.camera.scale;
        }
      },
      { passive: true }
    );

    viewport.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 1 && app.camera.dragging && !app.camera.pinching) {
          const cx = e.touches[0].clientX;
          const cy = e.touches[0].clientY;
          if (!app.camera.moved) {
            if (Math.hypot(cx - touchOriginX, cy - touchOriginY) <= 9) {
              return;
            }
            app.camera.moved = true;
            app.camera.startX = cx;
            app.camera.startY = cy;
          }
          e.preventDefault();
          const pt = clientToSvgCoords(cx, cy);
          app.camera.tx += (cx - app.camera.startX) * pt.ratio;
          app.camera.ty += (cy - app.camera.startY) * pt.ratio;
          app.camera.startX = cx;
          app.camera.startY = cy;
          applyCameraTransform();
        } else if (e.touches.length === 2 && app.camera.pinching) {
          e.preventDefault();
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
          const { maxScale } = getBoardViewDims();
          const desiredScale = Math.max(
            0.85,
            Math.min(maxScale, app.camera.pinchStartScale * (dist / app.camera.pinchStartDist))
          );
          const curMid = clientToSvgCoords((t0.clientX + t1.clientX) / 2, (t0.clientY + t1.clientY) / 2);
          app.camera.scale = desiredScale;
          app.camera.tx = curMid.x - app.camera.pinchWorldX * desiredScale;
          app.camera.ty = curMid.y - app.camera.pinchWorldY * desiredScale;
          applyCameraTransform();
        }
      },
      { passive: false }
    );

    const onTouchEndOrCancel = (e) => {
      if (!e.touches || e.touches.length === 0) {
        if (app.camera.moved) app.camera.lastDragEndAt = Date.now();
        app.camera.dragging = false;
        app.camera.pinching = false;
        app.camera.moved = false;
      } else if (e.touches.length === 1) {
        app.camera.pinching = false;
        app.camera.dragging = true;
        app.camera.startX = e.touches[0].clientX;
        app.camera.startY = e.touches[0].clientY;
      }
    };
    viewport.addEventListener('touchend', onTouchEndOrCancel);
    viewport.addEventListener('touchcancel', onTouchEndOrCancel);

    $('btnLocateMe').addEventListener('click', () => {
      if (!app.game) return;
      const curr = GameEngine.getCurrentPlayer(app.game);
      const viewer =
        app.mode === 'ONLINE' ? getOnlineActiveOrNextViewer(app.game, curr) || curr : curr;
      if (viewer) panToCity(viewer.cityId, isCompactMobileScreen() ? 1.85 : 1.4);
    });

    $('btnZoomIn').addEventListener('click', () => {
      const { vw, vh } = getBoardViewDims();
      zoomMapAroundSvgPoint(1.25, vw / 2, vh / 2);
    });
    $('btnZoomOut').addEventListener('click', () => {
      const { vw, vh } = getBoardViewDims();
      zoomMapAroundSvgPoint(0.8, vw / 2, vh / 2);
    });
    $('btnZoomReset').addEventListener('click', resetMapCamera);

    // 点击公共目标卡：在智能提示模式下直接帮玩家连线规划；在自己算步数模式下仅定位展示城市位置，不自动算路！
    $('mobileTargetStrip').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-mobile-target]');
      if (!chip) return;
      const cid = chip.dataset.mobileTarget;
      panToCity(cid, 1.75);
      if (
        app.game &&
        app.game.config.routeHintsEnabled !== false &&
        isLocalPlayerTurn() &&
        app.game.turnPhase === 'MOVE'
      ) {
        onCityClicked(cid);
      }
    });

    $('publicCardsList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-focus-city]');
      if (!card) return;
      const cid = card.dataset.focusCity;
      focusCityOnMap(cid);
      if (
        app.game &&
        app.game.config.routeHintsEnabled !== false &&
        isLocalPlayerTurn() &&
        app.game.turnPhase === 'MOVE'
      ) {
        onCityClicked(cid);
      }
    });

    $('collectedCardsList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-focus-city]');
      if (card) focusCityOnMap(card.dataset.focusCity);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !$('gameScreen').classList.contains('hidden')) {
        if (isAnyModalOrDrawerOpen()) return;
        if (
          document.activeElement &&
          ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement.tagName)
        ) {
          return;
        }
        if (isLocalPlayerTurn() && app.game && app.game.turnPhase === 'ROLL') {
          e.preventDefault();
          triggerRollDice();
        }
      }
    });
  }

  // ==================== 手机底部抽屉面板 ====================
  function bindMobileDrawers() {
    document.querySelector('.mobile-bottom-nav').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-drawer]');
      if (!btn || !app.game) return;
      app.activeDrawerTab = btn.dataset.drawer;
      renderMobileDrawerContent();
      $('mobileDrawerBackdrop').classList.remove('hidden');
    });

    $('btnCloseDrawer').addEventListener('click', closeMobileDrawer);
    $('mobileDrawerBackdrop').addEventListener('click', (e) => {
      if (e.target === $('mobileDrawerBackdrop')) closeMobileDrawer();
    });

    $('mobileDrawerBody').addEventListener('click', (e) => {
      const card = e.target.closest('[data-focus-city]');
      if (!card) return;
      const cid = card.dataset.focusCity;
      closeMobileDrawer();
      panToCity(cid, 1.75);
      if (
        app.game &&
        app.game.config.routeHintsEnabled !== false &&
        isLocalPlayerTurn() &&
        app.game.turnPhase === 'MOVE'
      ) {
        onCityClicked(cid);
      }
    });
  }

  function closeMobileDrawer() {
    app.activeDrawerTab = null;
    $('mobileDrawerBackdrop').classList.add('hidden');
  }

  function renderMobileDrawerContent() {
    if (!app.game || !app.activeDrawerTab) return;
    const g = app.game;
    const curr = GameEngine.getCurrentPlayer(g);
    const tab = app.activeDrawerTab;

    if (tab === 'players') {
      const deckCnt = typeof g.deckCount === 'number' ? g.deckCount : g.deck.length;
      $('mobileDrawerTitle').textContent = `👥 旅行家积分榜（牌堆余 ${deckCnt} 张）`;
      $('mobileDrawerBody').innerHTML = buildScoreboardHtml(g, curr);
    } else if (tab === 'targets') {
      $('mobileDrawerTitle').textContent = `🎯 当前 ${g.publicCards.length} 张公共目标卡（点卡片查看城市位置）`;
      $('mobileDrawerBody').innerHTML = buildPublicCardsHtml(g);
    } else if (tab === 'album') {
      const viewer = app.mode === 'ONLINE' ? getOnlineActiveOrNextViewer(g, curr) || curr : curr;
      $('mobileDrawerTitle').textContent = `📸 ${viewer ? viewer.name : ''} 已打卡城市相册`;
      $('mobileDrawerBody').innerHTML = buildCollectedHtml(g, curr);
    } else if (tab === 'logs') {
      $('mobileDrawerTitle').textContent = '📜 山河旅程实时播报';
      $('mobileDrawerBody').innerHTML = buildLogsHtml(g);
    }
  }

  // ==================== 顶部栏与弹窗控制 ====================
  function onCheckinModalDismissed() {
    $('checkinModal').classList.add('hidden');
    maybePromptPassPhone();
    maybePromptInitialSecretCardLocal();
    maybePromptInitialSecretCardOnline();
    scheduleLocalAIIfNeeded();
  }

  function bindTopbarAndModals() {
    $('btnToggleTargetPin').addEventListener('click', () => {
      app.showTargetPins = !app.showTargetPins;
      $('btnToggleTargetPin').innerHTML = `
        <span class="desktop-only">🎯 目标标牌: ${app.showTargetPins ? '开' : '关'}</span>
        <span class="mobile-only">${app.showTargetPins ? '🎯' : '⭕'}</span>
      `;
      if (app.game) renderBoardDynamicLayers(app.game, GameEngine.getCurrentPlayer(app.game));
    });

    $('btnSound').addEventListener('click', () => {
      const muted = SoundFX.toggleMute();
      $('btnSound').innerHTML = `
        <span class="desktop-only">${muted ? '🔇 静音' : '🔊 音效'}</span>
        <span class="mobile-only">${muted ? '🔇' : '🔊'}</span>
      `;
    });

    $('btnRules').addEventListener('click', () => $('rulesModal').classList.remove('hidden'));
    $('btnCloseRules').addEventListener('click', () => $('rulesModal').classList.add('hidden'));

    $('btnAtlas').addEventListener('click', () => {
      const inGame = !$('gameScreen').classList.contains('hidden') && app.game && app.game.config;
      const curMap = inGame
        ? app.game.config.mapId
        : app.mode === 'ONLINE'
        ? (app.online.roomSnap && app.online.roomSnap.config && app.online.roomSnap.config.mapId) || app.hostPreMapId
        : app.localMapId || 'world';
      renderAtlasModal('全部', curMap);
      $('atlasModal').classList.remove('hidden');
    });
    $('btnCloseAtlas').addEventListener('click', () => $('atlasModal').classList.add('hidden'));

    $('goPickCardsGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-modal-pick-go]');
      if (btn) triggerPickGo(btn.dataset.modalPickGo);
    });
    if ($('btnGoLocateMe')) {
      $('btnGoLocateMe').addEventListener('click', () => {
        if (!app.game) return;
        const curr = GameEngine.getCurrentPlayer(app.game);
        if (curr) panToCity(curr.cityId, isCompactMobileScreen() ? 1.85 : 1.4);
      });
    }
    if ($('btnGoToggleTray')) {
      $('btnGoToggleTray').addEventListener('click', () => {
        app.goTrayMinimized = !app.goTrayMinimized;
        if (app.game) renderAllGameUI();
      });
    }

    if ($('btnPhoneGuide')) {
      $('btnPhoneGuide').addEventListener('click', () => {
        if (window.qrcode && isHttpOrigin()) {
          try {
            const u = new URL(app.serverAvailable ? app.lanUrl : window.location.href);
            u.hash = '';
            u.search = '';
            const cleanUrl = u.toString();
            const qr = window.qrcode(0, 'M');
            qr.addData(cleanUrl);
            qr.make();
            $('lanHomeQrWrap').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 1, scalable: true });
            $('lanHomeUrlText').textContent = cleanUrl;
            $('lanQrSection').classList.remove('hidden');
          } catch (_) {}
        }
        $('phoneGuideModal').classList.remove('hidden');
      });
    }
    if ($('btnClosePhoneGuide')) {
      $('btnClosePhoneGuide').addEventListener('click', () => $('phoneGuideModal').classList.add('hidden'));
    }

    $('btnCloseNotice').addEventListener('click', () => $('noticeModal').classList.add('hidden'));
    $('btnConfirmPassPhone').addEventListener('click', () => {
      $('passPhoneModal').classList.add('hidden');
      maybePromptInitialSecretCardLocal();
      scheduleLocalAIIfNeeded();
    });

    $('btnCloseCheckin').addEventListener('click', onCheckinModalDismissed);

    $('btnBackMenu').addEventListener('click', () => {
      if (app.mode === 'ONLINE') {
        if (isOnlineHost()) {
          sendOnlineAction({ action: 'BACK_TO_LOBBY' });
        } else {
          leaveOnlineRoom(false);
        }
      } else {
        showLobbyScreen();
      }
    });

    $('btnPlayAgain').addEventListener('click', () => {
      $('victoryModal').classList.add('hidden');
      if (app.mode === 'ONLINE') {
        sendOnlineAction({ action: 'RESTART_GAME' });
      } else {
        startLocalGame(true);
      }
    });

    $('btnVictoryLobby').addEventListener('click', () => {
      $('victoryModal').classList.add('hidden');
      if (app.mode === 'ONLINE') {
        if (isOnlineHost()) {
          sendOnlineAction({ action: 'BACK_TO_LOBBY' });
        } else {
          leaveOnlineRoom(false);
        }
      } else {
        showLobbyScreen();
      }
    });

    ['rulesModal', 'atlasModal', 'checkinModal', 'noticeModal', 'phoneGuideModal'].forEach((mid) => {
      if (!$(mid)) return;
      $(mid).addEventListener('click', (e) => {
        if (e.target === $(mid)) {
          if (mid === 'checkinModal') {
            onCheckinModalDismissed();
          } else {
            $(mid).classList.add('hidden');
          }
        }
      });
    });
  }

  function renderAtlasModal(regionFilter, mapIdOverride) {
    if (mapIdOverride === 'world' || mapIdOverride === 'china') {
      app.atlasMapId = GameData.normalizeMapId(mapIdOverride);
    }
    const pack = GameData.getMapPack(app.atlasMapId);
    if ($('atlasModalTitle')) {
      $('atlasModalTitle').textContent =
        pack.id === 'world'
          ? `🌍 环球与山河城市地理图鉴（共 ${pack.CITIES.length} 座名城）`
          : `🇨🇳 中国 ${pack.CITIES.length} 城地理风物图鉴`;
    }
    if ($('atlasMapSwitchBar')) {
      $('atlasMapSwitchBar').innerHTML = [
        { id: 'world', label: `🌍 环球世界大版图 (${(GameData.MAPS.world && GameData.MAPS.world.CITIES.length) || 96}城)` },
        { id: 'china', label: `🇨🇳 经典中国山河版 (${GameData.CHINA_PACK.CITIES.length}城)` }
      ]
        .map(
          (m) =>
            `<button type="button" class="btn-small" style="${
              m.id === pack.id ? 'background:#1d78dc;color:#fff;border-color:#155eb0;' : ''
            }" data-atlas-map="${m.id}">${m.label}</button>`
        )
        .join('');
      $('atlasMapSwitchBar').querySelectorAll('button[data-atlas-map]').forEach((b) => {
        b.addEventListener('click', () => renderAtlasModal('全部', b.dataset.atlasMap));
      });
    }

    const regions = pack.regions || ['全部', '华北', '东北', '华东', '华中', '华南', '西南', '西北'];
    const activeReg = regions.includes(regionFilter) ? regionFilter : '全部';
    $('atlasFilterBar').innerHTML = regions
      .map(
        (r) =>
          `<button type="button" class="btn-small" style="${
            r === activeReg ? 'background:#eb5a3c;color:#fff;border-color:#cf3d22;' : ''
          }" data-atlas-reg="${r}">${r}</button>`
      )
      .join('');

    $('atlasFilterBar').querySelectorAll('button[data-atlas-reg]').forEach((btn) => {
      btn.addEventListener('click', () => renderAtlasModal(btn.dataset.atlasReg, pack.id));
    });

    const list = pack.CITIES.filter((c) => activeReg === '全部' || c.region === activeReg);
    $('atlasGrid').innerHTML = list
      .map(
        (c) => `
        <div class="city-target-card" style="cursor:default">
          <div class="ct-top">
            <div class="ct-name">
              <span>${c.icon}</span>
              <span>${c.name}</span>
              <span class="ct-prov">${c.province} · ${c.region}</span>
            </div>
            <span class="pts-medal">${c.isStart ? '起点 ★' : `${c.points} 分`}</span>
          </div>
          <div class="ct-landmark">📍 ${c.landmark}</div>
          <div class="ct-fact" style="-webkit-line-clamp:4">${escapeHtml(c.fact)}</div>
        </div>
      `
      )
      .join('');
  }

  window.addEventListener('DOMContentLoaded', init);
})();
