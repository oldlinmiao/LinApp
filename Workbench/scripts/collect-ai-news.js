#!/usr/bin/env node
/*
 * AI 模型动态采集器
 * ------------------------------------------------------------
 * 只收「模型」这一类的资讯：哪个模型发布/更新了、变了什么、实际用起来怎么样。
 *
 * 数据源：AIHOT 公开 JSON 接口（匿名只读，无需 Key）
 *   https://aihot.news/api/v1/items?mode=all&category=ai-models
 *   接口说明：https://aihot.news/api/v1/agent
 *
 * 流程：抓 → 按北京时间归日 → 按 id 去重合并 → 调 AI 生成当天"模型更新 + 体验"总结
 *        → 写 data/timeline/<内容id>.json
 *
 * 用法：
 *   node Workbench/scripts/collect-ai-news.js --item <站点内容id> [--window 24h|7d]
 *
 * 环境变量：
 *   AI_BASE_URL / AI_API_KEY / AI_MODEL（缺任意一个就跳过总结，只存原始条目）
 *
 * 无第三方依赖。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const API_BASE = 'https://aihot.news/api/v1/items';
const USER_AGENT = 'aihot-api/2.0.0 (Lin_web personal timeline)';
const TZ_OFFSET_MIN = 8 * 60;
const MAX_ITEMS_PER_DAY = 60;
const MAX_DAYS = 60;
const MAX_MODELS = 6;
const PAGE_LIMIT = 100;
const MAX_PAGES = 4;

/* ---------------- 工具 ---------------- */

function localDay(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Date(ms + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);
}

function aiReady() {
  return !!(process.env.AI_BASE_URL && process.env.AI_API_KEY && process.env.AI_MODEL);
}

/* ---------------- 抓取 ---------------- */

async function fetchPage(window, cursor) {
  const params = new URLSearchParams({
    mode: 'all',
    category: 'ai-models',
    window,
    limit: String(PAGE_LIMIT)
  });
  if (cursor) params.set('cursor', cursor);

  const res = await fetch(API_BASE + '?' + params.toString(), {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }
  });
  if (!res.ok) throw new Error('AIHOT 接口返回 ' + res.status);
  return res.json();
}

async function collectItems(window) {
  const items = [];
  let cursor = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await fetchPage(window, cursor);
    for (const raw of data.items || []) {
      items.push({
        id: raw.id,
        time: raw.publishedAt || raw.discoveredAt,
        title: raw.title || raw.originalTitle || '',
        summary: raw.summary || '',
        source: (raw.source && raw.source.name) || 'AIHOT',
        url: raw.links && raw.links.aihot ? raw.links.aihot : '',
        original: raw.links && raw.links.original ? raw.links.original : '',
        score: typeof raw.score === 'number' ? raw.score : null,
        selected: !!raw.selected,
        reason: raw.reason || ''
      });
    }
    const more = data.page && data.page.hasMore;
    cursor = data.page && data.page.nextCursor;
    if (!more || !cursor) break;
  }

  console.log('接口返回 ' + items.length + ' 条模型动态');
  return items;
}

/* ---------------- AI 总结 ---------------- */

function buildPrompt(day, items) {
  const list = items.slice(0, 40).map((item, index) => [
    `${index + 1}. ${item.title}`,
    `   来源：${item.source}`,
    `   摘要：${item.summary || '（无）'}`,
    `   AIHOT 编辑推荐理由：${item.reason || '（无）'}`,
    `   id：${item.id}`
  ].join('\n')).join('\n');

  return [
    `你是给非技术读者写「AI 模型日报」的中文编辑。下面是北京时间 ${day} 抓到的 ${items.length} 条模型相关动态。`,
    '',
    list,
    '',
    '只输出一个 JSON 对象，不要解释、不要代码块：',
    '{"focus": "一两句话说明今天模型圈最值得知道的变化（说人话，不堆术语）",',
    ' "models": [{"id": "上面某条的 id", "name": "模型名", "changed": "这次发布/更新了什么，一句话",',
    '             "experience": "有没有实测或用户反馈？用起来怎么样？没有就写「暂无实测评价」",',
    '             "forWho": "适合谁、值不值得试，一句话"}]}',
    '',
    '要求：',
    '1. models 只挑「模型发布 / 版本更新 / 能力变化」的条目，按重要性排序，最多 6 条；',
    '2. 术语要顺手解释，例如「34B 激活 3B」说明成「很大的模型但每次只用一小部分，跑起来省资源」；',
    '3. 没有体验信息就明确写「暂无实测评价」，不要编造评价；',
    '4. id 必须来自上面列表，不要自己造。'
  ].join('\n');
}

