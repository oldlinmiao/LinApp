const fs = require('fs');
const b = JSON.parse(fs.readFileSync('data/models/board.json', 'utf8'));
console.log('更新时间:', b.updatedAt, '| 模型:', b.models.length, '| 厂商:', b.vendors.length);
console.log('前 3 名:', b.models.slice(0, 3).map(m => `${m.rank}. ${m.name}（${m.vendor}）${m.score}`).join(' | '));
const m = b.models[0];
console.log('样例:', JSON.stringify(m, null, 2));
console.log('厂商前 5:', b.vendors.slice(0, 5).map(v => `${v.name}×${v.count} 最强=${v.best.name}${v.best.score} 最新=${v.newest.name}(${v.newest.releasedAt})`).join('\n  '));
const withPrice = b.models.filter(m => m.price.typicalCny !== null).length;
console.log('有价格:', withPrice, '| 无价格:', b.models.length - withPrice, '| 有上下文:', b.models.filter(m => m.price.contextTokens).length);
