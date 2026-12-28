/**
 * 《山河之旅》核心城市与五色铁路/航线数据
 * - 起点：北京 (0分，全员出发地)
 * - 49张代表性城市卡：1~4分（距离北京越远、挑战越大，分值越高），均附带地标图标与风土人情科普
 * - 5种颜色旅行专用票：红(red)、黄(yellow)、蓝(blue)、绿(green)、紫(purple) + GO万能票(wild)
 */
(function (global) {
  'use strict';

  const TICKET_TYPES = {
    red: {
      id: 'red',
      name: '丹霞红票',
      shortName: '红票',
      color: '#E84A3C',
      lightBg: '#FFE8E5',
      border: '#C03225',
      symbol: '♦',
      emoji: '🔴'
    },
    yellow: {
      id: 'yellow',
      name: '琥珀黄票',
      shortName: '黄票',
      color: '#F2A91D',
      lightBg: '#FFF5DA',
      border: '#C78307',
      symbol: '★',
      emoji: '🟡'
    },
    blue: {
      id: 'blue',
      name: '沧海蓝票',
      shortName: '蓝票',
      color: '#2B83E6',
      lightBg: '#E3F1FF',
      border: '#1962B5',
      symbol: '●',
      emoji: '🔵'
    },
    green: {
      id: 'green',
      name: '翠竹绿票',
      shortName: '绿票',
      color: '#2EAD66',
      lightBg: '#E2F8EC',
      border: '#1E824A',
      symbol: '▲',
      emoji: '🟢'
    },
    purple: {
      id: 'purple',
      name: '祥云紫票',
      shortName: '紫票',
      color: '#8E54E9',
      lightBg: '#F1E8FF',
      border: '#6A35BD',
      symbol: '✦',
      emoji: '🟣'
    },
    wild: {
      id: 'wild',
      name: 'GO! 万能票',
      shortName: 'GO万能',
      color: '#FF5E8E',
      lightBg: '#FFF0F6',
      border: '#D6336C',
      symbol: 'GO!',
      emoji: '🌈'
    }
  };

  // 六面骰的6个面：5种颜色 + 1个 GO!
  const DICE_FACES = ['red', 'yellow', 'blue', 'green', 'purple', 'wild'];

  // 玩家默认配色与可爱旅行棋子形象（支持 2 ~ 8 人同场畅玩！）
  const PLAYER_PRESETS = [
    { name: '小红探险家', color: '#E63946', accent: '#FFD6D9', avatar: '🎒', badge: '红旗' },
    { name: '小蓝航海家', color: '#1D78DC', accent: '#D6EBFF', avatar: '🧭', badge: '蓝帆' },
    { name: '小黄地理迷', color: '#E89B0C', accent: '#FFF1CC', avatar: '📷', badge: '金星' },
    { name: '小绿博物家', color: '#249E5B', accent: '#D7F7E5', avatar: '🐼', badge: '翠竹' },
    { name: '小紫漫游者', color: '#8446DC', accent: '#EBDDFF', avatar: '🪁', badge: '紫燕' },
    { name: '小橙登山家', color: '#F46036', accent: '#FFE2D6', avatar: '🦊', badge: '橙峰' },
    { name: '小青徐霞客', color: '#0D9488', accent: '#CCFBF1', avatar: '🚂', badge: '青云' },
    { name: '小粉旅行家', color: '#DB2777', accent: '#FCE7F3', avatar: '🐯', badge: '粉荷' }
  ];

  /**
   * 50座城市（1座起点北京 + 49张城市卡）
   * dx, dy 为基于真实经纬度投影后的精细桌面排版防重叠微调量（像素），确保棋子、名称与路线清晰美观
   */
  const RAW_CITIES = [
    // 0. 起点首都
    {
      id: 'beijing', name: '北京', province: '北京', region: '华北', points: 0, isStart: true,
      lon: 116.4, lat: 40.1, dx: -10, dy: -6, icon: '🏯', landmark: '天安门 · 故宫',
      fact: '中华人民共和国首都，拥有故宫、万里长城与天坛等世界文化遗产，是全国铁路交通网的核心起点。'
    },

    // ===== 华北与内蒙古 (7张) =====
    {
      id: 'tianjin', name: '天津', province: '天津', region: '华北', points: 1,
      lon: 117.6, lat: 39.0, dx: 22, dy: 8, icon: '🎡', landmark: '天津之眼 · 海河',
      fact: '渤海之滨的北方航运重镇，海河穿城而过，既有摩天轮“天津之眼”，也有相声与煎饼果子的烟火气。'
    },
    {
      id: 'shijiazhuang', name: '石家庄', province: '河北', region: '华北', points: 1,
      lon: 114.5, lat: 38.0, dx: 6, dy: 6, icon: '🌉', landmark: '赵州桥 · 太行山',
      fact: '被称为“火车拉来的城市”，境内的赵州桥距今已有1400多年历史，是世界现存最古老的敞肩石拱桥。'
    },
    {
      id: 'taiyuan', name: '太原', province: '山西', region: '华北', points: 1,
      lon: 112.5, lat: 37.7, dx: -16, dy: 8, icon: '🏮', landmark: '晋祠 · 刀削面',
      fact: '三面环山、汾河穿城的龙城古都，山西面食甲天下，附近的平遥古城见证了昔日晋商汇通天下的传奇。'
    },
    {
      id: 'datong', name: '大同', province: '山西', region: '华北', points: 1,
      lon: 113.2, lat: 40.2, dx: 2, dy: -4, icon: '🗿', landmark: '云冈石窟 · 悬空寺',
      fact: '北魏故都与塞上古镇，云冈石窟在悬崖峭壁间雕凿了五万余尊精美石佛，恒山悬空寺更是巧夺天工。'
    },
    {
      id: 'hohhot', name: '呼和浩特', province: '内蒙古', region: '华北', points: 2,
      lon: 111.6, lat: 41.0, dx: -16, dy: -18, icon: '⛺', landmark: '敕勒川 · 大召寺',
      fact: '意为“青色的城市”，北依阴山、南临黄河，“天苍苍，野茫茫，风吹草低见牛羊”描绘的正是敕勒川风光。'
    },
    {
      id: 'baotou', name: '包头', province: '内蒙古', region: '华北', points: 2,
      lon: 109.6, lat: 40.7, dx: -34, dy: -8, icon: '🦌', landmark: '赛汗塔拉 · 稀土之都',
      fact: '蒙古语意为“有鹿的地方”，坐落于黄河几字弯顶端，拥有亚洲唯一的城中草原，也是著名的稀土之都。'
    },
    {
      id: 'hailar', name: '海拉尔', province: '内蒙古', region: '华北', points: 4,
      lon: 119.7, lat: 49.2, dx: 0, dy: 0, icon: '🐎', landmark: '呼伦贝尔大草原',
      fact: '呼伦贝尔大草原的中心明珠，莫日格勒河如蓝色绸带在绿毯上蜿蜒九曲，夏季牛羊成群、骏马奔腾。'
    },

    // ===== 东北地区 (6张) =====
    {
      id: 'shenyang', name: '沈阳', province: '辽宁', region: '东北', points: 2,
      lon: 123.4, lat: 41.8, dx: 0, dy: -4, icon: '🏛️', landmark: '沈阳故宫 · 盛京',
      fact: '东北地区最大的交通枢纽，拥有除北京故宫外中国仅存的皇家宫殿建筑群——沈阳故宫。'
    },
    {
      id: 'dalian', name: '大连', province: '辽宁', region: '东北', points: 2,
      lon: 121.6, lat: 38.9, dx: 12, dy: 8, icon: '🐬', landmark: '星海广场 · 老虎滩',
      fact: '坐落于辽东半岛最南端的浪漫海滨城市，三面环海、冬无严寒，有轨电车叮当穿梭于山海之间。'
    },
    {
      id: 'changchun', name: '长春', province: '吉林', region: '东北', points: 2,
      lon: 125.3, lat: 43.9, dx: -4, dy: 0, icon: '🎬', landmark: '净月潭 · 汽车城',
      fact: '新中国汽车工业与电影事业的摇篮，森林覆盖率极高，享有“北国春城”的美誉。'
    },
    {
      id: 'yanji', name: '延吉', province: '吉林', region: '东北', points: 3,
      lon: 129.5, lat: 42.9, dx: 8, dy: 6, icon: '🗻', landmark: '长白山天池 · 民俗园',
      fact: '长白山脚下的边陲明珠，浓郁的朝鲜族歌舞与冷面美食独具特色，毗邻神秘壮美的火山口湖——长白山天池。'
    },
    {
      id: 'harbin', name: '哈尔滨', province: '黑龙江', region: '东北', points: 3,
      lon: 126.6, lat: 46.0, dx: -8, dy: -6, icon: '❄️', landmark: '冰雪大世界 · 松花江',
      fact: '素有“冰城”之称，每逢隆冬松花江畔便化作晶莹剔透的冰雪童话王国，中央大街洋溢着异域建筑风情。'
    },
    {
      id: 'jiamusi', name: '佳木斯', province: '黑龙江', region: '东北', points: 4,
      lon: 130.5, lat: 47.0, dx: 12, dy: -8, icon: '🌅', landmark: '华夏东极 · 三江平原',
      fact: '黑龙江、松花江、乌苏里江三江汇流成的肥沃黑土粮仓，辖区抚远是中国陆地最早迎接太阳升起的“华夏东极”。'
    },

    // ===== 华东地区 (11张) =====
    {
      id: 'jinan', name: '济南', province: '山东', region: '华东', points: 1,
      lon: 117.0, lat: 36.6, dx: -4, dy: 2, icon: '⛲', landmark: '趵突泉 · 大明湖',
      fact: '“四面荷花三面柳，一城山色半城湖”，城内七十二名泉终年喷涌不息，被誉为天下闻名的“泉城”。'
    },
    {
      id: 'qingdao', name: '青岛', province: '山东', region: '华东', points: 2,
      lon: 120.4, lat: 36.1, dx: 14, dy: 4, icon: '⛵', landmark: '栈桥 · 崂山奥帆',
      fact: '红瓦绿树、碧海蓝天的黄海明珠，曾举办奥运帆船赛，海风拂过百年栈桥与八大关，清爽宜人。'
    },
    {
      id: 'xuzhou', name: '徐州', province: '江苏', region: '华东', points: 2,
      lon: 117.2, lat: 34.3, dx: -2, dy: 0, icon: '🐎', landmark: '汉文化景区 · 云龙湖',
      fact: '京沪线与陇海线交汇的“五省通衢”，是汉高祖刘邦故里，两汉文化遗存深厚，兼具北方豪迈与江南灵秀。'
    },
    {
      id: 'nanjing', name: '南京', province: '江苏', region: '华东', points: 2,
      lon: 118.8, lat: 32.1, dx: -2, dy: -10, icon: '🍁', landmark: '夫子庙 · 中山陵',
      fact: '钟山龙蟠、石城虎踞的“六朝古都”，万里长江在此浩荡东流，秦淮河畔灯影摇曳、梧桐大道古韵悠长。'
    },
    {
      id: 'shanghai', name: '上海', province: '上海', region: '华东', points: 2,
      lon: 121.5, lat: 31.3, dx: 20, dy: -6, icon: '🗼', landmark: '东方明珠 · 外滩',
      fact: '位于长江入海口的国际化大都市，黄浦江两岸外滩百年建筑与陆家嘴摩天大楼交相辉映。'
    },
    {
      id: 'hangzhou', name: '杭州', province: '浙江', region: '华东', points: 2,
      lon: 120.1, lat: 30.2, dx: -2, dy: 4, icon: '🪷', landmark: '西湖断桥 · 龙井茶',
      fact: '“上有天堂，下有苏杭”，也是京杭大运河的南端终点，西湖烟雨、钱塘江大潮与西湖龙井茶名扬四海。'
    },
    {
      id: 'ningbo', name: '宁波', province: '浙江', region: '华东', points: 3,
      lon: 121.7, lat: 29.5, dx: 24, dy: 16, icon: '🚢', landmark: '天一阁 · 舟山大港',
      fact: '“书藏古今，港通天下”，拥有亚洲现存最古老的私家藏书楼天一阁，宁波舟山港货物吞吐量位居世界第一。'
    },
    {
      id: 'hefei', name: '合肥', province: '安徽', region: '华东', points: 2,
      lon: 117.0, lat: 31.9, dx: -18, dy: -6, icon: '🔬', landmark: '巢湖 · 包公园',
      fact: '地处江淮之间、环抱五大淡水湖之一的巢湖，既是清官包拯的故乡，也是中国重要的前沿科学城。'
    },
    {
      id: 'huangshan', name: '黄山', province: '安徽', region: '华东', points: 2,
      lon: 118.2, lat: 29.8, dx: -16, dy: 2, icon: '⛰️', landmark: '迎客松 · 宏村徽州',
      fact: '“五岳归来不看山，黄山归来不看岳”，以奇松、怪石、云海、温泉四绝著称，山脚粉墙黛瓦的徽州古村如水墨画卷。'
    },
    {
      id: 'fuzhou', name: '福州', province: '福建', region: '华东', points: 3,
      lon: 119.4, lat: 26.2, dx: 8, dy: -4, icon: '🌳', landmark: '三坊七巷 · 榕城',
      fact: '满城古榕荫庇的“有福之州”，三坊七巷走出了林则徐、严复、冰心等众多近代名人。'
    },
    {
      id: 'xiamen', name: '厦门', province: '福建', region: '华东', points: 3,
      lon: 118.1, lat: 24.4, dx: 4, dy: 8, icon: '🎹', landmark: '鼓浪屿 · 环岛路',
      fact: '白鹭翱翔、凤凰花开的海上花园城市，世界文化遗产鼓浪屿回荡着悠扬的钢琴声。'
    },

    // ===== 港澳台与华南地区 (8张) =====
    {
      id: 'taipei', name: '台北', province: '台湾', region: '华东', points: 4,
      lon: 121.5, lat: 25.0, dx: 12, dy: -8, icon: '🏙️', landmark: '台北故宫 · 101大楼',
      fact: '宝岛台湾北部的文化与经济中心，台北故宫博物院珍藏着翠玉白菜等中华瑰宝，夜市小吃琳琅满目。'
    },
    {
      id: 'kaohsiung', name: '高雄', province: '台湾', region: '华南', points: 4,
      lon: 120.3, lat: 22.5, dx: 10, dy: 12, icon: '🐉', landmark: '莲池潭龙虎塔 · 爱河',
      fact: '宝岛南端的阳光海港名城，四季温暖明媚，莲池潭龙虎塔与西子湾落日构成迷人的南国港湾画卷。'
    },
    {
      id: 'guangzhou', name: '广州', province: '广东', region: '华南', points: 3,
      lon: 113.1, lat: 23.4, dx: -14, dy: -12, icon: '🌺', landmark: '广州塔 · 岭南早茶',
      fact: '千年海上丝绸之路发祥地，四季繁花似锦又称“花城”，珠江畔“小蛮腰”高耸入云，广式早茶享誉天下。'
    },
    {
      id: 'shenzhen', name: '深圳', province: '广东', region: '华南', points: 3,
      lon: 114.4, lat: 22.8, dx: 20, dy: -6, icon: '🚀', landmark: '深圳湾 · 鹏城科创',
      fact: '从南海边的小渔村蝶变为充满活力的全球科技创新之都，红树林湿地每年迎接着成千上万越冬候鸟。'
    },
    {
      id: 'hongkong', name: '香港', province: '香港', region: '华南', points: 3,
      lon: 114.1, lat: 22.1, dx: 14, dy: 22, icon: '⛴️', landmark: '维多利亚港 · 太平山',
      fact: '璀璨夺目的“东方之珠”，天星小轮穿梭于湛蓝的维多利亚港，港珠澳大桥将粤港澳三地紧密相连。'
    },
    {
      id: 'guilin', name: '桂林', province: '广西', region: '华南', points: 3,
      lon: 110.3, lat: 25.4, dx: 0, dy: -4, icon: '🏞️', landmark: '漓江山水 · 象鼻山',
      fact: '“桂林山水甲天下”，典型的喀斯特峰林倒映在清澈如镜的漓江之中，是20元人民币背面图案的取景地。'
    },
    {
      id: 'nanning', name: '南宁', province: '广西', region: '华南', points: 3,
      lon: 108.3, lat: 22.8, dx: -6, dy: 4, icon: '🌿', landmark: '青秀山 · 壮乡绿城',
      fact: '半城绿树半城楼的“中国绿城”，壮族歌圩文化多姿多彩，也是中国面向东盟开放合作的前沿枢纽。'
    },
    {
      id: 'haikou', name: '海口', province: '海南', region: '华南', points: 4,
      lon: 110.2, lat: 19.8, dx: 0, dy: 8, icon: '🥥', landmark: '骑楼老街 · 椰风海南',
      fact: '海南岛北端的热带滨海省会，火车轮渡横跨琼州海峡登岛，百年南洋骑楼老街与婆娑椰林相映成趣。'
    },

    // ===== 华中地区 (5张) =====
    {
      id: 'zhengzhou', name: '郑州', province: '河南', region: '华中', points: 1,
      lon: 113.7, lat: 34.8, dx: 10, dy: 2, icon: '🚄', landmark: '中原米字高铁 · 嵩山',
      fact: '地处中华腹地、北临黄河的“中国铁路心脏”，京广与陇海大动脉在此交汇，毗邻中岳嵩山少林寺。'
    },
    {
      id: 'luoyang', name: '洛阳', province: '河南', region: '华中', points: 2,
      lon: 112.1, lat: 34.6, dx: -14, dy: 4, icon: '🌺', landmark: '龙门石窟 · 牡丹花城',
      fact: '拥有五千年文明史的十三朝古都，“洛阳牡丹甲天下”，伊河两岸的龙门石窟镌刻着盛唐艺术巅峰。'
    },
    {
      id: 'wuhan', name: '武汉', province: '湖北', region: '华中', points: 2,
      lon: 114.3, lat: 30.6, dx: 0, dy: 0, icon: '🦢', landmark: '黄鹤楼 · 长江大桥',
      fact: '长江与汉江交汇的“九省通衢”江城，登临千年名楼黄鹤楼，可远眺万里长江第一桥的雄姿，春天樱花烂漫。'
    },
    {
      id: 'changsha', name: '长沙', province: '湖南', region: '华中', points: 2,
      lon: 112.9, lat: 28.2, dx: -4, dy: 2, icon: '🍊', landmark: '橘子洲头 · 岳麓书院',
      fact: '湘江北去的楚汉名城，千年学府岳麓书院弦歌不绝，马王堆汉墓出土的素纱襌衣轻若烟雾。'
    },
    {
      id: 'nanchang', name: '南昌', province: '江西', region: '华中', points: 2,
      lon: 115.9, lat: 28.7, dx: -4, dy: 12, icon: '🦅', landmark: '滕王阁 · 鄱阳湖',
      fact: '因王勃名句“落霞与孤鹜齐飞，秋水共长天一色”闻名的滕王阁屹立赣江之畔，紧邻中国第一大淡水湖鄱阳湖。'
    },

    // ===== 西南地区 (6张) =====
    {
      id: 'chongqing', name: '重庆', province: '重庆', region: '西南', points: 2,
      lon: 106.5, lat: 29.6, dx: 4, dy: -2, icon: '🍲', landmark: '洪崖洞 · 穿楼轻轨',
      fact: '长江与嘉陵江环抱的魔幻立体“山城”，轻轨穿楼而过、洪崖洞灯火璀璨，沸腾的九宫格火锅热情豪爽。'
    },
    {
      id: 'chengdu', name: '成都', province: '四川', region: '西南', points: 3,
      lon: 104.0, lat: 30.7, dx: -10, dy: -4, icon: '🐼', landmark: '大熊猫基地 · 都江堰',
      fact: '沃野千里的“天府之国”，两千多年前修建的都江堰至今仍在润泽川西平原，更是国宝大熊猫的快乐家园。'
    },
    {
      id: 'guiyang', name: '贵阳', province: '贵州', region: '西南', points: 3,
      lon: 106.7, lat: 26.6, dx: 2, dy: 2, icon: '💦', landmark: '甲秀楼 · 黄果树门户',
      fact: '夏季清凉宜人的“爽爽林城”，贵州群山间飞架着无数世界级高桥，也是探访亚洲第一大瀑布黄果树的门户。'
    },
    {
      id: 'kunming', name: '昆明', province: '云南', region: '西南', points: 3,
      lon: 102.7, lat: 25.1, dx: -2, dy: 0, icon: '🌺', landmark: '滇池海鸥 · 石林春城',
      fact: '由于低纬度高海拔气候，全年鲜花盛开、四季如春，每到冬季成千上万只红嘴鸥从西伯利亚飞来滇池越冬。'
    },
    {
      id: 'xishuangbanna', name: '西双版纳', province: '云南', region: '西南', points: 4,
      lon: 100.8, lat: 22.0, dx: -4, dy: 8, icon: '🦚', landmark: '热带雨林 · 亚洲野象',
      fact: '北回归线上的热带雨林绿洲，生活着野生亚洲象与绿孔雀，傣族竹楼与欢乐祥和的泼水节令人流连忘返。'
    },
    {
      id: 'lhasa', name: '拉萨', province: '西藏', region: '西南', points: 4,
      lon: 91.1, lat: 29.7, dx: 0, dy: 0, icon: '🏔️', landmark: '布达拉宫 · 日光城',
      fact: '海拔3650米的雪域高原圣城，全年日照超3000小时被称为“日光城”，宏伟的布达拉宫矗立于红山之巅。'
    },

    // ===== 西北地区 (6张) =====
    {
      id: 'xian', name: '西安', province: '陕西', region: '西北', points: 2,
      lon: 108.9, lat: 34.3, dx: -10, dy: 4, icon: '🏺', landmark: '兵马俑 · 大雁塔',
      fact: '古称长安，周秦汉唐等十三朝在此建都，也是古丝绸之路的东方起点，秦始皇陵兵马俑被誉为“世界第八大奇迹”。'
    },
    {
      id: 'yinchuan', name: '银川', province: '宁夏', region: '西北', points: 2,
      lon: 106.2, lat: 38.5, dx: -6, dy: 0, icon: '🏜️', landmark: '贺兰山 · 塞上江南',
      fact: '西依贺兰山、东临黄河，引黄灌溉让瀚海戈壁间出现了湖泊稻田交织的“塞上江南”奇观。'
    },
    {
      id: 'lanzhou', name: '兰州', province: '甘肃', region: '西北', points: 2,
      lon: 103.8, lat: 36.0, dx: 0, dy: 4, icon: '🍜', landmark: '中山铁桥 · 黄河穿城',
      fact: '黄河唯一穿城而过的省会城市，百年中山铁桥横跨奔腾黄河，清晨一碗热气腾腾的兰州牛肉面香飘全国。'
    },
    {
      id: 'xining', name: '西宁', province: '青海', region: '西北', points: 3,
      lon: 101.5, lat: 36.8, dx: -14, dy: 14, icon: '🌊', landmark: '青海湖 · 青藏铁路起点',
      fact: '青藏高原东门户与“中国夏都”，世界海拔最高的青藏铁路从这里出发，紧邻碧波万顷的中国最大内陆湖青海湖。'
    },
    {
      id: 'dunhuang', name: '敦煌', province: '甘肃', region: '西北', points: 3,
      lon: 94.7, lat: 40.1, dx: 0, dy: 0, icon: '🪕', landmark: '莫高窟飞天 · 月牙泉',
      fact: '河西走廊最西端的丝路咽喉，莫高窟保存了跨越千年的璀璨壁画与彩塑，鸣沙山怀抱着千年不涸的月牙泉。'
    },
    {
      id: 'urumqi', name: '乌鲁木齐', province: '新疆', region: '西北', points: 4,
      lon: 87.6, lat: 43.8, dx: 0, dy: 0, icon: '🍇', landmark: '天山天池 · 国际大巴扎',
      fact: '世界上距离海洋最远的内陆大城市，背靠皑皑博格达雪峰与天山天池，瓜果飘香、歌舞热情洋溢。'
    }
  ];

  // 计算每座城市的最终 SVG 坐标 (x, y)
  if (!global.ChinaMap || typeof global.ChinaMap.projectLonLat !== 'function') {
    throw new Error('GameData 初始化失败：必须先加载 china-map.js');
  }
  const CITIES = RAW_CITIES.map((c) => {
    const [px, py] = global.ChinaMap.projectLonLat(c.lon, c.lat);
    return Object.assign({}, c, {
      x: +(px + (c.dx || 0)).toFixed(1),
      y: +(py + (c.dy || 0)).toFixed(1)
    });
  });

  const CITY_MAP = Object.create(null);
  CITIES.forEach((c) => {
    CITY_MAP[c.id] = c;
  });

  /**
   * 全国五色铁路与跨海轮渡干线网（共 112 条双向连通线路，五色均衡分布）
   * type: 'rail' (铁路) | 'ferry' (跨海航线)
   */
  const ROUTES = [
    // --- 北京放射枢纽 (5条，五色齐全！) ---
    { from: 'beijing', to: 'tianjin', color: 'blue' },
    { from: 'beijing', to: 'shijiazhuang', color: 'red' },
    { from: 'beijing', to: 'datong', color: 'yellow' },
    { from: 'beijing', to: 'shenyang', color: 'green' },
    { from: 'beijing', to: 'jinan', color: 'purple' },

    // --- 华北与塞北草原网 ---
    { from: 'tianjin', to: 'jinan', color: 'yellow' },
    { from: 'tianjin', to: 'shenyang', color: 'purple' },
    { from: 'tianjin', to: 'dalian', color: 'red', type: 'ferry' },
    { from: 'tianjin', to: 'shijiazhuang', color: 'green' },
    { from: 'shijiazhuang', to: 'taiyuan', color: 'blue' },
    { from: 'shijiazhuang', to: 'jinan', color: 'purple' },
    { from: 'shijiazhuang', to: 'zhengzhou', color: 'yellow' },
    { from: 'datong', to: 'taiyuan', color: 'purple' },
    { from: 'datong', to: 'hohhot', color: 'green' },
    { from: 'hohhot', to: 'baotou', color: 'blue' },
    { from: 'hohhot', to: 'hailar', color: 'yellow', curve: -24 },
    { from: 'baotou', to: 'taiyuan', color: 'yellow' },
    { from: 'baotou', to: 'yinchuan', color: 'red' },
    { from: 'baotou', to: 'urumqi', color: 'purple', curve: -32 }, // 京新大通道

    // --- 东北铁路网 ---
    { from: 'shenyang', to: 'dalian', color: 'yellow' },
    { from: 'shenyang', to: 'changchun', color: 'blue' },
    { from: 'shenyang', to: 'yanji', color: 'red' },
    { from: 'changchun', to: 'harbin', color: 'purple' },
    { from: 'changchun', to: 'yanji', color: 'green' },
    { from: 'changchun', to: 'hailar', color: 'red' },
    { from: 'harbin', to: 'hailar', color: 'red' },
    { from: 'harbin', to: 'jiamusi', color: 'yellow' },
    { from: 'harbin', to: 'yanji', color: 'blue' },
    { from: 'yanji', to: 'jiamusi', color: 'purple' },
    { from: 'dalian', to: 'qingdao', color: 'green', type: 'ferry' },

    // --- 华东铁路与沿海干线 ---
    { from: 'jinan', to: 'qingdao', color: 'blue' },
    { from: 'jinan', to: 'xuzhou', color: 'green' },
    { from: 'jinan', to: 'zhengzhou', color: 'purple' },
    { from: 'qingdao', to: 'xuzhou', color: 'red' },
    { from: 'qingdao', to: 'shanghai', color: 'yellow' },
    { from: 'xuzhou', to: 'zhengzhou', color: 'blue' },
    { from: 'xuzhou', to: 'nanjing', color: 'yellow' },
    { from: 'xuzhou', to: 'hefei', color: 'purple' },
    { from: 'nanjing', to: 'shanghai', color: 'red' },
    { from: 'nanjing', to: 'hangzhou', color: 'green' },
    { from: 'nanjing', to: 'hefei', color: 'blue' },
    { from: 'shanghai', to: 'hangzhou', color: 'purple' },
    { from: 'shanghai', to: 'ningbo', color: 'blue' },
    { from: 'hangzhou', to: 'ningbo', color: 'yellow' },
    { from: 'hangzhou', to: 'huangshan', color: 'red' },
    { from: 'hangzhou', to: 'fuzhou', color: 'blue' },
    { from: 'ningbo', to: 'fuzhou', color: 'green' },
    { from: 'ningbo', to: 'taipei', color: 'purple', type: 'ferry' },
    { from: 'hefei', to: 'huangshan', color: 'green' },
    { from: 'hefei', to: 'wuhan', color: 'red' },
    { from: 'hefei', to: 'zhengzhou', color: 'yellow' },
    { from: 'huangshan', to: 'nanchang', color: 'purple' },
    { from: 'huangshan', to: 'fuzhou', color: 'yellow' },
    { from: 'fuzhou', to: 'nanchang', color: 'red' },
    { from: 'fuzhou', to: 'xiamen', color: 'purple' },
    { from: 'fuzhou', to: 'taipei', color: 'blue', type: 'ferry' },
    { from: 'xiamen', to: 'taipei', color: 'yellow', type: 'ferry' },
    { from: 'xiamen', to: 'kaohsiung', color: 'red', type: 'ferry' },
    { from: 'xiamen', to: 'shenzhen', color: 'green' },
    { from: 'xiamen', to: 'nanchang', color: 'blue' },
    { from: 'taipei', to: 'kaohsiung', color: 'green' },

    // --- 华中与华南干线 ---
    { from: 'taiyuan', to: 'luoyang', color: 'green' },
    { from: 'taiyuan', to: 'xian', color: 'red' },
    { from: 'taiyuan', to: 'yinchuan', color: 'purple' },
    { from: 'zhengzhou', to: 'luoyang', color: 'red' },
    { from: 'zhengzhou', to: 'wuhan', color: 'green' },
    { from: 'luoyang', to: 'xian', color: 'blue' },
    { from: 'luoyang', to: 'wuhan', color: 'purple' },
    { from: 'wuhan', to: 'nanchang', color: 'yellow' },
    { from: 'wuhan', to: 'changsha', color: 'blue' },
    { from: 'wuhan', to: 'chongqing', color: 'purple' },
    { from: 'wuhan', to: 'xian', color: 'yellow' },
    { from: 'nanchang', to: 'changsha', color: 'green' },
    { from: 'nanchang', to: 'guangzhou', color: 'purple' },
    { from: 'changsha', to: 'guangzhou', color: 'red' },
    { from: 'changsha', to: 'guilin', color: 'yellow' },
    { from: 'changsha', to: 'guiyang', color: 'purple' },
    { from: 'changsha', to: 'chongqing', color: 'green' },
    { from: 'guangzhou', to: 'shenzhen', color: 'blue' },
    { from: 'guangzhou', to: 'hongkong', color: 'yellow' },
    { from: 'guangzhou', to: 'guilin', color: 'green' },
    { from: 'guangzhou', to: 'nanning', color: 'blue' },
    { from: 'guangzhou', to: 'haikou', color: 'red', type: 'ferry' },
    { from: 'shenzhen', to: 'hongkong', color: 'purple' },
    { from: 'hongkong', to: 'kaohsiung', color: 'blue', type: 'ferry' },
    { from: 'hongkong', to: 'haikou', color: 'green', type: 'ferry' },
    { from: 'guilin', to: 'nanning', color: 'purple' },
    { from: 'guilin', to: 'guiyang', color: 'red' },
    { from: 'nanning', to: 'haikou', color: 'yellow', type: 'ferry' },
    { from: 'nanning', to: 'guiyang', color: 'green' },
    { from: 'nanning', to: 'kunming', color: 'red' },

    // --- 西南与西北丝路青藏网 ---
    { from: 'xian', to: 'lanzhou', color: 'green' },
    { from: 'xian', to: 'yinchuan', color: 'yellow' },
    { from: 'xian', to: 'chengdu', color: 'purple' },
    { from: 'xian', to: 'chongqing', color: 'blue' },
    { from: 'yinchuan', to: 'lanzhou', color: 'blue' },
    { from: 'yinchuan', to: 'dunhuang', color: 'green' },
    { from: 'lanzhou', to: 'xining', color: 'red' },
    { from: 'lanzhou', to: 'dunhuang', color: 'yellow', curve: 26 },
    { from: 'lanzhou', to: 'chengdu', color: 'purple' },
    { from: 'xining', to: 'dunhuang', color: 'blue' },
    { from: 'xining', to: 'lhasa', color: 'yellow', curve: -20 }, // 青藏铁路
    { from: 'xining', to: 'chengdu', color: 'green' },
    { from: 'dunhuang', to: 'urumqi', color: 'red' }, // 兰新高铁
    { from: 'chengdu', to: 'chongqing', color: 'red' },
    { from: 'chengdu', to: 'kunming', color: 'yellow' },
    { from: 'chengdu', to: 'lhasa', color: 'blue' }, // 川藏线
    { from: 'chongqing', to: 'guiyang', color: 'yellow' },
    { from: 'guiyang', to: 'kunming', color: 'blue' },
    { from: 'kunming', to: 'xishuangbanna', color: 'green' }, // 中老铁路国内段
    { from: 'kunming', to: 'lhasa', color: 'purple' }, // 滇藏线
    { from: 'xishuangbanna', to: 'nanning', color: 'purple' }
  ];

  // 构建无原型纯净邻接表（防止 __proto__ / constructor 原型链属性碰撞）
  const ADJACENCY = Object.create(null);
  CITIES.forEach((c) => {
    ADJACENCY[c.id] = [];
  });
  ROUTES.forEach((r, idx) => {
    const edgeId = `e_${idx}`;
    r.id = edgeId;
    r.cost = r.cost || 1;
    if (!ADJACENCY[r.from] || !ADJACENCY[r.to]) {
      throw new Error(`无效的路线端点: ${r.from} <-> ${r.to}`);
    }
    ADJACENCY[r.from].push({
      to: r.to,
      color: r.color,
      type: r.type || 'rail',
      cost: r.cost,
      wrap: null,
      edgeId
    });
    ADJACENCY[r.to].push({
      to: r.from,
      color: r.color,
      type: r.type || 'rail',
      cost: r.cost,
      wrap: null,
      edgeId
    });
  });

  // 49张可抽取的城市卡（除北京外的所有城市）
  const DESTINATION_CARDS = CITIES.filter((c) => !c.isStart);

  const CHINA_PACK = {
    id: 'china',
    name: '经典中国山河版',
    viewWidth: 1280,
    viewHeight: 900,
    publicTargetCount: 3,
    regions: ['全部', '华北', '东北', '华东', '华中', '华南', '西南', '西北'],
    CITIES,
    CITY_MAP,
    ROUTES,
    ADJACENCY,
    DESTINATION_CARDS
  };

  function normalizeMapId(mapId) {
    if (mapId === 'china') return 'china';
    if (mapId === 'world' && global.WorldData) return 'world';
    return global.WorldData ? 'world' : 'china';
  }

  function getMapPack(mapIdOrState) {
    const rawId =
      typeof mapIdOrState === 'string'
        ? mapIdOrState
        : mapIdOrState && mapIdOrState.config && mapIdOrState.config.mapId
        ? mapIdOrState.config.mapId
        : 'china';
    return rawId === 'world' && global.WorldData ? global.WorldData : CHINA_PACK;
  }

  function hasCityInMap(mapIdOrState, cityId) {
    const pack = getMapPack(mapIdOrState);
    return typeof cityId === 'string' && Object.prototype.hasOwnProperty.call(pack.CITY_MAP, cityId);
  }

  function getCityInMap(mapIdOrState, cityId) {
    const pack = getMapPack(mapIdOrState);
    return typeof cityId === 'string' && Object.prototype.hasOwnProperty.call(pack.CITY_MAP, cityId)
      ? pack.CITY_MAP[cityId]
      : null;
  }

  global.GameData = {
    TICKET_TYPES,
    DICE_FACES,
    PLAYER_PRESETS,
    CITIES,
    CITY_MAP,
    ROUTES,
    ADJACENCY,
    DESTINATION_CARDS,
    CHINA_PACK,
    get MAPS() {
      return {
        china: CHINA_PACK,
        world: global.WorldData || CHINA_PACK
      };
    },
    normalizeMapId,
    getMapPack,
    hasCityInMap,
    getCityInMap
  };
})(typeof window !== 'undefined' ? window : globalThis);
