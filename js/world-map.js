/**
 * 《山河之旅》环球世界手绘风地理大版图投影与矢量绘制模块
 * - 切割经线：西经 30° (-30° 大西洋中脊)，确保欧亚、非洲、南北美洲、大洋洲完整不割裂
 * - 东亚/中国与欧洲柔焦平滑放大投影 (1680x960 SVG ViewBox)，单调可微 (dX/dL > 0, dY/dLat < 0)
 * - 大陆海岸线与 96 座城市严格共用同一 projectLonLat(lon, lat)，确保沿海港口精准贴合海岸
 */
(function (global) {
  'use strict';

  const VIEW_WIDTH = 1680;
  const VIEW_HEIGHT = 960;

  // 平滑严格单调焦距放大函数：东亚/中国核心区 (~1.35x) 与欧洲 (~1.24x) 舒展排布
  function warpLon(L) {
    return L + 16 * Math.atan((L - 108) / 26) + 9 * Math.atan((L - 14) / 22);
  }

  function warpLat(lat) {
    return lat + 9.5 * Math.atan((lat - 33) / 18);
  }

  const LON_WARP_MIN = warpLon(-30);
  const LON_WARP_MAX = warpLon(330);
  const LAT_WARP_MIN = warpLat(-60);
  const LAT_WARP_MAX = warpLat(76);

  /**
   * 将真实经纬度 (lon, lat) 投影到 1680x960 世界桌游版图平面
   * 经度归一化至 L ∈ [-30, 330)，纬度范围 lat ∈ [-60, 76] 映射至 y ∈ [55, 905]
   */
  function projectLonLat(lon, lat) {
    let L = Number(lon);
    while (L < -30) L += 360;
    while (L >= 330) L -= 360;

    const clampedLat = Math.max(-62, Math.min(77, Number(lat)));
    const x = 36 + ((warpLon(L) - LON_WARP_MIN) / (LON_WARP_MAX - LON_WARP_MIN)) * (VIEW_WIDTH - 72);
    const y = 55 + ((LAT_WARP_MAX - warpLat(clampedLat)) / (LAT_WARP_MAX - LAT_WARP_MIN)) * 850;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }

  /**
   * Catmull-Rom 转平滑三次贝塞尔 SVG Path
   */
  function pointsToSmoothPath(coords, closed, tension) {
    const t = typeof tension === 'number' ? tension : 0.2;
    const pts = coords.map((c) => projectLonLat(c[0], c[1]));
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

  // ==================== 全球各大洲与主要岛屿真实经纬度轮廓 ====================

  // 1. 欧亚大陆外轮廓（伊比利亚 -> 西欧 -> 日德兰 -> 斯堪的纳维亚 -> 西伯利亚北冰洋岸 -> 楚科奇/堪察加 -> 朝鲜 -> 中国海岸 -> 中南/马来半岛 -> 印度次大陆 -> 波斯湾/阿拉伯半岛 -> 地中海北岸）
  const EURASIA_COORDS = [
    // 伊比利亚与法兰西西岸
    [-9.2, 38.7], [-8.9, 41.8], [-9.2, 43.2], [-3.0, 43.4], [-1.6, 43.5],
    [-1.8, 46.2], [-4.5, 48.4], [-1.6, 49.6], [1.6, 50.9],
    // 北海、日德兰与波罗的海
    [4.3, 52.2], [7.2, 53.6], [8.3, 55.5], [8.6, 57.1], [10.5, 57.7],
    [10.3, 54.4], [14.2, 54.0], [18.8, 54.5], [21.2, 55.8], [24.1, 57.0],
    [24.8, 59.4], [29.8, 60.0],
    // 芬兰与斯堪的纳维亚半岛
    [27.5, 60.6], [22.2, 60.5], [21.5, 63.2], [24.5, 65.7], [20.5, 63.8],
    [17.8, 60.6], [18.2, 59.3], [16.5, 56.6], [14.0, 55.4], [12.7, 56.2],
    [11.8, 57.8], [10.7, 59.9], [7.5, 58.0], [5.3, 60.4], [6.8, 62.6],
    [10.8, 64.5], [14.8, 67.8], [19.2, 69.8], [25.8, 71.1], [31.0, 69.8],
    [36.5, 69.0], [40.5, 67.0], [38.2, 64.6], [43.5, 66.2], [49.5, 67.8],
    // 俄罗斯北冰洋西伯利亚海岸
    [57.5, 69.2], [65.0, 69.5], [70.2, 72.8], [73.5, 70.5], [79.5, 72.2],
    [88.0, 74.0], [101.0, 75.2], [110.5, 74.2], [118.0, 73.2], [127.5, 73.0],
    [136.5, 71.6], [148.0, 71.2], [160.5, 69.8], [172.0, 69.6], [180.0, 68.9],
    [-172.0, 66.8], [-169.8, 65.8], [-173.2, 64.3], [179.2, 62.5], [170.5, 60.4],
    // 堪察加半岛与鄂霍次克海
    [163.5, 59.2], [162.5, 56.0], [159.5, 52.5], [156.7, 51.0], [155.8, 54.5],
    [157.8, 58.2], [153.5, 59.5], [146.0, 59.3], [139.0, 56.5], [136.5, 54.2],
    [140.4, 51.5], [139.0, 47.5], [135.5, 44.2], [131.9, 43.1], [130.6, 42.4],
    // 朝鲜半岛
    [129.5, 40.8], [127.8, 39.2], [129.4, 36.0], [129.1, 35.1], [126.5, 34.4],
    [126.5, 36.8], [126.6, 37.6], [125.2, 38.7], [124.3, 39.9],
    // 中国大陆海岸线
    [122.2, 39.1], [121.3, 38.9], [119.5, 39.6], [117.9, 38.8], [119.2, 37.7],
    [122.4, 37.3], [120.4, 36.0], [119.6, 34.5], [121.6, 32.0], [121.8, 31.1],
    [121.6, 29.5], [120.8, 27.6], [119.6, 25.6], [117.6, 23.8], [114.3, 22.3],
    [111.5, 21.5], [110.0, 20.3], [108.5, 21.6],
    // 中南半岛与马来半岛
    [106.5, 20.6], [105.9, 18.8], [108.3, 16.0], [109.3, 12.4], [106.8, 10.3],
    [104.8, 8.7], [103.5, 10.6], [100.8, 13.4], [99.8, 11.2], [100.5, 8.2],
    [103.4, 4.2], [103.9, 1.3], [101.4, 3.0], [100.2, 5.5], [98.4, 8.2],
    [98.6, 12.5], [97.6, 16.3], [94.4, 16.0], [92.3, 20.4],
    // 印度次大陆
    [90.2, 22.2], [88.2, 21.7], [85.5, 19.7], [82.2, 16.8], [80.3, 13.2],
    [79.4, 10.2], [77.5, 8.1], [76.2, 9.9], [74.8, 13.2], [72.8, 19.0],
    [72.5, 21.5], [69.0, 22.4], [67.0, 24.9],
    // 伊朗高原与阿拉伯半岛
    [61.5, 25.2], [56.8, 27.0], [54.0, 26.8], [50.8, 29.5], [48.5, 29.9],
    [50.1, 26.5], [51.6, 25.3], [54.5, 24.5], [56.3, 26.1], [59.8, 22.5],
    [57.8, 19.8], [53.5, 16.8], [48.0, 14.0], [43.5, 12.6], [42.0, 16.8],
    [39.1, 21.5], [36.8, 25.5], [34.5, 28.1], [32.6, 29.9],
    // 东地中海、安纳托利亚、希腊与亚平宁半岛
    [34.6, 31.8], [35.8, 35.5], [36.0, 36.7], [32.5, 36.3], [28.0, 36.8],
    [26.2, 39.8], [28.9, 41.0], [26.0, 40.8], [23.8, 40.2], [23.8, 37.9],
    [22.4, 36.6], [20.5, 39.2], [19.3, 41.8], [16.5, 43.8], [13.8, 45.6],
    [12.4, 45.4], [14.2, 42.6], [18.4, 40.2], [16.6, 39.0], [15.8, 38.0],
    [15.2, 40.2], [12.4, 41.8], [10.3, 43.6], [8.9, 44.4], [7.2, 43.7],
    [4.8, 43.4], [3.1, 42.5], [2.2, 41.4], [-0.4, 39.4], [-2.2, 36.8],
    [-5.4, 36.1], [-7.8, 37.0]
  ];

  // 欧洲柔色分区遮罩（置于欧亚大陆裁剪内，区分欧洲与亚洲暖调）
  const EUROPE_TINT_COORDS = [
    [-12, 35], [-12, 73], [56, 73], [60, 56], [52, 46], [42, 41],
    [29, 41], [25, 35]
  ];

  // 黑海与里海内陆海轮廓
  const BLACK_SEA_COORDS = [
    [28.8, 41.3], [27.6, 42.6], [28.6, 44.2], [30.8, 46.4], [33.5, 46.0],
    [33.6, 44.5], [36.5, 45.2], [39.5, 43.8], [41.6, 41.8], [38.0, 41.0],
    [35.0, 42.0], [31.5, 41.3]
  ];

  const CASPIAN_SEA_COORDS = [
    [47.5, 45.8], [50.5, 46.8], [53.2, 45.2], [52.8, 41.5], [54.0, 39.5],
    [53.6, 37.0], [50.5, 36.8], [49.0, 38.8], [50.2, 40.4], [48.5, 42.8]
  ];

  // 2. 中国山河金色疆域高亮轮廓（嵌入欧亚大陆之上，一眼锁定祖国与 ★北京！）
  const CHINA_HEARTLAND_COORDS = [
    [122.3, 53.4], [125.8, 52.2], [127.6, 50.1], [130.8, 48.8], [134.5, 48.2],
    [133.2, 45.4], [131.1, 43.2], [129.4, 42.1], [126.6, 41.2], [124.3, 40.0],
    [122.2, 39.1], [121.3, 38.9], [119.5, 39.6], [117.9, 38.8], [119.2, 37.7],
    [122.4, 37.3], [120.4, 36.0], [119.6, 34.5], [121.6, 32.0], [121.8, 31.1],
    [121.6, 29.5], [120.8, 27.6], [119.6, 25.6], [117.6, 23.8], [114.3, 22.3],
    [111.5, 21.5], [110.0, 20.3], [108.5, 21.6], [106.7, 22.0], [104.0, 22.6],
    [101.4, 21.3], [99.4, 23.1], [97.8, 24.2], [98.5, 27.6], [95.0, 28.4],
    [91.5, 27.8], [87.0, 27.9], [82.0, 30.0], [78.8, 33.5], [75.4, 36.8],
    [73.9, 38.8], [76.4, 40.6], [80.2, 42.4], [80.3, 44.5], [83.2, 46.9],
    [87.7, 49.1], [91.2, 46.7], [96.3, 43.3], [103.5, 42.3], [107.5, 42.5],
    [111.8, 43.8], [116.5, 45.8], [119.6, 47.6], [115.8, 49.5], [119.6, 50.6],
    [120.8, 52.2]
  ];

  const HAINAN_COORDS = [
    [110.4, 20.1], [111.0, 19.6], [110.4, 18.6], [109.4, 18.2],
    [108.6, 18.8], [109.2, 19.8]
  ];

  const TAIWAN_COORDS = [
    [121.6, 25.3], [122.0, 24.8], [121.5, 23.6], [120.8, 21.9],
    [120.1, 23.1], [120.7, 24.6]
  ];

  // 黄河与长江示意曲线
  const YELLOW_RIVER_COORDS = [
    [96.5, 34.8], [100.8, 35.6], [103.8, 36.1], [106.2, 38.5], [107.4, 40.5],
    [110.8, 40.2], [110.4, 34.8], [114.0, 34.9], [117.0, 36.7], [118.8, 37.7]
  ];

  const YANGTZE_RIVER_COORDS = [
    [92.0, 33.6], [97.5, 31.0], [100.2, 26.9], [104.6, 28.8], [106.6, 29.6],
    [111.2, 30.7], [114.3, 30.6], [117.5, 30.8], [119.5, 32.0], [121.6, 31.4]
  ];

  // 3. 非洲大陆与马达加斯加
  const AFRICA_COORDS = [
    [-5.8, 35.8], [-7.6, 33.6], [-9.8, 30.4], [-13.2, 27.2], [-16.5, 21.0],
    [-17.5, 14.7], [-16.0, 11.5], [-13.5, 9.2], [-10.8, 6.2], [-7.5, 4.5],
    [-2.0, 4.9], [2.5, 6.3], [5.8, 4.4], [9.4, 3.8], [9.2, -0.8],
    [12.2, -5.8], [13.2, -9.2], [12.0, -15.6], [14.4, -22.8], [16.5, -28.6],
    [18.4, -34.1], [20.2, -34.8], [25.6, -33.9], [31.0, -29.8], [35.2, -23.8],
    [35.4, -19.5], [40.5, -15.2], [40.4, -10.5], [39.3, -6.8], [40.2, -3.2],
    [45.2, 2.0], [49.2, 6.5], [51.3, 11.8], [47.5, 11.2], [43.3, 11.6],
    [41.0, 15.2], [38.2, 18.8], [35.6, 23.8], [33.6, 27.8], [32.4, 30.0],
    [32.3, 31.3], [29.8, 31.2], [25.0, 31.6], [20.2, 32.6], [19.0, 30.4],
    [15.2, 31.4], [11.5, 33.2], [10.8, 36.8], [8.2, 37.0], [3.1, 36.8],
    [-1.2, 35.6]
  ];

  const NILE_RIVER_COORDS = [
    [32.8, -0.5], [32.2, 4.8], [31.6, 9.6], [32.5, 15.6], [33.8, 18.5],
    [31.8, 21.8], [32.9, 24.1], [31.2, 27.2], [31.2, 30.1], [30.8, 31.3]
  ];

  const MADAGASCAR_COORDS = [
    [49.3, -12.1], [50.3, -15.4], [49.4, -19.2], [47.2, -24.9],
    [44.1, -24.8], [43.4, -21.2], [44.5, -16.4], [47.6, -13.6]
  ];

  // 4. 欧亚外海及南洋群岛
  const GREAT_BRITAIN_COORDS = [
    [-5.4, 50.1], [-4.8, 51.8], [-3.2, 53.4], [-4.6, 55.0], [-5.6, 57.4],
    [-3.1, 58.6], [-1.8, 57.5], [-2.7, 56.0], [-1.3, 54.8], [0.4, 52.8],
    [1.7, 52.4], [1.3, 51.2], [-1.4, 50.7], [-3.6, 50.4]
  ];

  const IRELAND_COORDS = [
    [-9.9, 51.7], [-10.0, 53.8], [-7.6, 55.2], [-5.6, 54.5],
    [-6.1, 53.3], [-6.5, 52.2], [-8.4, 51.7]
  ];

  const ICELAND_COORDS = [
    [-24.2, 65.6], [-21.4, 66.3], [-15.2, 66.2], [-13.6, 64.9],
    [-16.5, 63.8], [-19.6, 63.5], [-22.6, 63.9], [-23.8, 64.8]
  ];

  const HOKKAIDO_COORDS = [
    [140.1, 41.6], [141.6, 45.4], [145.4, 43.3], [143.2, 42.0], [140.9, 41.9]
  ];

  const HONSHU_KYUSHU_COORDS = [
    [140.8, 41.3], [142.0, 39.6], [140.9, 37.0], [139.8, 35.3], [136.9, 34.5],
    [135.0, 33.5], [131.6, 31.3], [129.7, 32.8], [131.0, 34.1], [133.4, 35.5],
    [136.8, 37.3], [139.4, 38.6], [140.0, 40.5]
  ];

  const SRI_LANKA_COORDS = [
    [80.1, 9.7], [81.8, 7.6], [80.6, 5.9], [79.8, 7.2], [79.8, 8.8]
  ];

  const LUZON_COORDS = [
    [120.5, 18.4], [122.3, 17.4], [121.8, 14.6], [123.9, 13.0],
    [121.0, 13.6], [119.9, 15.8]
  ];

  const MINDANAO_COORDS = [
    [125.5, 9.8], [126.5, 7.5], [125.3, 5.7], [122.0, 7.0], [123.6, 8.6]
  ];

  const SUMATRA_COORDS = [
    [95.3, 5.6], [99.0, 3.6], [103.5, 0.5], [105.8, -5.8],
    [104.2, -5.6], [101.0, -2.5], [98.5, 1.2], [95.8, 4.0]
  ];

  const JAVA_COORDS = [
    [105.5, -6.1], [108.6, -6.5], [111.6, -6.8], [114.5, -7.8],
    [113.8, -8.5], [110.0, -8.0], [106.2, -7.2]
  ];

  const BORNEO_COORDS = [
    [109.2, 1.8], [111.6, 3.2], [115.5, 5.4], [117.3, 6.8], [119.0, 4.9],
    [117.8, 1.1], [116.4, -2.3], [114.4, -3.8], [111.4, -3.2], [109.0, -0.5]
  ];

  const SULAWESI_COORDS = [
    [120.2, 1.1], [124.8, 1.5], [122.4, -1.6], [122.8, -4.8],
    [119.5, -5.2], [119.2, -1.4]
  ];

  const NEW_GUINEA_COORDS = [
    [131.0, -1.2], [136.0, -1.9], [141.0, -2.6], [145.8, -4.5],
    [148.2, -6.9], [150.8, -10.4], [147.0, -9.5], [143.2, -8.5],
    [138.5, -8.2], [135.0, -4.5], [132.1, -3.2]
  ];

  // 5. 大洋洲（澳大利亚、塔斯马尼亚、新西兰南北岛、夏威夷群岛）
  const AUSTRALIA_COORDS = [
    [142.5, -10.8], [145.6, -16.6], [149.2, -21.0], [153.2, -27.4],
    [151.3, -33.9], [149.8, -37.5], [145.0, -38.3], [139.2, -35.6],
    [135.5, -34.8], [131.5, -31.6], [124.0, -33.6], [115.1, -34.3],
    [115.7, -31.9], [114.1, -25.8], [114.1, -21.8], [118.6, -20.0],
    [122.2, -17.9], [126.5, -13.9], [130.8, -12.4], [136.7, -12.3],
    [136.4, -15.6], [140.8, -17.5], [141.6, -13.4]
  ];

  const TASMANIA_COORDS = [
    [144.8, -40.8], [148.2, -41.0], [147.6, -43.4], [145.4, -43.1]
  ];

  const NZ_NORTH_COORDS = [
    [173.0, -34.6], [175.5, -36.8], [178.4, -37.7], [176.8, -39.7],
    [175.0, -41.3], [173.9, -39.3], [174.5, -36.8]
  ];

  const NZ_SOUTH_COORDS = [
    [173.8, -40.8], [174.1, -41.8], [172.8, -43.6], [170.5, -45.9],
    [167.4, -46.5], [166.6, -45.4], [169.6, -43.4], [171.8, -41.5]
  ];

  const HAWAII_COORDS = [
    [-159.6, 22.1], [-157.8, 21.4], [-156.3, 20.8], [-155.1, 19.7],
    [-155.9, 19.0], [-157.9, 20.6]
  ];

  // 6. 北美洲与中美洲、格陵兰、古巴
  const NORTH_AMERICA_COORDS = [
    [-166.5, 65.5], [-162.0, 69.8], [-156.6, 71.2], [-142.0, 69.6],
    [-129.0, 70.0], [-114.0, 68.8], [-96.0, 69.2], [-83.0, 67.4],
    // 哈得孙湾
    [-86.0, 63.2], [-92.5, 58.8], [-88.0, 56.5], [-81.5, 52.2],
    [-78.8, 55.5], [-77.5, 61.8], [-66.5, 62.6],
    // 拉布拉多与北美东海岸
    [-61.5, 58.5], [-55.8, 52.5], [-60.0, 50.2], [-65.5, 49.0],
    [-61.0, 46.0], [-66.0, 44.2], [-70.6, 42.3], [-74.0, 40.6],
    [-75.5, 37.2], [-75.5, 35.2], [-79.8, 32.8], [-81.2, 30.5],
    // 佛罗里达与墨西哥湾
    [-80.1, 25.8], [-81.3, 25.2], [-82.7, 27.9], [-84.8, 29.8],
    [-89.5, 29.3], [-94.8, 29.3], [-97.3, 25.9], [-97.5, 21.5],
    [-95.8, 18.8], [-91.5, 18.8], [-90.0, 21.2], [-86.9, 21.2],
    [-88.2, 17.2], [-83.4, 15.2], [-83.6, 11.0],
    // 巴拿马地峡与中美洲太平洋岸
    [-79.5, 9.2], [-77.9, 8.2], [-80.4, 7.6], [-85.6, 10.2],
    [-89.5, 13.5], [-93.5, 15.5], [-99.8, 16.8], [-105.5, 20.3],
    // 下加利福尼亚与北美西海岸
    [-106.8, 23.6], [-110.5, 27.8], [-114.2, 31.4], [-110.0, 23.0],
    [-114.4, 27.8], [-117.2, 32.7], [-118.5, 34.0], [-120.6, 35.2],
    [-122.5, 37.8], [-124.3, 40.4], [-124.1, 46.2], [-123.5, 48.8],
    [-128.2, 51.8], [-133.2, 55.8], [-137.5, 58.6], [-146.5, 60.8],
    [-151.5, 59.8], [-156.5, 57.2], [-163.2, 54.8], [-160.8, 58.6],
    [-165.5, 61.5]
  ];

  // 格陵兰岛（保持在西经 31.5° 以西，完整呈现于北美东北侧，不跨 -30° 切割线）
  const GREENLAND_COORDS = [
    [-70.5, 74.8], [-58.0, 75.4], [-43.0, 75.1], [-32.2, 72.2],
    [-34.0, 68.0], [-38.5, 64.8], [-43.8, 60.0], [-49.5, 62.2],
    [-53.2, 67.2], [-56.5, 71.8]
  ];

  const BAFFIN_COORDS = [
    [-82.0, 72.5], [-72.0, 71.2], [-64.0, 66.2], [-68.5, 63.5],
    [-76.0, 65.2], [-80.5, 69.5]
  ];

  const CUBA_COORDS = [
    [-84.8, 21.9], [-82.3, 23.2], [-78.0, 22.2], [-74.2, 20.2],
    [-77.5, 19.9], [-81.2, 21.8]
  ];

  // 7. 南美洲与亚马孙河
  const SOUTH_AMERICA_COORDS = [
    [-77.5, 8.2], [-75.5, 10.5], [-71.6, 11.8], [-67.0, 10.6],
    [-61.5, 9.8], [-57.0, 6.2], [-52.2, 4.8], [-49.4, -0.6],
    [-44.2, -2.5], [-38.5, -3.7], [-35.1, -5.8], [-34.9, -8.2],
    [-38.5, -13.0], [-39.6, -18.2], [-41.0, -21.8], [-43.2, -22.9],
    [-46.4, -24.0], [-48.6, -27.6], [-51.2, -31.2], [-55.8, -34.8],
    [-58.3, -34.6], [-57.6, -38.0], [-62.2, -39.2], [-65.0, -43.2],
    [-67.4, -47.5], [-68.8, -51.8], [-65.5, -54.7], [-68.5, -55.4],
    [-72.8, -53.2], [-74.8, -48.2], [-73.6, -42.0], [-73.2, -37.2],
    [-71.6, -33.0], [-71.2, -29.5], [-70.4, -23.6], [-70.3, -18.5],
    [-75.2, -14.8], [-77.1, -12.0], [-79.2, -8.0], [-81.2, -4.7],
    [-80.0, -2.2], [-80.0, 0.8], [-77.4, 4.0]
  ];

  const AMAZON_RIVER_COORDS = [
    [-77.2, -4.6], [-73.2, -3.7], [-68.8, -3.3], [-64.0, -3.4],
    [-60.0, -3.1], [-55.2, -2.1], [-50.2, -0.7]
  ];

  // 大洲与大洋手绘水印标签
  const CONTINENT_WATERMARKS = [
    { text: '亚 洲', lon: 88, lat: 51, size: 22, color: '#8a7758', opacity: 0.24 },
    { text: '中 国', lon: 107, lat: 35.5, size: 20, color: '#b56e22', opacity: 0.32 },
    { text: '欧 洲', lon: 16, lat: 50, size: 19, color: '#6f7e5c', opacity: 0.24 },
    { text: '非 洲', lon: 21, lat: 8, size: 22, color: '#967652', opacity: 0.24 },
    { text: '大 洋 洲', lon: 134, lat: -25, size: 18, color: '#996d54', opacity: 0.25 },
    { text: '北 美 洲', lon: -102, lat: 46, size: 20, color: '#5f7d61', opacity: 0.24 },
    { text: '南 美 洲', lon: -58, lat: -15, size: 20, color: '#5f7d61', opacity: 0.24 }
  ];

  const OCEAN_WATERMARKS = [
    { text: '太 平 洋', lon: 172, lat: 16, size: 26 },
    { text: '南 太 平 洋', lon: -135, lat: -28, size: 21 },
    { text: '印 度 洋', lon: 78, lat: -22, size: 23 },
    { text: '北 冰 洋', lon: 96, lat: 73.2, size: 18 },
    { text: '大 西 洋', lon: -21, lat: 24, size: 18 },
    { text: '南 大 西 洋', lon: -36, lat: -36, size: 18 }
  ];

  // 桌游人文自然风物点缀（置于开阔海域与无人腹地，不遮挡城市与航线）
  const MAP_DECORATIONS = [
    { lon: 85.5, lat: 32.5, icon: '🏔️', text: '喜马拉雅' },
    { lon: 12.0, lat: 22.5, icon: '🐪', text: '撒哈拉沙漠' },
    { lon: 166.0, lat: 28.0, icon: '🐋', text: '北太平洋' },
    { lon: -142.0, lat: -8.0, icon: '⛵', text: '远洋风帆' },
    { lon: 85.0, lat: -36.0, icon: '🧭', text: '西风漂流' },
    { lon: 151.0, lat: -17.5, icon: '🪸', text: '大堡礁' },
    { lon: -65.0, lat: -7.5, icon: '🦜', text: '亚马孙雨林' },
    { lon: -48.0, lat: 69.5, icon: '🧊', text: '格陵兰冰原' }
  ];

  /**
   * 生成经线或纬线投影折线 Path
   */
  function buildParallelPath(lat) {
    const pts = [];
    for (let L = -29; L <= 329; L += 6) {
      const [x, y] = projectLonLat(L, lat);
      pts.push(`${pts.length === 0 ? 'M' : 'L'} ${x} ${y}`);
    }
    return pts.join(' ');
  }

  function buildMeridianPath(lon) {
    const pts = [];
    for (let lat = -58; lat <= 74; lat += 4) {
      const [x, y] = projectLonLat(lon, lat);
      pts.push(`${pts.length === 0 ? 'M' : 'L'} ${x} ${y}`);
    }
    return pts.join(' ');
  }

  /**
   * 生成底层环球世界手绘版图 SVG 字符串（不含路线与城市节点）
   */
  function buildBaseMapSVG() {
    const eurasiaPath = pointsToSmoothPath(EURASIA_COORDS, true, 0.18);
    const europeTintPath = pointsToSmoothPath(EUROPE_TINT_COORDS, true, 0.2);
    const blackSeaPath = pointsToSmoothPath(BLACK_SEA_COORDS, true, 0.2);
    const caspianSeaPath = pointsToSmoothPath(CASPIAN_SEA_COORDS, true, 0.2);

    const chinaHeartlandPath = pointsToSmoothPath(CHINA_HEARTLAND_COORDS, true, 0.19);
    const hainanPath = pointsToSmoothPath(HAINAN_COORDS, true, 0.22);
    const taiwanPath = pointsToSmoothPath(TAIWAN_COORDS, true, 0.22);
    const yellowRiverPath = pointsToSmoothPath(YELLOW_RIVER_COORDS, false, 0.23);
    const yangtzeRiverPath = pointsToSmoothPath(YANGTZE_RIVER_COORDS, false, 0.23);

    const africaPath = pointsToSmoothPath(AFRICA_COORDS, true, 0.19);
    const nileRiverPath = pointsToSmoothPath(NILE_RIVER_COORDS, false, 0.22);
    const madagascarPath = pointsToSmoothPath(MADAGASCAR_COORDS, true, 0.22);

    const gbPath = pointsToSmoothPath(GREAT_BRITAIN_COORDS, true, 0.2);
    const irelandPath = pointsToSmoothPath(IRELAND_COORDS, true, 0.22);
    const icelandPath = pointsToSmoothPath(ICELAND_COORDS, true, 0.22);
    const hokkaidoPath = pointsToSmoothPath(HOKKAIDO_COORDS, true, 0.22);
    const honshuPath = pointsToSmoothPath(HONSHU_KYUSHU_COORDS, true, 0.2);
    const sriLankaPath = pointsToSmoothPath(SRI_LANKA_COORDS, true, 0.22);
    const luzonPath = pointsToSmoothPath(LUZON_COORDS, true, 0.22);
    const mindanaoPath = pointsToSmoothPath(MINDANAO_COORDS, true, 0.22);
    const sumatraPath = pointsToSmoothPath(SUMATRA_COORDS, true, 0.22);
    const javaPath = pointsToSmoothPath(JAVA_COORDS, true, 0.22);
    const borneoPath = pointsToSmoothPath(BORNEO_COORDS, true, 0.22);
    const sulawesiPath = pointsToSmoothPath(SULAWESI_COORDS, true, 0.22);
    const newGuineaPath = pointsToSmoothPath(NEW_GUINEA_COORDS, true, 0.2);

    const australiaPath = pointsToSmoothPath(AUSTRALIA_COORDS, true, 0.2);
    const tasmaniaPath = pointsToSmoothPath(TASMANIA_COORDS, true, 0.22);
    const nzNorthPath = pointsToSmoothPath(NZ_NORTH_COORDS, true, 0.22);
    const nzSouthPath = pointsToSmoothPath(NZ_SOUTH_COORDS, true, 0.22);
    const hawaiiPath = pointsToSmoothPath(HAWAII_COORDS, true, 0.24);

    const northAmericaPath = pointsToSmoothPath(NORTH_AMERICA_COORDS, true, 0.18);
    const greenlandPath = pointsToSmoothPath(GREENLAND_COORDS, true, 0.22);
    const baffinPath = pointsToSmoothPath(BAFFIN_COORDS, true, 0.22);
    const cubaPath = pointsToSmoothPath(CUBA_COORDS, true, 0.22);

    const southAmericaPath = pointsToSmoothPath(SOUTH_AMERICA_COORDS, true, 0.19);
    const amazonRiverPath = pointsToSmoothPath(AMAZON_RIVER_COORDS, false, 0.23);

    // 经纬网格线
    const equatorPath = buildParallelPath(0);
    const cancerPath = buildParallelPath(23.5);
    const capricornPath = buildParallelPath(-23.5);
    const arcticPath = buildParallelPath(66.5);
    const lat45NPath = buildParallelPath(45);
    const lat45SPath = buildParallelPath(-45);

    const meridians = [0, 30, 60, 90, 120, 150, 180, -150, -120, -90, -60];
    const meridiansHtml = meridians
      .map((m) => {
        const isDateLine = m === 180;
        const stroke = isDateLine ? '#5e96b8' : '#7eb6d9';
        const dash = isDateLine ? '6,5' : '3,6';
        const op = isDateLine ? '0.48' : '0.28';
        const width = isDateLine ? '1.6' : '1.0';
        return `<path d="${buildMeridianPath(m)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-dasharray="${dash}" opacity="${op}" />`;
      })
      .join('');

    const [, eqY] = projectLonLat(160, 0);
    const [, cancerY] = projectLonLat(160, 23.5);
    const [, capricornY] = projectLonLat(160, -23.5);
    const [idlX] = projectLonLat(180, 0);

    const continentLabelsHtml = CONTINENT_WATERMARKS.map((w) => {
      const [wx, wy] = projectLonLat(w.lon, w.lat);
      return `<text x="${wx}" y="${wy}" text-anchor="middle" font-size="${w.size}" font-weight="900" fill="${w.color}" opacity="${w.opacity}" letter-spacing="6" pointer-events="none">${w.text}</text>`;
    }).join('');

    const oceanLabelsHtml = OCEAN_WATERMARKS.map((w) => {
      const [ox, oy] = projectLonLat(w.lon, w.lat);
      return `<text x="${ox}" y="${oy}" text-anchor="middle" font-size="${w.size}" font-weight="900" fill="#3a7ca5" opacity="0.22" letter-spacing="8" pointer-events="none">${w.text}</text>`;
    }).join('');

    const decorsHtml = MAP_DECORATIONS.map((item) => {
      const [dx, dy] = projectLonLat(item.lon, item.lat);
      return `
        <g class="map-decor" transform="translate(${dx}, ${dy})">
          <text x="0" y="0" text-anchor="middle" font-size="18">${item.icon}</text>
          <text x="0" y="14" text-anchor="middle" class="map-decor-label">${item.text}</text>
        </g>
      `;
    }).join('');

    return `
      <defs>
        <linearGradient id="worldOceanGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#bde4f7" />
          <stop offset="52%" stop-color="#a5d7ef" />
          <stop offset="100%" stop-color="#8ecae6" />
        </linearGradient>
        <linearGradient id="atlanticWrapGradL" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#5a9ec4" stop-opacity="0.34" />
          <stop offset="100%" stop-color="#8ecae6" stop-opacity="0.04" />
        </linearGradient>
        <linearGradient id="atlanticWrapGradR" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#8ecae6" stop-opacity="0.04" />
          <stop offset="100%" stop-color="#5a9ec4" stop-opacity="0.34" />
        </linearGradient>
        <filter id="landShadow" x="-4%" y="-4%" width="108%" height="110%">
          <feDropShadow dx="0" dy="5" stdDeviation="5.5" flood-color="#477b9e" flood-opacity="0.30" />
        </filter>
        <filter id="nodeGlow" filterUnits="userSpaceOnUse" x="-100" y="-100" width="1880" height="1160">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id="eurasiaClip">
          <path d="${eurasiaPath}" />
        </clipPath>
        <clipPath id="chinaHeartlandClip">
          <path d="${chinaHeartlandPath}" />
        </clipPath>
        <clipPath id="africaClip">
          <path d="${africaPath}" />
        </clipPath>
        <clipPath id="southAmericaClip">
          <path d="${southAmericaPath}" />
        </clipPath>
        <pattern id="gridWave" width="68" height="68" patternUnits="userSpaceOnUse">
          <path d="M 10 34 Q 22 28, 34 34 T 58 34" fill="none" stroke="#7fbbe0" stroke-width="1.15" opacity="0.34" />
        </pattern>
      </defs>

      <!-- 温暖海洋底色与水波纹 -->
      <rect x="0" y="0" width="${VIEW_WIDTH}" height="${VIEW_HEIGHT}" fill="url(#worldOceanGrad)" />
      <rect x="0" y="0" width="${VIEW_WIDTH}" height="${VIEW_HEIGHT}" fill="url(#gridWave)" />

      <!-- 全球经纬网与赤道/回归线/国际日期变更线 -->
      <g pointer-events="none">
        ${meridiansHtml}
        <path d="${arcticPath}" fill="none" stroke="#7eb6d9" stroke-width="1.1" stroke-dasharray="4,5" opacity="0.38" />
        <path d="${lat45NPath}" fill="none" stroke="#7eb6d9" stroke-width="0.9" stroke-dasharray="3,6" opacity="0.25" />
        <path d="${cancerPath}" fill="none" stroke="#d4954a" stroke-width="1.2" stroke-dasharray="5,5" opacity="0.42" />
        <path d="${equatorPath}" fill="none" stroke="#3c8DAD" stroke-width="1.8" stroke-dasharray="8,5" opacity="0.52" />
        <path d="${capricornPath}" fill="none" stroke="#d4954a" stroke-width="1.2" stroke-dasharray="5,5" opacity="0.42" />
        <path d="${lat45SPath}" fill="none" stroke="#7eb6d9" stroke-width="0.9" stroke-dasharray="3,6" opacity="0.25" />

        <text x="1048" y="${eqY - 5}" font-size="11" font-weight="800" fill="#2d6e8e" opacity="0.65">赤道 0°</text>
        <text x="1048" y="${cancerY - 5}" font-size="10" font-weight="700" fill="#a86d28" opacity="0.60">北回归线 23.5°N</text>
        <text x="1048" y="${capricornY - 5}" font-size="10" font-weight="700" fill="#a86d28" opacity="0.60">南回归线 23.5°S</text>
        <text x="${idlX + 6}" y="112" font-size="10" font-weight="700" fill="#3a7496" opacity="0.58">国际日期变更线 180°</text>
      </g>

      <!-- 左右两侧大西洋环球衔接航道柔光带 (x: 0..34 与 x: 1646..1680) -->
      <g pointer-events="none">
        <rect x="0" y="0" width="34" height="${VIEW_HEIGHT}" fill="url(#atlanticWrapGradL)" />
        <line x1="34" y1="18" x2="34" y2="${VIEW_HEIGHT - 18}" stroke="#4e8cb3" stroke-width="1.4" stroke-dasharray="6,5" opacity="0.55" />
        <text x="19" y="480" text-anchor="middle" font-size="11" font-weight="800" fill="#2f668a" opacity="0.78"
              transform="rotate(-90 19 480)" letter-spacing="3">⇄ 大西洋环球航道</text>

        <rect x="${VIEW_WIDTH - 34}" y="0" width="34" height="${VIEW_HEIGHT}" fill="url(#atlanticWrapGradR)" />
        <line x1="${VIEW_WIDTH - 34}" y1="18" x2="${VIEW_WIDTH - 34}" y2="${VIEW_HEIGHT - 18}" stroke="#4e8cb3" stroke-width="1.4" stroke-dasharray="6,5" opacity="0.55" />
        <text x="${VIEW_WIDTH - 19}" y="480" text-anchor="middle" font-size="11" font-weight="800" fill="#2f668a" opacity="0.78"
              transform="rotate(90 ${VIEW_WIDTH - 19} 480)" letter-spacing="3">⇄ 大西洋环球航道</text>
      </g>

      <!-- 大洋水印 -->
      ${oceanLabelsHtml}

      <!-- 六大洲与世界主要岛屿主体阴影与柔色版图 -->
      <g filter="url(#landShadow)">
        <!-- 欧亚大陆 + 欧洲分区柔色 -->
        <path d="${eurasiaPath}" fill="#f6eedb" />
        <g clip-path="url(#eurasiaClip)">
          <path d="${europeTintPath}" fill="#eef5dc" opacity="0.88" />
        </g>

        <!-- 非洲与马达加斯加 -->
        <path d="${africaPath}" fill="#f9ead3" />
        <path d="${madagascarPath}" fill="#f9ead3" />

        <!-- 欧洲与亚洲外海岛屿 -->
        <path d="${gbPath}" fill="#eef5dc" />
        <path d="${irelandPath}" fill="#eef5dc" />
        <path d="${icelandPath}" fill="#eef5dc" />
        <path d="${hokkaidoPath}" fill="#f6eedb" />
        <path d="${honshuPath}" fill="#f6eedb" />
        <path d="${sriLankaPath}" fill="#f6eedb" />
        <path d="${luzonPath}" fill="#f4ebd4" />
        <path d="${mindanaoPath}" fill="#f4ebd4" />
        <path d="${sumatraPath}" fill="#f4ebd4" />
        <path d="${javaPath}" fill="#f4ebd4" />
        <path d="${borneoPath}" fill="#f4ebd4" />
        <path d="${sulawesiPath}" fill="#f4ebd4" />
        <path d="${newGuineaPath}" fill="#f7e8dc" />

        <!-- 大洋洲 -->
        <path d="${australiaPath}" fill="#f7e8dc" />
        <path d="${tasmaniaPath}" fill="#f7e8dc" />
        <path d="${nzNorthPath}" fill="#f7e8dc" />
        <path d="${nzSouthPath}" fill="#f7e8dc" />
        <path d="${hawaiiPath}" fill="#f7e8dc" />

        <!-- 北美洲、格陵兰、古巴与南美洲 -->
        <path d="${northAmericaPath}" fill="#e8f4e5" />
        <path d="${greenlandPath}" fill="#eff7f6" />
        <path d="${baffinPath}" fill="#eff7f6" />
        <path d="${cubaPath}" fill="#e8f4e5" />
        <path d="${southAmericaPath}" fill="#e8f4e5" />
      </g>

      <!-- 内陆海（黑海、里海） -->
      <path d="${blackSeaPath}" fill="#9fd3ec" stroke="#7aa6c2" stroke-width="1.4" />
      <path d="${caspianSeaPath}" fill="#9fd3ec" stroke="#7aa6c2" stroke-width="1.4" />

      <!-- 中国金色羊皮纸高亮疆域 + 黄河长江（醒目突出起点中国核心区） -->
      <path d="${chinaHeartlandPath}" fill="#fdecc8" opacity="0.95" />
      <path d="${hainanPath}" fill="#fdecc8" />
      <path d="${taiwanPath}" fill="#fdecc8" />
      <g clip-path="url(#chinaHeartlandClip)" pointer-events="none">
        <path d="${yellowRiverPath}" fill="none" stroke="#eab04e" stroke-width="3.2" stroke-linecap="round" opacity="0.72" />
        <path d="${yellowRiverPath}" fill="none" stroke="#64b5f6" stroke-width="1.5" stroke-linecap="round" opacity="0.80" />
        <path d="${yangtzeRiverPath}" fill="none" stroke="#5aa9e6" stroke-width="2.6" stroke-linecap="round" opacity="0.80" />
      </g>
      <path d="${chinaHeartlandPath}" fill="none" stroke="#d99b52" stroke-width="2.4" stroke-dasharray="6,3" stroke-linejoin="round" />
      <path d="${hainanPath}" fill="none" stroke="#d99b52" stroke-width="1.8" />
      <path d="${taiwanPath}" fill="none" stroke="#d99b52" stroke-width="1.8" />

      <!-- 尼罗河与亚马孙河水系 -->
      <g clip-path="url(#africaClip)" pointer-events="none">
        <path d="${nileRiverPath}" fill="none" stroke="#64b5f6" stroke-width="2.2" stroke-linecap="round" opacity="0.72" />
      </g>
      <g clip-path="url(#southAmericaClip)" pointer-events="none">
        <path d="${amazonRiverPath}" fill="none" stroke="#5aa9e6" stroke-width="2.6" stroke-linecap="round" opacity="0.75" />
      </g>

      <!-- 全球海岸线手绘描边与内侧高光 -->
      <g fill="none" stroke="#8b795e" stroke-width="2.1" stroke-linejoin="round" pointer-events="none">
        <path d="${eurasiaPath}" />
        <path d="${africaPath}" />
        <path d="${madagascarPath}" stroke-width="1.7" />
        <path d="${gbPath}" stroke-width="1.7" />
        <path d="${irelandPath}" stroke-width="1.6" />
        <path d="${icelandPath}" stroke-width="1.7" />
        <path d="${hokkaidoPath}" stroke-width="1.7" />
        <path d="${honshuPath}" stroke-width="1.8" />
        <path d="${sriLankaPath}" stroke-width="1.5" />
        <path d="${luzonPath}" stroke-width="1.6" />
        <path d="${mindanaoPath}" stroke-width="1.6" />
        <path d="${sumatraPath}" stroke-width="1.7" />
        <path d="${javaPath}" stroke-width="1.7" />
        <path d="${borneoPath}" stroke-width="1.7" />
        <path d="${sulawesiPath}" stroke-width="1.5" />
        <path d="${newGuineaPath}" stroke-width="1.7" />
        <path d="${australiaPath}" />
        <path d="${tasmaniaPath}" stroke-width="1.6" />
        <path d="${nzNorthPath}" stroke-width="1.7" />
        <path d="${nzSouthPath}" stroke-width="1.7" />
        <path d="${hawaiiPath}" stroke-width="1.5" />
        <path d="${northAmericaPath}" />
        <path d="${greenlandPath}" stroke-width="1.8" />
        <path d="${baffinPath}" stroke-width="1.5" />
        <path d="${cubaPath}" stroke-width="1.6" />
        <path d="${southAmericaPath}" />
      </g>

      <!-- 大洲名称水印与风物装饰 -->
      ${continentLabelsHtml}
      ${decorsHtml}

      <!-- 外围桌游装饰框线 -->
      <rect x="10" y="10" width="${VIEW_WIDTH - 20}" height="${VIEW_HEIGHT - 20}" rx="16"
            fill="none" stroke="#ffffff" stroke-width="2.5" opacity="0.55" pointer-events="none" />

      <!-- 左上角航海罗盘与环球版图铭牌（避开冰岛与顶部居中提示横幅） -->
      <g transform="translate(74, 58)" pointer-events="none">
        <circle cx="0" cy="0" r="27" fill="#fffdf6" stroke="#d4af37" stroke-width="2.2" opacity="0.94" />
        <circle cx="0" cy="0" r="21" fill="none" stroke="#e6d5a7" stroke-width="1" stroke-dasharray="3,3" />
        <polygon points="0,-19 5,-3 0,-7 -5,-3" fill="#e64a3b" />
        <polygon points="0,19 5,3 0,7 -5,3" fill="#5d738a" />
        <polygon points="19,0 3,4 7,0 3,-4" fill="#c9a24d" />
        <polygon points="-19,0 -3,4 -7,0 -3,-4" fill="#c9a24d" />
        <text x="0" y="-20" text-anchor="middle" font-size="9.5" font-weight="800" fill="#b83227">北</text>
      </g>
      <g transform="translate(114, 52)" pointer-events="none">
        <rect x="-8" y="-22" width="448" height="48" rx="11" fill="#fffdf6" opacity="0.82" stroke="#d9c39a" stroke-width="1.4" />
        <text x="4" y="-1" font-size="17.5" font-weight="900" fill="#4e3b24" letter-spacing="1.5">山河与世界 · 环球地理游历大版图</text>
        <text x="4" y="17" font-size="11.5" font-weight="700" fill="#7a6548">起点：北京 ★ ｜ 六大洲96城 ｜ 陆铁·远洋·越洋航线</text>
      </g>
    `;
  }

  global.WorldMap = {
    VIEW_WIDTH,
    VIEW_HEIGHT,
    projectLonLat,
    buildBaseMapSVG
  };
})(typeof window !== 'undefined' ? window : globalThis);
