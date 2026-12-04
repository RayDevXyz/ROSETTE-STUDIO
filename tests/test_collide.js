const RC = require('../src/core.js');
function occ(ops, grid) {
  const [X,Y,Z] = grid, o = new Uint8Array((X.length-1)*(Y.length-1)*(Z.length-1));
  let idx=0; const cx=[],cy=[],cz=[];
  for (let i=0;i<X.length-1;i++) cx.push((X[i]+X[i+1])/2);
  for (let i=0;i<Y.length-1;i++) cy.push((Y[i]+Y[i+1])/2);
  for (let i=0;i<Z.length-1;i++) cz.push((Z[i]+Z[i+1])/2);
  for (const op of ops) { const p=op.p;
    for (let i=0;i<cx.length;i++){ if(cx[i]<=p.x0||cx[i]>=p.x1) continue;
     for (let j=0;j<cy.length;j++){ if(cy[j]<=p.y0||cy[j]>=p.y1) continue;
      for (let k=0;k<cz.length;k++){ if(cz[k]<=p.z0||cz[k]>=p.z1) continue;
        o[(i*cy.length+j)*cz.length+k] = op.s>0?1:0; }}}}
  return o;
}
function check(name, A, B) {
  const ax=[0,1,2].map(a=>{ const k='xyz'[a], s=new Set(); for (const op of A.concat(B)) { s.add(Math.round(op.p[k+'0']*1e4)/1e4); s.add(Math.round(op.p[k+'1']*1e4)/1e4);} return [...s].filter(v=>v>-200&&v<200).sort((a,b)=>a-b); });
  const oa=occ(A,ax), ob=occ(B,ax); let vol=0, thin=0;
  const ny=ax[1].length-1, nz=ax[2].length-1;
  for (let i=0;i<ax[0].length-1;i++) for(let j=0;j<ny;j++) for(let k=0;k<nz;k++){ const q=(i*ny+j)*nz+k; if(oa[q]&&ob[q]){ const dx=ax[0][i+1]-ax[0][i],dy=ax[1][j+1]-ax[1][j],dz=ax[2][k+1]-ax[2][k]; vol+=dx*dy*dz; thin=Math.max(thin,Math.min(dx,dy,dz)); } }
  console.log(name.padEnd(28), 'overlap', vol.toFixed(2), 'mm3   thickest overlap', thin.toFixed(2), 'mm');
}
const mir = ops => ops.map(o=>({s:o.s,p:{x0:-o.p.x1,x1:-o.p.x0,y0:o.p.y0,y1:o.p.y1,z0:o.p.z0,z1:o.p.z1}}));
const big = (b)=>[{s:1,p:b}];
for (const type of ['postSplit','edgeSplit']) {
  const M = RC._splitModel({type});
  const L = M.jawL, R = mir(M.jawR), F = M.face, W = big(M.wood[0]);
  check(type+' jawL vs jawR', L, R);
  check(type+' jawL vs face', L, F);
  check(type+' jawR vs face', R, F);
  check(type+' jawL vs wood', L, W);
  check(type+' jawR vs wood', R, W);
  check(type+' face vs wood', F, W);
}
