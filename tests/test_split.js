const RC = require('../src/core.js'); const fs = require('fs'); const out = process.argv[2] || require('path').join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const meta = {};
for (const type of ['postSplit','edgeSplit']) {
  for (const e of [0, 1]) {
    const S = RC.buildSplit({type}, e);
    S.parts.forEach(pt => fs.writeFileSync(`${out}/${type}_e${e}_${pt.name}.stl`, RC.toSTL(pt.tris, pt.name)));
    meta[`${type}_e${e}`] = {frame: S.frame, wood: S.wood, parts: S.parts.map(p=>p.name)};
  }
  for (const ft of [false, true]) RC.splitPrintParts({type}, ft).forEach(pt => fs.writeFileSync(`${out}/${type}_print${ft?'_fit':''}_${pt.name}.stl`, RC.toSTL(pt.tris, pt.name)));
}
fs.writeFileSync(`${out}/split_meta.json`, JSON.stringify(meta));
console.log('done');
