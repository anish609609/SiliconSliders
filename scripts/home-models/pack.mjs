// raw/*.json -> compact model scripts. See README.md.
import fs from 'fs';import zlib from 'zlib';import {createRequire} from 'module';import {pathToFileURL} from 'url';const S=(await import(pathToFileURL(createRequire(process.cwd()+'/').resolve('meshoptimizer')))).MeshoptSimplifier;fs.mkdirSync('tilemodels',{recursive:true});await S.ready;
/* The LVDT comes apart the way a real one does, in two steps (t = slider window of each part):
   1. core, rod, nut and tip slide out through the end cap as one piece;
   2. the housing opens: its upper part lifts off, the lower part stays with the coils, wires and connector.
   The simulator moves the housing in one piece, so it is cut in two here with the same sizes as its scene.js. */
const THREE=createRequire(process.cwd()+'/')('three');
function ring(ri,ro,len,cx,a0,a1,segs){const s=new THREE.Shape();s.absarc(0,0,ro,a0,a1,false);s.lineTo(Math.cos(a1)*ri,Math.sin(a1)*ri);s.absarc(0,0,ri,a1,a0,true);s.closePath();
 const g=new THREE.ExtrudeGeometry(s,{depth:len,bevelEnabled:true,bevelThickness:.016,bevelSize:.014,bevelSegments:2,curveSegments:segs});g.translate(0,0,-len/2);g.rotateY(Math.PI/2);g.translate(cx,0,0);g.computeVertexNormals();
 return{P:[...g.attributes.position.array],Q:[...g.attributes.normal.array],I:g.index?[...g.index.array]:[...Array(g.attributes.position.count).keys()]}}
function lvdt(list){const out=[],PI=Math.PI;for(const m of list){
  if(m.id==='core'||m.id==='pushrod')out.push({...m,d:[7.1,0,0],t:[0,.6]});
  else if(m.id==='housing'&&m.t==='ExtrudeGeometry'){const xs=m.P.filter((_,i)=>i%3===0),cap=Math.max(...xs)-Math.min(...xs)<1,cx=cap?4.92*Math.sign(xs[0]):0;
   const cut=(a,b,n)=>cap?ring(.55,2.08,.24,cx,a,b,n):ring(1.78,1.98,9.8,0,a,b,n);
   out.push({...m,...cut(1.12*PI,2*PI-.007,36),d:[0,0,0],t:[0,1]},{...m,...cut(2*PI+.007,2.48*PI,20),d:[0,2.5,0],t:[.62,1]})}
  else out.push({...m,d:[0,0,0],t:[0,1]})}return out}
const hero=['nmos','diode','inverter','lvdt'];
const ids=fs.readdirSync('raw').filter(f=>f.endsWith('.dark.json')).map(f=>f.split('.')[0]);
for(const k of ids){
 let A=JSON.parse(fs.readFileSync(`raw/${k}.dark.json`)),B=JSON.parse(fs.readFileSync(`raw/${k}.light.json`));if(k==='lvdt'){A=lvdt(A);B=lvdt(B)}
 if(A.length!==B.length)console.log('MISMATCH',k);
 const G=new Map();
 A.forEach((m,i)=>{const mos=/mos|nand|inverter/.test(k);
  if(mos&&m.o<.31)return;
  if(k==='oxidation'&&((m.c==='94a3b8'&&m.o!==.42)||m.c==='38bdf8'))return;
  if(k==='thermistor'&&m.c==='f97316')return;
  if(k==='oxidation'&&m.c==='232d3e'){const col=m.t==='TubeGeometry'?'f0641e':'9db0cb';m.c=col;B[i].c=col}
  const key=[m.id,m.c,m.o.toFixed(2),m.d,k==='lvdt'?m.t:''].join('|');let g=G.get(key);if(!g)G.set(key,g={id:m.id,c:m.c,c2:B[i].c,o:+m.o.toFixed(2),m:m.m,r:m.r,d:m.d,t:k==='lvdt'?m.t:undefined,P:[],Q:[],I:[]});
  const b=g.P.length/3;for(const x of m.P)g.P.push(x);for(const x of m.Q)g.Q.push(x);for(const x of m.I)g.I.push(x+b)});
 let lo=1e9,hi=-1e9;for(const g of G.values())for(const x of g.P){if(x<lo)lo=x;if(x>hi)hi=x}
 const sc=(hi-lo)/65534,parts=[],bufs=[];let vt=0,tt=0,off=0;
 const push=(b)=>{while(off%4){bufs.push(Buffer.alloc(1));off++}const o=off;bufs.push(b);off+=b.length;return o};
 for(const g of G.values()){
  const map=new Map(),pos=[],nor=[],re=[];
  for(let i=0;i<g.P.length/3;i++){const q=[0,1,2].map(a=>Math.round((g.P[i*3+a]-lo)/sc)-32767),n=[0,1,2].map(a=>Math.round(g.Q[i*3+a]*127)||0);const s=q+'|'+n;let j=map.get(s);if(j===undefined){j=pos.length/3;map.set(s,j);pos.push(...q);nor.push(...n)}re.push(j)}
  let idx=new Uint32Array(g.I.map(i=>re[i]));
  const fp=new Float32Array(pos.map(x=>x/32767)),fn=new Float32Array(nor.map(x=>x/127));
  if(idx.length>300){const[r]=S.simplifyWithAttributes(idx,fp,3,fn,3,[.01,.01,.01],null,Math.floor(idx.length/3*.25)*3,k==='lvdt'?.004:.0025,[]);idx=r}
  const used=new Map(),p2=[],n2=[],i2=[];for(const i of idx){let j=used.get(i);if(j===undefined){j=used.size;used.set(i,j);p2.push(pos[i*3],pos[i*3+1],pos[i*3+2]);n2.push(nor[i*3],nor[i*3+1],nor[i*3+2])}i2.push(j)}
  if(used.size>65535)console.log('BIG',k);
  parts.push({id:g.id,c:g.c,c2:g.c2,o:g.o,m:g.m,r:g.r,d:g.d,t:g.t,n:used.size,i:i2.length,p:push(Buffer.from(new Int16Array(p2).buffer)),q:push(Buffer.from(new Int8Array(n2).buffer)),x:push(Buffer.from(new Uint16Array(i2).buffer))});vt+=used.size;tt+=i2.length/3}
 const js=`/* Generated from the ${k} module's own 3D scene. Do not edit by hand; see src/shared/home/README.md. */\n(window.SSHomeModels=window.SSHomeModels||{})[${JSON.stringify(k)}]=${JSON.stringify({s:+(sc).toPrecision(8),o:+(lo+32767*sc).toPrecision(8),parts,b:Buffer.concat(bufs).toString('base64')})};\n`;
 fs.writeFileSync((hero.includes(k)?process.env.SITE+'/src/shared/home/models/':'tilemodels/')+k+'.js',js);
 console.log(k,'parts',parts.length,'verts',vt,'tris',tt,'KB',js.length>>10,'gz',zlib.gzipSync(js).length>>10)}
