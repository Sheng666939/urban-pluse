// js/dataserver.js
// Mock 数据生成脚本 — 适用于天津市 (Tianjin)，包含复杂规律：工作日 vs 周末 / 高峰 vs 空闲 /污染 +环境差异 + 流动 +热力 +日历等

const fs = require('fs');

// --- 配置: 天津市边界 & 市中心点 ---
const baseLng = 117.20;
const baseLat = 39.12;
// 天津大致 bounding box
const BBOX = {
  minLng: 116.70,
  maxLng: 118.05,
  minLat: 38.55,
  maxLat: 40.25
};

// --- 随机 & 辅助函数 ---
function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}
function randomNormal(mean, stdev) {
  const u = 1 - Math.random();
  const v = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return z * stdev + mean;
}
// 随机从数组里取
function choice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// 判断是否为周末 (Date 对象)
function isWeekend(d) {
  const wd = d.getDay();
  return (wd === 0 || wd === 6);
}

// --- 生成流动 (Mobility) 数据 ---

// 生成一天 24 小时流量趋势 (timeline)，考虑工作日 vs 周末 + 高峰 + 随机波动
function genTimeline(isWeekendDay = false) {
  const hours = [];
  const values = [];
  for (let i = 0; i < 24; i++) {
    hours.push((i < 10 ? '0' + i : i) + ':00');

    let base = isWeekendDay ? 150 : 200;  // 周末基础稍低
    let morning = 0, evening = 0;

    if (!isWeekendDay) {
      morning = 500 * Math.exp(-Math.pow(i - 8, 2) / 4);
      evening = 600 * Math.exp(-Math.pow(i - 18, 2) / 6);
    } else {
      // 周末高峰比较平缓（可能下午 /傍晚活动多）
      morning = 200 * Math.exp(-Math.pow(i - 10, 2) / 6);
      evening = 300 * Math.exp(-Math.pow(i - 19, 2) / 8);
    }

    let noise = randomBetween(-50, 50);
    let val = base + morning + evening + noise;
    values.push(Math.max(0, Math.floor(val)));
  }
  return { hours, values };
}

// 生成若干订单 (散点) + 起点经纬 & 距离 &费用 & 时间 (小时) & 是否高峰/周末标签
function genOrders(count) {
  const orders = [];
  for (let i = 0; i < count; i++) {
    const lng = randomBetween(BBOX.minLng, BBOX.maxLng);
    const lat = randomBetween(BBOX.minLat, BBOX.maxLat);

    const distance = randomBetween(0.5, 40);  // km
    const baseFee = 10;
    const fee = baseFee + distance * randomBetween(2.5, 4.0) + randomBetween(0, 20);

    // 随机分配一个 hour
    const hour = Math.floor(randomBetween(0, 24));
    const time = (hour < 10 ? '0' + hour : hour) + ':00';
    const weekend = Math.random() < 0.3; // 30% 订单为周末 (只是示例)

    orders.push({
      from: [parseFloat(lng.toFixed(5)), parseFloat(lat.toFixed(5))],
      distance: parseFloat(distance.toFixed(2)),
      fee: parseFloat(fee.toFixed(2)),
      time: time,
      weekend: weekend
    });
  }
  return orders;
}

// 生成流线 (flowLines): 起点随机 + 终点倾向中心 (模拟通勤) + 随机时间标签
function genFlowLines(count) {
  const lines = [];
  for (let i = 0; i < count; i++) {
    const start = [
      randomBetween(BBOX.minLng, BBOX.maxLng),
      randomBetween(BBOX.minLat, BBOX.maxLat)
    ];
    const end = [
      baseLng + randomBetween(-0.02, 0.02),
      baseLat + randomBetween(-0.02, 0.02)
    ];

    // 随机 hour
    const hour = Math.floor(randomBetween(0, 24));
    const time = (hour < 10 ? '0' + hour : hour) + ':00';
    // 随机一天 (是否周末)
    const weekend = Math.random() < 0.3;

    lines.push({
      coords: [start, end],
      time: time,
      weekend: weekend,
      value: parseFloat(randomBetween(0.5, 1.0).toFixed(2))
    });
  }
  return lines;
}

