const FASS=["#efe7d6","#e8d9bd","#f3eee3","#e3cfae","#dcd6c8","#ecdcc4","#e9d3a8","#cfd6c9","#e6c7b2","#f5f2ea","#d9c3a0","#c9d2d6","#e2b99b","#dfe0d8"].map(hexLin);
const ZIEG=["#a5664f","#976050","#b0745a","#87584a","#a3705a","#7b5a4e","#926453","#8a6a5c"].map(hexLin),GRAUD=["#6d7177","#7d7a76","#5f6468"].map(hexLin),KIES=["#c3beb2","#b5b0a5","#cdc8bd","#a9aaa4"].map(hexLin),LAD=["#4f6b4a","#5d7550","#6f7f86","#7f4f36","#4f6474","#8a4436"].map(hexLin);
const hs=(n,k)=>{const s=Math.sin(n*127.1+k*311.7)*43758.5453;return s-Math.floor(s);};
// Wahrzeichen: [x,y (m ab Mitte), Umkreis, {wand,dach,kuppel,stil}] stil 0 Haus, 1 Geschäftshaus, 2 Kirche, 3 ohne Fenster, 4 Halle
const WZ=[[-113,-627,75,{wand:"#d8c39a",dach:"#8f5a46",spitz:"#5d7f76",stil:0}],[-128,-470,60,{wand:"#dbcba6",dach:"#7f8c88",flach:"#a9aca8",stil:1}],[186,377,14,{wand:"#d9cfb8",dach:"#8a5a45",spitz:"#6b7f78",stil:2}],[-23,418,40,{wand:"#ddd6c6",dach:"#7d5a4a",spitz:"#6fa394",stil:2}],[-39.7,263.4,12,{wand:"#e4ddcd",dach:"#8a4f3c",spitz:"#7a4638",stil:2}],[-60.9,266.8,12,{wand:"#ece6d8",dach:"#8f5440",stil:2}]];
async function start(){
 const G=await(await fetch("haeuser.json")).json(),D=lesen(await(await fetch("haeuser.bin")).arrayBuffer()).netze.h;
 const nv=D.nv,col=new Float32Array(nv*3),ex=new Float32Array(nv*4),g=new THREE.BufferGeometry();const fert=new Uint8Array(nv);
 G.forEach((h,i)=>{const fl=(h.bis-h.von)/3;const w=WZ.find(z=>Math.hypot(z[0]-h.x,z[1]-h.y)<z[2]);const kir=/Sakral|Turm/.test(h.art);const gross=h.h>19||hs(i,9)>.93;const stil=w?w[3].stil:kir?2:/Offen|Flug|Mauer/.test(h.art)?3:gross&&hs(i,5)>.45?1:0;
  const fw=w?hexLin(w[3].wand):kir?hexLin("#ddd5c4"):stil==3?hexLin("#cfccc4"):FASS[Math.floor(hs(i,1)*FASS.length)],zd=w?hexLin(w[3].dach):stil==3||/Flug/.test(h.art)?hexLin("#8e9493"):hs(i,2)<.86?ZIEG[Math.floor(hs(i,3)*ZIEG.length)]:GRAUD[Math.floor(hs(i,3)*3)],ki=KIES[Math.floor(hs(i,4)*4)],sp=w&&w[3].spitz?hexLin(w[3].spitz):zd,la=Math.floor(hs(i,6)*LAD.length);
  for(let k=h.von;k<h.bis;k++){const v=D.idx[k];if(fert[v])continue;fert[v]=1;const a=D.mk.a[v],c=a==1?fw:a==3?ki:a==4?sp:zd;col.set(c,v*3);ex[v*4]=a;ex[v*4+1]=stil;ex[v*4+2]=hs(i,7);ex[v*4+3]=hs(i,8)<.5&&stil==0?la+1:0;}});
 g.setAttribute("position",new THREE.BufferAttribute(D.pos,3));g.setAttribute("normal",new THREE.BufferAttribute(D.mk.n,3,true));g.setAttribute("color",new THREE.BufferAttribute(col,3));g.setAttribute("wa",new THREE.BufferAttribute(D.mk.w,4));g.setAttribute("ex",new THREE.BufferAttribute(ex,4));g.setIndex(new THREE.BufferAttribute(D.idx,1));
 const mat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide,shadowSide:THREE.DoubleSide});const U={uLad:{value:LAD.map(c=>new THREE.Color(...c))},uNacht:{value:0},uAnteil:{value:.4}};
 mat.onBeforeCompile=sh=>{Object.assign(sh.uniforms,U);
  sh.vertexShader=sh.vertexShader.replace("#include <common>","#include <common>\nattribute vec4 wa;attribute vec4 ex;varying vec4 vW;flat varying vec4 vE;varying vec3 vP;").replace("#include <begin_vertex>","#include <begin_vertex>\nvW=wa*0.01;vE=ex;vP=position;");
  sh.fragmentShader=sh.fragmentShader.replace("#include <common>",`#include <common>
varying vec4 vW;flat varying vec4 vE;varying vec3 vP;uniform vec3 uLad[6];uniform float uNacht;uniform float uAnteil;vec3 leucht=vec3(0.);
float zf(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float kante(float d,float w){return clamp(d/max(w,1e-4)+.5,0.,1.);}
float kasten(vec2 p,vec2 h,vec2 w){return kante(h.x-abs(p.x),w.x)*kante(h.y-abs(p.y),w.y);}`)
  .replace("#include <normal_fragment_begin>",THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0","1.0"))
  .replace("#include <color_fragment>",`#include <color_fragment>
{float art=vE.x,stil=vE.y;vec3 c=diffuseColor.rgb;
if(art>.5&&art<1.5){float u=vW.x,h=vW.y,W=vW.z,H=vW.w;vec2 fw=vec2(max(fwidth(u),1e-3),max(fwidth(h),1e-3));
 float nah=1.-smoothstep(.35,1.1,max(fw.x,fw.y));
 c*=mix(.80,1.,smoothstep(-.5,7.,h)); /* Mauerfuss dunkler */
 if(stil<1.5&&H>2.4){float EG=stil>.5?4.2:3.4,ST=stil>.5?3.5:2.95;float zb=stil>.5?2.5:2.75;float n=max(1.,floor((W-.5)/zb)),B=W/n;float sp=floor(u/B);float x=(fract(u/B)-.5)*B;
  float reihe=h<EG?0.:1.+floor((h-EG)/ST),y0=h<EG?0.:EG+(reihe-1.)*ST,hh=h<EG?EG:ST;float y=h-y0;bool frei=y0+hh<=H+.35&&h>0.;
  c=mix(c,c*.72,kante(.75-h,fw.y)*step(0.,h)*.8); /* Sockel */
  c=mix(c,c*1.10+.02,kasten(vec2(0.,h-EG+.05),vec2(1.,.10),fw)*nah);
  c=mix(c,c*1.12+.02,kante(h-(H-.38),fw.y)*nah*step(h,H+.3));
  if(frei&&sp>=0.&&sp<n){vec2 g=stil>.5?vec2(.86,1.12):vec2(.52,.78);float my=stil>.5?1.85:1.72;if(reihe<.5){g=stil>.5?vec2(B*.42,1.45):vec2(.62,.95);my=stil>.5?1.95:1.75;}
   float z=zf(vec3(sp,reihe,floor(vE.z*997.)));vec2 q=vec2(x,y-my);bool tuer=reihe<.5&&sp==floor(n*.5)&&stil<.5&&W>6.;if(tuer){g=vec2(.62,1.25);q.y=y-1.25;}
   float ra=kasten(q,g+.13,fw),gl=kasten(q,g,fw);float spr=stil>.5?0.:(1.-kante(abs(q.x)-.035,fw.x))*.9;spr=max(spr,(1.-kante(abs(q.y-g.y*.35)-.03,fw.y))*(stil>.5?0.:.9));
   vec3 glas=mix(vec3(.055,.075,.10),vec3(.20,.27,.34),clamp((q.y+g.y)/(2.*g.y),0.,1.)*.75+.25*z);if(tuer)glas=vec3(.12,.07,.045);
   if(vE.w>.5&&reihe>.5){float l=kasten(vec2(abs(q.x)-(g.x+.42),q.y),vec2(.27,g.y+.04),fw);vec3 lf=uLad[int(vE.w-.5)];c=mix(c,lf*(.88+.12*step(.5,fract(y*7.))),l);}
   c=mix(c,vec3(.80,.78,.73),ra*(1.-gl));c=mix(c,tuer?glas:mix(glas,vec3(.72,.70,.66),spr*nah),gl);
   c=mix(c,c*.6,kasten(q-vec2(0.,g.y-.09),vec2(g.x,.09),fw)*nah); /* Sturzschatten */
   if(z<uAnteil&&!tuer)leucht=vec3(1.,.66,.30)*gl*uNacht*(.55+.6*zf(vec3(reihe,sp,3.)));}
 }else if(stil>1.5&&stil<2.5&&H>7.){float n=max(1.,floor(W/4.6)),B=W/n,x=(fract(u/B)-.5)*B,y=h-min(H*.55,H-3.2);float hg=min(H*.26,4.2);float bog=hg-max(0.,abs(x)-0.)*abs(x)*1.1;float f=kante(.62-abs(x),fw.x)*kante(bog-y,fw.y)*kante(y+hg,fw.y),r=kante(.85-abs(x),fw.x)*kante(bog+.25-y,fw.y)*kante(y+hg+.2,fw.y);c=mix(c,c*1.13,r);c=mix(c,vec3(.07,.08,.11),f);leucht=vec3(1.,.6,.25)*f*uNacht*.6;c*=.96+.05*step(.5,fract(h*.9));}
}else if(art<2.5&&art>1.5){float t=fract(vP.z*2.6);float w=fwidth(vP.z*2.6);c*=mix(1.,.93+.10*t,1.-smoothstep(.3,.9,w));c*=.95+.10*zf(floor(vP*1.4));}
else if(art>2.5&&art<3.5)c*=.95+.08*zf(floor(vP*.8));
diffuseColor.rgb=c;}`).replace("#include <opaque_fragment>","outgoingLight+=leucht;\n#include <opaque_fragment>");};
 const mesh=new THREE.Mesh(g,mat);mesh.castShadow=mesh.receiveShadow=true;const sz=new THREE.Scene();sz.add(mesh);
 // Boden: aus den Fusspunkten der Häuser gemittelt (nur für die Vorschau)
 const S=140,L=1700,pg=new THREE.PlaneGeometry(L,L,S,S),pp=pg.attributes.position,pc=new Float32Array(pp.count*3);const fluss=[[118,830],[105,640],[98,480],[92,400],[96,300],[92,190],[84,70],[74,-60],[76,-230],[80,-411],[62,-560],[-5,-700],[-95,-850]],br=[95,75,62,58,55,50,50,48,50,55,60,55,50];
 const fl=(x,y)=>{let b=1e9;for(let i=1;i<fluss.length;i++){const[a0,a1]=fluss[i-1],[b0,b1]=fluss[i],dx=b0-a0,dy=b1-a1,t=Math.max(0,Math.min(1,((x-a0)*dx+(y-a1)*dy)/(dx*dx+dy*dy))),d=Math.hypot(x-a0-dx*t,y-a1-dy*t)-(br[i-1]+(br[i]-br[i-1])*t)/2;b=Math.min(b,d);}return b;};
 const hoch=(x,y)=>{let s=0,w=0;for(const h of G){if(h.z<300)continue;const d=(h.x-x)**2+(h.y-y)**2;if(d<90000){const q=1/(d+300)**1.5;s+=q*h.z;w+=q;}}return w?s/w:408;};
 for(let i=0;i<pp.count;i++){const x=pp.getX(i),y=pp.getY(i);pp.setZ(i,hoch(x,y)-.3);const c=hexLin("#cfc9bc");pc.set(c,i*3);}
 pg.setAttribute("color",new THREE.BufferAttribute(pc,3));pg.computeVertexNormals();const bm=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});bm.onBeforeCompile=sh=>{sh.fragmentShader=sh.fragmentShader.replace("#include <normal_fragment_begin>",THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0","1.0"));};const boden=new THREE.Mesh(pg,bm);boden.receiveShadow=true;sz.add(boden);
 // Limmat
 const wp=[],wi=[];fluss.forEach(([x,y],i)=>{const a=fluss[Math.max(0,i-1)],b=fluss[Math.min(fluss.length-1,i+1)],l=Math.hypot(b[0]-a[0],b[1]-a[1]),nx=-(b[1]-a[1])/l,ny=(b[0]-a[0])/l,w=br[i]/2;const z=Math.max(406.5,hoch(x,y)+.6);wp.push(x+nx*w,y+ny*w,z,x-nx*w,y-ny*w,z);if(i){const k=i*2;wi.push(k-2,k-1,k,k-1,k+1,k);}});
 const wg=new THREE.BufferGeometry();wg.setAttribute("position",new THREE.Float32BufferAttribute(wp,3));wg.setIndex(wi);wg.computeVertexNormals();const wm=new THREE.Mesh(wg,new THREE.MeshBasicMaterial({color:0x5f97ad,side:THREE.DoubleSide}));sz.add(wm);
 const him=new THREE.HemisphereLight(0xffffff,0x7d8a96,1.7);him.position.set(0,0,1);sz.add(him);const so=new THREE.DirectionalLight(0xffffff,1.5);sz.add(so,so.target);so.castShadow=true;so.shadow.mapSize.set(4096,4096);so.shadow.bias=-.0006;so.shadow.normalBias=.25;
 const r=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(innerWidth,innerHeight);document.body.appendChild(r.domElement);r.shadowMap.enabled=true;r.shadowMap.type=THREE.PCFSoftShadowMap;
 const cam=new THREE.PerspectiveCamera(36,innerWidth/innerHeight,2,6000);
 window.bild=o=>{const n=o.nacht;U.uNacht.value=n?1.1:0;him.color.set(o.hc||"#cfe0ff");him.groundColor.set(o.hb||"#a89a86");him.intensity=o.hi??1.5;so.color.set(o.sc||"#fff1d8");so.intensity=o.si??2.6;sz.background=new THREE.Color(o.bg||"#bfd8ea");sz.fog=new THREE.Fog(o.bg||"#bfd8ea",o.f0||700,o.f1||2600);wm.material.color.set(o.w||"#5f97ad");
  const[zx,zy,zz]=o.ziel,R=Math.PI/180,a=o.ri*R,ne=o.ne*R;cam.up.set(0,0,1);cam.position.set(zx-Math.sin(a)*Math.cos(ne)*o.d,zy+Math.cos(a)*Math.cos(ne)*o.d,zz+Math.sin(ne)*o.d);cam.lookAt(zx,zy,zz);
  /* y zeigt nach Süden: Bild spiegeln */cam.updateProjectionMatrix();cam.projectionMatrix.elements[0]*=-1;cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  const sa=(o.sa??235)*R,se=(o.se??38)*R;so.target.position.set(zx,zy,zz);so.position.set(zx+Math.sin(sa)*Math.cos(se)*900,zy-Math.cos(sa)*Math.cos(se)*900,zz+Math.sin(se)*900);const c=so.shadow.camera,b=o.sb||420;c.left=-b;c.right=b;c.top=b;c.bottom=-b;c.near=50;c.far=2200;c.updateProjectionMatrix();r.shadowMap.needsUpdate=true;r.render(sz,cam);return r.info.render.triangles;};
 window.bereit=true;}
start();
