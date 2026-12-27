/**
 * 《山河之旅》全平台主交互控制器（电脑宽屏 + iPhone 竖屏/横屏触控 + 双手机免电脑 P2P 联机）
 * 经过多 Agent 审查加固：零监听器泄漏、精准 iOS 触屏防抖、断线会话恢复与 GitHub Pages 子路径自适应。
 */
(function () {
  'use strict';

  const { ChinaMap, GameData, GameEngine, GameAI, SoundFX, P2PRoom } = window;
  const AVATAR_CHOICES = ['🎒', '🧭', '📷', '🐼', '🪁', '🚂', '🦊', '🐯', '🐉', '🌟'];
  const SESSION_KEY = 'shanhe_room_session_v1';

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
    online: {
      transport: 'P2P',
      code: null,
      token: null,
      myPlayerId: null,
      roomSnap: null,
      es: null,
      p2pCtrl: null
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
      .replace(/"/g, '&quot;');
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

  // ==================== 初始化 ====================
  function init() {
    $('baseMapLayer').innerHTML = ChinaMap.buildBaseMapSVG();
    renderStaticRoutes();

    $('localPassScreen').checked = app.passScreenEnabled;

    bindLobbyEvents();
    bindTopbarAndModals();
    bindMapInteractions();
    bindMobileDrawers();

    renderLocalSeats();
    renderHostAvatarPicker();
    renderAtlasModal('全部');

    upgradeAppleTouchIconToPng();
    checkEnvironmentAndUrlParams();
    registerServiceWorker();
  }

  /**
   * 动态将矢量图标渲染为 180x180 PNG DataURI，使 iPhone Safari「添加到主屏幕」显示高清图标
   */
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
    // 1. 第一时间同步解析扫码参数 (?p2p=8848 或 ?room=8848)，绝不被网络请求阻塞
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
      $('joinRoomCode').value = p2pCode.slice(0, 4);
      if (savedSess && savedSess.playerName) $('joinNickname').value = savedSess.playerName;
    } else if (lanCode) {
      switchLobbyTab('ONLINE');
      $('joinRoomCode').value = lanCode.slice(0, 4);
      if (savedSess && savedSess.playerName) $('joinNickname').value = savedSess.playerName;
    }

    // 2. 仅在非独立单文件且非静态托管域名时探测本地 Node 局域网服务（带 1500ms 超时）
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

  // ==================== 大厅交互 ====================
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
        <div class="seat-row" style="border-left-color:${seat.color}">
          <button type="button" class="seat-avatar-btn" data-act="cycle-avatar" data-idx="${idx}" title="点击更换头像">
            ${seat.avatar}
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
  }

  function renderHostAvatarPicker() {
    $('hostAvatarPicker').innerHTML = AVATAR_CHOICES.slice(0, 8)
      .map(
        (av) =>
          `<button type="button" class="avatar-opt ${app.hostAvatar === av ? 'selected' : ''}" data-av="${av}">${av}</button>`
      )
      .join('');
  }

  /**
   * 使用标准 URL API 生成邀请链接（自动兼容目录结尾 /、index.html 及 GitHub Pages 子目录，杜绝 .html/?p2p= 404）
   */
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

  function bindLobbyEvents() {
    $('tabLocal').addEventListener('click', () => switchLobbyTab('LOCAL'));
    $('tabOnline').addEventListener('click', () => switchLobbyTab('ONLINE'));

    document.querySelectorAll('input[name="onlineTransport"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        app.onlineTransport = radio.value;
        setP2PStatusBanner('', false);
      });
    });

    $('btnAddLocalPlayer').addEventListener('click', () => {
      if (app.localSeats.length >= 5) return;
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

    $('btnCreateRoom').addEventListener('click', async () => {
      const name = $('hostNickname').value.trim() || '小红探险家';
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
            targetScore: Number($('onlineTargetScore').value) || 10,
            goRule: $('onlineGoRule').value,
            stackingEnabled: $('onlineStacking').checked
          });
          enterOnlineWaitingUI('P2P', res.code, res.token, res.playerId, name, res.room);
        } else {
          const resp = await postJson('./api/room/create', {
            playerName: name,
            avatar: app.hostAvatar,
            targetScore: Number($('onlineTargetScore').value) || 10,
            goRule: $('onlineGoRule').value,
            stackingEnabled: $('onlineStacking').checked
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

    $('btnJoinRoom').addEventListener('click', async () => {
      const code = $('joinRoomCode').value.trim();
      const name = $('joinNickname').value.trim() || '小蓝航海家';
      if (!/^\d{4}$/.test(code)) {
        showNotice('请输入 4 位数字房间号（例如 8848）');
        return;
      }
      const btn = $('btnJoinRoom');
      btn.disabled = true;

      const saved = loadRoomSession();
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
            token: resumeToken
          });
          enterOnlineWaitingUI('P2P', res.code, res.token, res.playerId, name, res.room);
        } else {
          const resp = await postJson('./api/room/join', {
            code,
            playerName: name,
            token: resumeToken
          });
          if (!resp.ok) throw new Error(resp.error || '加入房间失败');
          enterOnlineWaitingUI('LAN', resp.code, resp.token, resp.playerId, name, resp.room);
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
        title: `山河之旅 · 房间号 ${app.online.code}`,
        text: `快来加入我的《山河之旅》对战！房间号：${app.online.code}`,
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
    $('btnOnlineAddAI').addEventListener('click', () => sendOnlineAction({ action: 'ADD_AI' }));

    $('onlineSeatsList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-remove-seat]');
      if (btn) sendOnlineAction({ action: 'REMOVE_SEAT', seatId: btn.dataset.removeSeat });
    });

    ['onlineTargetScore', 'onlineGoRule', 'onlineStacking'].forEach((id) => {
      $(id).addEventListener('change', () => {
        sendOnlineAction({
          action: 'UPDATE_CONFIG',
          targetScore: Number($('onlineTargetScore').value),
          goRule: $('onlineGoRule').value,
          stackingEnabled: $('onlineStacking').checked
        });
      });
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
      const es = new EventSource(`./api/room/stream?code=${encodeURIComponent(code)}&token=${encodeURIComponent(token)}`);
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

  function applyOnlineSnapshot(snap) {
    if (!snap) return;
    if (snap.kicked || !snap.myPlayerId) {
      leaveOnlineRoom(true);
      showNotice(snap.reason || '房间已关闭或你已离开房间');
      return;
    }

    unlockOnlineAction();
    app.online.roomSnap = snap;
    app.online.myPlayerId = snap.myPlayerId;
    const isHost = snap.myPlayerId === snap.hostSeatId;

    $('onlineSeatsList').innerHTML = snap.seats
      .map((s) => {
        const isMe = s.id === snap.myPlayerId;
        const isSeatHost = s.id === snap.hostSeatId;
        return `
        <div class="seat-row" style="border-left-color:${s.color}">
          <span class="seat-avatar-btn">${s.avatar}</span>
          <div style="flex:1;font-weight:800;font-size:13.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            ${escapeHtml(s.name)}
            ${isMe ? '<span class="mini-badge" style="background:#ffe8cc;color:#b85d00;">我</span>' : ''}
            ${isSeatHost ? '<span class="mini-badge">房主</span>' : ''}
          </div>
          <span class="mini-badge">${s.isAI ? '🤖 电脑AI' : s.online ? '🟢 在线' : '⚪ 离线'}</span>
          ${
            isHost && !isSeatHost && !snap.game
              ? `<button type="button" class="seat-remove-btn" data-remove-seat="${s.id}">✕</button>`
              : ''
          }
        </div>
      `;
      })
      .join('');

    $('onlineTargetScore').value = String(snap.config.targetScore);
    $('onlineGoRule').value = snap.config.goRule;
    $('onlineStacking').checked = Boolean(snap.config.stackingEnabled);
    $('onlineTargetScore').disabled = !isHost;
    $('onlineGoRule').disabled = !isHost;
    $('onlineStacking').disabled = !isHost;
    $('btnOnlineAddAI').classList.toggle('hidden', !isHost);
    $('btnStartOnlineGame').classList.toggle('hidden', !isHost);
    $('onlineWaitHostHint').classList.toggle('hidden', isHost);

    if (snap.game) {
      const prevGameId = app.game ? app.game.id : null;
      const prevTurnKey = app.game
        ? `${app.game.id}_${app.game.round}_${app.game.currentPlayerIndex}_${app.game.turnPhase}`
        : '';

      app.game = snap.game;
      const nextTurnKey = `${app.game.id}_${app.game.round}_${app.game.currentPlayerIndex}_${app.game.turnPhase}`;

      if (prevGameId !== app.game.id) {
        $('victoryModal').classList.add('hidden');
        $('checkinModal').classList.add('hidden');
        $('passPhoneModal').classList.add('hidden');
        stopSecretPeek(false);
        app.plannedSteps = [];
        app.lastHandledEventTs = 0;
        resetMapCamera();
      }

      if (prevTurnKey !== nextTurnKey) {
        app.plannedSteps = [];
        recomputeReachableForActive();
      }
      showGameScreen();
      renderAllGameUI();
      handleIncomingGameEvents(app.game);
    } else if (!$('gameScreen').classList.contains('hidden') && app.mode === 'ONLINE') {
      showLobbyScreen();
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
    closeMobileDrawer();
    $('cityTooltip').classList.add('hidden');

    app.mode = 'LOCAL';
    app.passScreenEnabled = $('localPassScreen').checked;
    const options = {
      targetScore: Number($('localTargetScore').value) || 10,
      goRule: $('localGoRule').value,
      stackingEnabled: $('localStacking').checked,
      bonusStartTicket: $('localBonusTicket').checked
    };
    app.game = GameEngine.createGame(app.localSeats, options);
    app.plannedSteps = [];
    app.lastHandledEventTs = 0;
    app.lastAnnouncedTurnKey = fromReplayButton ? '' : `${app.game.round}_0`;
    resetMapCamera();
    recomputeReachableForActive();
    showGameScreen();
    renderAllGameUI();
    if (fromReplayButton) {
      maybePromptPassPhone();
    }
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
    closeMobileDrawer();
    $('cityTooltip').classList.add('hidden');
    $('passPhoneModal').classList.add('hidden');
    $('victoryModal').classList.add('hidden');
    $('checkinModal').classList.add('hidden');
    $('gameScreen').classList.add('hidden');
    $('topGameStatus').classList.add('hidden');
    $('btnBackMenu').classList.add('hidden');
    $('lobbyScreen').classList.remove('hidden');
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
      <div class="postcard-icon">${curr.avatar}</div>
      <div class="postcard-title" style="color:${curr.color}">${escapeHtml(curr.name)}</div>
      <p style="font-size:13.5px;color:#634f37;margin:10px 0 16px;line-height:1.55;">
        轮到 <strong>${escapeHtml(curr.name)}</strong> 的回合啦！<br/>请将手机交给TA（秘密底牌已自动保护隐藏）。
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

  function buildRoutePathD(route) {
    const a = GameData.CITY_MAP[route.from];
    const b = GameData.CITY_MAP[route.to];
    if (!a || !b) return '';
    if (route.curve) {
      const cp = getRouteCurveControl(a, b, route.curve);
      return `M ${a.x} ${a.y} Q ${cp.cx} ${cp.cy} ${b.x} ${b.y}`;
    }
    return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
  }

  function renderStaticRoutes() {
    $('routesLayer').innerHTML = GameData.ROUTES.map((r) => {
      const d = buildRoutePathD(r);
      const col = GameData.TICKET_TYPES[r.color].color;
      const isFerry = r.type === 'ferry';
      return `
        <g data-edge="${r.id}">
          <path d="${d}" class="route-casing" />
          <path d="${d}" class="route-line ${isFerry ? 'route-ferry' : ''}" stroke="${col}" />
          ${!isFerry ? `<path d="${d}" class="route-ties" />` : ''}
        </g>
      `;
    }).join('');
  }

  // ==================== 路线规划与点击选城 ====================
  function isLocalPlayerTurn() {
    if (!app.game || app.game.status !== 'PLAYING') return false;
    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr || curr.isAI) return false;
    if (app.mode === 'ONLINE') return curr.id === app.online.myPlayerId;
    return true;
  }

  function getRemainingTicketsAfterPlan() {
    if (!app.game) return GameEngine.createEmptyTickets();
    const curr = GameEngine.getCurrentPlayer(app.game);
    const rem = Object.assign({}, curr.tickets);
    app.plannedSteps.forEach((s) => {
      if ((rem[s.ticketUsed] || 0) > 0) rem[s.ticketUsed] -= 1;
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
    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr) return;

    app.fullTurnReachableMap = GameEngine.computeReachablePaths(curr.cityId, curr.tickets, 12);

    // 传入本回合已途经的城市作为禁折返集合，防止分步点击拼出环路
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
      blocked
    );
  }

  function onCityClicked(cityId) {
    const city = GameData.CITY_MAP[cityId];
    if (!city) return;
    showCityTooltip(city);

    if (!isLocalPlayerTurn() || app.game.turnPhase !== 'MOVE' || app.onlineActionPending) return;

    const curr = GameEngine.getCurrentPlayer(app.game);
    const endpoint = getPlanEndpointCityId();

    if (app.plannedSteps.length > 0) {
      const prevCity =
        app.plannedSteps.length >= 2
          ? app.plannedSteps[app.plannedSteps.length - 2].to
          : curr.cityId;
      if (cityId === prevCity) {
        app.plannedSteps.pop();
        SoundFX.stepClick();
        recomputeReachableForActive();
        renderAllGameUI();
        return;
      }
    }

    if (cityId === endpoint) return;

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
    const curr = GameEngine.getCurrentPlayer(g);

    $('badgeMode').textContent =
      app.mode === 'ONLINE'
        ? `${app.online.transport === 'P2P' ? '📲 双机房' : '🏠 局域房'} ${app.online.code}`
        : '📱 同机多人';
    $('badgeRound').textContent = isCompactMobileScreen()
      ? `R${g.round} · ${g.config.targetScore}分`
      : `第 ${g.round} 回合`;
    $('badgeGoal').textContent = `🏆 ${g.config.targetScore}分+终点`;
    const deckCnt = typeof g.deckCount === 'number' ? g.deckCount : g.deck.length;
    $('deckRemainingBadge').textContent = `牌堆余 ${deckCnt} 张`;

    renderScoreboard(g, curr);
    renderSecretCardPanel(g, curr);
    renderPublicCards(g, curr);
    renderMobileTargetStrip(g, curr);
    renderCollectedAlbum(g, curr);
    renderLogs(g);
    renderBoardDynamicLayers(g, curr);
    renderActionDock(g, curr);
    if (app.activeDrawerTab) renderMobileDrawerContent();
  }

  function buildScoreboardHtml(g, curr) {
    const onlineSeats = app.mode === 'ONLINE' && app.online.roomSnap ? app.online.roomSnap.seats : null;
    return g.players
      .map((p) => {
        const isTurn = curr && curr.id === p.id && g.status === 'PLAYING';
        const city = GameData.CITY_MAP[p.cityId];
        const seatMeta = onlineSeats ? onlineSeats.find((s) => s.id === p.id) : null;
        const isOffline = seatMeta && !seatMeta.isAI && !seatMeta.online;

        const tkHtml = ['red', 'yellow', 'blue', 'green', 'purple', 'wild']
          .filter((k) => (p.tickets[k] || 0) > 0)
          .map((k) => {
            const t = GameData.TICKET_TYPES[k];
            return `<span class="mini-tk" style="background:${t.color}" title="${t.name}">${k === 'wild' ? 'GO' : ''}${p.tickets[k]}</span>`;
          })
          .join('');

        return `
        <div class="player-row-card ${isTurn ? 'active-turn' : ''}" style="border-left-color:${p.color}">
          <div class="p-row-top">
            <div class="p-ident">
              <span>${p.avatar}</span>
              <span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</span>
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

  function getSecretViewerPlayer(g, curr) {
    if (app.mode === 'ONLINE') {
      return GameEngine.getPlayerById(g, app.online.myPlayerId);
    }
    return curr;
  }

  function buildRevealedSecretHtml(viewer, g) {
    const secretCity = GameData.CITY_MAP[viewer.secretCityId];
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
        <div style="font-size:11.8px;color:#7a5b2b;font-weight:700;">地标：${secretCity.landmark}</div>
        <div class="secret-progress-tip ${ready ? 'ready-win' : ''}">
          ${
            ready
              ? `✅ 积分已达标（公开 ${viewer.score} + 终点 ${secretCity.points} = ${totalIfArrive} 分）！抵达【${secretCity.name}】立即获胜！`
              : `📊 公开 ${viewer.score} 分 + 终点 ${secretCity.points} 分 = ${totalIfArrive}/${g.config.targetScore} 分（还差 ${gap} 分）`
          }
        </div>
      </div>
    `;
  }

  /**
   * 仅在 pointerdown 按下瞬间注册全局释放监听，任一释放事件触发时幂等清理全部监听，彻底杜绝卡死与泄漏
   */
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
        toast.innerHTML = buildRevealedSecretHtml(viewer, g);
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
          <p>同机对战防偷看已隐藏，请其他玩家移开视线：</p>
          <button type="button" id="btnHoldPeek" class="btn-peek-secret">👁️ 按住查看我的秘密终点</button>
        </div>
      `;
      bindHoldToPeekEvents($('btnHoldPeek'));
      return;
    }

    container.innerHTML =
      buildRevealedSecretHtml(viewer, g) || `<div class="secret-masked-box"><p>保密中</p></div>`;
  }

  function buildPublicCardsHtml(g) {
    const canAct = isLocalPlayerTurn() && g.turnPhase === 'MOVE';
    const fullReach = canAct ? app.fullTurnReachableMap : {};

    return g.publicCards
      .map((cid) => {
        const c = GameData.CITY_MAP[cid];
        if (!c) return '';
        const reachNow = Boolean(fullReach[cid]);
        return `
        <div class="city-target-card ${reachNow ? 'reachable-now' : ''}" data-focus-city="${c.id}">
          <div class="ct-top">
            <div class="ct-name">
              <span>${c.icon}</span>
              <span>${c.name}</span>
              <span class="ct-prov">${c.province}</span>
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
    const canAct = isLocalPlayerTurn() && g.turnPhase === 'MOVE';
    const fullReach = canAct ? app.fullTurnReachableMap : {};

    $('mobileTargetStrip').innerHTML = g.publicCards
      .map((cid) => {
        const c = GameData.CITY_MAP[cid];
        if (!c) return '';
        const reachNow = Boolean(fullReach[cid]);
        return `
        <button type="button" class="m-target-chip ${reachNow ? 'reachable-now' : ''}" data-mobile-target="${c.id}">
          <span class="m-chip-name">🎯${c.icon}${c.name}</span>
          <span class="m-chip-pts">+${c.points}</span>
        </button>
      `;
      })
      .join('');
  }

  function buildCollectedHtml(g, curr) {
    const viewer = app.mode === 'ONLINE' ? GameEngine.getPlayerById(g, app.online.myPlayerId) || curr : curr;
    if (!viewer || viewer.collectedCards.length === 0) {
      return `<p class="hint-text" style="margin-top:4px;">暂未打卡公共目标城市，快沿着五色铁路出发吧！</p>`;
    }
    return viewer.collectedCards
      .map((cid) => {
        const c = GameData.CITY_MAP[cid];
        return `
        <div class="collected-mini-card" data-focus-city="${cid}">
          <span><strong>${c.icon} ${c.name}</strong> <small style="color:#857055">(${c.province})</small></span>
          <span class="pts-medal">+${c.points}分</span>
        </div>
      `;
      })
      .join('');
  }

  function renderCollectedAlbum(g, curr) {
    const viewer = app.mode === 'ONLINE' ? GameEngine.getPlayerById(g, app.online.myPlayerId) || curr : curr;
    if (!viewer) return;
    $('collectedTitle').textContent = `📸 ${viewer.name} 的打卡相册 (${viewer.collectedCards.length})`;
    $('collectedCardsList').innerHTML = buildCollectedHtml(g, curr);
  }

  function buildLogsHtml(g) {
    return g.logs
      .slice()
      .reverse()
      .map((item) => {
        return `<div class="log-item log-${item.type}"><small style="color:#9a8467">[R${item.round}]</small> ${escapeHtml(item.text)}</div>`;
      })
      .join('');
  }

  function renderLogs(g) {
    $('gameLogList').innerHTML = buildLogsHtml(g);
  }

  // ==================== 棋盘动态层渲染 ====================
  function renderBoardDynamicLayers(g, curr) {
    const canMove = isLocalPlayerTurn() && g.turnPhase === 'MOVE';
    const endpoint = getPlanEndpointCityId();
    const remTickets = canMove ? getRemainingTicketsAfterPlan() : null;

    if (app.plannedSteps.length > 0) {
      $('previewRouteLayer').innerHTML = app.plannedSteps
        .map((st, idx) => {
          const routeObj = GameData.ROUTES.find((r) => r.id === st.edgeId) || { from: st.from, to: st.to };
          const d = buildRoutePathD(routeObj);
          const dest = GameData.CITY_MAP[st.to];
          return `
          <path d="${d}" class="preview-route-glow" />
          <path d="${d}" class="preview-route-core" />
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

    const blockedInPlan = {};
    if (canMove && curr && app.plannedSteps.length > 0) {
      blockedInPlan[curr.cityId] = true;
      for (let i = 0; i < app.plannedSteps.length - 1; i++) {
        blockedInPlan[app.plannedSteps[i].to] = true;
      }
    }

    const oneStepNeighbors = new Set();
    if (canMove && remTickets && app.plannedSteps.length < 12) {
      (GameData.ADJACENCY[endpoint] || []).forEach((e) => {
        if (blockedInPlan[e.to]) return;
        if ((remTickets[e.color] || 0) > 0 || (remTickets.wild || 0) > 0) {
          oneStepNeighbors.add(e.to);
        }
      });
    }

    const publicSet = new Set(g.publicCards);
    const viewer = getSecretViewerPlayer(g, curr);
    const showSecretCityId =
      viewer &&
      ((app.mode === 'ONLINE' && viewer.secretCityId) ||
        (app.mode === 'LOCAL' && app.peekingSecret && !viewer.isAI) ||
        g.status === 'FINISHED')
        ? viewer.secretCityId
        : null;

    $('citiesLayer').innerHTML = GameData.CITIES.map((c) => {
      const isStart = Boolean(c.isStart);
      const isPublic = publicSet.has(c.id);
      const isAdj = oneStepNeighbors.has(c.id);
      const isMultiReach = canMove && !isAdj && c.id !== endpoint && Boolean(app.reachableMap[c.id]);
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
        const c = GameData.CITY_MAP[cid];
        if (!c) return;
        const boxW = Math.max(66, c.name.length * 12 + 36);
        pinsHtml.push(`
          <g transform="translate(${c.x}, ${c.y - 22})" pointer-events="none">
            <g class="target-pin-bob">
              <rect x="${-boxW / 2}" y="-17" width="${boxW}" height="21" rx="10.5" fill="#FF9800" stroke="#FFFFFF" stroke-width="2" />
              <polygon points="-5,4 5,4 0,11" fill="#FF9800" />
              <text x="0" y="-2.5" text-anchor="middle" font-size="11" font-weight="900" fill="#FFFFFF">🎯${c.name}+${c.points}</text>
            </g>
          </g>
        `);
      });
    }

    if (showSecretCityId) {
      const sc = GameData.CITY_MAP[showSecretCityId];
      if (sc) {
        const boxW = Math.max(82, sc.name.length * 12 + 48);
        pinsHtml.push(`
          <g transform="translate(${sc.x}, ${sc.y - 26})" pointer-events="none">
            <g class="target-pin-bob">
              <rect x="${-boxW / 2}" y="-18" width="${boxW}" height="22" rx="11" fill="#7B2CBF" stroke="#FFD166" stroke-width="2.2" />
              <polygon points="-5,4 5,4 0,11" fill="#7B2CBF" />
              <text x="0" y="-3" text-anchor="middle" font-size="11" font-weight="900" fill="#FFFFFF">🔒${sc.name}+${sc.points}分</text>
            </g>
          </g>
        `);
      }
    }
    $('targetPinsLayer').innerHTML = pinsHtml.join('');

    const meepleGroups = [];
    Object.keys(g.cityStacks).forEach((cid) => {
      const stack = g.cityStacks[cid];
      if (!stack || stack.length === 0) return;
      const city = GameData.CITY_MAP[cid];
      if (!city) return;

      const tokensSvg = stack
        .map((pid, layerIdx) => {
          const p = GameEngine.getPlayerById(g, pid);
          if (!p) return '';
          const isCurr = curr && curr.id === p.id && g.status === 'PLAYING';
          const ox = 16;
          const oy = -6 - layerIdx * 12;
          return `
            <g transform="translate(${ox}, ${oy})">
              ${isCurr ? `<circle cx="0" cy="0" r="14.5" fill="none" stroke="#FFD166" stroke-width="3" />` : ''}
              <circle cx="0" cy="2" r="11.5" fill="rgba(0,0,0,0.22)" />
              <circle cx="0" cy="0" r="11.5" fill="${p.color}" stroke="#FFFFFF" stroke-width="2.4" />
              <text x="0" y="4" text-anchor="middle" font-size="12.5">${p.avatar}</text>
              ${
                stack.length > 1
                  ? `<circle cx="10" cy="-7" r="6" fill="#2F2418" />
                     <text x="10" y="-4" text-anchor="middle" font-size="8.5" font-weight="900" fill="#FFF">${layerIdx + 1}</text>`
                  : ''
              }
            </g>
          `;
        })
        .join('');

      meepleGroups.push(`
        <g class="meeple-stack" data-city="${cid}" transform="translate(${city.x}, ${city.y})" style="cursor:pointer">
          ${tokensSvg}
        </g>
      `);
    });
    $('meeplesLayer').innerHTML = meepleGroups.join('');

    updateBoardBanner(g, curr);
  }

  function updateBoardBanner(g, curr) {
    const banner = $('boardBanner');
    if (g.status === 'FINISHED') {
      const w = GameEngine.getPlayerById(g, g.winnerId);
      const sc = w ? GameData.CITY_MAP[w.secretCityId] : null;
      banner.textContent = w
        ? `🏆 恭喜 ${w.name} 抵达秘密终点【${sc ? sc.name : ''}】夺得总冠军！`
        : '🏆 游戏圆满结束！';
      return;
    }
    if (!curr) return;
    if (curr.isAI) {
      banner.textContent = `🤖 电脑旅伴【${curr.name}】正在规划路线…`;
      return;
    }
    if (app.mode === 'ONLINE' && curr.id !== app.online.myPlayerId) {
      banner.textContent = `⏳ 轮到【${curr.name}】行动中，请观察TA的路线`;
      return;
    }
    if (g.turnPhase === 'ROLL') {
      banner.textContent = `🎲 轮到【${curr.name}】：请点下方「投掷旅行骰子」领车票！`;
    } else if (g.turnPhase === 'PICK_GO') {
      banner.textContent = `🌈 掷出 GO! 万能面，请在下方挑选 ${g.pendingGoPicks} 张颜色车票！`;
    } else if (g.turnPhase === 'MOVE') {
      if (app.plannedSteps.length === 0) {
        banner.textContent = `🚂 点击地图发光城市规划路线（可双指缩放、连走多步），或原地攒票`;
      } else {
        const dest = GameData.CITY_MAP[getPlanEndpointCityId()];
        banner.textContent = `✨ 已选前往【${dest.name}】(${app.plannedSteps.length}步)，点「确认」出发！`;
      }
    }
  }

  function showBanner(msg) {
    $('boardBanner').textContent = msg;
  }

  // ==================== 底部操作船坞渲染 ====================
  function renderActionDock(g, curr) {
    if (!curr) return;
    const city = GameData.CITY_MAP[curr.cityId];
    const carriedIds = GameEngine.getCarriedPlayersAbove(g, curr.id);
    const carriedText =
      carriedIds.length > 0 ? `<span class="piggyback-hint">🎒 带走${carriedIds.length}人</span>` : '';

    $('dockPlayerInfo').innerHTML = `
      <div class="dock-avatar" style="border-color:${curr.color};background:${curr.accent}">
        ${curr.avatar}
      </div>
      <span class="dock-p-name" style="color:${curr.color}">${escapeHtml(curr.name)}</span>
      <span class="dock-p-loc">📍<strong>${city ? city.name : ''}</strong>·🏅${curr.score}</span>
      ${carriedText}
    `;

    const secretInline = $('dockSecretInline');
    const viewer = getSecretViewerPlayer(g, curr);
    if (app.mode === 'ONLINE' && viewer && viewer.secretCityId) {
      const sc = GameData.CITY_MAP[viewer.secretCityId];
      secretInline.innerHTML = `<button type="button" id="btnMobileLocateSecret" class="btn-inline-secret-own">🔒终点:${sc.name}(+${sc.points})</button>`;
      $('btnMobileLocateSecret').addEventListener('click', () => panToCity(sc.id, 1.55));
    } else if (app.mode === 'LOCAL' && curr && !curr.isAI && g.status === 'PLAYING') {
      // 若正在按住 #btnMobileInlinePeek，避免重建该按钮打断触摸焦点
      if (!$('btnMobileInlinePeek') || !app.peekingSecret) {
        secretInline.innerHTML = `<button type="button" id="btnMobileInlinePeek" class="btn-inline-peek">👁️ 按住看终点</button>`;
        bindHoldToPeekEvents($('btnMobileInlinePeek'));
      }
    } else {
      secretInline.innerHTML = '';
    }

    const routeChain = [GameData.CITY_MAP[curr.cityId].name]
      .concat(app.plannedSteps.map((s) => GameData.CITY_MAP[s.to].name))
      .join(' → ');

    $('dockRoutePreview').textContent =
      g.turnPhase === 'MOVE'
        ? app.plannedSteps.length > 0
          ? `🚂 拟行进路线：${routeChain}`
          : '💡 点击地图发光城市可连续走多步，也可原地攒票'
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
      spentCounts[s.ticketUsed] = (spentCounts[s.ticketUsed] || 0) + 1;
    });

    const mySeat = app.mode === 'ONLINE' ? GameEngine.getPlayerById(g, app.online.myPlayerId) : null;
    const ticketOwner = mySeat || curr;

    $('dockTickets').innerHTML = ['red', 'yellow', 'blue', 'green', 'purple', 'wild']
      .map((k) => {
        const t = GameData.TICKET_TYPES[k];
        const total = ticketOwner.tickets[k] || 0;
        const spent = ticketOwner.id === curr.id ? spentCounts[k] || 0 : 0;
        const left = total - spent;
        return `
        <div class="ticket-card ${total > 0 ? 'has-ticket' : 'zero'}"
             style="background:${t.lightBg};border-color:${t.color};color:${t.border}"
             title="${t.name}">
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
          🎲 投掷旅行骰子
        </button>
      `;
      $('btnRollDice').addEventListener('click', triggerRollDice);
    } else if (g.turnPhase === 'PICK_GO') {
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
            if (!f) return `<div class="die-box ${app.rollingAnim ? 'rolling' : ''}" style="color:#9e8b70">🎲</div>`;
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

  // ==================== 玩家动作提交（带防连点互斥锁与失败回退恢复） ====================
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
        renderAllGameUI();
        handleIncomingGameEvents(app.game);
      }
    }, 340);
  }

  async function triggerPickGo(color) {
    if (!isLocalPlayerTurn() || app.onlineActionPending) return;
    SoundFX.stepClick();
    if (app.mode === 'ONLINE') {
      lockOnlineAction();
      renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
      const res = await sendOnlineAction({ action: 'PICK_GO', color });
      if (!res || !res.ok) {
        unlockOnlineAction();
        if (app.game) renderActionDock(app.game, GameEngine.getCurrentPlayer(app.game));
      }
    } else {
      const curr = GameEngine.getCurrentPlayer(app.game);
      GameEngine.pickGoTicket(app.game, curr.id, color);
      recomputeReachableForActive();
      renderAllGameUI();
    }
  }

  async function triggerCommitMove(steps) {
    if (!isLocalPlayerTurn() || app.onlineActionPending) return;
    stopSecretPeek(false);
    $('cityTooltip').classList.add('hidden');

    if (app.mode === 'ONLINE') {
      // 发送前保留 app.plannedSteps，待成功后或收到新回合快照再清空，防止弱网重试变成 0 步原地跳过！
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
      const curr = GameEngine.getCurrentPlayer(app.game);
      GameEngine.commitMove(app.game, curr.id, steps);
      recomputeReachableForActive();
      renderAllGameUI();
      handleIncomingGameEvents(app.game);
      if ($('checkinModal').classList.contains('hidden') && $('victoryModal').classList.contains('hidden')) {
        maybePromptPassPhone();
        scheduleLocalAIIfNeeded();
      }
    }
  }

  function scheduleLocalAIIfNeeded() {
    if (app.mode !== 'LOCAL' || !app.game || app.game.status !== 'PLAYING') return;
    // 若玩家正在看打卡明信片或传手机交接页，暂停 AI 抢跑，等弹窗关闭后再执行
    if (!$('checkinModal').classList.contains('hidden') || !$('passPhoneModal').classList.contains('hidden')) {
      return;
    }
    if (app.aiTimer) clearTimeout(app.aiTimer);

    const curr = GameEngine.getCurrentPlayer(app.game);
    if (!curr || !curr.isAI) return;

    app.aiTimer = setTimeout(() => {
      app.aiTimer = null;
      if (!app.game || app.game.status !== 'PLAYING') return;
      if (!$('checkinModal').classList.contains('hidden') || !$('passPhoneModal').classList.contains('hidden')) {
        return;
      }
      const p = GameEngine.getCurrentPlayer(app.game);
      if (!p || !p.isAI) return;

      if (app.game.turnPhase === 'ROLL') {
        SoundFX.diceRoll();
        GameEngine.rollDice(app.game, p.id);
        renderAllGameUI();
        scheduleLocalAIIfNeeded();
      } else if (app.game.turnPhase === 'PICK_GO') {
        const col = GameAI.decideGoColor(app.game, p);
        GameEngine.pickGoTicket(app.game, p.id, col);
        renderAllGameUI();
        scheduleLocalAIIfNeeded();
      } else if (app.game.turnPhase === 'MOVE') {
        const steps = GameAI.decideMoveSteps(app.game, p);
        GameEngine.commitMove(app.game, p.id, steps);
        recomputeReachableForActive();
        renderAllGameUI();
        handleIncomingGameEvents(app.game);
        if ($('checkinModal').classList.contains('hidden') && $('victoryModal').classList.contains('hidden')) {
          maybePromptPassPhone();
          scheduleLocalAIIfNeeded();
        }
      }
    }, 880);
  }

  // ==================== 事件反馈弹窗 ====================
  function handleIncomingGameEvents(g) {
    const ev = g.lastEvent;
    if (!ev || !ev.ts || ev.ts === app.lastHandledEventTs) return;
    app.lastHandledEventTs = ev.ts;

    if (ev.type === 'MOVE_COMPLETED' || ev.type === 'GAME_WON') {
      if (ev.carriedIds && ev.carriedIds.length > 0) {
        SoundFX.piggyback();
      } else if (ev.steps && ev.steps.length > 0) {
        SoundFX.trainMove(ev.steps.length);
      }

      if (ev.checkedInCardId && !ev.won) {
        SoundFX.checkIn();
        openCheckinPostcard(ev.playerId, ev.checkedInCardId);
      }

      if (ev.won || g.status === 'FINISHED') {
        SoundFX.victory();
        openVictoryModal(g);
      }
    }
  }

  function openCheckinPostcard(playerId, cityId) {
    const player = GameEngine.getPlayerById(app.game, playerId);
    const city = GameData.CITY_MAP[cityId];
    if (!city || !player) return;

    $('checkinModalBody').innerHTML = `
      <div class="postcard-icon">${city.icon}</div>
      <div class="postcard-title">${city.name} <span class="pts-medal">+${city.points} 分</span></div>
      <div class="postcard-landmark">${city.province} · ${city.landmark}</div>
      <p style="font-size:13px;font-weight:800;color:${player.color};margin-bottom:8px;">
        🎉 ${escapeHtml(player.name)} 成功打卡，已累计公开积分 ${player.score} 分！
      </p>
      <div class="postcard-fact">${escapeHtml(city.fact)}</div>
    `;
    $('checkinModal').classList.remove('hidden');
  }

  function openVictoryModal(g) {
    const winner = GameEngine.getPlayerById(g, g.winnerId);
    if (!winner) return;
    const secretCity = GameData.CITY_MAP[winner.secretCityId];
    const winnerTotal = winner.score + (secretCity ? secretCity.points : 0);

    const sorted = g.players.slice().sort((a, b) => {
      if (a.id === g.winnerId) return -1;
      if (b.id === g.winnerId) return 1;
      const aSc = a.score + (GameData.CITY_MAP[a.secretCityId]?.points || 0);
      const bSc = b.score + (GameData.CITY_MAP[b.secretCityId]?.points || 0);
      return bSc - aSc;
    });

    const rowsHtml = sorted
      .map((p, idx) => {
        const sc = GameData.CITY_MAP[p.secretCityId];
        const total = p.score + (sc ? sc.points : 0);
        const isWin = p.id === g.winnerId;
        return `
        <div class="standing-row ${isWin ? 'winner-row' : ''}">
          <div>
            <strong>${isWin ? '👑 冠军' : `#${idx + 1}`} ${p.avatar} ${escapeHtml(p.name)}</strong>
            <div style="font-size:11.8px;color:#786348;margin-top:2px;">
              终点：${sc ? `${sc.icon}${sc.name}(+${sc.points})` : '保密'} ｜ 打卡 ${p.collectedCards.length} 城 ｜ 足迹 ${p.visitedCities.length} 站
            </div>
          </div>
          <span class="pts-medal">共 ${total} 分</span>
        </div>
      `;
      })
      .join('');

    const isOnlineGuest =
      app.mode === 'ONLINE' &&
      app.online.roomSnap &&
      app.online.myPlayerId !== app.online.roomSnap.hostSeatId;

    $('victoryModalBody').innerHTML = `
      <div style="font-size:44px;">🏆🎉</div>
      <h2 style="font-size:21px;color:#b8321a;margin:4px 0;">
        恭喜 ${escapeHtml(winner.name)} 荣膺“山河大旅行家”！
      </h2>
      <p style="font-size:13px;color:#665138;">
        抵达秘密终点 <strong>${secretCity ? `${secretCity.icon} ${secretCity.name}` : ''}</strong>，总分 <strong>${winnerTotal} 分</strong>！
      </p>
      <div class="victory-standings">${rowsHtml}</div>
      ${isOnlineGuest ? '<p class="hint-text" style="margin-bottom:8px;">⏳ 等待房主开启下一局，或点击下方退出房间</p>' : ''}
    `;

    $('btnPlayAgain').classList.toggle('hidden', Boolean(isOnlineGuest));
    $('btnVictoryLobby').textContent = isOnlineGuest ? '🚪 退出房间' : '🏠 返回大厅';

    $('passPhoneModal').classList.add('hidden');
    $('checkinModal').classList.add('hidden');
    $('victoryModal').classList.remove('hidden');
  }

  // ==================== 地图缩放、iPhone 精准防抖触控与世界锚点双指捏合 ====================
  function clampCamera() {
    const s = Math.max(0.85, Math.min(4.0, app.camera.scale));
    app.camera.scale = s;
    const maxPanX = 1280 * s * 0.65;
    const maxPanY = 900 * s * 0.65;
    app.camera.tx = Math.max(1280 - 1280 * s - maxPanX, Math.min(maxPanX, app.camera.tx));
    app.camera.ty = Math.max(900 - 900 * s - maxPanY, Math.min(maxPanY, app.camera.ty));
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
    if (typeof window !== 'undefined' && window.innerWidth <= 600 && window.innerHeight > window.innerWidth) {
      const s = 1.22;
      app.camera.scale = s;
      app.camera.tx = 640 - 675 * s;
      app.camera.ty = 450 - 485 * s;
    } else {
      app.camera.scale = 1;
      app.camera.tx = 0;
      app.camera.ty = 0;
    }
    applyCameraTransform();
  }

  function zoomMapAroundSvgPoint(factor, svgX, svgY) {
    const prev = app.camera.scale;
    const next = Math.max(0.85, Math.min(4.0, prev * factor));
    app.camera.tx = svgX - ((svgX - app.camera.tx) / prev) * next;
    app.camera.ty = svgY - ((svgY - app.camera.ty) / prev) * next;
    app.camera.scale = next;
    applyCameraTransform();
  }

  function panToCity(cityId, targetScale) {
    const city = GameData.CITY_MAP[cityId];
    if (!city) return;
    const s = targetScale || Math.max(app.camera.scale, isCompactMobileScreen() ? 1.85 : 1.35);
    app.camera.scale = s;
    app.camera.tx = 640 - city.x * s;
    app.camera.ty = 450 - city.y * s;
    applyCameraTransform();
    focusCityOnMap(cityId);
  }

  function clientToSvgCoords(clientX, clientY) {
    const svg = $('boardSvg');
    const rect = svg.getBoundingClientRect();
    const scaleX = 1280 / Math.max(1, rect.width);
    const scaleY = 900 / Math.max(1, rect.height);
    const s = Math.max(scaleX, scaleY);
    const renderedW = 1280 / s;
    const renderedH = 900 / s;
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
    const city = GameData.CITY_MAP[cityId];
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
      if (node && GameData.CITY_MAP[node.dataset.city]) {
        showCityTooltip(GameData.CITY_MAP[node.dataset.city]);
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

    // ===== iPhone 多点触控：9px 死区内不调用 preventDefault 保留原生轻点 click，双指世界坐标锚点跟手捏合 =====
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
              // 9px 死区内不调用 preventDefault，确保 iOS Safari 轻点城市 100% 触发 click！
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
          const desiredScale = Math.max(
            0.85,
            Math.min(4.0, app.camera.pinchStartScale * (dist / app.camera.pinchStartDist))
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
      const viewer =
        app.mode === 'ONLINE'
          ? GameEngine.getPlayerById(app.game, app.online.myPlayerId) || GameEngine.getCurrentPlayer(app.game)
          : GameEngine.getCurrentPlayer(app.game);
      if (viewer) panToCity(viewer.cityId, isCompactMobileScreen() ? 1.85 : 1.4);
    });

    $('btnZoomIn').addEventListener('click', () => zoomMapAroundSvgPoint(1.25, 640, 450));
    $('btnZoomOut').addEventListener('click', () => zoomMapAroundSvgPoint(0.8, 640, 450));
    $('btnZoomReset').addEventListener('click', resetMapCamera);

    $('mobileTargetStrip').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-mobile-target]');
      if (!chip) return;
      const cid = chip.dataset.mobileTarget;
      panToCity(cid, 1.75);
      if (isLocalPlayerTurn() && app.game.turnPhase === 'MOVE') {
        onCityClicked(cid);
      }
    });

    $('publicCardsList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-focus-city]');
      if (!card) return;
      const cid = card.dataset.focusCity;
      focusCityOnMap(cid);
      if (isLocalPlayerTurn() && app.game.turnPhase === 'MOVE') onCityClicked(cid);
    });

    $('collectedCardsList').addEventListener('click', (e) => {
      const card = e.target.closest('[data-focus-city]');
      if (card) focusCityOnMap(card.dataset.focusCity);
    });

    // 空格键快捷掷骰：严格拦截所有弹窗/抽屉打开态，杜绝穿透弹窗误掷骰子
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
      if (isLocalPlayerTurn() && app.game && app.game.turnPhase === 'MOVE') {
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
      $('mobileDrawerTitle').textContent = '🎯 当前 3 张公共目标卡（点卡片飞往该城）';
      $('mobileDrawerBody').innerHTML = buildPublicCardsHtml(g);
    } else if (tab === 'album') {
      const viewer = app.mode === 'ONLINE' ? GameEngine.getPlayerById(g, app.online.myPlayerId) || curr : curr;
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
    scheduleLocalAIIfNeeded();
  }

  function bindTopbarAndModals() {
    $('btnToggleTargetPin').addEventListener('click', () => {
      app.showTargetPins = !app.showTargetPins;
      $('btnToggleTargetPin').innerHTML = `
        <span class="desktop-only">🎯 目标指引: ${app.showTargetPins ? '开' : '关'}</span>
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

    $('btnAtlas').addEventListener('click', () => $('atlasModal').classList.remove('hidden'));
    $('btnCloseAtlas').addEventListener('click', () => $('atlasModal').classList.add('hidden'));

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
      scheduleLocalAIIfNeeded();
    });

    $('btnCloseCheckin').addEventListener('click', onCheckinModalDismissed);

    $('btnBackMenu').addEventListener('click', () => {
      if (app.mode === 'ONLINE') {
        if (app.online.roomSnap && app.online.myPlayerId === app.online.roomSnap.hostSeatId) {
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
        if (app.online.roomSnap && app.online.myPlayerId === app.online.roomSnap.hostSeatId) {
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

  function renderAtlasModal(regionFilter) {
    const regions = ['全部', '华北', '东北', '华东', '华中', '华南', '西南', '西北'];
    $('atlasFilterBar').innerHTML = regions
      .map(
        (r) =>
          `<button type="button" class="btn-small" style="${
            r === regionFilter ? 'background:#eb5a3c;color:#fff;border-color:#cf3d22;' : ''
          }" data-atlas-reg="${r}">${r}</button>`
      )
      .join('');

    $('atlasFilterBar').querySelectorAll('button[data-atlas-reg]').forEach((btn) => {
      btn.addEventListener('click', () => renderAtlasModal(btn.dataset.atlasReg));
    });

    const list = GameData.CITIES.filter((c) => regionFilter === '全部' || c.region === regionFilter);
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
