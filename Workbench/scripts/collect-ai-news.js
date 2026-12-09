#!/usr/bin/env node
/*
 * AI 资讯采集器
 * ------------------------------------------------------------
 * 每天（由 GitHub Actions 定时触发）抓取：
 *   1. https://aihot.news/all      —— 当日 AI 动态列表
 *   2. https://www.deeplearning.ai/the-batch —— 每周一期
 * 按天聚合，可选调用 AI（OpenAI 兼容接口）生成"今天大家在关注什么"的总结，
 * 结果写入 data/timeline/<itemId>.json，站点用时间线页面渲染。
 *
 * 用法：
 *   node Workbench/scripts/collect-ai-news.js --item <站点内容id>
 *
 * 环境变量：
 *   AI_BASE_URL   OpenAI 兼容接口，例如 https://api.deepseek.com/v1
 *   AI_API_KEY    密钥（GitHub Actions 里放 Secrets）
 *   AI_MODEL      模型名，例如 deepseek-chat
 *   以上三个缺任意一个 → 跳过 AI 总结，只存原始条目。
 *
 * 无第三方依赖。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const AIHOT_URL = 'https://aihot.news/all';
const BATCH_URL = 'https://www.deeplearning.ai/the-batch/';
const TZ_OFFSET_MIN = 8 * 60;          // 按北京时间归日
const MAX_ITEMS_PER_DAY = 80;          // 每天最多保留多少条
const MAX_DAYS = 60;                   // 最多保留多少天
const MAX_SUMMARY_INPUT = 40;          // 喂给 AI 的条数上限

/* ---------------- 工具 ---------------- */

function decodeEntities(text) {
  const map = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
    '&#x27;': "'", '&nbsp;': ' ', '&mdash;': '—', '&ndash;': '–',
    '&hellip;': '…', '&middot;': '·', '&rsquo;': '’', '&lsquo;': '‘',
    '&ldquo;': '“', '&rdquo;': '”'
  };
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&[a-z]+;/gi, (m) => (map[m] !== undefined ? map[m] : m));
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** ISO 时间 → 北京时间日期字符串 YYYY-MM-DD */
function localDate(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Date(ms + TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);
}

/* ---------------- 解析：aihot ---------------- */

