/**
 * 《山河之旅》中国手绘风地理版图投影与矢量绘制模块
 * 采用圆锥等角微调投影 (Conic-adjusted Lon/Lat -> 1280x900 SVG ViewBox)
 * 确保50座城市、黄河长江、海岸线、海南岛、台湾岛及南海诸岛附图精准对齐。
 */
(function (global) {
  'use strict';

  const VIEW_WIDTH = 1280;
  const VIEW_HEIGHT = 900;

  /**
   * 将真实经纬度 (lon, lat) 投影到 1280x900 版图平面
   * 中心经线 104.5°E，呈现标准中国雄鸡版图弧度
   */
  function projectLonLat(lon, lat) {
    const lon0 = 104.5;
    const lat0 = 35.8;
    const rad = Math.PI / 180;
    // 随纬度变化的半径（模拟兰勃特等角圆锥投影弧度，横向舒展适配宽屏版图）
    const r0 = 1820;
    const r = r0 - (lat - lat0) * 23.6;
    const theta = (lon - lon0) * 0.66 * rad;

    const x = 615 + r * Math.sin(theta);
    const y = 476 - (r0 - r * Math.cos(theta));
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }

  /**
   * Catmull-Rom 转平滑三次贝塞尔 SVG Path
   */
  function pointsToSmoothPath(coords, closed, tension) {
    const t = typeof tension === 'number' ? tension : 0.22;
    const pts = coords.map(c => projectLonLat(c[0], c[1]));
    if (pts.length < 2) return '';
    const n = pts.length;
    const getPt = (idx) => {
      if (closed) return pts[(idx + n) % n];
      return pts[Math.max(0, Math.min(n - 1, idx))];
    };

    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    const count = closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const p0 = getPt(i - 1);
      const p1 = getPt(i);
      const p2 = getPt(i + 1);
      const p3 = getPt(i + 2);

      const cp1x = +(p1[0] + (p2[0] - p0[0]) * t).toFixed(1);
      const cp1y = +(p1[1] + (p2[1] - p0[1]) * t).toFixed(1);
      const cp2x = +(p2[0] - (p3[0] - p1[0]) * t).toFixed(1);
      const cp2y = +(p2[1] - (p3[1] - p1[1]) * t).toFixed(1);

      d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2[0]} ${p2[1]}`;
    }
    if (closed) d += ' Z';
    return d;
  }

  // 中国大陆海岸线与国界（按顺时针真实经纬度采样）
  const MAINLAND_COORDS = [
    // 黑龙江北部（雄鸡冠顶）
    [122.3, 53.5], [124.6, 53.1], [126.5, 51.6], [127.6, 50.1], [129.6, 49.3],
    [131.0, 48.8], [133.2, 48.3], [134.7, 48.3], [134.1, 47.0], [133.1, 45.4],
    [131.3, 44.5], [131.1, 43.2], [130.5, 42.5], [129.3, 42.1], [128.1, 41.8],
    [126.5, 41.2], [124.4, 40.0],
    // 渤海与黄海海岸
    [122.8, 39.4], [121.3, 38.8], [122.1, 40.5], [121.0, 40.9], [119.8, 39.9],
    [118.9, 39.0], [117.8, 39.0], [117.8, 38.2], [119.0, 37.8], [120.5, 37.7],
    [122.5, 37.4], [121.6, 36.7], [120.4, 36.0], [119.4, 34.8], [120.5, 33.6],
    [121.6, 32.1],
    // 东海与东南沿海
    [121.9, 31.1], [121.3, 30.4], [122.0, 29.9], [121.6, 28.6], [120.7, 27.7],
    [120.2, 26.8], [119.7, 25.8], [118.9, 24.8], [118.1, 24.3], [116.8, 23.3],
    // 华南沿海与雷州半岛
    [115.4, 22.7], [114.3, 22.3], [113.5, 22.1], [112.0, 21.6], [110.5, 21.1],
    [110.1, 20.3], [109.8, 20.9], [109.1, 21.5], [108.1, 21.5],
    // 西南边境（广西、云南、西藏）
    [106.7, 22.0], [105.8, 23.0], [104.0, 22.6], [102.7, 22.5], [101.4, 21.3],
    [100.1, 21.6], [99.2, 23.2], [97.8, 24.0], [98.4, 25.5], [98.6, 27.7],
    [97.4, 28.5], [95.0, 28.4], [92.0, 27.9], [89.0, 27.4], [86.9, 27.9],
    [84.5, 28.6], [81.4, 30.2], [79.6, 31.5], [78.8, 33.6], [78.3, 35.4],
    // 西北边境（帕米尔、天山、阿尔泰山）
    [75.4, 36.7], [73.8, 38.6], [74.4, 39.9], [76.4, 40.6], [78.8, 41.3],
    [80.3, 42.3], [80.2, 44.3], [82.0, 45.3], [83.1, 46.9], [85.6, 47.4],
    [87.7, 49.1], [89.4, 48.1], [91.1, 46.7], [93.8, 45.0], [96.3, 43.3],
    // 北疆与内蒙古高原弧线
    [99.6, 42.7], [103.5, 42.3], [107.2, 42.4], [111.5, 43.6], [114.6, 44.8],
    [117.2, 46.3], [119.7, 46.9], [119.6, 47.7], [116.4, 48.0], [115.7, 49.5],
    [117.8, 49.9], [119.5, 50.5], [120.7, 52.1]
  ];

  // 海南岛
  const HAINAN_COORDS = [
    [110.3, 20.05], [111.0, 19.65], [110.5, 18.75], [109.5, 18.25],
    [108.7, 18.6], [108.65, 19.35], [109.45, 19.9]
  ];

  // 台湾岛
  const TAIWAN_COORDS = [
    [121.6, 25.25], [122.0, 25.0], [121.55, 23.8], [120.95, 22.4],
    [120.75, 21.92], [120.22, 22.65], [120.12, 23.5], [120.6, 24.5],
    [121.15, 25.08]
  ];

  // 黄河干流（几字弯）
  const YELLOW_RIVER_COORDS = [
    [96.2, 34.8], [98.5, 34.7], [100.8, 35.6], [103.8, 36.1], [105.2, 37.5],
    [106.3, 38.5], [107.0, 40.4], [109.8, 40.6], [111.2, 39.4], [110.4, 36.2],
    [110.3, 34.6], [112.4, 34.8], [113.7, 34.9], [115.5, 35.4], [117.0, 36.7],
    [118.8, 37.7]
  ];

  // 长江干流
  const YANGTZE_RIVER_COORDS = [
    [91.5, 33.8], [94.8, 32.8], [97.4, 31.1], [99.5, 28.4], [100.2, 26.9],
    [102.2, 26.6], [104.6, 28.8], [106.6, 29.6], [108.9, 30.8], [111.3, 30.7],
    [113.1, 29.6], [114.3, 30.6], [116.0, 29.8], [117.5, 30.8], [118.8, 32.1],
    [120.3, 31.9], [121.7, 31.5]
  ];

  // 七大地理风貌柔色分区（置于大陆裁剪遮罩内，营造手绘桌游地图质感）
  const REGION_PATCHES = [
    {
      name: '青藏雪域',
      fill: '#EDE4F7',
      labelPos: [87.5, 32.2],
      coords: [
        [77, 36], [90, 36.5], [99, 35.5], [101, 31], [98, 27], [88, 26], [78, 30]
      ]
    },
    {
      name: '西北大漠丝路',
      fill: '#FCEACB',
      labelPos: [85.5, 42.2],
      coords: [
        [73, 38], [86, 50], [104, 43], [108, 37], [105, 34], [96, 36], [77, 36]
      ]
    },
    {
      name: '塞北草原',
      fill: '#E2F3D5',
      labelPos: [111.5, 42.6],
      coords: [
        [103, 43], [116, 50], [121, 50], [119, 42], [112, 39], [106, 38]
      ]
    },
    {
      name: '白山黑水',
      fill: '#DCEEFB',
      labelPos: [127.0, 46.8],
      coords: [
        [119, 54], [136, 49], [131, 41], [121, 39], [119, 45]
      ]
    },
    {
      name: '华北平原',
      fill: '#FFF4CE',
      labelPos: [115.2, 37.8],
      coords: [
        [110, 41], [120, 41], [123, 37], [118, 34], [110, 34.5]
      ]
    },
    {
      name: '巴蜀云贵',
      fill: '#DFF5E3',
      labelPos: [101.8, 26.8],
      coords: [
        [97, 29], [108, 33], [109, 25], [101, 21], [97, 24]
      ]
    },
    {
      name: '江南与岭南',
      fill: '#E0F7EE',
      labelPos: [115.0, 27.6],
      coords: [
        [108, 33], [123, 34], [123, 21], [106, 20], [108, 26]
      ]
    }
  ];

  // 版图装饰风物小图标（不遮挡路线，增添山河人文童趣）
  const MAP_DECORATIONS = [
    { lon: 84.5, lat: 40.5, icon: '🐪', text: '塔克拉玛干' },
    { lon: 87.2, lat: 30.8, icon: '🏔️', text: '喜马拉雅' },
    { lon: 113.5, lat: 43.2, icon: '🐎', text: '内蒙古草原' },
    { lon: 127.8, lat: 48.8, icon: '🌲', text: '兴安林海' },
    { lon: 103.5, lat: 39.2, icon: '🏜️', text: '河西走廊' },
    { lon: 124.2, lat: 32.8, icon: '⛵', text: '东海扬帆' },
    { lon: 115.5, lat: 19.6, icon: '🐋', text: '南海碧波' }
  ];

  /**
   * 生成底层中国地图 SVG 字符串（不含路线与城市节点）
   */
  function buildBaseMapSVG() {
    const mainlandPath = pointsToSmoothPath(MAINLAND_COORDS, true, 0.2);
    const hainanPath = pointsToSmoothPath(HAINAN_COORDS, true, 0.22);
    const taiwanPath = pointsToSmoothPath(TAIWAN_COORDS, true, 0.22);
    const yellowRiverPath = pointsToSmoothPath(YELLOW_RIVER_COORDS, false, 0.24);
    const yangtzeRiverPath = pointsToSmoothPath(YANGTZE_RIVER_COORDS, false, 0.24);

    const patchesHtml = REGION_PATCHES.map(p => {
      const d = pointsToSmoothPath(p.coords, true, 0.25);
      return `<path d="${d}" fill="${p.fill}" opacity="0.82" />`;
    }).join('');

    const regionLabelsHtml = REGION_PATCHES.map(p => {
      const [lx, ly] = projectLonLat(p.labelPos[0], p.labelPos[1]);
      return `<text x="${lx}" y="${ly}" class="map-region-watermark">${p.name}</text>`;
    }).join('');

    const decorsHtml = MAP_DECORATIONS.map(item => {
      const [dx, dy] = projectLonLat(item.lon, item.lat);
      return `
        <g class="map-decor" transform="translate(${dx}, ${dy})">
          <text x="0" y="0" text-anchor="middle" font-size="20">${item.icon}</text>
          <text x="0" y="15" text-anchor="middle" class="map-decor-label">${item.text}</text>
        </g>
      `;
    }).join('');

    return `
      <defs>
        <linearGradient id="oceanGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#D9F0FF" />
          <stop offset="55%" stop-color="#C3E6FC" />
          <stop offset="100%" stop-color="#A8DAFA" />
        </linearGradient>
        <linearGradient id="landBaseGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#FFFDF5" />
          <stop offset="100%" stop-color="#F8F3E3" />
        </linearGradient>
        <filter id="landShadow" x="-5%" y="-5%" width="112%" height="112%">
          <feDropShadow dx="0" dy="6" stdDeviation="7" flood-color="#5B8FB9" flood-opacity="0.32" />
        </filter>
        <filter id="nodeGlow" filterUnits="userSpaceOnUse" x="-100" y="-100" width="1480" height="1100">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id="chinaMainlandClip">
          <path d="${mainlandPath}" />
        </clipPath>
        <pattern id="gridWave" width="60" height="60" patternUnits="userSpaceOnUse">
          <path d="M 8 30 Q 18 24, 28 30 T 48 30" fill="none" stroke="#96C9F0" stroke-width="1.2" opacity="0.38" />
        </pattern>
      </defs>

      <!-- 海洋底纹 -->
      <rect x="0" y="0" width="${VIEW_WIDTH}" height="${VIEW_HEIGHT}" fill="url(#oceanGrad)" />
      <rect x="0" y="0" width="${VIEW_WIDTH}" height="${VIEW_HEIGHT}" fill="url(#gridWave)" />

      <!-- 经纬装饰框线 -->
      <rect x="14" y="14" width="${VIEW_WIDTH - 28}" height="${VIEW_HEIGHT - 28}" rx="18"
            fill="none" stroke="#FFFFFF" stroke-width="3" opacity="0.65" />

      <!-- 大陆投影与底色 -->
      <g filter="url(#landShadow)">
        <path d="${mainlandPath}" fill="url(#landBaseGrad)" />
        <path d="${hainanPath}" fill="#DFF7E8" />
        <path d="${taiwanPath}" fill="#DFF7E8" />
      </g>

      <!-- 七大自然地理风貌色块（裁剪在大陆轮廓内） -->
      <g clip-path="url(#chinaMainlandClip)">
        ${patchesHtml}
        <!-- 黄河与长江 -->
        <path d="${yellowRiverPath}" fill="none" stroke="#F0B44C" stroke-width="4.2" stroke-linecap="round" opacity="0.65" />
        <path d="${yellowRiverPath}" fill="none" stroke="#7CC2F5" stroke-width="2.0" stroke-linecap="round" opacity="0.75" />
        <path d="${yangtzeRiverPath}" fill="none" stroke="#64B5F6" stroke-width="3.6" stroke-linecap="round" opacity="0.75" />
        ${regionLabelsHtml}
      </g>

      <!-- 国界海岸描边 -->
      <path d="${mainlandPath}" fill="none" stroke="#8C7A5B" stroke-width="3.2" stroke-linejoin="round" />
      <path d="${mainlandPath}" fill="none" stroke="#FFFDF7" stroke-width="1.2" stroke-linejoin="round" opacity="0.8" />
      <path d="${hainanPath}" fill="none" stroke="#6E8B74" stroke-width="2.4" />
      <path d="${taiwanPath}" fill="none" stroke="#6E8B74" stroke-width="2.4" />

      <!-- 风物装饰 -->
      ${decorsHtml}

      <!-- 左上角罗盘与版图铭牌（避开顶部居中回合提示条） -->
      <g transform="translate(76, 128)">
        <circle cx="0" cy="0" r="34" fill="#FFFDF6" stroke="#D4AF37" stroke-width="2.4" opacity="0.92" />
        <circle cx="0" cy="0" r="27" fill="none" stroke="#E6D5A7" stroke-width="1" stroke-dasharray="3,3" />
        <polygon points="0,-24 6,-4 0,-8 -6,-4" fill="#E64A3B" />
        <polygon points="0,24 6,4 0,8 -6,4" fill="#5D738A" />
        <polygon points="24,0 4,5 8,0 4,-5" fill="#C9A24D" />
        <polygon points="-24,0 -4,5 -8,0 -4,-5" fill="#C9A24D" />
        <text x="0" y="-27" text-anchor="middle" font-size="10.5" font-weight="800" fill="#B83227">北</text>
      </g>
      <g transform="translate(124, 122)">
        <text x="0" y="0" font-size="20" font-weight="900" fill="#4E3B24" letter-spacing="2">山河之旅 · 中国地理游历图</text>
        <text x="0" y="20" font-size="12" font-weight="600" fill="#7A6548">起点：北京 ★ ｜ 49座代表城市 ｜ 五色交通干线</text>
      </g>

      <!-- 右下角标准南海诸岛附图框 -->
      <g transform="translate(1118, 712)">
        <rect x="0" y="0" width="136" height="162" rx="10" fill="#CBE8FC" stroke="#7A6548" stroke-width="2.2" opacity="0.95" />
        <text x="68" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="#4E3B24">南海诸岛</text>
        <!-- 缩略华南海岸与海南、台湾 -->
        <path d="M 14,32 Q 42,36 62,28 Q 84,24 102,22" fill="none" stroke="#8C7A5B" stroke-width="1.8" />
        <ellipse cx="42" cy="46" rx="8" ry="6" fill="#DFF7E8" stroke="#6E8B74" stroke-width="1.2" />
        <ellipse cx="112" cy="30" rx="5" ry="10" fill="#DFF7E8" stroke="#6E8B74" stroke-width="1.2" />
        <!-- 东沙、西沙、中沙、南沙群岛示意点与九段线 -->
        <circle cx="88" cy="48" r="2" fill="#6E8B74" />
        <circle cx="58" cy="70" r="2.2" fill="#6E8B74" />
        <circle cx="64" cy="73" r="1.8" fill="#6E8B74" />
        <circle cx="78" cy="84" r="2" fill="#6E8B74" />
        <circle cx="68" cy="122" r="2.2" fill="#6E8B74" />
        <circle cx="77" cy="128" r="1.8" fill="#6E8B74" />
        <circle cx="60" cy="134" r="1.8" fill="#6E8B74" />
        <!-- 九段线 -->
        <line x1="118" y1="42" x2="115" y2="54" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="112" y1="68" x2="107" y2="80" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="103" y1="95" x2="99" y2="108" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="96" y1="122" x2="90" y2="134" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="80" y1="146" x2="67" y2="151" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="52" y1="150" x2="41" y2="143" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="33" y1="128" x2="31" y2="115" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="31" y1="97" x2="31" y2="84" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
        <line x1="26" y1="67" x2="21" y2="55" stroke="#B84A39" stroke-width="1.8" stroke-linecap="round" />
      </g>
    `;
  }

  global.ChinaMap = {
    VIEW_WIDTH,
    VIEW_HEIGHT,
    projectLonLat,
    buildBaseMapSVG
  };
})(typeof window !== 'undefined' ? window : globalThis);
