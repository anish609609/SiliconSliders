// Reads the 3D meshes of the simulators. Usage: node extract.js dark|light name,name
const L=require('./lib'),fs=require('fs');
const D={nmos:'transistors/mosfet/nmos',diode:'diodes/pn-diode',inverter:'transistors/cmos/cmos-inverter',lvdt:'transducers/lvdt',pmos:'transistors/mosfet/pmos',dnmos:'transistors/mosfet/d-nmos',dpmos:'transistors/mosfet/d-pmos',nand:'transistors/cmos/cmos-nand',thermistor:'transducers/thermistor',oxidation:'processes/oxidation',cantilever:'mems/cantilever-beam'};const th=process.argv[2],only=process.argv[3].split(',');
fs.mkdirSync('raw',{recursive:true});
(async()=>{const{b,c}=await L.open({theme:th,patch:1});const out={};
await Promise.all(Object.entries(D).filter(e=>only.includes(e[0])).map(async([k,u])=>{const p=await c.newPage();await p.addInitScript(()=>window.__lite=1);await p.goto('http://localhost:3100/src/modules/'+u+'/index.html',{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__s);await p.waitForTimeout(1500);
out[k]=await p.evaluate(k=>{
 const ex=f=>{if(k==='oxidation'||k==='thermistor')0;else if(k==='lvdt')LVDTScene.setExplode(f);else if(k==='cantilever')CantileverScene.setExplode(f);else if(k==='diode'){const e=document.getElementById('explode-y-slider');e.value=f*100;e.dispatchEvent(new Event('input'))}else applyExplode(0,f*100,0);
  __s.updateMatrixWorld(true)};
 const bad=/callout|label|flow|flux|heat|glow|fixedIons|depletion|passiv|sti$/i;
 const pick=()=>{const r=[];__s.traverse(m=>{if(!m.isMesh||!m.material||Array.isArray(m.material))return;let q=m,ok=true,id='';while(q){ok=ok&&q.visible;const n=(q.userData.layerId||q.name||'');if(!id)id=n;if(bad.test(n)&&!/^(passivation|sti)$/.test(''))ok=ok&&!bad.test(n);q=q.parent}
  if(!ok||m.userData.decorative||m.name==='flowCharge'||(m.geometry.type==='PlaneGeometry')||m.material.opacity<.05)return;r.push([m,id])});return r};
 ex(0);const list=pick();const M0=list.map(([m])=>m.matrixWorld.clone());ex(1);const M1=list.map(([m])=>m.matrixWorld.clone());ex(0);
 return list.map(([m,id],i)=>{const g=m.geometry,pa=g.attributes.position,N=g.attributes.normal;const a=M0[i],nm=new THREE.Matrix3().getNormalMatrix(a);const P=[],Q=[];const v=new THREE.Vector3();
  for(let j=0;j<pa.count;j++){v.fromBufferAttribute(pa,j).applyMatrix4(a);P.push(v.x,v.y,v.z);v.fromBufferAttribute(N,j).applyMatrix3(nm).normalize();Q.push(v.x,v.y,v.z)}
  const I=g.index?[...g.index.array]:[...Array(pa.count).keys()];
  const d=M1[i].elements,z=a.elements;const mt=m.material;
  return{id,t:g.type,c:mt.color.getHexString(),o:mt.opacity,m:mt.metalness,r:mt.roughness,d:[d[12]-z[12],d[13]-z[13],d[14]-z[14]].map(x=>+x.toFixed(3)),rot:[0,1,2,4,5,6,8,9,10].some(e=>Math.abs(d[e]-z[e])>1e-4),P,Q,I}})},k);
}));await b.close();
for(const k in out){fs.writeFileSync('raw/'+k+'.'+th+'.json',JSON.stringify(out[k]));console.log(th,k,out[k].length,[...new Set(out[k].map(m=>m.id+':'+m.t.slice(0,5)+':'+m.c+':'+m.o.toFixed(2)))].length)}})()