const RC = require('../src/core.js');
const fs = require('fs');
const out = process.argv[2] || require('path').join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const cases = [
  ['post_0', {type:'post'}],
  ['edge_0', {type:'edge'}],
  ['lLeft_0', {type:'lLeft'}],
  ['lRight_0', {type:'lRight'}],
  ['post_yaw45', {type:'post', yaw:45}],
  ['post_tilt20', {type:'post', tilt:20}],
  ['edge_tilt30', {type:'edge', tilt:30}],
  ['lLeft_yaw30_tilt15', {type:'lLeft', yaw:30, tilt:15}],
  ['lRight_yaw30', {type:'lRight', yaw:30}],
  ['post_yaw45_mag', {type:'post', yaw:45, magnets:true}],
  ['edge_yaw40', {type:'edge', yaw:40}],
  ['post_yaw-60', {type:'post', yaw:-60}],
];
const meta = {};
for (const [name, p] of cases) {
  const t0 = Date.now();
  const H = RC.buildHolder(p);
  const ms = Date.now() - t0;
  fs.writeFileSync(`${out}/${name}.stl`, RC.toSTL(H.tris, name));
  fs.writeFileSync(`${out}/${name}_print.stl`, RC.toSTL(RC.printOrient(H.tris, H.params, H.angled), name));
  meta[name] = {ms, tris: H.tris.length/9, frame: H.frame, wood: H.wood, angled: H.angled};
}
const pr = RC.presets();
for (const k of Object.keys(pr)) {
  if (k === 'monogram') continue;
  const t0 = Date.now();
  const hm = RC.plateHeights(pr[k], {}, 0.1, {});
  const tris = RC.plateMesh(hm, {});
  fs.writeFileSync(`${out}/plate_${k}.stl`, RC.toSTL(tris, k));
  meta['plate_'+k] = {ms: Date.now()-t0, tris: tris.length/9};
}
const hm = RC.plateHeights(pr.flower, {magnets:true}, 0.1, {});
fs.writeFileSync(`${out}/plate_flower_mag.stl`, RC.toSTL(RC.plateMesh(hm, {magnets:true}), 'm'));
fs.writeFileSync(`${out}/meta.json`, JSON.stringify(meta, null, 1));
for (const [k,v] of Object.entries(meta)) console.log(k.padEnd(22), String(v.ms).padStart(6)+'ms', v.tris, 'tris');
