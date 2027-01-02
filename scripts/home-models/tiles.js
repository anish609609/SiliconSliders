// Renders the homepage tile pictures (transparent WebP) from the same models and lighting as the hero.
const L=require('./lib'),fs=require('fs'),sharp=require('module').createRequire(process.cwd()+'/')('sharp');
const T=[['crystal','crystal',-22,12,.55],['diode','diode',-36,26,.3],['nmos','nmos',-38,22,.55],['pmos','pmos',-38,22,.55],['dnmos','dnmos',-38,22,.55],['dpmos','dpmos',-38,22,.55],['inverter','inverter',-38,28,.5],['nand','nand',-38,28,.5],['oxidation','oxidation',-30,16,0],['lvdt','lvdt',-30,20,0],['thermistor','thermistor',-26,12,0],['cantilever','cantilever',-40,24,0]];
(async()=>{const{b,c}=await L.open({vp:{width:640,height:560},dpr:1});const only=process.argv[2];
const p=await c.newPage();p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>/error/i.test(m.type())&&console.log(m.text()));
await p.setContent('<style>body{margin:0;background:transparent}canvas{width:640px;height:560px;display:block}</style><canvas id=c></canvas><script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>');
for(const d of[process.env.SITE+'/src/shared/home/models','tilemodels'])for(const f of fs.readdirSync(d))await p.addScriptTag({path:d+'/'+f});
for(const f of['device-model','crystal-model','home-scene'])await p.addScriptTag({path:process.env.SITE+'/src/shared/home/'+f+'.js'});
const out=process.env.SITE+'/src/shared/home/img/';fs.mkdirSync(out,{recursive:true});
for(const[n,id,y,pi,f]of T){if(only&&!only.split(',').includes(n))continue;
const u=await p.evaluate(([id,y,pi,f])=>{document.body.innerHTML='<canvas id=c></canvas>';
const box=(w,h,d,x,Y,z,c,m)=>{const g=new THREE.BoxGeometry(w,h,d,24,1,1);const e=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:new THREE.Color(c).convertSRGBToLinear(),metalness:m||.3,roughness:.35}));e.position.set(x,Y,z);return e};
const cant=()=>{const g=new THREE.Group();g.add(box(9,1,3.6,0,-1.6,0,'#5d6f8c'));g.add(box(1.8,1.5,2.6,-3.4,-.35,0,'#93a7c4'));const beam=box(7.4,.26,1.5,.4,.53,0,'#dbe5f2',.6);const P=beam.geometry.attributes.position;for(let i=0;i<P.count;i++){const t=(P.getX(i)+3.7)/7.4;const s=Math.max(0,t-.22)/.78;P.setY(i,P.getY(i)-.75*s*s*(3-s)/2)}beam.geometry.computeVertexNormals();g.add(beam);g.add(box(1,.1,1.1,-2.1,.7,0,'#f3bf4c',.7));
const b=new THREE.Box3().setFromObject(g);return{group:g,amount(){},theme(){},bounds(){return b}}};
const s=SSHomeScene.create(document.getElementById('c'),{keep:true,pad:1.14,custom:{cantilever:cant}});s.setTheme(true);s.show(id);s.renderNow(y,pi,f);return document.getElementById('c').toDataURL('image/png')},[id,y,pi,f]);
const i=await sharp(Buffer.from(u.split(',')[1],'base64')).webp({quality:82}).toFile(out+n+'.webp');console.log(n,i.size>>10,'KB')}
await b.close()})()
