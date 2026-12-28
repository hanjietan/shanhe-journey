/**
 * 《山河之旅》智能 AI 旅伴决策模块（前后端同构）
 */
(function (global) {
  'use strict';

  function getPack(state) {
    const GD = global.GameData;
    return typeof GD.getMapPack === 'function' ? GD.getMapPack(state) : GD;
  }

  /**
   * 计算从起点到全图所有城市的无权等效车票距离 (rawHops，计入 cost=2 越洋航线) 与手牌加权距离 (dist)
   * 按路径实际剩余车票扣减，兼容 cost=1 陆海线与 cost=2 洲际越洋快线
   */
  function evaluateShortestDistances(startCityId, tickets, mapPack) {
    const pack = mapPack || global.GameData;
    const dist = {};
    const rawHops = {};
    const remAtNode = {};

    pack.CITIES.forEach((c) => {
      dist[c.id] = Infinity;
      rawHops[c.id] = Infinity;
    });
    if (!pack.CITY_MAP[startCityId]) return { dist, rawHops };
    dist[startCityId] = 0;
    rawHops[startCityId] = 0;
    remAtNode[startCityId] = Object.assign({}, tickets);

    const visited = {};
    for (let iter = 0; iter < pack.CITIES.length; iter++) {
      let u = null;
      let best = Infinity;
      for (let i = 0; i < pack.CITIES.length; i++) {
        const cid = pack.CITIES[i].id;
        if (!visited[cid] && dist[cid] < best) {
          best = dist[cid];
          u = cid;
        }
      }
      if (!u) break;
      visited[u] = true;

      const uRem = remAtNode[u] || {};
      const edges = pack.ADJACENCY[u] || [];
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const cost = e.cost || 1;
        const pureAvail = Math.min(cost, uRem[e.color] || 0);
        const remNeed = cost - pureAvail;
        const wildAvail = Math.min(remNeed, uRem.wild || 0);
        const missing = remNeed - wildAvail;

        const w = pureAvail * 0.38 + wildAvail * 0.52 + missing * 1.18;
        if (dist[u] + w < dist[e.to]) {
          dist[e.to] = dist[u] + w;
          rawHops[e.to] = rawHops[u] + cost;
          const nextRem = Object.assign({}, uRem);
          if (pureAvail > 0) nextRem[e.color] -= pureAvail;
          if (wildAvail > 0) nextRem.wild -= wildAvail;
          remAtNode[e.to] = nextRem;
        }
      }
    }

    return { dist, rawHops };
  }

  /**
   * 决定当前 AI 最想前往的主目标城市 ID
   */
  function choosePrimaryTarget(state, player) {
    const pack = getPack(state);
    const secretCity = pack.CITY_MAP[player.secretCityId];
    const secretPts = secretCity ? secretCity.points : 0;
    const readyToWin = player.score + secretPts >= state.config.targetScore;

    if (readyToWin && player.secretCityId) {
      return { targetCityId: player.secretCityId, mode: 'WIN' };
    }

    const { dist } = evaluateShortestDistances(player.cityId, player.tickets, pack);
    const emptyTk = { red: 0, yellow: 0, blue: 0, green: 0, purple: 0, wild: 0 };
    const secretDistMap = player.secretCityId
      ? evaluateShortestDistances(player.secretCityId, emptyTk, pack).rawHops
      : {};

    const neededPoints = state.config.targetScore - (player.score + secretPts);
    let bestTarget = null;
    let bestScore = -Infinity;

    state.publicCards.forEach((cid) => {
      const city = pack.CITY_MAP[cid];
      if (!city) return;
      const d = Math.max(0.35, dist[cid]);
      const finishesQuota = city.points >= neededPoints ? 2.2 : 0;
      const distToSecretPenalty = (secretDistMap[cid] || 4) * 0.2;
      const utility = (city.points * 2.2 + finishesQuota) / (d + 0.6) - distToSecretPenalty;

      if (utility > bestScore) {
        bestScore = utility;
        bestTarget = cid;
      }
    });

    return {
      targetCityId: bestTarget || player.secretCityId || 'beijing',
      mode: 'COLLECT'
    };
  }

  /**
   * 当 goRule === 'pick' 时，利用手牌加权最短路找出通往目标最紧缺的车票颜色
   */
  function decideGoColor(state, player) {
    const pack = getPack(state);
    const colors = ['red', 'yellow', 'blue', 'green', 'purple'];
    const { targetCityId } = choosePrimaryTarget(state, player);

    let bestColor = colors[0];
    let bestDist = Infinity;

    for (let i = 0; i < colors.length; i++) {
      const c = colors[i];
      const testTickets = Object.assign({}, player.tickets);
      testTickets[c] = (testTickets[c] || 0) + 1;
      const d = evaluateShortestDistances(player.cityId, testTickets, pack).dist[targetCityId];
      const tieBreak = (player.tickets[c] || 0) * 0.01;
      if (d + tieBreak < bestDist) {
        bestDist = d + tieBreak;
        bestColor = c;
      }
    }
    return bestColor;
  }

  /**
   * AI 在 MOVE 阶段选择最佳移动路径 steps
   */
  function decideMoveSteps(state, player) {
    const GE = global.GameEngine;
    const pack = getPack(state);
    const mapId = state.config && state.config.mapId;
    const reachable = GE.computeReachablePaths(player.cityId, player.tickets, 12, null, mapId);
    const reachableIds = Object.keys(reachable);

    const secretCity = pack.CITY_MAP[player.secretCityId];
    const secretPts = secretCity ? secretCity.points : 0;
    const readyToWin = player.score + secretPts >= state.config.targetScore;

    // 1. 若积分达标且本回合能直达秘密终点，立即冲线夺冠！
    if (readyToWin && reachable[player.secretCityId]) {
      return reachable[player.secretCityId].steps;
    }

    // 2. 仅当积分尚未达标 (!readyToWin) 时，才主动去打卡公共目标卡（避免已够分还反向绕路抢卡！）
    if (!readyToWin) {
      let bestDirectCard = null;
      let bestDirectValue = -Infinity;
      state.publicCards.forEach((cid) => {
        if (reachable[cid]) {
          const plan = reachable[cid];
          const pts = pack.CITY_MAP[cid].points;
          const reachesWinQuota = player.score + pts + secretPts >= state.config.targetScore ? 5 : 0;
          const val = pts * 4 + reachesWinQuota - plan.wildUsed * 1.2 - plan.stepCount * 0.25;
          if (val > bestDirectValue) {
            bestDirectValue = val;
            bestDirectCard = plan.steps;
          }
        }
      });
      if (bestDirectCard) {
        return bestDirectCard;
      }
    }

    // 3. 向主目标（够分时即为 secretCityId，未够分时为最优公共目标卡）稳步推进
    const { targetCityId } = choosePrimaryTarget(state, player);
    const emptyTk = { red: 0, yellow: 0, blue: 0, green: 0, purple: 0, wild: 0 };
    const targetHopMap = evaluateShortestDistances(targetCityId, emptyTk, pack).rawHops;

    const currentHops = targetHopMap[player.cityId];
    const totalHand = GE.countTotalTickets(player.tickets);

    let bestAdvanceCity = player.cityId;
    let bestAdvanceVal = 0;

    reachableIds.forEach((cid) => {
      if (cid === player.cityId) return;
      const plan = reachable[cid];
      const newHops = targetHopMap[cid];
      const hopGain = currentHops - newHops;
      if (hopGain <= 0) return;

      if (plan.wildUsed > 0 && totalHand < 5 && hopGain < 2 && !readyToWin) return;

      const bonusCheckin = state.publicCards.includes(cid) ? 1.5 : 0;
      const score = hopGain * 2.0 + bonusCheckin - plan.wildUsed * 1.4 - plan.stepCount * 0.15;
      if (score > bestAdvanceVal) {
        bestAdvanceVal = score;
        bestAdvanceCity = cid;
      }
    });

    if (bestAdvanceCity !== player.cityId) {
      return reachable[bestAdvanceCity].steps;
    }

    return [];
  }

  global.GameAI = {
    choosePrimaryTarget,
    decideGoColor,
    decideMoveSteps
  };
})(typeof window !== 'undefined' ? window : globalThis);
