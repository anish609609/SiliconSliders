// Opens the local site in Chrome with every CDN script served from ./node_modules.
const R=require('module').createRequire(process.cwd()+'/');const W=process.cwd();
const {chromium}=R('playwright-core');const fs=require('fs');
exports.open=async(o={})=>{const b=await chromium.launch({executablePath:process.env.CHROME,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const c=await b.newContext({viewport:o.vp||{width:1440,height:900},deviceScaleFactor:o.dpr||1,hasTouch:!!o.touch,isMobile:!!o.touch,reducedMotion:o.rm?'reduce':'no-preference'});
await c.route(/^https?:\/\/(?!localhost)/,r=>{const u=r.request().url();const js=(f,more='')=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(f,'utf8')+more});
if(/three(\.min)?\.js/.test(u)&&/three/.test(u)&&!/examples/.test(u))return js(W+'/node_modules/three/build/three.min.js',o.patch?PATCH:'');
const m=u.match(/examples\/js\/(.*\.js)/);if(m)return js(W+'/node_modules/three/examples/js/'+m[1]);
if(/fonts\.(googleapis|gstatic)/.test(u))return r.continue();
if(/react-dom/.test(u))return js(W+'/node_modules/react-dom/umd/react-dom.production.min.js');if(/react@/.test(u))return js(W+'/node_modules/react/umd/react.production.min.js');if(/babel/.test(u))return js(W+'/node_modules/@babel/standalone/babel.min.js');if(/tailwind/.test(u))return r.fulfill({contentType:'application/javascript',body:'window.tailwind={}'});return r.abort()});
if(o.theme)await c.addInitScript(t=>localStorage.setItem('siliconsliders-theme',t),o.theme);
return{b,c}};

// Keeps the simulator's scene within reach and skips its drawing.
const PATCH=';(()=>{const O=THREE.WebGLRenderer;const T=THREE;const W=function(a){const r=new O(Object.assign({},a,{alpha:true,preserveDrawingBuffer:true}));const R=r.render.bind(r);window.__r=r;r.render=(s,c)=>{window.__s=s;window.__c=c;if(!window.__stop&&!window.__lite)R(s,c)};r.__R=R;return r};try{T.WebGLRenderer=W}catch(e){}if(T.WebGLRenderer!==W){window.THREE=Object.assign({},T,{WebGLRenderer:W})}})();';