// --- 生成环境 (Environment) 数据 ---

// heatmap 点 (污染 /空气质量)，考虑距离中心 /工业区 /区位差异 + 随机 +季节
function genHeatmapPoints(count) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const lng = randomBetween(BBOX.minLng, BBOX.maxLng);
    const lat = randomBetween(BBOX.minLat, BBOX.maxLat);

    const dist = Math.sqrt(Math.pow(lng - baseLng, 2) + Math.pow(lat - baseLat, 2));
    // 离中心越近 /可能工业区/交通密集 => 污染 + 随机 +季节影响
    const seasonal = (new Date().getMonth() + 1) <= 2 || (new Date().getMonth() + 1) >= 11 ? 1.3 : 1.0;
    let basePollution = 150 - dist * 50;  // 距离越远污染越低
    let value = (basePollution + randomBetween(-40, 40)) * seasonal;
    value = Math.max(5, Math.min(300, Math.floor(value)));

    pts.push([parseFloat(lng.toFixed(5)), parseFloat(lat.toFixed(5)), value]);
  }
  return pts;
}

// radar: 不同区域 (市中心 /郊区 /工业区 /公园区) 的环境 /宜居性指标 (AQI, 噪音, 绿化, 交通拥堵, 安全)
function genRadar() {
  const indicators = [
    { name: 'AQI (空气)', max: 300 },
    { name: 'Noise (噪音)', max: 100 },
    { name: 'Green (绿化)', max: 100 },
    { name: 'Traffic (拥堵)', max: 10 },
    { name: 'Safety (安全)', max: 100 }
  ];
  const series = [];

  series.push({
    name: '市中心',
    value: [
      randomBetween(160, 260),
      randomBetween(70, 100),
      randomBetween(10, 40),
      randomBetween(6, 10),
      randomBetween(50, 80)
    ]
  });
  series.push({
    name: '郊区住宅',
    value: [
      randomBetween(40, 90),
      randomBetween(20, 50),
      randomBetween(60, 100),
      randomBetween(2, 5),
      randomBetween(80, 100)
    ]
  });
  series.push({
    name: '工业区',
    value: [
      randomBetween(200, 300),
      randomBetween(80, 100),
      randomBetween(5, 20),
      randomBetween(7, 10),
      randomBetween(40, 60)
    ]
  });
  series.push({
    name: '公园 /生态区',
    value: [
      randomBetween(20, 70),
      randomBetween(5, 30),
      randomBetween(80, 100),
      randomBetween(1, 3),
      randomBetween(90, 100)
    ]
  });

  return { indicators, series };
}

// 日历 (全年) — 每天一个环境质量 /污染指数 (考虑季节: 冬季 & 暖气期污染高,夏季低)
function genCalendar(year = 2023) {
  const data = [];
  const start = new Date(year, 0, 1);
  const end = new Date(year + 1, 0, 1);
  for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
    const month = d.getMonth() + 1;
    let base = (month <= 2 || month >= 11) ? 150 : 60;
    // 随机 + 周末 (假设周末污染稍低) + 春秋沙尘 /雾霾可能随机高
    const weekend = isWeekend(d);
    let val = base + randomBetween(-40, 40);
    if (!weekend) val += randomBetween(-20, 20);
    data.push([ d.toISOString().slice(0,10), Math.max(5, Math.min(300, Math.floor(val))) ]);
  }
  return data;
}

// --- 主函数: 生成整个 dataset 并写入文件 ---
function generateMockDataset() {
  const mobility = {
    weekday: genTimeline(false),
    weekend: genTimeline(true),
    orders: genOrders(500),
    flowLines: genFlowLines(300)
  };
  const environment = {
    heatmap: genHeatmapPoints(800),
    radar: genRadar(),
    calendar: genCalendar(2023)
  };

  const dataset = { mobility, environment };

  const outPath = '../data/tianjin_full_mock.json';
  fs.writeFileSync(outPath, JSON.stringify(dataset, null, 2), 'utf8');
  console.log('✅ 完整 Mock 数据集生成成功 →', outPath);
}

generateMockDataset();
