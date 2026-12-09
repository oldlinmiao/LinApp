#!/usr/bin/env node
/* 模型榜采集器单测：喂两段内联 Markdown，验证解析与标签
   用法: node Workbench/scripts/tests/board.test.js */
'use strict';

const { parseLeaderboard, parsePrices, buildBoard, parseMoney, parseContext } =
  require('../collect-model-board.js');

const failures = [];
function check(name, cond, extra) {
  if (cond) console.log('ok   ' + name);
  else {
    failures.push(name);
    console.log('FAIL ' + name + (extra !== undefined ? '\n     ' + extra : ''));
  }
}
function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(name, a === e, a === e ? '' : 'got ' + a + ' want ' + e);
}

const LEADERBOARD = `# 大模型排行榜
- 更新：2026-12-09 14:07（北京时间）

| 名次 | 模型 | 厂商 | AIHOT 评分 | 上线日期 | 官方 API 价格（每百万 Token，输入 / 输出） |
| --- | --- | --- | --- | --- | --- |
| 1 | [Big One](https://aihot.news/leaderboard/big-one) | Anthropic | 79.8 | 2026-11-09 | ¥53.39 / ¥266.94（$8 / $40） |
| 2 | [Cheap Mini](https://aihot.news/leaderboard/cheap-mini) | DeepSeek | 66.0 | 2026-10-17 | ¥1 / ¥4 |
| 3 | [Old Model](https://aihot.news/leaderboard/old-model) | DeepSeek | 60.0 | 2026-01-01 | ¥1 / ¥4 |
`;

const PRICES = `# 大模型 API 价格对比
- 更新：2026-12-09 14:07（北京时间）

| 名次 | 模型 | 厂商 | 输入 | 输出 | 缓存命中 | 一般用量折算 | 上下文 | AIHOT 评分 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [Big One](https://aihot.news/leaderboard/big-one) | Anthropic | ¥53.39（$8） | ¥266.94（$40） | ¥1.33（$0.2） | ¥38.31 | 100万 | 79.8 |
| 2 | [Cheap Mini](https://aihot.news/leaderboard/cheap-mini) | DeepSeek | ¥1 | ¥4 | ¥0.02 | ¥0.61 | 104.9万 | 66.0 |
| 3 | [Old Model](https://aihot.news/leaderboard/old-model) | DeepSeek | ¥1 | ¥4 | ¥0.02 | ¥0.61 | — | 60.0 |
`;

console.log('# 解析');
const ranked = parseLeaderboard(LEADERBOARD);
eq('综合榜行数', ranked.length, 3);
eq('第一行字段', [ranked[0].rank, ranked[0].name, ranked[0].vendor, ranked[0].score, ranked[0].releasedAt],
  [1, 'Big One', 'Anthropic', 79.8, '2026-11-09']);

const priced = parsePrices(PRICES);
eq('价格榜行数', priced.length, 3);
eq('价格字段', [priced[1].inputText, priced[1].outputText, priced[1].typicalText, priced[1].contextText],
  ['¥1', '¥4', '¥0.61', '104.9万']);

eq('解析 ¥ 与 $', parseMoney('¥53.39 / ¥266.94（$8 / $40）'), { free: false, cny: 53.39, usd: 8 });
eq('解析免费', parseMoney('免费（$0）'), { free: true, cny: 0, usd: 0 });
eq('解析上下文 100 万', parseContext('100万'), 1000000);
eq('解析上下文缺失', parseContext('—'), null);

console.log('\n# 合并与标签');
const board = buildBoard(LEADERBOARD, PRICES);
eq('模型数', board.models.length, 3);
eq('vendor 数', board.vendors.length, 2);
eq('更新时间', board.updatedAt, '2026-12-09T14:07:00+08:00');

const big = board.models.find((m) => m.name === 'Big One');
eq('第一名排名', big.rank, 1);
eq('第一名评分', big.score, 79.8);
eq('第一名价格', [big.price.inCny, big.price.outCny, big.price.typicalCny], [53.39, 266.94, 38.31]);
eq('第一名上下文', big.price.contextTokens, 1000000);
check('第一名有第一梯队标签', big.tags.includes('第一梯队'));
check('第一名有厂商最强标签', big.tags.includes('厂商最强'));
check('第一名有高价标签', big.tags.includes('高价'));

const cheap = board.models.find((m) => m.name === 'Cheap Mini');
check('便宜模型有很便宜标签', cheap.tags.includes('很便宜'));
check('便宜模型有超长上下文标签', cheap.tags.includes('超长上下文'));
check('DeepSeek 最新发布是 Cheap Mini', board.vendors.find((v) => v.name === 'DeepSeek').newest.name === 'Cheap Mini');
check('DeepSeek 最强是 Cheap Mini', board.vendors.find((v) => v.name === 'DeepSeek').best.name === 'Cheap Mini');

const old = board.models.find((m) => m.name === 'Old Model');
check('老模型没有最新发布标签', !old.tags.includes('最新发布'));
eq('老模型上下文为空', old.price.contextTokens, null);

console.log(failures.length ? '\n失败 ' + failures.length + ' 项: ' + failures.join(', ') : '\n全部通过');
process.exit(failures.length ? 1 : 0);
