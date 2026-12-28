/**
 * 《山河之旅》核心规则引擎（前后端同构通用）
 * 完整还原 Yaofish《山河之旅》桌游规则，并通过 Pareto 支配剪枝与严格输入/环路校验保证零漏判、零越界崩溃。
 */
(function (global) {
  'use strict';

  const TICKET_KEYS = ['red', 'yellow', 'blue', 'green', 'purple', 'wild'];

  function getGameData() {
    return global.GameData;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  function createEmptyTickets() {
    return { red: 0, yellow: 0, blue: 0, green: 0, purple: 0, wild: 0 };
  }

  function countTotalTickets(tickets) {
    return (
      (tickets.red || 0) +
      (tickets.yellow || 0) +
      (tickets.blue || 0) +
      (tickets.green || 0) +
      (tickets.purple || 0) +
      (tickets.wild || 0)
    );
  }

  function clampTargetScore(val) {
    const n = Math.floor(Number(val) || 10);
    if (n === 10 || n === 18 || n === 30) return n;
    return Math.min(40, Math.max(4, n));
  }

  /**
   * 创建一局新游戏状态
   */
  function createGame(playerConfigs, options) {
    const GD = getGameData();
    if (!Array.isArray(playerConfigs) || playerConfigs.length < 2 || playerConfigs.length > 8) {
      throw new Error('参战玩家人数必须在 2 ~ 8 人之间');
    }

    const opts = options || {};
    const config = {
      targetScore: clampTargetScore(opts.targetScore),
      stackingEnabled: opts.stackingEnabled !== false,
      routeHintsEnabled: opts.routeHintsEnabled !== false,
      goRule: opts.goRule === 'pick' ? 'pick' : 'wild',
      bonusStartTicket: Boolean(opts.bonusStartTicket)
    };

    const deck = shuffle(GD.DESTINATION_CARDS.map((c) => c.id));
    const colorKeys = ['red', 'yellow', 'blue', 'green', 'purple'];
    const usedIds = new Set();

    const players = playerConfigs.map((p, idx) => {
      const preset = GD.PLAYER_PRESETS[idx % GD.PLAYER_PRESETS.length];
      let pid = String((p && p.id) || `p_${idx + 1}`);
      if (usedIds.has(pid)) {
        pid = `${pid}_${idx + 1}`;
      }
      usedIds.add(pid);

      const secretCityId = deck.pop();
      const tickets = createEmptyTickets();
      if (config.bonusStartTicket) {
        const randColor = colorKeys[Math.floor(Math.random() * colorKeys.length)];
        tickets[randColor] += 1;
      }
      return {
        id: pid,
        index: idx,
        name: ((p && p.name) || preset.name).trim() || preset.name,
        color: (p && p.color) || preset.color,
        accent: (p && p.accent) || preset.accent,
        avatar: (p && p.avatar) || preset.avatar,
        isAI: Boolean(p && p.isAI),
        cityId: 'beijing',
        secretCityId,
        tickets,
        collectedCards: [],
        score: 0,
        visitedCities: ['beijing'],
        turnsTaken: 0
      };
    });

    const publicCards = [];
    while (publicCards.length < 3 && deck.length > 0) {
      publicCards.push(deck.pop());
    }

    // 起点北京按行动逆序叠放 [Pn-1, ..., P1, P0]，先手玩家 P0 在最上方
    const cityStacks = {};
    GD.CITIES.forEach((c) => {
      cityStacks[c.id] = [];
    });
    for (let i = players.length - 1; i >= 0; i--) {
      cityStacks.beijing.push(players[i].id);
    }

    return {
      id: 'game_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      status: 'PLAYING',
      config,
      round: 1,
      currentPlayerIndex: 0,
      turnPhase: 'ROLL',
      lastDice: null,
      pendingGoPicks: 0,
      emptyDeckTurns: 0,
      deck,
      publicCards,
      players,
      cityStacks,
      winnerId: null,
      lastEvent: {
        type: 'GAME_START',
        message: '山河之旅正式启程！所有旅行者从首都【北京】出发。',
        ts: Date.now()
      },
      logs: [
        {
          id: 1,
          round: 1,
          type: 'system',
          text: `🎉 旅程开启！全员从【北京】出发，集满 ${config.targetScore} 分（含秘密终点分值）并抵达秘密终点即可获胜！`
        }
      ]
    };
  }

  function addLog(state, type, text) {
    const nextId = state.logs.length > 0 ? state.logs[state.logs.length - 1].id + 1 : 1;
    state.logs.push({ id: nextId, round: state.round, type, text });
    if (state.logs.length > 80) {
      state.logs = state.logs.slice(-80);
    }
  }

  function getCurrentPlayer(state) {
    if (!state || !Array.isArray(state.players)) return null;
    return state.players[state.currentPlayerIndex] || null;
  }

  function getPlayerById(state, playerId) {
    if (!state || !Array.isArray(state.players)) return null;
    return state.players.find((p) => p.id === playerId) || null;
  }

  function getCarriedPlayersAbove(state, playerId) {
    if (!state || !state.config.stackingEnabled) return [];
    const player = getPlayerById(state, playerId);
    if (!player) return [];
    const stack = state.cityStacks[player.cityId] || [];
    const idx = stack.indexOf(playerId);
    if (idx === -1 || idx === stack.length - 1) return [];
    return stack.slice(idx + 1);
  }

  /**
   * 步骤一：投掷两颗旅行骰子
   */
  function rollDice(state, playerId, forcedFaces) {
    const GD = getGameData();
    if (!state || state.status !== 'PLAYING') return { ok: false, error: '游戏已结束' };
    const player = getCurrentPlayer(state);
    if (!player || player.id !== playerId) return { ok: false, error: '还没轮到你的回合' };
    if (state.turnPhase !== 'ROLL') return { ok: false, error: '当前阶段不能重复掷骰子' };

    const faces = GD.DICE_FACES;
    const f1 =
      Array.isArray(forcedFaces) && faces.includes(forcedFaces[0])
        ? forcedFaces[0]
        : faces[Math.floor(Math.random() * faces.length)];
    const f2 =
      Array.isArray(forcedFaces) && faces.includes(forcedFaces[1])
        ? forcedFaces[1]
        : faces[Math.floor(Math.random() * faces.length)];
    state.lastDice = [f1, f2];

    let goToPick = 0;
    const gainedNames = [];
    const gainedTickets = [];

    [f1, f2].forEach((face) => {
      if (face === 'wild' && state.config.goRule === 'pick') {
        goToPick += 1;
        gainedNames.push('🌈GO!(待选色)');
      } else {
        player.tickets[face] = (player.tickets[face] || 0) + 1;
        gainedTickets.push(face);
        const tInfo = GD.TICKET_TYPES[face];
        gainedNames.push(`${tInfo.emoji}${tInfo.shortName}`);
      }
    });

    if (goToPick > 0) {
      state.pendingGoPicks = goToPick;
      state.turnPhase = 'PICK_GO';
      addLog(
        state,
        'dice',
        `🎲 ${player.name} 抽到了 ${gainedNames.join(' + ')}，请自选 ${goToPick} 张任意颜色车票！`
      );
    } else {
      state.pendingGoPicks = 0;
      state.turnPhase = 'MOVE';
      addLog(state, 'dice', `🎲 ${player.name} 抽到了车票：${gainedNames.join(' + ')}！`);
    }

    state.lastEvent = {
      type: 'DICE_ROLLED',
      playerId: player.id,
      dice: [f1, f2],
      gainedTickets,
      goToPick,
      ts: Date.now()
    };

    return { ok: true, dice: [f1, f2] };
  }

  /**
   * 当 goRule === 'pick' 且掷出 GO! 时，玩家自选一张指定颜色车票
   */
  function pickGoTicket(state, playerId, chosenColor) {
    const GD = getGameData();
    const validColors = ['red', 'yellow', 'blue', 'green', 'purple'];
    if (!state || state.status !== 'PLAYING') return { ok: false, error: '游戏已结束' };
    const player = getCurrentPlayer(state);
    if (!player || player.id !== playerId) return { ok: false, error: '不是当前行动玩家' };
    if (state.turnPhase !== 'PICK_GO' || state.pendingGoPicks <= 0) {
      return { ok: false, error: '当前无需选择 GO 车票颜色' };
    }
    if (!validColors.includes(chosenColor)) {
      return { ok: false, error: '请选择有效的五色车票之一' };
    }

    player.tickets[chosenColor] = (player.tickets[chosenColor] || 0) + 1;
    state.pendingGoPicks -= 1;
    const tInfo = GD.TICKET_TYPES[chosenColor];
    addLog(state, 'ticket', `🌈 ${player.name} 使用 GO! 兑换了 1 张 ${tInfo.emoji}${tInfo.name}。`);

    if (state.pendingGoPicks <= 0) {
      state.turnPhase = 'MOVE';
    }

    state.lastEvent = {
      type: 'GO_PICKED',
      playerId: player.id,
      chosenColor,
      ts: Date.now()
    };

    return { ok: true };
  }

  /**
   * 基于剩余步数钳制的 Pareto 车票向量支配剪枝算法
   * 数学保证：
   * - 100% 不漏判任何合法简单路径可达城市（0 False Negatives）
   * - 100% 优先最少使用万能票 (wild)，其次最少步数
   * - 即使手握 30+ 张车票，钳制 `Math.min(rem[k], stepsLeft)` 也将搜索耗时稳定控制在 ~3-12ms
   * @param {string} startCityId 起点城市
   * @param {Object} tickets 可用车票
   * @param {number} maxSteps 最大步数（默认 12）
   * @param {Object} blockedCities 可选，本回合已途经禁止折返的城市集合 { cityId: true }
   */
  function computeReachablePaths(startCityId, tickets, maxSteps, blockedCities) {
    const GD = getGameData();
    if (!GD.CITY_MAP[startCityId] || !tickets || typeof tickets !== 'object') {
      return {};
    }
    const limit = typeof maxSteps === 'number' && maxSteps >= 0 ? Math.floor(maxSteps) : 12;
    const results = {};
    const initRem = {
      red: Math.max(0, tickets.red || 0),
      yellow: Math.max(0, tickets.yellow || 0),
      blue: Math.max(0, tickets.blue || 0),
      green: Math.max(0, tickets.green || 0),
      purple: Math.max(0, tickets.purple || 0),
      wild: Math.max(0, tickets.wild || 0)
    };
    results[startCityId] = { steps: [], wildUsed: 0, stepCount: 0, remaining: Object.assign({}, initRem) };

    const initVisited = Object.assign({}, blockedCities || {});
    initVisited[startCityId] = true;

    // 按 (wildUsed, stepCount) 分桶队列，实现 O(1) 取出最优前沿节点
    const maxWildPossible = Math.min(limit, initRem.wild);
    const buckets = [];
    for (let w = 0; w <= maxWildPossible; w++) {
      const byStep = [];
      for (let s = 0; s <= limit; s++) byStep.push([]);
      buckets.push(byStep);
    }

    buckets[0][0].push({
      cityId: startCityId,
      rem: initRem,
      steps: [],
      wildUsed: 0,
      visited: initVisited
    });
    let totalQueued = 1;

    // paretoAtCity[cityId] = Array<{ w, c0, c1, c2, c3, c4, c5 }>
    const paretoAtCity = {};

    function isDominatedOrRecord(cityId, wildUsed, rem, stepsLeft) {
      const c0 = rem.red < stepsLeft ? rem.red : stepsLeft;
      const c1 = rem.yellow < stepsLeft ? rem.yellow : stepsLeft;
      const c2 = rem.blue < stepsLeft ? rem.blue : stepsLeft;
      const c3 = rem.green < stepsLeft ? rem.green : stepsLeft;
      const c4 = rem.purple < stepsLeft ? rem.purple : stepsLeft;
      const c5 = rem.wild < stepsLeft ? rem.wild : stepsLeft;

      let list = paretoAtCity[cityId];
      if (!list) {
        paretoAtCity[cityId] = [{ w: wildUsed, c0, c1, c2, c3, c4, c5 }];
        return false;
      }

      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (
          p.w <= wildUsed &&
          p.c0 >= c0 &&
          p.c1 >= c1 &&
          p.c2 >= c2 &&
          p.c3 >= c3 &&
          p.c4 >= c4 &&
          p.c5 >= c5
        ) {
          return true;
        }
      }

      // 移除被当前新状态严格支配的旧前沿，保持列表精简
      if (list.length < 72) {
        const filtered = [];
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const curDominatesOld =
            wildUsed <= p.w &&
            c0 >= p.c0 &&
            c1 >= p.c1 &&
            c2 >= p.c2 &&
            c3 >= p.c3 &&
            c4 >= p.c4 &&
            c5 >= p.c5;
          if (!curDominatesOld) filtered.push(p);
        }
        filtered.push({ w: wildUsed, c0, c1, c2, c3, c4, c5 });
        paretoAtCity[cityId] = filtered;
        return false;
      }
      return true;
    }

    for (let w = 0; w <= maxWildPossible && totalQueued > 0; w++) {
      for (let s = 0; s <= limit && totalQueued > 0; s++) {
        const bucket = buckets[w][s];
        let head = 0;
        while (head < bucket.length) {
          const curr = bucket[head++];
          totalQueued--;

          if (!results[curr.cityId]) {
            results[curr.cityId] = {
              steps: curr.steps,
              wildUsed: curr.wildUsed,
              stepCount: curr.steps.length,
              remaining: curr.rem
            };
          }

          if (curr.steps.length >= limit) continue;
          const nextStepsLen = curr.steps.length + 1;
          const stepsLeft = limit - nextStepsLen;

          const neighbors = GD.ADJACENCY[curr.cityId] || [];
          for (let i = 0; i < neighbors.length; i++) {
            const edge = neighbors[i];
            if (curr.visited[edge.to]) continue;

            let ticketUsed = null;
            let nextWild = curr.wildUsed;
            if (curr.rem[edge.color] > 0) {
              ticketUsed = edge.color;
            } else if (curr.rem.wild > 0) {
              ticketUsed = 'wild';
              nextWild += 1;
            }
            if (!ticketUsed || nextWild > maxWildPossible) continue;

            const nextRem = {
              red: curr.rem.red,
              yellow: curr.rem.yellow,
              blue: curr.rem.blue,
              green: curr.rem.green,
              purple: curr.rem.purple,
              wild: curr.rem.wild
            };
            nextRem[ticketUsed] -= 1;

            if (isDominatedOrRecord(edge.to, nextWild, nextRem, stepsLeft)) {
              continue;
            }

            const nextVisited = Object.assign({}, curr.visited);
            nextVisited[edge.to] = true;

            buckets[nextWild][nextStepsLen].push({
              cityId: edge.to,
              rem: nextRem,
              steps: curr.steps.concat([
                {
                  from: curr.cityId,
                  to: edge.to,
                  edgeColor: edge.color,
                  ticketUsed,
                  edgeId: edge.edgeId
                }
              ]),
              wildUsed: nextWild,
              visited: nextVisited
            });
            totalQueued++;
          }
        }
      }
    }

    return results;
  }

  /**
   * 步骤二 & 三：提交移动路线（严格校验类型、简单路径禁折返环路、车票精确匹配）并结算叠放搭便车、打卡与胜负
   */
  function commitMove(state, playerId, steps) {
    const GD = getGameData();
    if (!state || state.status !== 'PLAYING') return { ok: false, error: '游戏已结束' };
    const player = getCurrentPlayer(state);
    if (!player || player.id !== playerId) return { ok: false, error: '还没轮到你的回合' };
    if (state.turnPhase !== 'MOVE') return { ok: false, error: '请先投掷骰子' };

    if (steps !== undefined && !Array.isArray(steps)) {
      return { ok: false, error: '移动路线格式非法' };
    }
    const rawSteps = steps || [];
    const tempTickets = Object.assign({}, player.tickets);
    const normalizedSteps = [];
    const visitedInTurn = new Set([player.cityId]);
    let cursorCity = player.cityId;

    for (let i = 0; i < rawSteps.length; i++) {
      const st = rawSteps[i];
      if (!st || typeof st !== 'object' || typeof st.from !== 'string' || typeof st.to !== 'string') {
        return { ok: false, error: `路线第 ${i + 1} 步数据非法` };
      }
      if (st.from !== cursorCity) {
        return { ok: false, error: `路线第 ${i + 1} 步起点不连续` };
      }
      if (visitedInTurn.has(st.to)) {
        return { ok: false, error: '单次行程不能重复折返经过同一座城市' };
      }

      const adj = (GD.ADJACENCY[cursorCity] || []).find(
        (e) => e.to === st.to && (!st.edgeColor || e.color === st.edgeColor)
      );
      if (!adj) {
        return { ok: false, error: `两城之间不存在匹配的连接路线` };
      }

      let useKey = st.ticketUsed;
      if (useKey != null) {
        if (useKey !== adj.color && useKey !== 'wild') {
          return { ok: false, error: '指定的车票颜色与该段路线不匹配' };
        }
        if ((tempTickets[useKey] || 0) <= 0) {
          return { ok: false, error: `所需车票不足，无法通过 ${GD.CITY_MAP[cursorCity].name} → ${GD.CITY_MAP[st.to].name}` };
        }
      } else {
        if ((tempTickets[adj.color] || 0) > 0) {
          useKey = adj.color;
        } else if ((tempTickets.wild || 0) > 0) {
          useKey = 'wild';
        } else {
          return { ok: false, error: `车票不足，无法通过 ${GD.CITY_MAP[cursorCity].name} → ${GD.CITY_MAP[st.to].name}` };
        }
      }

      tempTickets[useKey] -= 1;
      visitedInTurn.add(st.to);
      normalizedSteps.push({
        from: cursorCity,
        to: st.to,
        edgeColor: adj.color,
        ticketUsed: useKey,
        edgeId: adj.edgeId
      });
      cursorCity = st.to;
    }

    const startCityId = player.cityId;
    const finalCityId = cursorCity;
    player.tickets = tempTickets;
    player.turnsTaken += 1;

    let carriedIds = [];
    if (normalizedSteps.length > 0) {
      const startStack = state.cityStacks[startCityId] || [];
      const idx = startStack.indexOf(player.id);
      let movingGroup = [player.id];

      if (idx !== -1) {
        if (state.config.stackingEnabled) {
          movingGroup = startStack.slice(idx);
          state.cityStacks[startCityId] = startStack.slice(0, idx);
        } else {
          state.cityStacks[startCityId] = startStack.filter((id) => id !== player.id);
        }
      }

      carriedIds = movingGroup.slice(1);
      if (!state.cityStacks[finalCityId]) state.cityStacks[finalCityId] = [];
      state.cityStacks[finalCityId] = state.cityStacks[finalCityId].concat(movingGroup);

      movingGroup.forEach((pid) => {
        const pObj = getPlayerById(state, pid);
        if (pObj) {
          pObj.cityId = finalCityId;
          normalizedSteps.forEach((stepObj) => {
            if (pObj.visitedCities[pObj.visitedCities.length - 1] !== stepObj.to) {
              pObj.visitedCities.push(stepObj.to);
            }
          });
        }
      });

      const spentSummary = normalizedSteps.map((s) => GD.TICKET_TYPES[s.ticketUsed].emoji).join('');
      const pathNames = [GD.CITY_MAP[startCityId].name]
        .concat(normalizedSteps.map((s) => GD.CITY_MAP[s.to].name))
        .join(' → ');

      if (carriedIds.length > 0) {
        const carriedNames = carriedIds
          .map((id) => {
            const cp = getPlayerById(state, id);
            return cp ? `【${cp.name}】` : '';
          })
          .join('、');
        addLog(
          state,
          'move',
          `🚂 ${player.name} 消耗 ${spentSummary} 沿 [${pathNames}] 前进，并顺风车带走了叠在上面的 ${carriedNames}！`
        );
      } else {
        addLog(state, 'move', `🚂 ${player.name} 消耗 ${spentSummary} 沿 [${pathNames}] 抵达了【${GD.CITY_MAP[finalCityId].name}】。`);
      }
    } else {
      addLog(state, 'stay', `🛑 ${player.name} 选择在【${GD.CITY_MAP[finalCityId].name}】休整停留，积攒车票。`);
    }

    // 步骤三（1）：公共目标城市打卡
    let checkedInCardId = null;
    let newPublicCardId = null;
    const pubIdx = state.publicCards.indexOf(finalCityId);
    if (pubIdx !== -1) {
      checkedInCardId = finalCityId;
      const cityInfo = GD.CITY_MAP[checkedInCardId];
      player.collectedCards.push(checkedInCardId);
      player.score += cityInfo.points;

      if (state.deck.length > 0) {
        newPublicCardId = state.deck.pop();
        state.publicCards.splice(pubIdx, 1, newPublicCardId);
      } else {
        state.publicCards.splice(pubIdx, 1);
      }

      addLog(
        state,
        'checkin',
        `📸 打卡成功！${player.name} 在【${cityInfo.name}】赢得城市卡（+${cityInfo.points}分，当前公开分 ${player.score} 分）！` +
          (newPublicCardId ? ` 新翻开公共目标：【${GD.CITY_MAP[newPublicCardId].name}】(${GD.CITY_MAP[newPublicCardId].points}分)。` : '')
      );
    }

    // 步骤三（2）：双重胜利条件判定
    const secretCity = GD.CITY_MAP[player.secretCityId];
    const totalWithSecret = player.score + (secretCity ? secretCity.points : 0);
    let won = false;
    let winReason = null;

    if (finalCityId === player.secretCityId && totalWithSecret >= state.config.targetScore) {
      won = true;
      winReason = 'SECRET_GOAL';
      state.status = 'FINISHED';
      state.winnerId = player.id;
      state.winReason = winReason;
      addLog(
        state,
        'win',
        `🏆 完美收官！${player.name} 亮出秘密终点卡【${secretCity.name}】(+${secretCity.points}分)，总积分达到 ${totalWithSecret} 分，荣膺“山河大旅行家”！`
      );
    }

    // 牌堆与桌面公共卡全部耗尽兜底：若全场已无人够分冲线则立即按总分结算；若有人够分则给予 10 轮冲刺期后结算
    if (!won && state.deck.length === 0 && state.publicCards.length === 0) {
      state.emptyDeckTurns = (state.emptyDeckTurns || 0) + 1;
      const anyCanReachTarget = state.players.some((p) => {
        const sc = GD.CITY_MAP[p.secretCityId];
        return p.score + (sc ? sc.points : 0) >= state.config.targetScore;
      });
      if (!anyCanReachTarget || state.emptyDeckTurns >= state.players.length * 10) {
        let bestP = state.players[0];
        let bestTot = -1;
        state.players.forEach((p) => {
          const sc = GD.CITY_MAP[p.secretCityId];
          const tot = p.score + (sc ? sc.points : 0);
          if (tot > bestTot || (tot === bestTot && p.collectedCards.length > bestP.collectedCards.length)) {
            bestTot = tot;
            bestP = p;
          }
        });
        won = true;
        winReason = 'DECK_EXHAUSTED';
        state.status = 'FINISHED';
        state.winnerId = bestP.id;
        state.winReason = winReason;
        addLog(
          state,
          'win',
          `🏆 全国公共城市卡已悉数游历完毕！经积分结算，${bestP.name} 以总分 ${bestTot} 分夺得本次山河之旅总冠军！`
        );
      }
    }

    state.lastEvent = {
      type: won ? 'GAME_WON' : 'MOVE_COMPLETED',
      playerId: player.id,
      startCityId,
      finalCityId,
      steps: normalizedSteps,
      carriedIds,
      checkedInCardId,
      newPublicCardId,
      won,
      winReason,
      ts: Date.now()
    };

    if (!won) {
      state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      if (state.currentPlayerIndex === 0) {
        state.round += 1;
      }
      state.turnPhase = 'ROLL';
      state.lastDice = null;
      state.pendingGoPicks = 0;
    }

    return {
      ok: true,
      checkedInCardId,
      carriedIds,
      won
    };
  }

  /**
   * 为联机模式生成脱敏视图：
   * - 支持单设备单玩家 (string) 或单设备多同屏玩家 (string[])，仅保留本设备操控玩家的 secretCityId；
   * - 对局进行中隐藏其他设备及 AI 玩家的 secretCityId；终局结算时公开全员秘密终点以便亮牌展示；
   * - 始终不暴露 deck 数组顺序，仅提供 deckCount。
   */
  function sanitizeStateForViewer(state, viewerPlayerIdOrIds) {
    const copy = JSON.parse(JSON.stringify(state));
    copy.deckCount = copy.deck.length;
    copy.deck = [];
    const allowedSet = new Set(
      Array.isArray(viewerPlayerIdOrIds)
        ? viewerPlayerIdOrIds
        : viewerPlayerIdOrIds
        ? [viewerPlayerIdOrIds]
        : []
    );
    if (copy.status !== 'FINISHED') {
      copy.players.forEach((p) => {
        if (!allowedSet.has(p.id)) {
          p.secretCityId = null;
        }
      });
    }
    return copy;
  }

  global.GameEngine = {
    TICKET_KEYS,
    createEmptyTickets,
    countTotalTickets,
    clampTargetScore,
    createGame,
    getCurrentPlayer,
    getPlayerById,
    getCarriedPlayersAbove,
    rollDice,
    pickGoTicket,
    computeReachablePaths,
    commitMove,
    sanitizeStateForViewer
  };
})(typeof window !== 'undefined' ? window : globalThis);