function parseAihot(html) {
  const chunks = String(html || '').split('<article').slice(1);
  const items = [];

  for (const chunk of chunks) {
    const block = chunk.slice(0, chunk.indexOf('</article>') + 10);
    const id = (block.match(/data-item-id="([^"]+)"/) || [])[1];
    const iso = (block.match(/<time[^>]*dateTime="([^"]+)"/) || [])[1];
    if (!id || !iso) continue;

    // 有标题的文章：h3 里是标题，后面跟一段摘要
    let titleHtml = (block.match(/<h3[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/) || [])[1];
    let summaryHtml = '';

    if (titleHtml) {
      const afterH3 = block.slice(block.indexOf('</h3>'));
      summaryHtml = (afterH3.match(/<p[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '';
    } else {
      // 推文类条目：正文直接是 /items/ 链接里的整段话，没有单独摘要
      titleHtml = (block.match(/<p[^>]*>\s*<a[^>]*href="\/items\/[^"]+"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '';
    }

    if (!titleHtml) continue;

    const category = (block.match(/href="\/all\?category=([^"]+)"[^>]*>([^<]*)</) || [])[2] || '';
    const source = (block.match(/<span class="[^"]*truncate[^"]*"[^>]*>([\s\S]*?)<\/span>/) || [])[1];
    const score = (block.match(/AI 评分 (\d+)\s*分/) || [])[1];

    items.push({
      id,
      time: new Date(Date.parse(iso)).toISOString(),
      day: localDate(iso),
      title: stripTags(titleHtml).slice(0, 180),
      summary: stripTags(summaryHtml).slice(0, 400),
      source: stripTags(source) || 'aihot',
      category: stripTags(category),
      score: score ? Number(score) : null,
      url: 'https://aihot.news/items/' + id
    });
  }

  return items;
}

/* ---------------- 解析：The Batch ---------------- */

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function parseBatch(html) {
  const issues = [];
  const seen = new Set();
  const re = /href="\/the-batch\/(issue-\d+)"[\s\S]{0,400}?$/;
  const chunks = String(html || '').split('<article').slice(1);

  for (const chunk of chunks) {
    const block = chunk.slice(0, chunk.indexOf('</article>') + 10);
    const issue = (block.match(/href="\/the-batch\/(issue-\d+)"/) || [])[1];
    if (!issue || seen.has(issue)) continue;

    const title = (block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1]
      || (block.match(/aria-label="([^"]+)"/) || [])[1];
    const tag = (block.match(/\/the-batch\/tag\/([a-z]{3})-(\d{2})-(\d{4})/) || []);
    const date = tag.length ? `${tag[3]}-${String(MONTHS[tag[1]] || 1).padStart(2, '0')}-${tag[2]}` : '';

    seen.add(issue);
    issues.push({
      id: issue,
      date,
      day: date,
      title: stripTags(title),
      url: 'https://www.deeplearning.ai/the-batch/' + issue
    });
  }

  return issues;
}

/* ---------------- AI 总结 ---------------- */

function aiReady() {
  return !!(process.env.AI_BASE_URL && process.env.AI_API_KEY && process.env.AI_MODEL);
}

function buildPrompt(day, items) {
  const list = items.slice(0, MAX_SUMMARY_INPUT).map((item, index) =>
    `${index + 1}. [${item.category || '综合'}] ${item.title}\n   摘要：${item.summary || '（无）'}\n   id：${item.id}`
  ).join('\n');

  return [
    `你是 AI 领域的中文资讯编辑。下面是 ${day} 抓到的 ${items.length} 条 AI 动态（只列出前 ${Math.min(items.length, MAX_SUMMARY_INPUT)} 条）。`,
    '',
    list,
    '',
    '请完成三件事，并只输出一个 JSON 对象，不要输出任何解释或代码块标记：',
    '{"focus": "用 2-3 句话总结今天 AI 圈最受关注的是什么",',
    ' "points": ["3-5 条要点，每条一句话，概括今天的主要动向"],',
    ' "picks": [{"id": "上面某条目的 id", "why": "一句话说明为什么值得看"}]}',
    '',
    '要求：picks 挑 3-6 条，必须使用上面给出的真实 id；focus 不要罗列标题，要给出判断。'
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
      max_tokens: 1200
    })
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('AI 接口返回 ' + res.status + '：' + text.slice(0, 200));
  }

  const data = await res.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';
  const cleaned = String(content).replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const parsed = JSON.parse(cleaned);

  const known = new Set(items.map((item) => item.id));
  const picks = Array.isArray(parsed.picks) ? parsed.picks
    .filter((pick) => pick && known.has(pick.id))
    .slice(0, 6)
    .map((pick) => ({ id: pick.id, why: String(pick.why || '').slice(0, 120) })) : [];

  return {
    focus: String(parsed.focus || '').slice(0, 600),
    points: Array.isArray(parsed.points) ? parsed.points.slice(0, 6).map((p) => String(p).slice(0, 200)) : [],
    picks,
    model: process.env.AI_MODEL,
    generatedAt: new Date().toISOString()
  };
}

/* ---------------- 合并与输出 ---------------- */

function mergeTimeline(existing, freshItems, freshIssues) {
  const data = existing && Array.isArray(existing.days) ? existing : { days: [] };
  const byDay = new Map(data.days.map((day) => [day.date, day]));
  const oldestIssue = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);

  for (const item of freshItems) {
    if (!item.day) continue;
    if (!byDay.has(item.day)) byDay.set(item.day, { date: item.day, summary: null, items: [], issues: [] });
    const day = byDay.get(item.day);
    day.items = day.items || [];
    const index = day.items.findIndex((entry) => entry.id === item.id);
    if (index >= 0) day.items[index] = item; else day.items.push(item);
  }

  for (const issue of freshIssues) {
    if (!issue.day) continue;
    if (issue.day < oldestIssue) continue;   // 太老的期号不收，避免时间线里全是单条旧刊
    if (!byDay.has(issue.day)) byDay.set(issue.day, { date: issue.day, summary: null, items: [], issues: [] });
    const day = byDay.get(issue.day);
    day.issues = day.issues || [];
    if (!day.issues.some((entry) => entry.id === issue.id)) day.issues.push(issue);
  }

  const days = [...byDay.values()].map((day) => {
    day.items = (day.items || [])
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .slice(0, MAX_ITEMS_PER_DAY);
    day.issues = (day.issues || []).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return day;
  }).sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_DAYS);

  return { days };
}

async function fillSummaries(days, options) {
  const pending = days.filter((day) => day.items.length && (!day.summary || options.force)).slice(0, options.maxDays);
  for (const day of pending) {
    try {
      const summary = await summarize(day.date, day.items);
      if (summary) day.summary = summary;
      console.log('AI 总结完成: ' + day.date);
    } catch (err) {
      console.error('AI 总结失败（' + day.date + '）：' + err.message);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (name) => {
    const index = args.indexOf('--' + name);
    return index >= 0 ? args[index + 1] : undefined;
  };

  const itemId = getArg('item') || process.env.ITEM_ID;
  if (!itemId) {
    console.error('缺少 --item <内容id>，不知道要写到哪个时间线。');
    process.exit(1);
  }

  const outFile = path.join('data', 'timeline', itemId + '.json');

  const [aihotHtml, batchHtml] = await Promise.all([
    fetch(AIHOT_URL, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; LinWebBot/1.0)' } }).then((r) => r.text()),
    fetch(BATCH_URL, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; LinWebBot/1.0)' } }).then((r) => r.text())
  ]);

  const items = parseAihot(aihotHtml);
  const issues = parseBatch(batchHtml);
  console.log(`aihot 解析到 ${items.length} 条，The Batch 解析到 ${issues.length} 期`);

  let existing = null;
  try { existing = JSON.parse(fs.readFileSync(outFile, 'utf8')); }
  catch { existing = null; }

  const merged = mergeTimeline(existing, items, issues);
  await fillSummaries(merged.days, {
    force: args.includes('--force-summary'),
    maxDays: Number(getArg('days') || 2)
  });

  const output = {
    itemId,
    updatedAt: new Date().toISOString(),
    sources: [AIHOT_URL, BATCH_URL],
    aiEnabled: aiReady(),
    days: merged.days
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log('已写入 ' + outFile + '（' + merged.days.length + ' 天）');
}

module.exports = { parseAihot, parseBatch, mergeTimeline, stripTags, localDate };

if (require.main === module) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
