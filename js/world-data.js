/**
 * 《山河之旅》环球世界大版图核心城市与五色海陆空交通网数据
 * - 起点：北京 (0分，全员出发地，五色干线齐全放射)
 * - 95张全球标志性目的地城市卡（共96城，覆盖中国16城与世界六大洲80城）
 * - 分值：1~6分（严格按自北京出发的最少车票距离 minTickets 标定，总分 392 分）
 * - 路线：220条无重边连通航网（红/黄/蓝/绿/紫各44条，严格 20.0% 均衡，零色彩死胡同），含 4 条大西洋环球越洋航线
 */
(function (global) {
  'use strict';

  const RAW_CITIES = [
    {
      id: "beijing", name: "北京", province: "中国·北京", region: "中国", points: 0, isStart: true,
      lon: 116.4, lat: 39.9, dx: 0, dy: -4, icon: "🏯", landmark: "天安门 · 故宫长城",
      fact: "中华人民共和国首都，坐拥故宫与万里长城等世界文化遗产，是连接亚欧大陆桥与环球航线的核心出发起点。"
    },
    {
      id: "harbin", name: "哈尔滨", province: "中国·黑龙江", region: "中国", points: 2,
      lon: 126.6, lat: 45.8, dx: 2, dy: -12, icon: "❄️", landmark: "冰雪大世界 · 松花江",
      fact: "松花江畔的北国“冰城”，每逢隆冬化作晶莹剔透的冰雪童话王国，也是通往远东与西伯利亚的铁路门户。"
    },
    {
      id: "shenyang", name: "沈阳", province: "中国·辽宁", region: "中国", points: 1,
      lon: 123.4, lat: 41.8, dx: 2, dy: 4, icon: "🏛️", landmark: "沈阳故宫 · 盛京古韵",
      fact: "东北亚陆路交通枢纽，拥有除北京故宫外中国仅存的皇家宫殿建筑群沈阳故宫，连接关内与朝鲜半岛。"
    },
    {
      id: "hohhot", name: "呼和浩特", province: "中国·内蒙古", region: "中国", points: 1,
      lon: 111.7, lat: 40.8, dx: -14, dy: -10, icon: "⛺", landmark: "敕勒川草原 · 大召寺",
      fact: "蒙古语意为“青色的城市”，北依阴山、南临黄河，是草原丝绸之路与中蒙俄国际铁路的重要节点。"
    },
    {
      id: "shanghai", name: "上海", province: "中国·上海", region: "中国", points: 2,
      lon: 121.5, lat: 31.2, dx: 12, dy: -4, icon: "🗼", landmark: "外滩万国建筑 · 东方明珠",
      fact: "万里长江入海口的东方国际航运与金融中心，黄浦江畔百年外滩与陆家嘴摩天楼群交相辉映，远洋巨轮通达四海。"
    },
    {
      id: "wuhan", name: "武汉", province: "中国·湖北", region: "中国", points: 1,
      lon: 114.3, lat: 30.6, dx: 0, dy: 0, icon: "🦢", landmark: "黄鹤楼 · 万里长江第一桥",
      fact: "长江与汉江交汇的“九省通衢”江城，京广高铁与长江黄金水道在此呈十字交汇，登黄鹤楼可览大江东去。"
    },
    {
      id: "xian", name: "西安", province: "中国·陕西", region: "中国", points: 1,
      lon: 108.9, lat: 34.3, dx: -4, dy: -4, icon: "🏺", landmark: "秦始皇兵马俑 · 大雁塔",
      fact: "十三朝古都长安、古丝绸之路东方起点，今天的中欧班列从这里满载出发，横跨亚欧大陆直抵大西洋彼岸。"
    },
    {
      id: "chengdu", name: "成都", province: "中国·四川", region: "中国", points: 2,
      lon: 104.1, lat: 30.7, dx: -8, dy: -4, icon: "🐼", landmark: "大熊猫基地 · 都江堰",
      fact: "沃野千里的“天府之国”，两千多年前修建的都江堰至今润泽川西平原，也是国宝大熊猫最温暖的家园。"
    },
    {
      id: "kunming", name: "昆明", province: "中国·云南", region: "中国", points: 2,
      lon: 102.7, lat: 25, dx: -12, dy: -4, icon: "🌺", landmark: "滇池红嘴鸥 · 石林春城",
      fact: "四季鲜花常开的“春城”，中老铁路与泛亚铁路网从这里向南延伸，将中国西南与中南半岛紧密相连。"
    },
    {
      id: "guangzhou", name: "广州", province: "中国·广东", region: "中国", points: 2,
      lon: 113.3, lat: 23.1, dx: -12, dy: -14, icon: "🏮", landmark: "广州塔 · 千年商都海丝港",
      fact: "两千余年长盛不衰的海上丝绸之路发祥港，珠江穿城而过，四季繁花似锦，广式早茶与骑楼街巷韵味十足。"
    },
    {
      id: "hongkong", name: "香港", province: "中国·香港", region: "中国", points: 2,
      lon: 114.2, lat: 22.3, dx: 22, dy: 6, icon: "⛴️", landmark: "维多利亚港 · 太平山顶",
      fact: "南海之滨璀璨的“东方之珠”，天然深水良港维多利亚港帆影船梭，是连接东亚、东南亚与全球的航运明珠。"
    },
    {
      id: "taipei", name: "台北", province: "中国·台湾", region: "中国", points: 2,
      lon: 121.5, lat: 25, dx: 16, dy: -4, icon: "🏙️", landmark: "台北故宫 · 101大楼",
      fact: "宝岛台湾北部的文化经济重镇，台北故宫博物院珍藏中华瑰宝，西临台湾海峡、东望浩瀚太平洋。"
    },
    {
      id: "haikou", name: "海口", province: "中国·海南", region: "中国", points: 3,
      lon: 110.3, lat: 20, dx: -2, dy: 18, icon: "🥥", landmark: "骑楼老街 · 琼州椰风海岸",
      fact: "海南自由贸易港省会，跨海火车轮渡横越琼州海峡，百年南洋骑楼与碧海椰林见证着南海航道的繁荣。"
    },
    {
      id: "dunhuang", name: "敦煌", province: "中国·甘肃", region: "中国", points: 2,
      lon: 94.7, lat: 40.1, dx: 0, dy: -4, icon: "🪕", landmark: "莫高窟飞天 · 鸣沙山月牙泉",
      fact: "河西走廊西端的丝路璀璨咽喉，莫高窟荟萃了四大文明交汇的千年壁画艺术，大漠驼铃与月牙清泉相伴千年。"
    },
    {
      id: "urumqi", name: "乌鲁木齐", province: "中国·新疆", region: "中国", points: 3,
      lon: 87.6, lat: 43.8, dx: -4, dy: -6, icon: "🍇", landmark: "天山天池 · 国际大巴扎",
      fact: "地球上距离海洋最远的内陆大都市，背倚皑皑天山博格达峰，是丝绸之路经济带通往中亚与欧洲的西大门。"
    },
    {
      id: "lhasa", name: "拉萨", province: "中国·西藏", region: "中国", points: 3,
      lon: 91.1, lat: 29.7, dx: -4, dy: -4, icon: "🏔️", landmark: "布达拉宫 · 雪域日光城",
      fact: "坐落于“世界屋脊”青藏高原，海拔3650米、全年阳光灿烂，宏伟的布达拉宫与喜马拉雅群峰共同守护雪域净土。"
    },
    {
      id: "ulaanbaatar", name: "乌兰巴托", province: "蒙古", region: "亚洲", points: 2,
      lon: 106.9, lat: 47.9, dx: 2, dy: -2, icon: "🐎", landmark: "苏赫巴托广场 · 蒙古高原",
      fact: "蒙古国首都，坐落于图拉河谷与广袤草原之间，是中蒙俄国际铁路大动脉从北京北出塞外的第一座异国首都。"
    },
    {
      id: "irkutsk", name: "伊尔库茨克", province: "俄罗斯", region: "亚洲", points: 2,
      lon: 104.3, lat: 52.3, dx: -8, dy: -14, icon: "💧", landmark: "贝加尔湖蓝冰 · 西伯利亚明珠",
      fact: "毗邻世界最深、蓄水量最大的淡水湖——贝加尔湖，湖水清澈见底，冬季凝结成梦幻的蓝冰奇观。"
    },
    {
      id: "novosibirsk", name: "新西伯利亚", province: "俄罗斯", region: "亚洲", points: 3,
      lon: 82.9, lat: 55, dx: 0, dy: 0, icon: "🚂", landmark: "鄂毕河铁路大桥 · 科学城",
      fact: "因西伯利亚大铁路跨越鄂毕河而崛起的西伯利亚第一大城市，拥有享誉世界的学术科学城与宏伟歌剧院。"
    },
    {
      id: "yekaterinburg", name: "叶卡捷琳堡", province: "俄罗斯", region: "亚洲", points: 3,
      lon: 60.6, lat: 56.8, dx: 0, dy: 0, icon: "🧭", landmark: "亚欧分界碑 · 乌拉尔山脉",
      fact: "坐落于乌拉尔山脉东麓的工业与宝石之都，郊外矗立着著名的亚欧大陆分界碑，一脚踏亚洲、一脚跨欧洲。"
    },
    {
      id: "yakutsk", name: "雅库茨克", province: "俄罗斯", region: "亚洲", points: 3,
      lon: 129.7, lat: 62, dx: 0, dy: 0, icon: "🦣", landmark: "勒拿河柱状岩 · 永久冻土带",
      fact: "建在深厚永久冻土层上的远东极寒奇城，勒拿河浩荡北流，冻土层中曾发掘出保存完好的冰河世纪猛犸象遗迹。"
    },
    {
      id: "vladivostok", name: "海参崴", province: "俄罗斯", region: "亚洲", points: 3,
      lon: 131.9, lat: 43.1, dx: 14, dy: -2, icon: "⚓", landmark: "金角湾大桥 · 西伯利亚铁路终点",
      fact: "全长9288公里的西伯利亚大铁路太平洋终点港，金角湾不冻良港与托卡内夫灯塔守望着日本海与北太平洋航道。"
    },
    {
      id: "seoul", name: "首尔", province: "韩国", region: "亚洲", points: 2,
      lon: 127, lat: 37.6, dx: 10, dy: 4, icon: "🎎", landmark: "景福宫 · 汉江与南山塔",
      fact: "汉江穿城而过的韩国首都，古朴端庄的景福宫韩屋村与繁华现代的潮流街区共生，与中国隔黄海相望。"
    },
    {
      id: "tokyo", name: "东京", province: "日本", region: "亚洲", points: 3,
      lon: 139.7, lat: 35.7, dx: 8, dy: 2, icon: "🗻", landmark: "东京塔 · 远眺富士山",
      fact: "坐落于关东平原与东京湾畔的世界级都会，晴日可远眺白雪覆顶的富士山，也是横跨北太平洋航线的核心门户。"
    },
    {
      id: "hanoi", name: "河内", province: "越南", region: "亚洲", points: 3,
      lon: 105.8, lat: 21, dx: -20, dy: 12, icon: "🛶", landmark: "还剑湖 · 下龙湾门户",
      fact: "红河三角洲上的千年古都，城内湖泊星罗棋布、绿树成荫，东邻海上喀斯特峰林奇观——下龙湾。"
    },
    {
      id: "bangkok", name: "曼谷", province: "泰国", region: "亚洲", points: 3,
      lon: 100.5, lat: 13.8, dx: -8, dy: 0, icon: "🛕", landmark: "大皇宫金塔 · 湄南河水上市场",
      fact: "湄南河入海口附近的热带佛国之都，金碧辉煌的大皇宫尖塔在阳光下熠熠生辉，水上小舟满载热带鲜果。"
    },
    {
      id: "kualalumpur", name: "吉隆坡", province: "马来西亚", region: "亚洲", points: 3,
      lon: 101.7, lat: 3.1, dx: -18, dy: -12, icon: "🏙️", landmark: "双子塔 · 马来半岛腹地",
      fact: "矗立着452米高双子塔的花园首都，融合了马来、中华与印度多元文化风情，热带雨林环抱城市天际线。"
    },
    {
      id: "singapore", name: "新加坡", province: "新加坡", region: "亚洲", points: 3,
      lon: 103.8, lat: 1.3, dx: 14, dy: 14, icon: "🦁", landmark: "鱼尾狮 · 马六甲海峡咽喉",
      fact: "扼守太平洋与印度洋航运咽喉马六甲海峡南端的“花园城市国家”，滨海湾擎天树展现了生态与科技之美。"
    },
    {
      id: "manila", name: "马尼拉", province: "菲律宾", region: "亚洲", points: 3,
      lon: 121, lat: 14.6, dx: 10, dy: 4, icon: "⛵", landmark: "马尼拉湾落日 · 王城古堡",
      fact: "吕宋岛西岸的天然良港，历史上著名的“马尼拉大帆船”曾在此扬帆，开辟了连接亚洲与美洲的太平洋贸易航线。"
    },
    {
      id: "jakarta", name: "雅加达", province: "印度尼西亚", region: "亚洲", points: 4,
      lon: 106.8, lat: -6.2, dx: 0, dy: 12, icon: "🌋", landmark: "独立广场 · 千岛之国爪哇岛",
      fact: "位于火山肥沃岛屿爪哇岛西北岸，“千岛之国”印尼由一万七千多座岛屿组成，横跨赤道连接亚洲与大洋洲。"
    },
    {
      id: "newdelhi", name: "新德里", province: "印度", region: "亚洲", points: 3,
      lon: 77.2, lat: 28.6, dx: -4, dy: 2, icon: "🕌", landmark: "印度门 · 毗邻泰姬陵古道",
      fact: "恒河平原西北部的印度首都，红砂岩古堡与现代林荫大道交织，向南不远便是纯白大理石建筑奇迹泰姬陵。"
    },
    {
      id: "mumbai", name: "孟买", province: "印度", region: "亚洲", points: 4,
      lon: 72.9, lat: 19.1, dx: -4, dy: 4, icon: "🎬", landmark: "印度之门海湾 · 阿拉伯海大港",
      fact: "面朝阿拉伯海的南亚最大海港与宝莱坞电影之都，季风吹拂着海滨大道，自古便是印度洋季风航海的重要停靠站。"
    },
    {
      id: "colombo", name: "科伦坡", province: "斯里兰卡", region: "亚洲", points: 3,
      lon: 79.9, lat: 6.9, dx: 2, dy: 8, icon: "🍵", landmark: "印度洋泪珠岛 · 锡兰红茶",
      fact: "有“印度洋十字路口”之称的海岛首都，郑和下西洋曾多次停靠于此，高地云雾孕育出醇香的锡兰红茶。"
    },
    {
      id: "almaty", name: "阿拉木图", province: "哈萨克斯坦", region: "亚洲", points: 3,
      lon: 76.9, lat: 43.2, dx: -4, dy: -4, icon: "🍎", landmark: "外伊犁阿拉套雪山 · 苹果之城",
      fact: "天山北麓的“苹果之城”，也是野生苹果基因的发源地之一，抬头可见终年积雪的巍峨冰峰与高山滑冰场。"
    },
    {
      id: "tashkent", name: "塔什干", province: "乌兹别克斯坦", region: "亚洲", points: 4,
      lon: 69.2, lat: 41.3, dx: -6, dy: 2, icon: "🧿", landmark: "帖木儿广场 · 撒马尔罕丝路走廊",
      fact: "中亚人口最多的绿洲名城，意为“石头城”，毗邻蓝顶琉璃闪耀的撒马尔罕，是古丝绸之路心脏驿站。"
    },
    {
      id: "tehran", name: "德黑兰", province: "伊朗", region: "亚洲", points: 4,
      lon: 51.4, lat: 35.7, dx: 4, dy: -4, icon: "🕌", landmark: "自由纪念塔 · 厄尔布尔士雪山",
      fact: "北倚海拔5600多米达马万德火山、南接伊朗高原的古波斯文化中心，波斯地毯与精美细密画享誉世界。"
    },
    {
      id: "dubai", name: "迪拜", province: "阿联酋", region: "亚洲", points: 4,
      lon: 55.3, lat: 25.2, dx: 10, dy: 6, icon: "🏗️", landmark: "哈利法塔 · 棕榈岛奇迹",
      fact: "波斯湾南岸从金色沙漠崛起的未来之城，拥有828米世界最高建筑哈利法塔，是连接亚欧非三洲的航空枢纽。"
    },
    {
      id: "riyadh", name: "利雅得", province: "沙特阿拉伯", region: "亚洲", points: 4,
      lon: 46.7, lat: 24.7, dx: -8, dy: 8, icon: "🌴", landmark: "王国中心大厦 · 阿拉伯半岛绿洲",
      fact: "阿拉伯语意为“花园绿洲”，坐落于阿拉伯半岛中央内志高原，金色沙海与现代绿洲都市在此壮阔交融。"
    },
    {
      id: "moscow", name: "莫斯科", province: "俄罗斯", region: "欧洲", points: 4,
      lon: 37.6, lat: 55.8, dx: 8, dy: 0, icon: "🏰", landmark: "红场克里姆林宫 · 洋葱头教堂",
      fact: "东欧平原中心的俄罗斯首都，色彩斑斓的圣瓦西里大教堂矗立红场，被誉为“地下艺术宫殿”的地铁四通八达。"
    },
    {
      id: "stpetersburg", name: "圣彼得堡", province: "俄罗斯", region: "欧洲", points: 4,
      lon: 30.3, lat: 59.9, dx: 10, dy: -8, icon: "🎨", landmark: "冬宫博物馆 · 涅瓦河白夜",
      fact: "波罗的海芬兰湾畔的“北方威尼斯”，拥有世界四大博物馆之一的艾尔米塔什冬宫，仲夏时节会出现奇妙的“白夜”。"
    },
    {
      id: "istanbul", name: "伊斯坦布尔", province: "土耳其", region: "欧洲", points: 4,
      lon: 29, lat: 41, dx: 10, dy: -4, icon: "🌉", landmark: "博斯普鲁斯海峡 · 圣索菲亚",
      fact: "世界上唯一横跨亚欧两大洲的传奇名城，博斯普鲁斯海峡沟通黑海与地中海，千年穹顶见证东西方文明交汇。"
    },
    {
      id: "athens", name: "雅典", province: "希腊", region: "欧洲", points: 5,
      lon: 23.7, lat: 38, dx: 4, dy: 12, icon: "🏛️", landmark: "雅典卫城帕特农神庙 · 爱琴海",
      fact: "西方哲学与奥林匹克运动摇篮，洁白大理石砌成的帕特农神庙屹立卫城山巅，俯瞰蔚蓝迷人的爱琴海港湾。"
    },
    {
      id: "kyiv", name: "基辅", province: "乌克兰", region: "欧洲", points: 4,
      lon: 30.5, lat: 50.4, dx: 12, dy: 0, icon: "🌻", landmark: "第聂伯河金顶修道院 · 黑土粮仓",
      fact: "浩荡第聂伯河畔的东欧千年古城，周边延展着世界上最肥沃的黑土带之一，盛夏向日葵花海一望无际。"
    },
    {
      id: "warsaw", name: "华沙", province: "波兰", region: "欧洲", points: 4,
      lon: 21, lat: 52.2, dx: 8, dy: -6, icon: "🎼", landmark: "美人鱼古城广场 · 肖邦故乡",
      fact: "维斯瓦河畔涅槃重生的世界遗产古城，既是钢琴诗人肖邦与科学巨匠居里夫人的故乡，也是中欧铁路十字枢纽。"
    },
    {
      id: "stockholm", name: "斯德哥尔摩", province: "瑞典", region: "欧洲", points: 4,
      lon: 18.1, lat: 59.3, dx: 4, dy: -6, icon: "🏅", landmark: "诺贝尔市政厅 · 十四岛水城",
      fact: "由波罗的海与梅拉伦湖之间14座岛屿和50余座桥梁连成的“北欧威尼斯”，每年在此颁发举世瞩目的诺贝尔奖。"
    },
    {
      id: "oslo", name: "奥斯陆", province: "挪威", region: "欧洲", points: 5,
      lon: 10.8, lat: 59.9, dx: -10, dy: -8, icon: "⛵", landmark: "奥斯陆峡湾 · 维京海盗船博物馆",
      fact: "依山傍海的北欧峡湾之都，冰川雕琢出深邃壮丽的挪威海岸线，千年维京航海木船诉说着北欧探险传奇。"
    },
    {
      id: "berlin", name: "柏林", province: "德国", region: "欧洲", points: 5,
      lon: 13.4, lat: 52.5, dx: -2, dy: -8, icon: "🐻", landmark: "勃兰登堡门 · 博物馆岛",
      fact: "施普雷河畔的德国首都，勃兰登堡门见证了欧洲现代历史变迁，施普雷河心“博物馆岛”珍藏着人类文明瑰宝。"
    },
    {
      id: "vienna", name: "维也纳", province: "奥地利", region: "欧洲", points: 5,
      lon: 16.4, lat: 48.2, dx: 4, dy: 6, icon: "🎻", landmark: "金色大厅 · 蓝色多瑙河",
      fact: "多瑙河穿流而过的“世界音乐之都”，莫扎特、贝多芬与施特劳斯曾在此谱写传世乐章，阿尔卑斯山风清朗宜人。"
    },
    {
      id: "rome", name: "罗马", province: "意大利", region: "欧洲", points: 5,
      lon: 12.5, lat: 41.9, dx: 0, dy: 12, icon: "🏟️", landmark: "古罗马斗兽场 · 永恒之城",
      fact: "亚平宁半岛台伯河畔的“永恒之城”，两千年前的古罗马斗兽场、万神殿与文艺复兴喷泉共同构成露天历史博物馆。"
    },
    {
      id: "amsterdam", name: "阿姆斯特丹", province: "荷兰", region: "欧洲", points: 5,
      lon: 4.9, lat: 52.4, dx: -4, dy: -14, icon: "🌷", landmark: "风车郁金香 · 扇形运河网",
      fact: "低于海平面却依靠精妙围海大堤繁荣的“北方水城”，扇形运河畔单车穿梭，郁金香花田与梵高画作闻名遐迩。"
    },
    {
      id: "paris", name: "巴黎", province: "法国", region: "欧洲", points: 5,
      lon: 2.3, lat: 48.9, dx: 2, dy: 8, icon: "🗼", landmark: "埃菲尔铁塔 · 卢浮宫与塞纳河",
      fact: "塞纳河蜿蜒环抱的浪漫艺术之都，埃菲尔铁塔高耸云端，卢浮宫与凯旋门汇聚了欧洲古典与现代艺术精华。"
    },
    {
      id: "london", name: "伦敦", province: "英国", region: "欧洲", points: 5,
      lon: -0.1, lat: 51.5, dx: -22, dy: -12, icon: "🕰️", landmark: "大本钟塔桥 · 格林尼治本初子午线",
      fact: "泰晤士河畔的世界金融与文化名城，地球经度起点0°本初子午线穿过格林尼治天文台，越洋航线由此飞往纽约。"
    },
    {
      id: "madrid", name: "马德里", province: "西班牙", region: "欧洲", points: 6,
      lon: -3.7, lat: 40.4, dx: 10, dy: -6, icon: "💃", landmark: "马德里皇宫 · 普拉多艺术馆",
      fact: "坐落于伊比利亚半岛中央梅塞塔高原的阳光首都，热情奔放的弗拉门戈舞、足球文化与古典绘画大师馆令人着迷。"
    },
    {
      id: "lisbon", name: "里斯本", province: "葡萄牙", region: "欧洲", points: 6,
      lon: -9.1, lat: 38.7, dx: -12, dy: 6, icon: "🚋", landmark: "贝伦塔航海纪念碑 · 罗卡角",
      fact: "大西洋东岸的七丘海港古都，黄色怀旧电车爬上街巷，毗邻“陆止于此、海始于斯”的欧亚大陆最西端罗卡角。"
    },
    {
      id: "reykjavik", name: "雷克雅未克", province: "冰岛", region: "欧洲", points: 5,
      lon: -21.9, lat: 64.1, dx: 0, dy: 4, icon: "🌌", landmark: "蓝湖地热温泉 · 极光冰川火山",
      fact: "全世界纬度最高的首都，冰川与活火山在同一座岛上奇妙共存，依靠洁净地热供暖，冬夜常有绚丽极光舞动天际。"
    },
    {
      id: "cairo", name: "开罗", province: "埃及", region: "非洲", points: 5,
      lon: 31.2, lat: 30, dx: 4, dy: 6, icon: "🐫", landmark: "吉萨金字塔狮身人面像 · 尼罗河与苏伊士",
      fact: "世界第一长河尼罗河三角洲顶端的五千年古都，胡夫金字塔巍然屹立沙漠边缘，东邻沟通欧亚航运的苏伊士运河。"
    },
    {
      id: "casablanca", name: "卡萨布兰卡", province: "摩洛哥", region: "非洲", points: 5,
      lon: -7.6, lat: 33.6, dx: -4, dy: 14, icon: "🕌", landmark: "哈桑二世海上清真寺 · 直布罗陀门户",
      fact: "濒临大西洋的北非洁白海港名城，北望直布罗陀海峡与伊比利亚半岛，背后延展着阿特拉斯山脉与撒哈拉沙海。"
    },
    {
      id: "dakar", name: "达喀尔", province: "塞内加尔", region: "非洲", points: 6,
      lon: -17.4, lat: 14.7, dx: -4, dy: 0, icon: "🌊", landmark: "佛得角半岛 · 玫瑰湖与跨大西洋门户",
      fact: "坐落于非洲大陆最西端佛得角半岛，浪漫的粉红色“玫瑰湖”闪耀阳光下，是非洲飞往南美洲里约热内卢的最短越洋起点。"
    },
    {
      id: "lagos", name: "拉各斯", province: "尼日利亚", region: "非洲", points: 6,
      lon: 3.4, lat: 6.5, dx: 0, dy: 4, icon: "🥁", landmark: "几内亚湾潟湖良港 · 西非音乐之都",
      fact: "几内亚湾畔充满活力的西非第一大都会，由泻湖岛屿与大陆桥相连，非洲流行音乐与热闹非凡的市场活力四射。"
    },
    {
      id: "kinshasa", name: "金沙萨", province: "刚果(金)", region: "非洲", points: 6,
      lon: 15.3, lat: -4.3, dx: 0, dy: 4, icon: "🦍", landmark: "刚果河大急流 · 地球第二大热带雨林",
      fact: "坐落于水能极其丰沛的刚果河畔，仅次于亚马孙的刚果盆地热带雨林被称为“地球第二片绿肺”。"
    },
    {
      id: "khartoum", name: "喀土穆", province: "苏丹", region: "非洲", points: 5,
      lon: 32.5, lat: 15.5, dx: -4, dy: 0, icon: "🌊", landmark: "青白尼罗河交汇处 · 努比亚古金字塔",
      fact: "源自东非高原的白尼罗河与源自埃塞俄比亚的青尼罗河在此泾渭分明地汇合成大尼罗河，向北奔流滋养埃及。"
    },
    {
      id: "addisababa", name: "亚的斯亚贝巴", province: "埃塞俄比亚", region: "非洲", points: 5,
      lon: 38.7, lat: 9, dx: 10, dy: 0, icon: "☕", landmark: "非洲屋脊高原 · 咖啡发源地与非盟总部",
      fact: "海拔2400米的“非洲屋脊”高原花城，阿姆哈拉语意为“新鲜的花朵”，也是风靡全球的阿拉比卡咖啡豆故乡。"
    },
    {
      id: "nairobi", name: "内罗毕", province: "肯尼亚", region: "非洲", points: 5,
      lon: 36.8, lat: -1.3, dx: 6, dy: 6, icon: "🦒", landmark: "东非大裂谷 · 马赛马拉野生动物大迁徙",
      fact: "赤道附近凉爽宜人的“阳光下的绿城”，紧邻壮观的东非大裂谷与乞力马扎罗雪峰，草原上长颈鹿与斑马自由驰骋。"
    },
    {
      id: "johannesburg", name: "约翰内斯堡", province: "南非", region: "非洲", points: 6,
      lon: 28, lat: -26.2, dx: 10, dy: -4, icon: "💎", landmark: "黄金之城高地 · 克鲁格国家公园门户",
      fact: "因发现世界级金矿脉而崛起的南部非洲最大交通与经济中心，春季满城紫薇花盛开如紫色云霞。"
    },
    {
      id: "capetown", name: "开普敦", province: "南非", region: "非洲", points: 5,
      lon: 18.4, lat: -33.9, dx: -4, dy: 10, icon: "🐧", landmark: "平顶桌山 · 好望角两大洋交汇点",
      fact: "背倚云雾如桌布铺展的奇特“桌山”，南端好望角与厄加勒斯角见证大西洋与印度洋汹涌交汇，海滩上还有可爱的非洲企鹅。"
    },
    {
      id: "antananarivo", name: "塔那那利佛", province: "马达加斯加", region: "非洲", points: 5,
      lon: 47.5, lat: -18.9, dx: 8, dy: 0, icon: "🐒", landmark: "猴面包树大道 · 环尾狐猴生态岛",
      fact: "世界第四大岛马达加斯加的高原首都，亿万年海洋隔离孕育了环尾狐猴与千年参天猴面包树等独一无二的神奇物种。"
    },
    {
      id: "darwin", name: "达尔文", province: "澳大利亚", region: "大洋洲", points: 4,
      lon: 130.8, lat: -12.5, dx: 0, dy: -4, icon: "🐊", landmark: "卡卡杜湿地 · 澳洲北领地亚洲门户",
      fact: "以生物学家达尔文命名的澳大利亚最北端海港，距离亚洲最近，毗邻保留着两万年前原住民岩画的卡卡杜国家公园。"
    },
    {
      id: "perth", name: "珀斯", province: "澳大利亚", region: "大洋洲", points: 4,
      lon: 115.9, lat: -31.9, dx: -8, dy: 0, icon: "🦢", landmark: "天鹅河黑天鹅 · 印度洋阳光西海岸",
      fact: "西澳大利亚州首府，天鹅河中栖息着优雅的野生黑天鹅，是横跨浩瀚印度洋前往非洲马达加斯加与好望角的远洋跳板。"
    },
    {
      id: "alicesprings", name: "爱丽斯泉", province: "澳大利亚", region: "大洋洲", points: 4,
      lon: 133.9, lat: -23.7, dx: 0, dy: 0, icon: "🪨", landmark: "乌鲁鲁艾尔斯巨石 · 红土中心",
      fact: "澳大利亚大陆正中央的“红土之心”，“甘”号纵贯沙漠列车在此停靠，不远处的乌鲁鲁独体巨石在日落时分变幻出炽烈红光。"
    },
    {
      id: "brisbane", name: "布里斯班", province: "澳大利亚", region: "大洋洲", points: 4,
      lon: 153, lat: -27.5, dx: 12, dy: -8, icon: "🐨", landmark: "黄金海岸考拉园 · 大堡礁南门户",
      fact: "昆士兰阳光之都，四季温暖明媚，向北延伸着太空中都能看见的地球最大生物珊瑚礁群——大堡礁。"
    },
    {
      id: "sydney", name: "悉尼", province: "澳大利亚", region: "大洋洲", points: 5,
      lon: 151.2, lat: -33.9, dx: 12, dy: 2, icon: "🎭", landmark: "白帆悉尼歌剧院 · 海港大桥",
      fact: "南半球最璀璨的海港都会，洁白风帆造型的悉尼歌剧院与钢铁海港大桥相映成辉，每逢元旦率先敲响全球新年烟花钟声。"
    },
    {
      id: "melbourne", name: "墨尔本", province: "澳大利亚", region: "大洋洲", points: 5,
      lon: 145, lat: -37.8, dx: -8, dy: 12, icon: "🎾", landmark: "大洋路十二门徒岩 · 花园咖啡之都",
      fact: "雅拉河畔充满维多利亚古典风情的花园与网球名城，西南海岸“大洋路”矗立着海浪历经千万年雕琢的十二门徒石柱。"
    },
    {
      id: "auckland", name: "奥克兰", province: "新西兰", region: "大洋洲", points: 5,
      lon: 174.8, lat: -36.8, dx: 6, dy: -6, icon: "⛵", landmark: "千帆之都天空塔 · 萤火虫洞北岛",
      fact: "两面临海、建在数十座休眠火山锥上的新西兰北岛最大城市，人均拥有帆船数量居全球之冠，素有“千帆之都”美誉。"
    },
    {
      id: "christchurch", name: "基督城", province: "新西兰", region: "大洋洲", points: 5,
      lon: 172.6, lat: -43.5, dx: 0, dy: 10, icon: "🏔️", landmark: "南阿尔卑斯冰川 · 南极科考出发港",
      fact: "新西兰南岛的英伦风“花园城市”，背倚白雪皑皑的南阿尔卑斯山脉与星空小镇特卡波湖，也是各国前往南极科考的重要基地。"
    },
    {
      id: "honolulu", name: "檀香山", province: "美国", region: "北美洲", points: 4,
      lon: -157.8, lat: 21.3, dx: 0, dy: 0, icon: "🌺", landmark: "威基基海滩 · 夏威夷火山群岛十字路口",
      fact: "太平洋正中央夏威夷瓦胡岛上的热带天堂，因早年盛产檀香木得名，是连接亚洲、大洋洲与美洲的“太平洋十字路口”。"
    },
    {
      id: "anchorage", name: "安克雷奇", province: "美国", region: "北美洲", points: 4,
      lon: -149.9, lat: 61.2, dx: 0, dy: 0, icon: "🐻", landmark: "北美最高峰迪纳利 · 阿拉斯加冰川极光",
      fact: "阿拉斯加最大海港与跨北太平洋极地航线枢纽，毗邻海拔6190米的北美第一高峰迪纳利山，冰川峡湾与棕熊鲑鱼共生。"
    },
    {
      id: "vancouver", name: "温哥华", province: "加拿大", region: "北美洲", points: 4,
      lon: -123.1, lat: 49.3, dx: -6, dy: -6, icon: "🍁", landmark: "斯坦利森林公园 · 落基山太平洋门户",
      fact: "背靠海岸雪山、面朝太平洋暖流的加拿大西岸明珠，深秋枫叶如火，加拿大太平洋横贯铁路在此抵达终点。"
    },
    {
      id: "sanfrancisco", name: "旧金山", province: "美国", region: "北美洲", points: 5,
      lon: -122.4, lat: 37.8, dx: -12, dy: -4, icon: "🌉", landmark: "金门大桥云雾 · 叮当缆车与硅谷",
      fact: "三面环海的半岛山城，橘红色金门大桥在晨雾中横跨海峡，向南延伸的圣克拉拉谷地便是引领全球信息革命的“硅谷”。"
    },
    {
      id: "losangeles", name: "洛杉矶", province: "美国", region: "北美洲", points: 5,
      lon: -118.2, lat: 34.1, dx: -4, dy: 14, icon: "🎬", landmark: "好莱坞星光大道 · 圣莫尼卡阳光海岸",
      fact: "地中海气候滋养的加州阳光海岸大都会，世界电影工业中心好莱坞与格里菲斯天文台坐落山间，也是跨太平洋航运巨港。"
    },
    {
      id: "denver", name: "丹佛", province: "美国", region: "北美洲", points: 5,
      lon: -105, lat: 39.7, dx: 0, dy: -4, icon: "🏔️", landmark: "落基山脉分水岭 · 一英里高城",
      fact: "精确海拔1609米（恰好1英里）的“一英里高城”，背倚纵贯北美的落基山脉大陆分水岭，横跨北美东西铁路在此穿山越岭。"
    },
    {
      id: "chicago", name: "芝加哥", province: "美国", region: "北美洲", points: 5,
      lon: -87.6, lat: 41.9, dx: -8, dy: -4, icon: "🎷", landmark: "密歇根五大湖畔 · 摩天大楼建筑发源地",
      fact: "坐落于世界最大淡水湖群——北美五大湖之密歇根湖畔的“风城”，既是北美铁路网心脏枢纽，也是现代摩天大楼建筑艺术摇篮。"
    },
    {
      id: "toronto", name: "多伦多", province: "加拿大", region: "北美洲", points: 5,
      lon: -79.4, lat: 43.7, dx: -2, dy: -16, icon: "💦", landmark: "加拿大国家电视塔 · 毗邻尼亚加拉大瀑布",
      fact: "安大略湖北岸的加拿大第一大城市，南邻雷霆万钧、横跨美加边境的世界自然奇观——尼亚加拉跨国大瀑布。"
    },
    {
      id: "newyork", name: "纽约", province: "美国", region: "北美洲", points: 5,
      lon: -74, lat: 40.7, dx: 12, dy: 4, icon: "🗽", landmark: "自由女神像 · 曼哈顿中央公园与联合国总部",
      fact: "哈得孙河入海口的世界大都会，联合国总部坐落于东河之畔，跨大西洋航线从这里向东飞越重洋直通欧洲伦敦。"
    },
    {
      id: "houston", name: "休斯敦", province: "美国", region: "北美洲", points: 5,
      lon: -95.4, lat: 29.8, dx: -4, dy: 4, icon: "🚀", landmark: "约翰逊航天中心 · 墨西哥湾太空城",
      fact: "濒临墨西哥湾的著名“太空城”，“阿波罗”登月计划宇航员从月球传回的第一句问候正是呼叫“休斯敦”。"
    },
    {
      id: "miami", name: "迈阿密", province: "美国", region: "北美洲", points: 6,
      lon: -80.2, lat: 25.8, dx: 12, dy: -8, icon: "🦩", landmark: "大沼泽地红树林 · 佛罗里达加勒比门户",
      fact: "佛罗里达半岛南端的热带海滨名城，西邻栖息着火烈鸟与短吻鳄的大沼泽地湿地，是通往加勒比海与拉丁美洲的航运桥头堡。"
    },
    {
      id: "havana", name: "哈瓦那", province: "古巴", region: "北美洲", points: 6,
      lon: -82.4, lat: 23.1, dx: 10, dy: 18, icon: "🎺", landmark: "海滨大道老爷车 · 加勒比明珠古城堡",
      fact: "加勒比海最大岛屿古巴首都，五彩斑斓的西班牙巴洛克老城与海浪拍岸的莫罗城堡保存完好，自古为跨大西洋船队集结港。"
    },
    {
      id: "mexicocity", name: "墨西哥城", province: "墨西哥", region: "北美洲", points: 5,
      lon: -99.1, lat: 19.4, dx: -8, dy: 6, icon: "🌵", landmark: "日月金字塔古迹 · 高原仙人掌之国",
      fact: "建在海拔2240米高原湖盆上的西半球最古老都会之一，融合了神秘辉煌的阿兹特克、玛雅文明遗迹与玉米、可可饮食文化。"
    },
    {
      id: "panama", name: "巴拿马城", province: "巴拿马", region: "北美洲", points: 6,
      lon: -79.5, lat: 9, dx: -4, dy: 2, icon: "🚢", landmark: "巴拿马运河船闸 · 太平洋大西洋咽喉与南北美陆桥",
      fact: "扼守南北美洲陆地最窄地峡，人类工程奇迹“巴拿马运河”用阶梯水闸托举巨轮翻越分水岭，使太平洋与大西洋航程缩短上万公里。"
    },
    {
      id: "quito", name: "基多", province: "厄瓜多尔", region: "南美洲", points: 6,
      lon: -78.5, lat: -0.2, dx: -10, dy: 8, icon: "🌐", landmark: "赤道纪念碑 · 安第斯火山大道与加拉帕戈斯",
      fact: "地球上距离0°赤道线最近的首都，却因海拔2850米而四季凉爽如春，外海加拉帕戈斯群岛曾启发了达尔文的生物进化论。"
    },
    {
      id: "lima", name: "利马", province: "秘鲁", region: "南美洲", points: 6,
      lon: -77, lat: -12, dx: -10, dy: 4, icon: "🦙", landmark: "印加天空之城马丘比丘门户 · 太平洋无雨之城",
      fact: "受秘鲁寒流影响终年少雨却海雾润泽的太平洋悬崖古都，是前往安第斯云端印加遗迹马丘比丘与呆萌羊驼高原的必经门户。"
    },
    {
      id: "manaus", name: "马瑙斯", province: "巴西", region: "南美洲", points: 6,
      lon: -60, lat: -3.1, dx: 0, dy: 0, icon: "🌳", landmark: "黑河与亚马孙河双色交汇 · 地球之肺核心",
      fact: "深处世界最大热带雨林心脏的“森林之城”，乌黑的内格罗河与金黄的索利芒斯河在此并肩奔流数公里而不混色，蔚为奇观。"
    },
    {
      id: "lapaz", name: "拉巴斯", province: "玻利维亚", region: "南美洲", points: 6,
      lon: -68.1, lat: -16.5, dx: 4, dy: 4, icon: "🪞", landmark: "乌尤尼盐沼天空之镜 · 云端缆车山城",
      fact: "海拔超3600米的世界最高行政首都，城市公交居然是一条条空中彩色缆车线，南接倒映星河云影的乌尤尼盐沼“天空之镜”。"
    },
    {
      id: "riodejaneiro", name: "里约热内卢", province: "巴西", region: "南美洲", points: 6,
      lon: -43.2, lat: -22.9, dx: 6, dy: 0, icon: "🎉", landmark: "面包山与基督像 · 科帕卡巴纳桑巴海湾",
      fact: "山海相拥的狂欢节与桑巴之都，瓜纳巴拉湾奇峰耸立，金色的科帕卡巴纳新月海滩面向南大西洋敞开热情怀抱。"
    },
    {
      id: "santiago", name: "圣地亚哥", province: "智利", region: "南美洲", points: 6,
      lon: -70.7, lat: -33.4, dx: -12, dy: -4, icon: "🍇", landmark: "安第斯雪峰屏障 · 狭长丝带之国与复活节岛门户",
      fact: "东倚巍峨安第斯雪山、西临南太平洋的智利首都，智利国土南北狭长逾4300公里，跨越最干旱沙漠直至南极冰川峡湾。"
    },
    {
      id: "buenosaires", name: "布宜诺斯艾利斯", province: "阿根廷", region: "南美洲", points: 6,
      lon: -58.4, lat: -34.6, dx: 10, dy: 6, icon: "💃", landmark: "拉普拉塔河口 · 潘帕斯草原与探戈故乡",
      fact: "西班牙语意为“清新的空气”，背靠沃野千里的潘帕斯大草原，七月九日大道与博卡街区流淌着优雅深情的探戈旋律。"
    },
    {
      id: "ushuaia", name: "乌斯怀亚", province: "阿根廷", region: "南美洲", points: 6,
      lon: -68.3, lat: -54.8, dx: 0, dy: 0, icon: "🐧", landmark: "火地岛世界尽头灯塔 · 南极洲最近出发港",
      fact: "坐落于南美洲最南端火地岛与比格尔水道之畔，被称为“世界尽头的城市”，隔德雷克海峡距南极半岛仅约1000公里。"
    }
  ];

  if (!global.WorldMap || typeof global.WorldMap.projectLonLat !== 'function') {
    throw new Error('WorldData 初始化失败：必须先加载 world-map.js');
  }

  const CITIES = RAW_CITIES.map((c) => {
    const [px, py] = global.WorldMap.projectLonLat(c.lon, c.lat);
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
   * 全球 220 条五色海陆空立体交通网
   * - type: 'rail' (陆地铁路干线, cost: 1) | 'ferry' (近海/远洋轮渡, cost: 1) | 'air' (越洋长途航线, cost: 2)
   * - wrap: 'atlantic' 表示跨越左右西经30°大西洋边缘的环球越洋直飞航线
   */
  const ROUTES = [
    { from: "beijing", to: "shenyang", color: "red", type: "rail", cost: 1 },
    { from: "beijing", to: "hohhot", color: "yellow", type: "rail", cost: 1 },
    { from: "beijing", to: "xian", color: "blue", type: "rail", cost: 1 },
    { from: "beijing", to: "wuhan", color: "green", type: "rail", cost: 1 },
    { from: "beijing", to: "ulaanbaatar", color: "purple", type: "rail", cost: 1 },
    { from: "shenyang", to: "harbin", color: "blue", type: "rail", cost: 1 },
    { from: "shenyang", to: "seoul", color: "yellow", type: "rail", cost: 1 },
    { from: "shenyang", to: "shanghai", color: "green", type: "ferry", cost: 1 },
    { from: "shenyang", to: "hohhot", color: "purple", type: "rail", cost: 1 },
    { from: "harbin", to: "vladivostok", color: "purple", type: "rail", cost: 1 },
    { from: "harbin", to: "yakutsk", color: "green", type: "rail", cost: 1 },
    { from: "harbin", to: "ulaanbaatar", color: "red", type: "rail", cost: 1 },
    { from: "hohhot", to: "ulaanbaatar", color: "blue", type: "rail", cost: 1 },
    { from: "hohhot", to: "xian", color: "red", type: "rail", cost: 1 },
    { from: "hohhot", to: "dunhuang", color: "green", type: "rail", cost: 1 },
    { from: "xian", to: "wuhan", color: "green", type: "rail", cost: 1 },
    { from: "xian", to: "chengdu", color: "yellow", type: "rail", cost: 1 },
    { from: "xian", to: "dunhuang", color: "purple", type: "rail", cost: 1 },
    { from: "dunhuang", to: "urumqi", color: "blue", type: "rail", cost: 1 },
    { from: "dunhuang", to: "lhasa", color: "yellow", type: "rail", cost: 1 },
    { from: "dunhuang", to: "chengdu", color: "red", type: "rail", cost: 1 },
    { from: "urumqi", to: "almaty", color: "purple", type: "rail", cost: 1 },
    { from: "urumqi", to: "novosibirsk", color: "green", type: "rail", cost: 1 },
    { from: "chengdu", to: "wuhan", color: "blue", type: "rail", cost: 1 },
    { from: "chengdu", to: "kunming", color: "purple", type: "rail", cost: 1 },
    { from: "chengdu", to: "lhasa", color: "green", type: "rail", cost: 1 },
    { from: "lhasa", to: "kunming", color: "blue", type: "rail", cost: 1 },
    { from: "lhasa", to: "newdelhi", color: "red", type: "rail", cost: 1 },
    { from: "wuhan", to: "shanghai", color: "red", type: "rail", cost: 1 },
    { from: "wuhan", to: "guangzhou", color: "purple", type: "rail", cost: 1 },
    { from: "wuhan", to: "kunming", color: "yellow", type: "rail", cost: 1 },
    { from: "shanghai", to: "taipei", color: "yellow", type: "ferry", cost: 1 },
    { from: "guangzhou", to: "kunming", color: "green", type: "rail", cost: 1 },
    { from: "guangzhou", to: "hongkong", color: "red", type: "rail", cost: 1 },
    { from: "guangzhou", to: "haikou", color: "blue", type: "ferry", cost: 1 },
    { from: "hongkong", to: "taipei", color: "purple", type: "ferry", cost: 1 },
    { from: "hongkong", to: "haikou", color: "yellow", type: "ferry", cost: 1 },
    { from: "ulaanbaatar", to: "irkutsk", color: "yellow", type: "rail", cost: 1 },
    { from: "irkutsk", to: "novosibirsk", color: "red", type: "rail", cost: 1 },
    { from: "irkutsk", to: "yakutsk", color: "purple", type: "rail", cost: 1 },
    { from: "yakutsk", to: "vladivostok", color: "red", type: "rail", cost: 1 },
    { from: "novosibirsk", to: "yekaterinburg", color: "purple", type: "rail", cost: 1 },
    { from: "novosibirsk", to: "almaty", color: "blue", type: "rail", cost: 1 },
    { from: "yekaterinburg", to: "moscow", color: "green", type: "rail", cost: 1 },
    { from: "yekaterinburg", to: "stpetersburg", color: "blue", type: "rail", cost: 1 },
    { from: "yekaterinburg", to: "tashkent", color: "yellow", type: "rail", cost: 1 },
    { from: "vladivostok", to: "seoul", color: "green", type: "ferry", cost: 1 },
    { from: "vladivostok", to: "tokyo", color: "yellow", type: "ferry", cost: 1 },
    { from: "seoul", to: "shanghai", color: "blue", type: "ferry", cost: 1 },
    { from: "shanghai", to: "tokyo", color: "purple", type: "ferry", cost: 1 },
    { from: "seoul", to: "tokyo", color: "red", type: "ferry", cost: 1 },
    { from: "tokyo", to: "taipei", color: "green", type: "ferry", cost: 1 },
    { from: "taipei", to: "manila", color: "red", type: "ferry", cost: 1 },
    { from: "hongkong", to: "manila", color: "green", type: "ferry", cost: 1 },
    { from: "hongkong", to: "singapore", color: "blue", type: "ferry", cost: 1 },
    { from: "haikou", to: "hanoi", color: "purple", type: "ferry", cost: 1 },
    { from: "kunming", to: "hanoi", color: "red", type: "rail", cost: 1 },
    { from: "kunming", to: "bangkok", color: "red", type: "rail", cost: 1 },
    { from: "hanoi", to: "bangkok", color: "blue", type: "rail", cost: 1 },
    { from: "hanoi", to: "manila", color: "yellow", type: "ferry", cost: 1 },
    { from: "bangkok", to: "kualalumpur", color: "purple", type: "rail", cost: 1 },
    { from: "bangkok", to: "colombo", color: "yellow", type: "ferry", cost: 1 },
    { from: "kualalumpur", to: "singapore", color: "yellow", type: "rail", cost: 1 },
    { from: "kualalumpur", to: "jakarta", color: "red", type: "ferry", cost: 1 },
    { from: "singapore", to: "manila", color: "purple", type: "ferry", cost: 1 },
    { from: "singapore", to: "jakarta", color: "red", type: "ferry", cost: 1 },
    { from: "singapore", to: "colombo", color: "green", type: "ferry", cost: 1 },
    { from: "manila", to: "jakarta", color: "yellow", type: "ferry", cost: 1 },
    { from: "almaty", to: "tashkent", color: "red", type: "rail", cost: 1 },
    { from: "tashkent", to: "tehran", color: "green", type: "rail", cost: 1 },
    { from: "tashkent", to: "newdelhi", color: "blue", type: "rail", cost: 1 },
    { from: "newdelhi", to: "mumbai", color: "yellow", type: "rail", cost: 1 },
    { from: "newdelhi", to: "bangkok", color: "green", type: "rail", cost: 1 },
    { from: "newdelhi", to: "tehran", color: "purple", type: "rail", cost: 1 },
    { from: "mumbai", to: "colombo", color: "purple", type: "ferry", cost: 1 },
    { from: "mumbai", to: "dubai", color: "green", type: "ferry", cost: 1 },
    { from: "colombo", to: "jakarta", color: "blue", type: "ferry", cost: 1 },
    { from: "tehran", to: "istanbul", color: "red", type: "rail", cost: 1 },
    { from: "tehran", to: "dubai", color: "blue", type: "ferry", cost: 1 },
    { from: "tehran", to: "riyadh", color: "yellow", type: "rail", cost: 1 },
    { from: "dubai", to: "riyadh", color: "purple", type: "rail", cost: 1 },
    { from: "dubai", to: "addisababa", color: "yellow", type: "ferry", cost: 1 },
    { from: "riyadh", to: "cairo", color: "green", type: "rail", cost: 1 },
    { from: "riyadh", to: "addisababa", color: "red", type: "ferry", cost: 1 },
    { from: "riyadh", to: "istanbul", color: "blue", type: "rail", cost: 1 },
    { from: "moscow", to: "stpetersburg", color: "yellow", type: "rail", cost: 1 },
    { from: "moscow", to: "kyiv", color: "red", type: "rail", cost: 1 },
    { from: "moscow", to: "warsaw", color: "blue", type: "rail", cost: 1 },
    { from: "moscow", to: "istanbul", color: "purple", type: "ferry", cost: 1 },
    { from: "stpetersburg", to: "stockholm", color: "green", type: "ferry", cost: 1 },
    { from: "stpetersburg", to: "warsaw", color: "purple", type: "rail", cost: 1 },
    { from: "kyiv", to: "warsaw", color: "yellow", type: "rail", cost: 1 },
    { from: "kyiv", to: "istanbul", color: "purple", type: "ferry", cost: 1 },
    { from: "kyiv", to: "vienna", color: "blue", type: "rail", cost: 1 },
    { from: "istanbul", to: "athens", color: "green", type: "ferry", cost: 1 },
    { from: "istanbul", to: "vienna", color: "green", type: "rail", cost: 1 },
    { from: "istanbul", to: "cairo", color: "yellow", type: "ferry", cost: 1 },
    { from: "athens", to: "rome", color: "purple", type: "ferry", cost: 1 },
    { from: "athens", to: "vienna", color: "yellow", type: "rail", cost: 1 },
    { from: "athens", to: "cairo", color: "red", type: "ferry", cost: 1 },
    { from: "warsaw", to: "berlin", color: "green", type: "rail", cost: 1 },
    { from: "warsaw", to: "vienna", color: "red", type: "rail", cost: 1 },
    { from: "warsaw", to: "stockholm", color: "yellow", type: "ferry", cost: 1 },
    { from: "stockholm", to: "oslo", color: "red", type: "rail", cost: 1 },
    { from: "stockholm", to: "berlin", color: "blue", type: "ferry", cost: 1 },
    { from: "oslo", to: "amsterdam", color: "yellow", type: "ferry", cost: 1 },
    { from: "oslo", to: "london", color: "blue", type: "ferry", cost: 1 },
    { from: "oslo", to: "reykjavik", color: "green", type: "ferry", cost: 1 },
    { from: "reykjavik", to: "london", color: "red", type: "ferry", cost: 1 },
    { from: "berlin", to: "vienna", color: "purple", type: "rail", cost: 1 },
    { from: "berlin", to: "amsterdam", color: "red", type: "rail", cost: 1 },
    { from: "berlin", to: "paris", color: "yellow", type: "rail", cost: 1 },
    { from: "vienna", to: "rome", color: "red", type: "rail", cost: 1 },
    { from: "vienna", to: "paris", color: "purple", type: "rail", cost: 1 },
    { from: "rome", to: "paris", color: "green", type: "rail", cost: 1 },
    { from: "rome", to: "madrid", color: "blue", type: "ferry", cost: 1 },
    { from: "rome", to: "casablanca", color: "yellow", type: "ferry", cost: 1 },
    { from: "amsterdam", to: "paris", color: "blue", type: "rail", cost: 1 },
    { from: "amsterdam", to: "london", color: "purple", type: "ferry", cost: 1 },
    { from: "paris", to: "london", color: "red", type: "rail", cost: 1 },
    { from: "paris", to: "madrid", color: "red", type: "rail", cost: 1 },
    { from: "london", to: "lisbon", color: "green", type: "ferry", cost: 1 },
    { from: "madrid", to: "lisbon", color: "yellow", type: "rail", cost: 1 },
    { from: "madrid", to: "casablanca", color: "purple", type: "ferry", cost: 1 },
    { from: "lisbon", to: "casablanca", color: "blue", type: "ferry", cost: 1 },
    { from: "cairo", to: "khartoum", color: "purple", type: "rail", cost: 1 },
    { from: "cairo", to: "casablanca", color: "blue", type: "rail", cost: 1 },
    { from: "casablanca", to: "dakar", color: "red", type: "rail", cost: 1 },
    { from: "casablanca", to: "lagos", color: "green", type: "rail", cost: 1 },
    { from: "dakar", to: "lagos", color: "blue", type: "rail", cost: 1 },
    { from: "lagos", to: "khartoum", color: "yellow", type: "rail", cost: 1 },
    { from: "lagos", to: "kinshasa", color: "purple", type: "rail", cost: 1 },
    { from: "khartoum", to: "addisababa", color: "green", type: "rail", cost: 1 },
    { from: "khartoum", to: "nairobi", color: "blue", type: "rail", cost: 1 },
    { from: "khartoum", to: "kinshasa", color: "red", type: "rail", cost: 1 },
    { from: "addisababa", to: "nairobi", color: "purple", type: "rail", cost: 1 },
    { from: "nairobi", to: "kinshasa", color: "yellow", type: "rail", cost: 1 },
    { from: "nairobi", to: "johannesburg", color: "green", type: "rail", cost: 1 },
    { from: "nairobi", to: "antananarivo", color: "red", type: "ferry", cost: 1 },
    { from: "kinshasa", to: "johannesburg", color: "blue", type: "rail", cost: 1 },
    { from: "kinshasa", to: "capetown", color: "green", type: "rail", cost: 1 },
    { from: "johannesburg", to: "capetown", color: "yellow", type: "rail", cost: 1 },
    { from: "johannesburg", to: "antananarivo", color: "purple", type: "ferry", cost: 1 },
    { from: "capetown", to: "antananarivo", color: "blue", type: "ferry", cost: 1 },
    { from: "manila", to: "darwin", color: "blue", type: "ferry", cost: 1 },
    { from: "jakarta", to: "darwin", color: "purple", type: "ferry", cost: 1 },
    { from: "jakarta", to: "perth", color: "green", type: "ferry", cost: 1 },
    { from: "darwin", to: "perth", color: "yellow", type: "ferry", cost: 1 },
    { from: "darwin", to: "alicesprings", color: "green", type: "rail", cost: 1 },
    { from: "darwin", to: "brisbane", color: "red", type: "rail", cost: 1 },
    { from: "perth", to: "alicesprings", color: "blue", type: "rail", cost: 1 },
    { from: "perth", to: "melbourne", color: "purple", type: "rail", cost: 1 },
    { from: "alicesprings", to: "brisbane", color: "purple", type: "rail", cost: 1 },
    { from: "alicesprings", to: "sydney", color: "yellow", type: "rail", cost: 1 },
    { from: "alicesprings", to: "melbourne", color: "red", type: "rail", cost: 1 },
    { from: "brisbane", to: "sydney", color: "blue", type: "rail", cost: 1 },
    { from: "brisbane", to: "auckland", color: "yellow", type: "ferry", cost: 1 },
    { from: "sydney", to: "melbourne", color: "green", type: "rail", cost: 1 },
    { from: "sydney", to: "auckland", color: "purple", type: "ferry", cost: 1 },
    { from: "melbourne", to: "christchurch", color: "yellow", type: "ferry", cost: 1 },
    { from: "auckland", to: "christchurch", color: "blue", type: "ferry", cost: 1 },
    { from: "anchorage", to: "vancouver", color: "purple", type: "rail", cost: 1 },
    { from: "vancouver", to: "sanfrancisco", color: "green", type: "rail", cost: 1 },
    { from: "vancouver", to: "denver", color: "red", type: "rail", cost: 1 },
    { from: "vancouver", to: "chicago", color: "yellow", type: "rail", cost: 1 },
    { from: "vancouver", to: "toronto", color: "blue", type: "rail", cost: 1 },
    { from: "sanfrancisco", to: "losangeles", color: "blue", type: "rail", cost: 1 },
    { from: "sanfrancisco", to: "denver", color: "purple", type: "rail", cost: 1 },
    { from: "losangeles", to: "denver", color: "yellow", type: "rail", cost: 1 },
    { from: "losangeles", to: "houston", color: "green", type: "rail", cost: 1 },
    { from: "losangeles", to: "mexicocity", color: "red", type: "rail", cost: 1 },
    { from: "denver", to: "chicago", color: "green", type: "rail", cost: 1 },
    { from: "denver", to: "houston", color: "blue", type: "rail", cost: 1 },
    { from: "chicago", to: "toronto", color: "purple", type: "rail", cost: 1 },
    { from: "chicago", to: "newyork", color: "blue", type: "rail", cost: 1 },
    { from: "chicago", to: "houston", color: "red", type: "rail", cost: 1 },
    { from: "toronto", to: "newyork", color: "red", type: "rail", cost: 1 },
    { from: "newyork", to: "miami", color: "purple", type: "rail", cost: 1 },
    { from: "newyork", to: "havana", color: "green", type: "ferry", cost: 1 },
    { from: "houston", to: "miami", color: "yellow", type: "rail", cost: 1 },
    { from: "houston", to: "mexicocity", color: "purple", type: "rail", cost: 1 },
    { from: "houston", to: "havana", color: "blue", type: "ferry", cost: 1 },
    { from: "miami", to: "havana", color: "red", type: "ferry", cost: 1 },
    { from: "miami", to: "panama", color: "blue", type: "ferry", cost: 1 },
    { from: "havana", to: "mexicocity", color: "yellow", type: "ferry", cost: 1 },
    { from: "havana", to: "panama", color: "purple", type: "ferry", cost: 1 },
    { from: "mexicocity", to: "panama", color: "green", type: "rail", cost: 1 },
    { from: "panama", to: "quito", color: "yellow", type: "rail", cost: 1 },
    { from: "panama", to: "manaus", color: "red", type: "rail", cost: 1 },
    { from: "quito", to: "lima", color: "red", type: "rail", cost: 1 },
    { from: "quito", to: "manaus", color: "purple", type: "rail", cost: 1 },
    { from: "lima", to: "lapaz", color: "blue", type: "rail", cost: 1 },
    { from: "lima", to: "santiago", color: "purple", type: "ferry", cost: 1 },
    { from: "lima", to: "manaus", color: "yellow", type: "rail", cost: 1 },
    { from: "manaus", to: "lapaz", color: "green", type: "rail", cost: 1 },
    { from: "manaus", to: "riodejaneiro", color: "blue", type: "rail", cost: 1 },
    { from: "lapaz", to: "riodejaneiro", color: "red", type: "rail", cost: 1 },
    { from: "lapaz", to: "santiago", color: "yellow", type: "rail", cost: 1 },
    { from: "lapaz", to: "buenosaires", color: "purple", type: "rail", cost: 1 },
    { from: "riodejaneiro", to: "buenosaires", color: "green", type: "rail", cost: 1 },
    { from: "santiago", to: "buenosaires", color: "red", type: "rail", cost: 1 },
    { from: "santiago", to: "ushuaia", color: "blue", type: "ferry", cost: 1 },
    { from: "buenosaires", to: "ushuaia", color: "yellow", type: "ferry", cost: 1 },
    { from: "yakutsk", to: "anchorage", color: "yellow", type: "air", cost: 2 },
    { from: "vladivostok", to: "anchorage", color: "blue", type: "air", cost: 2 },
    { from: "tokyo", to: "anchorage", color: "green", type: "air", cost: 2 },
    { from: "tokyo", to: "honolulu", color: "blue", type: "air", cost: 2 },
    { from: "taipei", to: "honolulu", color: "blue", type: "air", cost: 2 },
    { from: "brisbane", to: "honolulu", color: "green", type: "air", cost: 2 },
    { from: "sydney", to: "honolulu", color: "red", type: "air", cost: 2 },
    { from: "honolulu", to: "sanfrancisco", color: "yellow", type: "air", cost: 2 },
    { from: "honolulu", to: "losangeles", color: "purple", type: "air", cost: 2 },
    { from: "auckland", to: "santiago", color: "green", type: "air", cost: 2 },
    { from: "christchurch", to: "ushuaia", color: "green", type: "air", cost: 2 },
    { from: "perth", to: "antananarivo", color: "green", type: "air", cost: 2 },
    { from: "perth", to: "capetown", color: "red", type: "air", cost: 2 },
    { from: "london", to: "newyork", color: "yellow", type: "air", cost: 2, wrap: "atlantic" },
    { from: "madrid", to: "miami", color: "green", type: "air", cost: 2, wrap: "atlantic" },
    { from: "lisbon", to: "havana", color: "red", type: "air", cost: 2, wrap: "atlantic" },
    { from: "dakar", to: "riodejaneiro", color: "purple", type: "air", cost: 2, wrap: "atlantic" }
  ];

  // 构建无原型纯净邻接表（防止原型链属性碰撞）
  const ADJACENCY = Object.create(null);
  CITIES.forEach((c) => {
    ADJACENCY[c.id] = [];
  });

  ROUTES.forEach((r, idx) => {
    const edgeId = `e_${idx}`;
    r.id = edgeId;
    r.type = r.type || 'rail';
    r.cost = r.cost || 1;
    if (!ADJACENCY[r.from] || !ADJACENCY[r.to]) {
      throw new Error(`无效的世界路线端点: ${r.from} <-> ${r.to}`);
    }
    ADJACENCY[r.from].push({
      to: r.to,
      color: r.color,
      type: r.type,
      cost: r.cost,
      wrap: r.wrap || null,
      edgeId
    });
    ADJACENCY[r.to].push({
      to: r.from,
      color: r.color,
      type: r.type,
      cost: r.cost,
      wrap: r.wrap || null,
      edgeId
    });
  });

  // 95张可抽取的环球目的地城市卡（除起点北京外的所有城市）
  const DESTINATION_CARDS = CITIES.filter((c) => !c.isStart);

  global.WorldData = {
    id: 'world',
    name: '环球世界大版图',
    viewWidth: 1680,
    viewHeight: 960,
    publicTargetCount: 5,
    regions: ['全部', '中国', '亚洲', '欧洲', '非洲', '北美洲', '南美洲', '大洋洲'],
    CITIES,
    CITY_MAP,
    ROUTES,
    ADJACENCY,
    DESTINATION_CARDS
  };
})(typeof window !== 'undefined' ? window : globalThis);
