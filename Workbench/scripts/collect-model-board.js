#!/usr/bin/env node
/*
 * AI 模型榜采集器
 * ------------------------------------------------------------
 * 抓 AIHOT 的两张榜（Markdown 版）：
 *   综合榜   https://aihot.news/leaderboard.md        名次 / 评分 / 上线日期 / 价格
 *   价格榜   https://aihot.news/leaderboard/prices.md  输入 / 输出 / 缓存 / 折算价 / 上下文
 * 合并成 data/models/board.json，供站点的「模型榜」页面使用。
 *
 * 用法：node Workbench/scripts/collect-model-board.js
 * 无第三方依赖。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const LEADERBOARD_URL = 'https://aihot.news/leaderboard.md';
const PRICES_URL = 'https://aihot.news/leaderboard/prices.md';
const OUT_FILE = path.join('data', 'models', 'board.json');
const USER_AGENT = 'Mozilla/5.0 (compatible; LinWebBoard/1.0)';

/* ---------------- 解析 ---------------- */

function parseLeaderboard(md) {
  const models = [];
  for (const line of String(md || '').split(/\r?\n/)) {
    const m = line.match(/^\|\s*(\d+)\s*\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*([^|]+?)\s*\|\s*([\d.]+)\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(.*?)\s*\|\s*$/);
    if (!m) continue;
    models.push({
      rank: Number(m[1]),
      name: m[2].trim(),
      url: m[3].trim(),
      vendor: m[4].trim(),
      score: Number(m[5]),
      releasedAt: m[6],
      priceText: m[7]
    });
  }
  return models;
}

function parsePrices(md) {
  const rows = [];
  for (const line of String(md || '').split(/\r?\n/)) {
    const m = line.match(/^\|\s*(\d+|暂不排名)\s*\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([\d.]+)\s*\|\s*$/);
    if (!m) continue;
    rows.push({
      rank: m[1] === '暂不排名' ? null : Number(m[1]),
      name: m[2].trim(),
      url: m[3].trim(),
      vendor: m[4].trim(),
      inputText: m[5].trim(),
      outputText: m[6].trim(),
      cacheText: m[7].trim(),
      typicalText: m[8].trim(),
      contextText: m[9].trim(),
      score: Number(m[10])
    });
  }
  return rows;
}

function parseMoney(text) {
  const raw = String(text || '');
  if (/免费/.test(raw)) return { free: true, cny: 0, usd: 0 };
  const cny = /¥\s*([\d.]+)/.exec(raw);
  const usd = /\$\s*([\d.]+)/.exec(raw);
  return {
    free: false,
    cny: cny ? Number(cny[1]) : null,
    usd: usd ? Number(usd[1]) : null
  };
}

function parseContext(text) {
  const m = /([\d.]+)\s*万/.exec(String(text || ''));
  return m ? Math.round(Number(m[1]) * 10000) : null;
}

function slugOf(url) {
  const parts = String(url || '').split('/').filter(Boolean);
  return parts[parts.length - 1] || '';
}

function parseUpdatedAt(md) {
  const m = /更新[：:]\s*(\d{4}-\d{2}-\d{2})\s*(\d{2}:\d{2})/.exec(String(md || ''));
  return m ? m[1] + 'T' + m[2] + ':00+08:00' : null;
}

/* ---------------- 标签 ---------------- */

function priceTier(typicalCny) {
  if (typicalCny === 0) return '免费';
  if (typicalCny === null) return null;
  if (typicalCny < 2) return '很便宜';
  if (typicalCny < 10) return '便宜';
  if (typicalCny < 30) return '中等价';
  return '高价';
}

function buildTags(model) {
  const tags = [];
  if (model.rank && model.rank <= 10) tags.push('第一梯队');
  if (model.price.contextTokens && model.price.contextTokens >= 900000) tags.push('超长上下文');
  const tier = priceTier(model.price.typicalCny);
  if (tier) tags.push(tier);
  if (model.flags && model.flags.includes('vendor-best')) tags.push('厂商最强');
  if (model.flags && model.flags.includes('vendor-newest')) tags.push('最新发布');
  return tags;
}

/* ---------------- 合并 ---------------- */

function buildBoard(leaderboardMd, pricesMd) {
  const ranked = parseLeaderboard(leaderboardMd);
  const priced = parsePrices(pricesMd);

  const byName = new Map();
  for (const row of priced) {
    byName.set(row.name, row);
  }

  const models = [];

  for (const item of ranked) {
    const price = byName.get(item.name) || null;
    const inMoney = price ? parseMoney(price.inputText) : parseMoney(item.priceText);
    const outMoney = price ? parseMoney(price.outputText) : { free: false, cny: null, usd: null };
    const typical = price ? parseMoney(price.typicalText) : { free: false, cny: null, usd: null };

    models.push({
      slug: slugOf(item.url),
      name: item.name,
      vendor: item.vendor,
      url: item.url,
      rank: item.rank,
      score: item.score,
      releasedAt: item.releasedAt,
      price: {
        free: inMoney.free || (typical.cny === 0),
        inCny: inMoney.cny,
        outCny: outMoney.cny,
        inUsd: inMoney.usd,
        outUsd: outMoney.usd,
        typicalCny: typical.cny,
        contextTokens: price ? parseContext(price.contextText) : null
      },
      flags: []
    });
  }

  // 厂商维度：评分最高 = 厂商最强，上线最晚 = 最新发布
  const byVendor = new Map();
  for (const model of models) {
    if (!byVendor.has(model.vendor)) byVendor.set(model.vendor, []);
    byVendor.get(model.vendor).push(model);
  }

  for (const list of byVendor.values()) {
    let best = list[0];
    let newest = list[0];
    for (const model of list) {
      if (model.score > best.score) best = model;
      if ((model.releasedAt || '') > (newest.releasedAt || '')) newest = model;
    }
    best.flags.push('vendor-best');
    newest.flags.push('vendor-newest');
  }

  for (const model of models) {
    model.tags = buildTags(model);
    delete model.flags;
  }

  const vendors = [...byVendor.entries()].map(([name, list]) => {
    const best = list.find((m) => m.tags.includes('厂商最强')) || list[0];
    const newest = list.find((m) => m.tags.includes('最新发布')) || list[0];
    return {
      name,
      count: list.length,
      best: { slug: best.slug, name: best.name, score: best.score, rank: best.rank, typicalCny: best.price.typicalCny },
      newest: { slug: newest.slug, name: newest.name, releasedAt: newest.releasedAt }
    };
  }).sort((a, b) => b.best.score - a.best.score);

  return {
    updatedAt: parseUpdatedAt(leaderboardMd) || parseUpdatedAt(pricesMd),
    fetchedAt: new Date().toISOString(),
    sources: { leaderboard: LEADERBOARD_URL, prices: PRICES_URL },
    vendors,
    models
  };
}

/* ---------------- 主流程 ---------------- */

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(url + ' 返回 ' + res.status);
  return res.text();
}

async function main() {
  const [leaderboardMd, pricesMd] = await Promise.all([
    fetchText(LEADERBOARD_URL),
    fetchText(PRICES_URL)
  ]);

  const board = buildBoard(leaderboardMd, pricesMd);
  if (!board.models.length) throw new Error('没有解析到任何模型，页面结构可能变了');

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(board, null, 2) + '\n', 'utf8');
  console.log('已写入 ' + OUT_FILE + '：' + board.models.length + ' 个模型 / ' + board.vendors.length + ' 家厂商');
}

module.exports = { parseLeaderboard, parsePrices, buildBoard, parseMoney, parseContext };

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