async function summarize(day, items) {
  if (!aiReady() || !items.length) return null;

  const base = process.env.AI_BASE_URL.replace(/\/+$/, '');
  const res = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + process.env.AI_API_KEY
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL,
      messages: [
        { role: 'system', content: '你只输出合法 JSON，不输出多余文字。' },
        { role: 'user', content: buildPrompt(day, items) }
      ],
      temperature: 0.3,
      max_tokens: 1500
    })
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('AI 接口返回 ' + res.status + '：' + text.slice(0, 200));
  }

  const data = await res.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
  const parsed = JSON.parse(String(content).replace(/^```(?:json)?/i, '').replace(/```$/, '').trim());

  const byId = new Map(items.map((item) => [item.id, item]));
  const models = (Array.isArray(parsed.models) ? parsed.models : [])
    .filter((model) => model && byId.has(model.id))
    .slice(0, MAX_MODELS)
    .map((model) => ({
      id: model.id,
      name: String(model.name || byId.get(model.id).title).slice(0, 80),
      changed: String(model.changed || '').slice(0, 200),
      experience: String(model.experience || '暂无实测评价').slice(0, 200),
      forWho: String(model.forWho || '').slice(0, 160),
      url: byId.get(model.id).url
    }));

  return {
    focus: String(parsed.focus || '').slice(0, 600),
    models,
    model: process.env.AI_MODEL,
    generatedAt: new Date().toISOString()
  };
}

/* ---------------- 合并 ---------------- */

function mergeTimeline(existing, freshItems) {
  const data = existing && Array.isArray(existing.days) ? existing : { days: [] };
  const byDay = new Map(data.days.map((day) => [day.date, day]));

  for (const item of freshItems) {
    const day = localDay(item.time);
    if (!day) continue;
    if (!byDay.has(day)) byDay.set(day, { date: day, summary: null, items: [] });
    const bucket = byDay.get(day);
    bucket.items = bucket.items || [];
    const index = bucket.items.findIndex((entry) => entry.id === item.id);
    if (index >= 0) bucket.items[index] = item; else bucket.items.push(item);
  }

  const days = [...byDay.values()].map((day) => {
    day.items = (day.items || [])
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .slice(0, MAX_ITEMS_PER_DAY);
    return day;
  }).filter((day) => day.items.length)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_DAYS);

  return { days };
}

async function fillSummaries(days, options) {
  const pending = days.filter((day) => day.items.length && (!day.summary || options.force)).slice(0, options.maxDays);
  for (const day of pending) {
    try {
      const summary = await summarize(day.date, day.items);
      if (!summary) continue;
      day.summary = summary;
      console.log('AI 总结完成: ' + day.date + '（' + summary.models.length + ' 个模型）');
    } catch (err) {
      console.error('AI 总结失败（' + day.date + '）：' + err.message);
    }
  }
}

/* ---------------- 主流程 ---------------- */

async function main() {
  const args = process.argv.slice(2);
  const getArg = (name) => {
    const index = args.indexOf('--' + name);
    return index >= 0 ? args[index + 1] : undefined;
  };

  const itemId = getArg('item') || process.env.ITEM_ID;
  if (!itemId) {
    console.error('缺少 --item <内容id>。');
    process.exit(1);
  }

  const outFile = path.join('data', 'timeline', itemId + '.json');
  let existing = null;
  try { existing = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch { existing = null; }

  // 第一次跑用 7 天窗口回填，之后只取 24 小时
  const window = getArg('window') || (existing ? '24h' : '7d');
  const items = await collectItems(window);

  const merged = mergeTimeline(existing, items);
  await fillSummaries(merged.days, {
    force: args.includes('--force-summary'),
    maxDays: Number(getArg('days') || 2)
  });

  const output = {
    itemId,
    updatedAt: new Date().toISOString(),
    sources: ['https://aihot.news/api/v1/items?mode=all&category=ai-models'],
    focus: 'ai-models',
    aiEnabled: aiReady(),
    days: merged.days
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log('已写入 ' + outFile + '（' + merged.days.length + ' 天）');
}

module.exports = { mergeTimeline, localDay };

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
