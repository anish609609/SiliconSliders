// Renders the homepage tile pictures (transparent WebP) from the same models and lighting as the hero.
const L=require('./lib'),fs=require('fs'),sharp=require('module').createRequire(process.cwd()+'/')('sharp');
const T=[['crystal','crystal',-22,12,.55],['diode','diode',-36,26,.3],['nmos','nmos',-38,22,.55],['pmos','pmos',-38,22,.55],['dnmos','dnmos',-38,22,.55],['dpmos','dpmos',-38,22,.55],['inverter','inverter',-38,28,.5],['nand','nand',-38,28,.5],['oxidation','oxidation',-30,16,0],['lvdt','lvdt',-30,20,0],['thermistor','thermistor',-26,12,0],['cantilever','cantilever',-32,24,0]];
(async()=>{const{b,c}=await L.open({vp:{width:640,height:560},dpr:1});const only=process.argv[2];
const p=await c.newPage();p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>/error/i.test(m.type())&&console.log(m.text()));
await p.setContent('<style>body{margin:0;background:transparent}canvas{width:640px;height:560px;display:block}</style><canvas id=c></canvas><script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>');
for(const d of[process.env.SITE+'/src/shared/home/models','tilemodels'])for(const f of fs.readdirSync(d))await p.addScriptTag({path:d+'/'+f});
for(const f of['device-model','crystal-model','home-scene'])await p.addScriptTag({path:process.env.SITE+'/src/shared/home/'+f+'.js'});
const out=process.env.SITE+'/src/shared/home/img/';fs.mkdirSync(out,{recursive:true});
for(const[n,id,y,pi,f]of T){if(only&&!only.split(',').includes(n))continue;
const u=await p.evaluate(([id,y,pi,f])=>{document.body.innerHTML='<canvas id=c></canvas>';
const s=SSHomeScene.create(document.getElementById('c'),{keep:true,pad:1.14});s.setTheme(true);s.show(id);s.renderNow(y,pi,f);return document.getElementById('c').toDataURL('image/png')},[id,y,pi,f]);
const i=await sharp(Buffer.from(u.split(',')[1],'base64')).webp({quality:82}).toFile(out+n+'.webp');console.log(n,i.size>>10,'KB')}
await b.close()})()
