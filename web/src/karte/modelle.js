// 3D-Zugmodelle: jede Baureihe ist ein Parametersatz (Masse, Form der Front, Fenster, Türen, Bemalung).
// bauWagen() erzeugt daraus die Geometrie eines Wagens (three.js BufferGeometry, Farbe je Fläche).
// Koordinaten eines Wagens: x längs (vorne = +x), y quer (links = +y), z hoch; Ursprung Wagenmitte auf Schienenoberkante; Meter.
const ZM=(()=>{
const hex=h=>{const n=parseInt(h.slice(1),16);return [(n>>16&255)/255,(n>>8&255)/255,(n&255)/255]};
const lin=c=>c.map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));   // three.js rechnet in linearen Farben
const FARBE={};const F=h=>FARBE[h]||(FARBE[h]=lin(hex(h)));

// ---- Grundbausteine: Dreiecke sammeln ----
function Puffer(){this.p=[];this.n=[];this.c=[]}
Puffer.prototype.dreieck=function(a,b,c,na,nb,nc,col){this.p.push(...a,...b,...c);this.n.push(...na,...nb,...nc);for(let i=0;i<3;i++)this.c.push(...col)};
Puffer.prototype.viereck=function(a,b,c,d,na,nb,nc,nd,col){this.dreieck(a,b,c,na,nb,nc,col);this.dreieck(a,c,d,na,nc,nd,col)};
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],kreuz=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=v=>{const l=Math.hypot(v[0],v[1],v[2])||1;return [v[0]/l,v[1]/l,v[2]/l]};
// Quader (achsenparallel), optional nur sichtbare Seiten
Puffer.prototype.kiste=function(x0,x1,y0,y1,z0,z1,col,ohneBoden=true){const P=(x,y,z)=>[x,y,z];
  const s=[[[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1],[1,0,0]],[[x0,y1,z0],[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[-1,0,0]],
    [[x0,y1,z0],[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[0,1,0]],[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],[0,-1,0]],
    [[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[0,0,1]]];
  if(!ohneBoden)s.push([[x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[x1,y0,z0],[0,0,-1]]);
  for(const [a,b,c,d,n] of s)this.viereck(a,b,c,d,n,n,n,n,F(col))};
// schräger Stab von A nach B (Stromabnehmer), quadratischer Querschnitt d
Puffer.prototype.stab=function(A,B,d,col){const r=norm(sub(B,A));let u=Math.abs(r[2])<.9?norm(kreuz(r,[0,0,1])):norm(kreuz(r,[1,0,0]));const v=kreuz(r,u);
  const ec=(P,s,t)=>[P[0]+(u[0]*s+v[0]*t)*d/2,P[1]+(u[1]*s+v[1]*t)*d/2,P[2]+(u[2]*s+v[2]*t)*d/2];
  const k=[[1,1],[-1,1],[-1,-1],[1,-1]];for(let i=0;i<4;i++){const [s0,t0]=k[i],[s1,t1]=k[(i+1)%4];const n=norm([u[0]*(s0+s1)+v[0]*(t0+t1),u[1]*(s0+s1)+v[1]*(t0+t1),u[2]*(s0+s1)+v[2]*(t0+t1)]);
    this.viereck(ec(A,s0,t0),ec(B,s0,t0),ec(B,s1,t1),ec(A,s1,t1),n,n,n,n,F(col))}};

// ---- Querschnitt (halbe Seite, von unten Mitte über die Seitenwand zum Dach Mitte) ----
// Punkte an allen Farbgrenzen (zKanten), damit Bänder scharf sind
function profil(T,zKanten,schritt=.5){const w=T.b/2,z0=T.boden,zt=T.hoehe,rU=.22,rD=Math.min(T.dachR||.6,w*.5),kr=.12,ze=zt-rD-kr,P=[];
  P.push([0,z0],[w-rU,z0]);
  for(const g of [-60,-30])P.push([w-rU+rU*Math.cos(g*Math.PI/180),z0+rU+rU*Math.sin(g*Math.PI/180)]);
  const za=z0+rU,mitte=[za,ze,...zKanten.filter(z=>z>za+.02&&z<ze-.02)];for(let z=za+schritt;z<ze;z+=schritt)if(!mitte.some(q=>Math.abs(q-z)<schritt*.24))mitte.push(z);
  mitte.sort((a,b)=>a-b);for(const z of mitte)P.push([w,z]);
  for(const g of [18,36,54,72])P.push([w-rD+rD*Math.cos(g*Math.PI/180),ze+rD*Math.sin(g*Math.PI/180)]);
  const ys=w-rD,zs=ze+rD;for(let i=1;i<=3;i++){const t=i/3;P.push([ys*(1-t),zs+kr*Math.sin(t*Math.PI/2)])}
  return P}

// ---- Wagenkasten ----
// W: {L (Kastenlänge), kabV, kabH (Führerstand vorne/hinten), T (Baureihe), rolle}
function kasten(B,W){const T=W.T,L=W.L,lv=T.lack,fein=W.fein;
  const zK=[...(lv.baender||[]).flatMap(b=>[b.z0,b.z1]),...(lv.fenster||[]).flatMap(f=>fein?[f.z0-RAHMEN,f.z0,f.z1,f.z1+RAHMEN]:[f.z0,f.z1]),
    ...(fein&&W.k==="1"&&lv.erste&&lv.fenster&&lv.fenster.length?[lv.fenster[lv.fenster.length-1].z1+.12,lv.fenster[lv.fenster.length-1].z1+.27]:[]),lv.dachZ||0,T.front&&T.front.scheibe?T.front.scheibe[0]:0,T.front&&T.front.scheibe?T.front.scheibe[1]:0].filter(Boolean);
  const Pr=profil(T,zK,fein?.18:.5),nP=Pr.length,fr=T.front||{art:"flach",len:.5};
  // Schnitte längs: gleichmässig + Kanten von Türen/Fenstern
  const Ln=fr.len,xs=new Set();const x0=-L/2,x1=L/2;
  const kanten=[];(W.tueren||[]).forEach(t=>{kanten.push(t-T.tuerB/2,t+T.tuerB/2);if(fein)kanten.push(t-T.tuerB/2-FUGE,t+T.tuerB/2+FUGE,t-FUGE/2,t+FUGE/2)});
  const aV=W.kabV?x1-Ln:x1,aH=W.kabH?x0+Ln:x0;
  for(let x=aH;x<=aV+1e-6;x+=Math.max(.6,(aV-aH)/Math.ceil((aV-aH)/1.2)))xs.add(+x.toFixed(3));xs.add(+aV.toFixed(3));
  kanten.forEach(x=>{if(x>aH+.05&&x<aV-.05)xs.add(+x.toFixed(3))});
  const teil=T.fensterTeilung||(fein&&W.rolle!=="lok"?T.saeulen||2.4:0);
  if(teil)for(let x=aH+teil/2;x<aV;x+=teil){xs.add(+(x-.12).toFixed(3));xs.add(+(x+.12).toFixed(3))}
  let mid=[...xs].sort((a,b)=>a-b).map(x=>({x,t:1,e:0}));
  // Nase: t=0 Spitze … t=1 voller Querschnitt
  const nN=fr.art==="flach"?4:fein?34:18,nase=e=>{const r=[];for(let i=0;i<=nN;i++){const t=i/nN;r.push({t:Math.pow(t,fr.art==="flach"?1:1.25),e})}return r};
  let sl=[];if(W.kabH)sl.push(...nase(-1).slice(0,-1));else sl.push({x:x0,t:1,e:0,ende:-1});
  sl.push(...mid.filter(s=>s.x>(W.kabH?aH-1e-6:x0+.01)&&s.x<(W.kabV?aV+1e-6:x1-.01)));
  if(W.kabV)sl.push(...nase(1).reverse().slice(1));else sl.push({x:x1,t:1,e:0,ende:1});
  if(!W.kabH&&sl[1]&&sl[1].x<=x0)sl.splice(1,1);
  // Lage eines Profilpunkts in einem Schnitt
  const zf0=fr.scheibe?fr.scheibe[0]:T.hoehe*.55;
  const pos=(s,[py,pz])=>{if(!s.e)return [s.x,py,pz];
    const t=s.t,u=Ln*t,hu=Math.max(0,(pz-zf0)/(T.hoehe-zf0));   // hu: 0 unten … 1 oben
    const fw=fr.breiteSpitze+(1-fr.breiteSpitze)*Math.sqrt(t),schr=(fr.schraeg||0)*hu*hu*(1-t)+(fr.unten||0)*(1-Math.min(1,(pz-T.boden)/.8))*(1-t);
    const zz=T.boden+(pz-T.boden)*(fr.hoeheSpitze+(1-fr.hoeheSpitze)*Math.sqrt(t));
    return [s.e*(L/2-u-schr),py*fw,zz]};
  // Gitter beider Seiten (rechts: y gespiegelt)
  const G=sl.map(s=>{const r=Pr.map(p=>pos(s,p));const l=Pr.map(p=>pos(s,[-p[0],p[1]]));return {s,r,l}});
  const nrm=(Gi,j,seite)=>{const A=G[Math.max(0,Gi-1)][seite],Bq=G[Math.min(G.length-1,Gi+1)][seite];const S=G[Gi][seite];
    const tx=sub(Bq[j],A[j]),tz=sub(S[Math.min(nP-1,j+1)],S[Math.max(0,j-1)]);let n=norm(seite==="r"?kreuz(tz,tx):kreuz(tx,tz));
    if(n[0]===0&&n[1]===0&&n[2]===0)n=[0,0,1];return n};
  const N={r:G.map((g,i)=>g.r.map((_,j)=>nrm(i,j,"r"))),l:G.map((g,i)=>g.l.map((_,j)=>nrm(i,j,"l")))};
  const farbe=(i,j,seite)=>{const a=G[i][seite][j],b=G[i+1][seite][j+1],xm=(a[0]+b[0])/2,zm=(a[2]+b[2])/2;
    const s0=G[i].s,s1=G[i+1].s,inNase=(s0.e&&s0.t<1)||(s1.e&&s1.t<1),tm=inNase?((s0.e?s0.t:1)+(s1.e?s1.t:1))/2:1;
    const py=(Pr[j][0]+Pr[j+1][0])/2,dach=py<T.b/2-.15&&Pr[j][1]>T.hoehe-.6;
    return F(lack(T,W,{x:xm,z:zm,pz:(Pr[j][1]+Pr[j+1][1])/2,nase:inNase?tm:1,e:s0.e||s1.e,dach,unten:Pr[j][1]<=T.boden+.01&&Pr[j+1][1]<=T.boden+.01}))};
  for(let i=0;i<G.length-1;i++)for(let j=0;j<nP-1;j++){
    const R=G[i].r,R2=G[i+1].r,Lq=G[i].l,L2=G[i+1].l;
    B.viereck(R[j],R2[j],R2[j+1],R[j+1],N.r[i][j],N.r[i+1][j],N.r[i+1][j+1],N.r[i][j+1],farbe(i,j,"r"));
    B.viereck(Lq[j],Lq[j+1],L2[j+1],L2[j],N.l[i][j],N.l[i][j+1],N.l[i+1][j+1],N.l[i+1][j],farbe(i,j,"l"))}
  // Stirnflächen: Spitze der Nase bzw. flaches Wagenende
  for(const [k,e] of [[0,-1],[G.length-1,1]]){const g=G[k];const c=[e*Math.abs(g.r[0][0]),0,(T.boden+T.hoehe)/2];const n=[e,0,0];
    if(fein&&g.s.e){// fein: Querstreifen zwischen linkem und rechtem Rand je Profilhöhe, bemalt wie die Nase (Scheibe läuft über die Spitze)
      for(let j=0;j<nP-1;j++){const zm=(g.r[j][2]+g.r[j+1][2])/2,col=F(lack(T,W,{x:g.r[j][0],z:zm,pz:(Pr[j][1]+Pr[j+1][1])/2,nase:0,e}));
        const nn=norm(kreuz(sub(g.r[j+1],g.r[j]),sub(g.l[j],g.r[j]))),nq=nn[0]*e<0?nn.map(v=>-v):nn;
        if(e>0)B.viereck(g.r[j],g.r[j+1],g.l[j+1],g.l[j],nq,nq,nq,nq,col);else B.viereck(g.r[j],g.l[j],g.l[j+1],g.r[j+1],nq,nq,nq,nq,col)}
      continue}
    const col=F(g.s.e?(lv.front||lv.grund):(lv.ende||"#3a3d40"));
    for(let j=0;j<nP-1;j++){if(e>0){B.dreieck(c,g.r[j],g.r[j+1],n,n,n,col);B.dreieck(c,g.l[j+1],g.l[j],n,n,n,col)}else{B.dreieck(c,g.r[j+1],g.r[j],n,n,n,col);B.dreieck(c,g.l[j],g.l[j+1],n,n,n,col)}}}
  // Übergang (Faltenbalg) an Enden ohne Führerstand
  for(const e of [-1,1]){if((e>0&&W.kabV)||(e<0&&W.kabH))continue;const xa=e*L/2,xb=e*(L/2+(W.spalt||.3)/2+.02);
    if(!fein){B.kiste(Math.min(xa,xb),Math.max(xa,xb),-T.b*.36,T.b*.36,T.boden+.15,T.hoehe-.35,"#26292c");continue}
    // fein: gerippter Balg mit Rahmen, bei Wagen mit Puffern zusätzlich Puffer und Kupplung
    const n=Math.max(3,Math.round(Math.abs(xb-xa)/.07)),bb=T.b*.72,z0=T.boden+.12,z1=T.hoehe-.3;
    B.kiste(Math.min(xa,xa+e*.06),Math.max(xa,xa+e*.06),-bb/2-.06,bb/2+.06,z0-.06,z1+.06,"#3a3e42");
    for(let i=0;i<n;i++){const u0=xa+e*(.06+i*(Math.abs(xb-xa)-.06)/n),u1=xa+e*(.06+(i+1)*(Math.abs(xb-xa)-.06)/n),einz=i%2?.04:0;
      B.kiste(Math.min(u0,u1),Math.max(u0,u1),-bb/2+einz,bb/2-einz,z0+einz,z1-einz,i%2?"#24272a":"#33373b")}
    if(T.puffer)puffer(B,T,xa,e)}
  if(!fein)return;
  // ---- Front: Scheinwerfer, Zielanzeige, Scheibenwischer, Kupplung, Schürze ----
  for(const e of [-1,1]){if(!((e>0&&W.kabV)||(e<0&&W.kabH)))continue;
    const w=T.b/2,auf=(t,py,pz,d=.04)=>{const p=pos({t,e},[py,pz]);return [p[0]+e*d,p[1],p[2]]};
    const zs=fr.scheibe?fr.scheibe[0]:T.hoehe*.55,zo=fr.scheibe?fr.scheibe[1]:T.hoehe*.75,tl=0,bs=fr.breiteSpitze||.8;
    // Scheinwerfer: zwei Paare unter der Scheibe (leuchten nachts, Farbe in LICHT_FARBEN), dazu oben Mitte ein dritter
    const zl=Math.max(T.boden+.25,zs-(fr.art==="stromlinie"?.55:.45));
    for(const sy of [-1,1])for(const [dy,c] of [[.8,LAMPE],[.6,LAMPE]]){const p=auf(tl,sy*w*dy,zl);B.kiste(p[0]-.08,p[0]+.08,p[1]-.11,p[1]+.11,p[2]-.07,p[2]+.07,c)}
    if(zo+.25<T.hoehe-.2){const p=auf(0,0,zo+.15,.03);B.kiste(p[0]-.06,p[0]+.06,-.13,.13,p[2]-.06,p[2]+.06,LAMPE)}
    // Zielanzeige: dunkles Feld mit gelber Schrift-Andeutung oben in der Scheibe
    {const p=auf(0,0,zo-.2,.03),bw=w*bs*.75;B.kiste(p[0]-.05,p[0]+.05,-bw,bw,p[2]-.13,p[2]+.13,"#0d0f10");
      for(let i=0;i<5;i++){const y=-bw*.8+i*bw*.4;B.kiste(p[0]+e*.03-.03,p[0]+e*.03+.03,y-bw*.15,y+bw*.15,p[2]-.05,p[2]+.05,"#ffb31a")}}
    // Scheibenwischer: zwei Arme schräg auf der Scheibe
    for(const sy of [-1,1]){const a=auf(0,sy*w*.1,zs+.08,.05),b=auf(0,sy*w*.55,Math.min(zo-.4,zs+.7),.05);B.stab(a,b,.045,"#1a1c1e")}
    // Schürze / Schneepflug unter der Nase und Kupplung
    const tip=pos({t:0,e},[0,T.boden+.05]),xs0=tip[0];
    const xin=xs0-e*Math.min(1.4,fr.len*.4),bw=w*Math.min(.85,bs+.1);
    B.kiste(Math.min(xs0-e*.2,xin),Math.max(xs0-e*.2,xin),-bw,bw,.22,Math.max(.32,Math.min(T.boden,.85)),"#2d3134");
    if(T.puffer)puffer(B,T,xs0,e);
    else{B.kiste(Math.min(xs0,xs0+e*.35),Math.max(xs0,xs0+e*.35),-.2,.2,Math.max(.45,T.boden*.75),Math.max(.45,T.boden*.75)+.3,"#1e2124")}}
  // ---- Seiten: Trittbretter (hoher Boden), Schürze zwischen den Drehgestellen ----
  if(T.boden>.9)for(const t of W.tueren||[])for(const sy of [-1,1])B.kiste(t-T.tuerB/2,t+T.tuerB/2,sy>0?w0(T)-.02:-w0(T)-.18,sy>0?w0(T)+.18:-w0(T)+.02,T.boden-.3,T.boden-.2,"#3f4448");
  if(!T.tram&&W.rolle!=="lok"){const ab=T.dgAbstand||Math.min(L/2-2.6,L*.35),x0s=W.jakobs?-L/2+3.8:-ab+1.6,x1s=W.jakobs?L/2-3.8:ab-1.6;
    if(x1s-x0s>2){if(T.boden<.9){for(const sy of [-1,1])B.kiste(x0s,x1s,sy>0?w0(T)-.12:-w0(T)-.02,sy>0?w0(T)+.02:-w0(T)+.12,Math.min(.42,T.boden-.1),Math.max(.45,T.boden-.02),"#33373b")}
      else{// hoher Boden: Unterflurkästen mit Lücken statt durchgehender Schürze
        const m=(x0s+x1s)/2,l=Math.min(3.2,(x1s-x0s)/2-.4);for(const xm of [m-l/2-.3,m+l/2+.3])B.kiste(xm-l/2,xm+l/2,-w0(T)+.35,w0(T)-.35,.6,T.boden-.03,"#2c3033")}}}
}
const RAHMEN=.06,FUGE=.05,LAMPE="#fff2c8";
const w0=T=>T.b/2;
// Puffer und Schraubenkupplung an einem Wagenende (x = Ende, e = Richtung)
function puffer(B,T,x,e){const z=1.06;for(const sy of [-1,1]){walze(B,"x",x+e*.2,sy*.875,z,.19,.4,"#2a2d30");walze(B,"x",x+e*.43,sy*.875,z,.21,.06,"#4d5256")}
  B.kiste(Math.min(x,x+e*.35),Math.max(x,x+e*.35),-.09,.09,z-.12,z+.06,"#1e2124")}
// Walze mit Achse längs x oder y (Räder, Puffer, Isolatoren liegend)
function walze(B,ax,cx,cy,cz,r,l,col,n=12){for(let i=0;i<n;i++){const a=i/n*2*Math.PI,b=(i+1)/n*2*Math.PI;
  const P=(w,t)=>ax==="x"?[cx+t,cy+r*Math.cos(w),cz+r*Math.sin(w)]:[cx+r*Math.cos(w),cy+t,cz+r*Math.sin(w)];
  const N=w=>ax==="x"?[0,Math.cos(w),Math.sin(w)]:[Math.cos(w),0,Math.sin(w)];
  B.viereck(P(a,-l/2),P(b,-l/2),P(b,l/2),P(a,l/2),N(a),N(b),N(b),N(a),F(col));
  const d=ax==="x"?[1,0,0]:[0,1,0],c=ax==="x"?[cx+l/2,cy,cz]:[cx,cy+l/2,cz],c0=ax==="x"?[cx-l/2,cy,cz]:[cx,cy-l/2,cz];
  B.dreieck(c,P(a,l/2),P(b,l/2),d,d,d,F(col));B.dreieck(c0,P(b,-l/2),P(a,-l/2),d.map(v=>-v),d.map(v=>-v),d.map(v=>-v),F(col))}}

// ---- Bemalung: Farbe an einer Stelle ----
// o: {x, z, nase (0 Spitze … 1 voller Querschnitt), e (Ende ±1/0), dach, unten}
function lack(T,W,o){const lv=T.lack,z=o.z;
  if(o.unten)return lv.unten||"#2a2c2e";
  if((o.dach||z>=(lv.dachZ||T.hoehe-.25))&&o.nase>.8)return lv.dach||"#8b9094";
  if(o.nase<1&&T.front){const fr=T.front,zp=W.fein&&o.pz!=null?o.pz:z;   // fein: Profilhöhe → Grenzen laufen auf den Gitterlinien, nicht als Zacken
    if(fr.scheibe&&zp>=fr.scheibe[0]&&zp<=fr.scheibe[1]&&o.nase<(fr.scheibeT||.75))return lv.glas||"#1b2127";
    if(lv.nase)for(const b of lv.nase)if(zp>=b.z0&&zp<b.z1&&o.nase<=(b.t||1))return b.c}
  if(W.fein&&o.nase>=.98){for(const t of W.tueren||[]){const d=Math.abs(o.x-t);if((d>=T.tuerB/2&&d<T.tuerB/2+FUGE)||d<FUGE/2)if(z>=T.boden&&z<=(T.tuerH||T.boden+2.1)+.05)return "#3c4145"}
    if(W.k==="1"&&lv.erste&&lv.fenster&&lv.fenster.length){const f=lv.fenster[lv.fenster.length-1];if(z>=f.z1+.12&&z<f.z1+.27)return "#ffd200"}}
  for(const t of W.tueren||[])if(Math.abs(o.x-t)<T.tuerB/2){if(lv.tuerFenster&&z>=lv.tuerFenster[0]&&z<=lv.tuerFenster[1])return lv.glas||"#1b2127";
    if(z>=T.boden+.05&&z<=(T.tuerH||T.boden+2.1))return lv.tuer||lv.grund}
  if(W.rolle!=="lok"&&o.nase>=.98)for(const f of lv.fenster||[]){
    if(W.fein&&((z>=f.z0-RAHMEN&&z<f.z0)||(z>=f.z1&&z<f.z1+RAHMEN)))return lv.rahmen||"#4a5055";
    if(z>=f.z0&&z<f.z1){const teil=T.fensterTeilung||(W.fein?T.saeulen||2.4:0);
    if(teil){const p=((o.x%teil)+teil)%teil;if(p<.12||p>teil-.12)return lv.steg||(W.fein?"#2c3135":lv.glas)||"#1b2127"}
    return lv.glas||"#1b2127"}}
  for(const b of lv.baender||[])if(z>=b.z0&&z<b.z1)return b.c;
  return lv.grund}

// ---- Drehgestelle, Stromabnehmer, Dachaufbauten ----
function fahrwerk(B,W){const T=W.T,L=W.L,ab=T.dgAbstand||Math.min(L/2-2.6,L*.35);
  const dg=W.jakobs?[]:[ab,-ab];if(W.jakobs){if(W.jakobs.v)dg.push(L/2+(W.spalt||.3)/2);if(W.jakobs.h)dg.push(-L/2-(W.spalt||.3)/2);if(!W.jakobs.v)dg.push(L/2-2.4);if(!W.jakobs.h)dg.push(-L/2+2.4)}
  const s=T.spur||1.435,rr=T.rad||.46;
  if(!W.fein){for(const x of dg){B.kiste(x-1.3,x+1.3,-s/2-.18,s/2+.18,.3,Math.min(T.boden,.95),"#303336");
    for(const dx of [-.95,.95])for(const sy of [-1,1])B.kiste(x+dx-rr*.8,x+dx+rr*.8,sy*s/2-.08,sy*s/2+.08,.02,rr*1.6,"#1f2123")}return}
  // fein: runde Räder mit heller Lauffläche, Achslager, Rahmen aussen, Federn, Querträger
  const ach=T.tram?.85:.95,zr=Math.min(T.boden-.05,rr*2+.25);
  for(const x of dg){for(const dx of [-ach,ach]){for(const sy of [-1,1]){walze(B,"y",x+dx,sy*s/2,rr,rr,.12,"#2a2c2e",14);walze(B,"y",x+dx,sy*(s/2+.065),rr,rr*.55,.02,"#7d8286",10);
        B.kiste(x+dx-.17,x+dx+.17,sy>0?s/2+.1:-s/2-.36,sy>0?s/2+.36:-s/2-.1,rr-.14,rr+.16,"#3c4044");
}
      walze(B,"y",x+dx,0,rr,.08,s,"#25282a",8)}
    for(const sy of [-1,1]){B.kiste(x-ach-.3,x+ach+.3,sy>0?s/2+.2:-s/2-.34,sy>0?s/2+.34:-s/2-.2,rr+.12,Math.min(zr,rr+.48),"#2f3336");
      for(const dx of [-ach,ach])zylinder(B,x+dx*.55,sy*(s/2+.27),.08,Math.min(zr,rr+.48),Math.min(zr+.25,T.boden-.02),"#4a4f53",null,8)}
    B.kiste(x-.25,x+.25,-s/2-.2,s/2+.2,rr+.1,Math.min(zr,rr+.42),"#2a2d30")}}
function stromabnehmer(B,T,x,fein){const z=T.hoehe+.05,hz=z+1.1;
  if(fein){// Isolatoren, Grundrahmen, Unter-/Oberarm, Wippe mit Hörnern, Dachleitung
    for(const sx of [-.7,.7])for(const sy of [-.38,.38])zylinder(B,x+sx,sy,.07,z-.08,z+.18,"#d9d2c0","#d9d2c0",8);
    B.kiste(x-.85,x+.85,-.42,.42,z+.18,z+.28,"#4a4f53");
    for(const sy of [-.32,.32])B.stab([x-.65,sy,z+.28],[x+.3,sy*.75,z+.92],.06,"#3b3f43");
    B.stab([x+.3,-.24,z+.92],[x+.3,.24,z+.92],.05,"#3b3f43");
    for(const sy of [-.18,.18])B.stab([x+.3,sy,z+.92],[x-.25,sy*.3,hz],.045,"#3b3f43");
    B.stab([x-.3,-.75,hz+.05],[x-.3,.75,hz+.05],.06,"#2a2d30");B.stab([x-.15,-.75,hz+.05],[x-.15,.75,hz+.05],.04,"#8a8f93");
    for(const sy of [-1,1])B.stab([x-.22,sy*.75,hz+.05],[x-.22,sy*.98,hz-.12],.05,"#2a2d30");
    B.stab([x-.25,-.07,hz],[x-.25,.07,hz+.05],.06,"#3b3f43");
    B.stab([x+.85,0,z+.12],[x+3.2,0,z+.12],.05,"#c6c1b3");return}
  B.kiste(x-.9,x+.9,-.45,.45,z-.05,z+.25,"#55595d");
  B.stab([x-.7,-.35,z+.25],[x+.35,-.25,z+.95],.07,"#3b3f43");B.stab([x-.7,.35,z+.25],[x+.35,.25,z+.95],.07,"#3b3f43");
  B.stab([x+.35,0,z+.95],[x-.25,0,hz],.06,"#3b3f43");B.kiste(x-.35,x-.15,-.95,.95,hz,hz+.08,"#2a2d30")}
function dachKiste(B,T,x0,x1,b,h,col,fein){if(!fein){B.kiste(x0,x1,-b/2,b/2,T.hoehe-.08,T.hoehe+h,col||"#9aa0a4");return}
  // Klimagerät: Sockel, abgeschrägter Deckel, Lüftergitter
  const z=T.hoehe-.08;B.kiste(x0,x1,-b/2,b/2,z,z+h*.7,col||"#9aa0a4");B.kiste(x0+.12,x1-.12,-b/2+.12,b/2-.12,z+h*.7,z+h,"#b0b5b8");
  for(const dx of [.3,.7]){const xm=x0+(x1-x0)*dx;zylinder(B,xm,0,Math.min(.32,b*.2),z+h,z+h+.02,"#4d5256","#2e3235",12)}}

// ---- Baureihen ----
// Masse nach Fahrzeugdaten (Breite b, Höhe über Schiene, Wagenboden), Bemalung vereinfacht
const SBB_FV={erste:true,grund:"#eef0f1",dach:"#7d8387",unten:"#2b2e31",glas:"#16191c",tuer:"#e8eaeb",ende:"#33373a"};
const SBB_RV={erste:true,grund:"#f2f3f4",dach:"#80878c",unten:"#2b2e31",glas:"#16191c",tuer:"#c8102e",ende:"#33373a"};
const ROT="#d5001c";
const T={};
const def=(id,o)=>{T[id]=Object.assign({id,b:2.9,boden:1.05,hoehe:4.0,tuerB:1.3,spur:1.435},o);return T[id]};
// Fernverkehr SBB
def("giruno",{jak:true,name:"Giruno (RABe 501)",b:2.9,boden:.75,hoehe:4.15,front:{art:"stromlinie",len:6.5,breiteSpitze:0.3,hoeheSpitze:0.45,schraeg:2.2,unten:.6,scheibe:[2.1,3.25],scheibeT:.8},
  tuerB:1.0,lack:{...SBB_FV,fenster:[{z0:1.55,z1:2.75}],baender:[{z0:.75,z1:1.0,c:"#3a3e42"}],nase:[{z0:0,z1:1.3,c:ROT,t:.45}],tuerFenster:[1.9,2.75]},strom:true,typischL:[27.5,18.3,18.3,18.3,18.3,18.3,18.3,18.3,18.3,18.3,27.5]});
def("fvdosto",{name:"FV-Dosto (RABe 502)",b:2.8,boden:.6,hoehe:4.6,front:{art:"stromlinie",len:4.2,breiteSpitze:0.45,hoeheSpitze:0.6,schraeg:1.6,unten:.3,scheibe:[2.55,3.6],scheibeT:.8},
  tuerB:1.35,lack:{...SBB_FV,fenster:[{z0:1.05,z1:1.95},{z0:2.85,z1:3.75}],baender:[{z0:.6,z1:.85,c:"#3a3e42"}],nase:[{z0:0,z1:1.6,c:ROT,t:.5}],tuerFenster:[1.15,2.0]},strom:true,typischL:[26.8,25,25,25,25,25,25,26.8]});
def("ic2000",{puffer:true,name:"IC2000-Doppelstockwagen",b:2.8,boden:.55,hoehe:4.65,front:{art:"stumpf",len:2.6,breiteSpitze:.8,hoeheSpitze:.85,schraeg:1.2,unten:.2,scheibe:[2.9,3.7],scheibeT:.85},
  tuerB:1.3,lack:{...SBB_FV,fenster:[{z0:1.05,z1:1.9},{z0:2.85,z1:3.7}],baender:[{z0:.55,z1:.8,c:"#3a3e42"}],nase:[{z0:0,z1:2.6,c:ROT,t:.6}],tuerFenster:[1.15,2.0]},typischL:[26.8]});
def("ew4",{puffer:true,name:"Einheitswagen IV",b:2.83,boden:1.15,hoehe:4.03,front:{art:"stumpf",len:2,breiteSpitze:.82,hoeheSpitze:.85,schraeg:.9,scheibe:[2.5,3.2]},
  tuerB:1.1,fensterTeilung:2.3,lack:{...SBB_FV,fenster:[{z0:2.05,z1:3.0}],baender:[{z0:1.15,z1:1.4,c:"#3a3e42"}],nase:[{z0:0,z1:2.5,c:ROT,t:.6}],tuerFenster:[2.1,3.0]},typischL:[26.4]});
def("re460",{puffer:true,name:"Re 460",b:3.0,boden:1.2,hoehe:4.2,front:{art:"stromlinie",len:2.6,breiteSpitze:0.55,hoeheSpitze:0.7,schraeg:1.5,unten:.4,scheibe:[2.75,3.55],scheibeT:.85},
  lack:{grund:ROT,dach:"#5d6266",unten:"#2b2e31",glas:"#16191c",front:ROT,baender:[{z0:1.2,z1:1.45,c:"#2b2e31"}],fenster:[]},rolle:"lok",strom:2,typischL:[18.5]});
def("icn",{name:"ICN (RABDe 500)",b:2.83,boden:1.15,hoehe:4.0,front:{art:"stromlinie",len:4.5,breiteSpitze:0.35,hoeheSpitze:0.5,schraeg:1.6,unten:.5,scheibe:[2.3,3.3],scheibeT:.8},
  tuerB:1.1,lack:{...SBB_FV,fenster:[{z0:2.05,z1:3.0}],baender:[{z0:1.15,z1:1.4,c:"#3a3e42"}],nase:[{z0:0,z1:1.8,c:ROT,t:.5}],tuerFenster:[2.1,3.0]},strom:true,typischL:[27.1,24.7,24.7,24.7,24.7,24.7,27.1]});
def("astoro",{name:"Astoro (RABe 503)",b:2.8,boden:1.15,hoehe:4.05,front:{art:"stromlinie",len:6,breiteSpitze:0.25,hoeheSpitze:0.4,schraeg:2.5,unten:.8,scheibe:[2.3,3.3],scheibeT:.8},
  tuerB:1.0,lack:{...SBB_FV,fenster:[{z0:2.0,z1:2.95}],baender:[{z0:1.15,z1:1.4,c:"#3a3e42"}],nase:[{z0:0,z1:2.0,c:ROT,t:.55}],tuerFenster:[2.05,2.95]},strom:true,typischL:[27.7,25.9,25.9,25.9,25.9,25.9,27.7]});
// Regionalverkehr SBB
def("dosto_rv",{name:"Dosto RV (KISS RABe 511/512)",b:2.8,boden:.6,hoehe:4.6,front:{art:"stromlinie",len:3.6,breiteSpitze:0.48,hoeheSpitze:0.62,schraeg:1.5,unten:.3,scheibe:[2.5,3.6],scheibeT:.8},
  tuerB:1.4,lack:{...SBB_RV,fenster:[{z0:1.05,z1:1.95},{z0:2.85,z1:3.75}],baender:[{z0:.6,z1:.85,c:"#3a3e42"}],nase:[{z0:0,z1:1.6,c:ROT,t:.5}],tuerFenster:[1.15,2.0]},strom:true,typischL:[26.2,25,25,26.2]});
def("dtz",{name:"DTZ (RABe 514)",b:2.8,boden:.6,hoehe:4.6,front:{art:"stromlinie",len:3.4,breiteSpitze:0.5,hoeheSpitze:0.65,schraeg:1.4,unten:.3,scheibe:[2.5,3.6],scheibeT:.8},
  tuerB:1.4,lack:{...SBB_RV,tuer:"#2f3b8f",fenster:[{z0:1.05,z1:1.95},{z0:2.85,z1:3.75}],baender:[{z0:.6,z1:.85,c:"#3a3e42"}],nase:[{z0:0,z1:1.6,c:"#2f3b8f",t:.5}],tuerFenster:[1.15,2.0]},strom:true,typischL:[25.7,24.6,24.6,25.7]});
def("flirt",{jak:true,name:"FLIRT",b:2.88,boden:.6,hoehe:4.15,front:{art:"stromlinie",len:3.0,breiteSpitze:0.5,hoeheSpitze:0.65,schraeg:1.3,unten:.35,scheibe:[2.0,3.3],scheibeT:.8},
  tuerB:1.3,lack:{...SBB_RV,fenster:[{z0:1.45,z1:2.6}],baender:[{z0:.6,z1:.85,c:"#3a3e42"}],nase:[{z0:0,z1:1.3,c:ROT,t:.5}],tuerFenster:[1.45,2.6]},strom:true,typischL:[19.5,15.5,15.5,19.5]});
def("gtw",{jak:true,name:"GTW",b:2.95,boden:.6,hoehe:3.95,front:{art:"stumpf",len:1.8,breiteSpitze:.75,hoeheSpitze:.82,schraeg:.9,unten:.2,scheibe:[1.9,3.1],scheibeT:.85},
  tuerB:1.3,lack:{...SBB_RV,fenster:[{z0:1.45,z1:2.55}],baender:[{z0:.6,z1:.85,c:"#3a3e42"}],nase:[{z0:0,z1:1.3,c:ROT,t:.55}],tuerFenster:[1.45,2.55]},typischL:[17.2,5,17.2]});
def("domino",{name:"Domino / NPZ (RBDe 560)",b:2.82,boden:1.15,hoehe:4.0,front:{art:"stumpf",len:2.2,breiteSpitze:.82,hoeheSpitze:.86,schraeg:.9,unten:.2,scheibe:[2.35,3.2],scheibeT:.85},
  tuerB:1.3,fensterTeilung:2.0,lack:{...SBB_RV,fenster:[{z0:2.05,z1:2.95}],baender:[{z0:1.15,z1:1.4,c:"#3a3e42"}],nase:[{z0:0,z1:2.3,c:ROT,t:.6}],tuerFenster:[2.1,2.95]},strom:true,typischL:[25,24.5,25]});
def("mutz",{name:"MUTZ (BLS RABe 515)",b:2.8,boden:.6,hoehe:4.6,front:{art:"stromlinie",len:3.4,breiteSpitze:0.48,hoeheSpitze:0.62,schraeg:1.5,unten:.3,scheibe:[2.5,3.6],scheibeT:.8},
  tuerB:1.4,lack:{grund:"#e9ecec",dach:"#80878c",unten:"#2b2e31",glas:"#16191c",tuer:"#79b928",ende:"#33373a",fenster:[{z0:1.05,z1:1.95},{z0:2.85,z1:3.75}],baender:[{z0:.6,z1:.85,c:"#3f4448"}],nase:[{z0:0,z1:4.7,c:"#79b928",t:.35}],tuerFenster:[1.15,2.0]},strom:true,typischL:[26.2,25,25,26.2]});
def("bls_flirt",{jak:true,name:"BLS FLIRT/NINA",b:2.88,boden:.6,hoehe:4.15,front:{art:"stromlinie",len:3.0,breiteSpitze:0.5,hoeheSpitze:0.65,schraeg:1.3,unten:.35,scheibe:[2.0,3.3],scheibeT:.8},
  tuerB:1.3,lack:{grund:"#e9ecec",dach:"#80878c",unten:"#2b2e31",glas:"#16191c",tuer:"#79b928",ende:"#33373a",fenster:[{z0:1.45,z1:2.6}],baender:[{z0:.6,z1:.85,c:"#3f4448"}],nase:[{z0:0,z1:4.2,c:"#79b928",t:.35}],tuerFenster:[1.45,2.6]},strom:true,typischL:[19.5,15.5,15.5,19.5]});
def("traverso",{jak:true,name:"Traverso (SOB RABe 526)",b:2.88,boden:.6,hoehe:4.15,front:{art:"stromlinie",len:3.0,breiteSpitze:0.5,hoeheSpitze:0.65,schraeg:1.3,unten:.35,scheibe:[2.0,3.3],scheibeT:.8},
  tuerB:1.3,lack:{grund:"#4a2e22",dach:"#6b6f72",unten:"#2b2e31",glas:"#16191c",tuer:"#b9b1a8",ende:"#33373a",fenster:[{z0:1.45,z1:2.6}],baender:[{z0:.6,z1:.85,c:"#2f2420"}],nase:[{z0:0,z1:4.2,c:"#4a2e22",t:1}],tuerFenster:[1.45,2.6]},strom:true,typischL:[19.5,15.5,15.5,15.5,15.5,15.5,15.5,19.5]});
def("thurbo",{jak:true,name:"Thurbo GTW",b:2.95,boden:.6,hoehe:3.95,front:{art:"stumpf",len:1.8,breiteSpitze:.75,hoeheSpitze:.82,schraeg:.9,unten:.2,scheibe:[1.9,3.1],scheibeT:.85},
  tuerB:1.3,lack:{grund:"#e9eaeb",dach:"#80878c",unten:"#2b2e31",glas:"#16191c",tuer:"#6a6b6d",ende:"#33373a",fenster:[{z0:1.45,z1:2.55}],baender:[{z0:.6,z1:1.1,c:"#6a6b6d"}],nase:[{z0:0,z1:3.2,c:"#e3001b",t:.4}],tuerFenster:[1.45,2.55]},typischL:[17.2,5,17.2]});
// Meterspur
const RHB={grund:"#c4161c",dach:"#6b7074",unten:"#2b2e31",glas:"#16191c",tuer:"#c4161c",ende:"#33373a"};
def("allegra",{jak:true,name:"Allegra (RhB ABe 8/12)",b:2.65,boden:.6,hoehe:3.7,spur:1.0,rad:.37,front:{art:"stumpf",len:2.0,breiteSpitze:.72,hoeheSpitze:.8,schraeg:.9,unten:.2,scheibe:[1.8,2.8],scheibeT:.85},
  tuerB:1.2,lack:{...RHB,fenster:[{z0:1.3,z1:2.4}],baender:[{z0:.6,z1:.85,c:"#2b2e31"}],tuerFenster:[1.3,2.4]},strom:true,typischL:[17.5,14,17.5]});
def("rhb_wagen",{puffer:true,name:"RhB-Wagen",b:2.65,boden:1.0,hoehe:3.6,spur:1.0,rad:.37,front:{art:"stumpf",len:1.5,breiteSpitze:.8,hoeheSpitze:.86,schraeg:.6,scheibe:[2.0,2.8]},
  tuerB:1.0,fensterTeilung:1.8,lack:{...RHB,fenster:[{z0:1.85,z1:2.75}],baender:[{z0:1.0,z1:1.2,c:"#2b2e31"}],tuerFenster:[1.9,2.75]},typischL:[18.5]});
def("rhb_lok",{puffer:true,name:"RhB Ge 4/4",b:2.65,boden:1.05,hoehe:3.7,spur:1.0,rad:.45,front:{art:"stumpf",len:1.8,breiteSpitze:.72,hoeheSpitze:.82,schraeg:1.0,unten:.3,scheibe:[2.3,3.0],scheibeT:.85},
  lack:{...RHB,front:"#c4161c",baender:[{z0:1.05,z1:1.25,c:"#2b2e31"}],fenster:[]},rolle:"lok",strom:2,typischL:[16]});
def("zb",{jak:true,name:"zb ADLER/FINK",b:2.65,boden:.6,hoehe:3.75,spur:1.0,rad:.37,front:{art:"stromlinie",len:2.6,breiteSpitze:0.5,hoeheSpitze:0.62,schraeg:1.2,unten:.3,scheibe:[1.8,2.85],scheibeT:.8},
  tuerB:1.2,lack:{grund:"#eceeee",dach:"#80878c",unten:"#2b2e31",glas:"#16191c",tuer:"#ad1a2b",ende:"#33373a",fenster:[{z0:1.3,z1:2.4}],baender:[{z0:.6,z1:.85,c:"#ad1a2b"}],nase:[{z0:0,z1:3.8,c:"#ad1a2b",t:.3}],tuerFenster:[1.3,2.4]},strom:true,typischL:[17.6,14.2,14.2,14.2,17.6]});
def("schmalspur",{name:"Schmalspur-Triebzug",b:2.65,boden:.6,hoehe:3.7,spur:1.0,rad:.37,front:{art:"stumpf",len:2.0,breiteSpitze:.72,hoeheSpitze:.8,schraeg:.9,unten:.2,scheibe:[1.8,2.8],scheibeT:.85},
  tuerB:1.2,lack:{grund:"#eceeee",dach:"#80878c",unten:"#2b2e31",glas:"#16191c",tuer:"#e2001a",ende:"#33373a",fenster:[{z0:1.3,z1:2.4}],baender:[{z0:.6,z1:.85,c:"#e2001a"}],nase:[{z0:0,z1:3.8,c:"#e2001a",t:.3}],tuerFenster:[1.3,2.4]},strom:true,typischL:[17.5,14,17.5]});
// Ausland
def("tgv",{jak:true,name:"TGV Lyria",b:2.9,boden:1.1,hoehe:4.1,front:{art:"stromlinie",len:7,breiteSpitze:.3,hoeheSpitze:.45,schraeg:2.6,unten:1.2,scheibe:[2.3,3.3],scheibeT:.8},
  tuerB:.9,lack:{grund:"#efefef",dach:"#8a8f93",unten:"#2b2e31",glas:"#16191c",tuer:"#efefef",ende:"#33373a",fenster:[{z0:2.0,z1:2.9}],baender:[{z0:1.1,z1:1.5,c:"#b0003a"}],nase:[{z0:0,z1:4.2,c:"#b0003a",t:.2}],tuerFenster:[2.0,2.9]},strom:true,typischL:[22.2,21.8,18.7,18.7,18.7,18.7,18.7,18.7,21.8,22.2]});
def("ice",{name:"ICE",b:3.0,boden:1.1,hoehe:3.9,front:{art:"stromlinie",len:6,breiteSpitze:.4,hoeheSpitze:.5,schraeg:2.4,unten:1.0,scheibe:[2.2,3.2],scheibeT:.8},
  tuerB:.9,lack:{grund:"#f3f3f3",dach:"#9aa0a4",unten:"#2b2e31",glas:"#16191c",tuer:"#f3f3f3",ende:"#33373a",fenster:[{z0:1.85,z1:2.8}],baender:[{z0:1.1,z1:1.35,c:"#ec0016"}],tuerFenster:[1.9,2.8]},strom:true,typischL:[25.8,24.8,24.8,24.8,24.8,24.8,24.8,25.8]});
def("railjet",{puffer:true,name:"Railjet",b:2.9,boden:1.15,hoehe:4.05,front:{art:"stumpf",len:2.4,breiteSpitze:.8,hoeheSpitze:.85,schraeg:1.1,unten:.2,scheibe:[2.4,3.3],scheibeT:.85},
  tuerB:1.0,lack:{grund:"#8a1538",dach:"#7d8387",unten:"#2b2e31",glas:"#16191c",tuer:"#3c3f42",ende:"#33373a",fenster:[{z0:2.0,z1:2.95}],baender:[],tuerFenster:[2.0,2.95]},typischL:[26.5]});
// Trams und Metro (Niederflur, Gelenkwagen aus kurzen Modulen; Meterspur)
const TRAM=(id,name,lack,L,o={})=>def(id,Object.assign({name,b:2.4,boden:.35,hoehe:3.45,dachR:.3,spur:1.0,rad:.3,jak:true,tram:true,spalt:.15,strom:true,tuerB:1.3,fensterTeilung:1.5,
  front:{art:"stumpf",len:1.4,breiteSpitze:.78,hoeheSpitze:.9,schraeg:.8,unten:.3,scheibe:[.95,2.75],scheibeT:.85},
  lack:Object.assign({dach:"#c9cdd0",unten:"#2b2e31",glas:"#1d2328",ende:"#33373a",fenster:[{z0:1.05,z1:2.45}],tuerFenster:[.95,2.45]},lack,{steg:lack.steg||lack.grund}),typischL:L},o));
TRAM("tram_vbz","VBZ-Tram (Flexity/Cobra)",{grund:"#f3f4f6",tuer:"#0a59a8",baender:[{z0:.35,z1:.85,c:"#0a59a8"},{z0:2.6,z1:2.75,c:"#0a59a8"}],nase:[{z0:.35,z1:1.0,c:"#0a59a8",t:1}]},[6.4,5.4,7.2,5.4,7.2,5.4,6.4]);
TRAM("tram_cobra","VBZ Cobra",{grund:"#f3f4f6",tuer:"#0a59a8",baender:[{z0:.35,z1:.85,c:"#0a59a8"},{z0:2.6,z1:2.75,c:"#0a59a8"}],nase:[{z0:.35,z1:1.0,c:"#0a59a8",t:1}]},[8.2,6.4,6.6,6.4,8.2]);
TRAM("tram_bvb","BVB-Tram (Flexity)",{grund:"#1f8a3c",tuer:"#e9ecec",baender:[{z0:.35,z1:.7,c:"#156c2d"},{z0:2.6,z1:2.8,c:"#e9ecec"}]},[6.3,5.6,7.0,5.6,7.0,5.6,6.3],{b:2.3});
TRAM("tram_blt","BLT-Tram (Tango)",{grund:"#ffcf00",tuer:"#d0021b",baender:[{z0:.35,z1:.8,c:"#d0021b"}],nase:[{z0:.35,z1:1.0,c:"#d0021b",t:1}]},[9.5,6.3,9.3,6.3,9.5],{b:2.4,boden:.38});
TRAM("tram_bern","Bernmobil-Tram (Combino)",{grund:"#dc0018",tuer:"#e9ecec",baender:[{z0:.35,z1:.7,c:"#8f1018"},{z0:2.6,z1:2.8,c:"#e9ecec"}]},[7.3,5.7,6.2,5.7,6.2,5.7,7.3],{b:2.3});
TRAM("tram_tpg","TPG-Tram",{grund:"#eceeee",tuer:"#d6001c",baender:[{z0:.35,z1:.85,c:"#d6001c"}],nase:[{z0:.35,z1:1.0,c:"#d6001c",t:1}]},[8.0,6.0,8.0,6.0,8.0],{b:2.3});
TRAM("tram_lb","Limmattalbahn (Flexity)",{grund:"#f3f4f6",tuer:"#009aa6",baender:[{z0:.35,z1:.85,c:"#009aa6"}],nase:[{z0:.35,z1:1.0,c:"#009aa6",t:1}]},[6.4,5.4,7.2,5.4,7.2,5.4,6.4]);
TRAM("tram","Tram",{grund:"#eceeee",tuer:"#5b6670",baender:[{z0:.35,z1:.8,c:"#5b6670"}]},[7.5,6.0,7.5,6.0,7.5]);
TRAM("metro","Metro (m1/m2)",{grund:"#f1f2f3",tuer:"#e2001a",baender:[{z0:.35,z1:.9,c:"#e2001a"}],nase:[{z0:.35,z1:1.1,c:"#e2001a",t:1}]},[15.3,15.3],{b:2.45,hoehe:3.3,front:{art:"stromlinie",len:2.2,breiteSpitze:.6,hoeheSpitze:.75,schraeg:1.1,unten:.3,scheibe:[1.05,2.6],scheibeT:.85},jak:false,spalt:.3});
// Trams nach Unternehmen (GTFS agency_id)
const TRAM_AG={"3849":"tram_vbz","849":"tram_vbz","773":"tram_cobra","823":"tram_bvb","37":"tram_blt","827":"tram_bern","41":"tram_lb","151":"metro","881":"tram_tpg"};

// ---- Schiffe: Rumpf mit spitzem Bug, Deckhäuser mit Fenstern, Dampfer mit Schaufelradkästen und Kamin, Fähren mit Autodeck ----
// Ursprung = Wasserlinie Mitte; Länge L, Breite b (Rumpf), Freibord fb
function flaeche(B,P,col,innen){const n0=norm(kreuz(sub(P[1],P[0]),sub(P[2],P[0])));const m=P.reduce((a,q)=>[a[0]+q[0]/P.length,a[1]+q[1]/P.length,a[2]+q[2]/P.length],[0,0,0]);
  const n=(n0[0]*(m[0]-innen[0])+n0[1]*(m[1]-innen[1])+n0[2]*(m[2]-innen[2]))<0?[-n0[0],-n0[1],-n0[2]]:n0;
  if(P.length===3)B.dreieck(P[0],P[1],P[2],n,n,n,F(col));else B.viereck(P[0],P[1],P[2],P[3],n,n,n,n,F(col))}
function zylinder(B,cx,cy,r,z0,z1,col,deckel,n=12){for(let i=0;i<n;i++){const a=i/n*2*Math.PI,b=(i+1)/n*2*Math.PI,ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
  const na=[ca,sa,0],nb=[cb,sb,0];B.viereck([cx+r*ca,cy+r*sa,z0],[cx+r*cb,cy+r*sb,z0],[cx+r*cb,cy+r*sb,z1],[cx+r*ca,cy+r*sa,z1],na,nb,nb,na,F(col));
  if(deckel)B.dreieck([cx,cy,z1],[cx+r*ca,cy+r*sa,z1],[cx+r*cb,cy+r*sb,z1],[0,0,1],[0,0,1],[0,0,1],F(deckel))}}
function rumpf(B,S){const L=S.L,hb=S.b/2,N=32,fa=S.farben,X=[],Wd=[],Z=[];
  for(let i=0;i<=N;i++){const t=i/N;let w;
    if(S.art==="faehre"){const e=Math.min(t,1-t);w=hb*(e<.08?.55+.45*e/.08:1)}
    else if(t>.66){const u=(t-.66)/.34;w=hb*Math.sqrt(Math.max(0,1-u*u))}
    else if(t<.1)w=hb*(.7+.3*Math.sin(t/.1*Math.PI/2));else w=hb;
    X.push(-L/2+t*L);Wd.push(Math.max(w,.04));Z.push(S.fb+(S.art!=="faehre"&&t>.6?.8*((t-.6)/.4)**2:0))}
  for(let i=0;i<N;i++){const j=i+1,xa=X[i],xb=X[j],wa=Wd[i],wb=Wd[j],innen=[(xa+xb)/2,0,S.fb/2];
    const baender=[[()=>-.5,()=>.18,fa.boden],[()=>.18,k=>Z[k]-.5,fa.rumpf],[k=>Z[k]-.5,k=>Z[k],fa.streifen]];
    for(const sd of [1,-1])for(const [u,o,c] of baender)flaeche(B,[[xa,sd*wa,u(i)],[xb,sd*wb,u(j)],[xb,sd*wb,o(j)],[xa,sd*wa,o(i)]],c,innen);
    flaeche(B,[[xa,-wa,Z[i]],[xb,-wb,Z[j]],[xb,wb,Z[j]],[xa,wa,Z[i]]],fa.deck,[innen[0],0,-5]);
    // Reling (helle Brüstung) am Deckrand
    for(const sd of [1,-1])flaeche(B,[[xa,sd*(wa-.03),Z[i]],[xb,sd*(wb-.03),Z[j]],[xb,sd*(wb-.03),Z[j]+.95],[xa,sd*(wa-.03),Z[i]+.95]],fa.reling,innen)}
  const heck=k=>flaeche(B,[[X[k],-Wd[k],-.5],[X[k],Wd[k],-.5],[X[k],Wd[k],Z[k]],[X[k],-Wd[k],Z[k]]],fa.rumpf,[0,0,S.fb/2]);
  heck(0);if(S.art==="faehre")heck(N);return {X,Wd,Z}}
// Deckhaus mit Fensterband (einzelne Scheiben), Dach mit Überstand
function haus(B,x0,x1,b,z0,h,fa,fe,ohneDach){B.kiste(x0,x1,-b/2,b/2,z0,z0+h,fa.wand);
  if(fe){const f0=z0+fe[0],f1=z0+fe[1],tl=fe[2]||1.25,sp=fe[3]||.3;
    for(let x=x0+.5;x+tl<=x1-.3;x+=tl+sp){B.kiste(x,x+tl,b/2,b/2+.04,f0,f1,fa.glas);B.kiste(x,x+tl,-b/2-.04,-b/2,f0,f1,fa.glas)}
    B.kiste(x1,x1+.04,-b/2+.3,b/2-.3,f0,f1,fa.glas);B.kiste(x0-.04,x0,-b/2+.5,b/2-.5,f0,f1,fa.glas)}
  if(!ohneDach)B.kiste(x0-.3,x1+.3,-b/2-.3,b/2+.3,z0+h,z0+h+.18,fa.dach,false)}
function flagge(B,x,z){B.stab([x,0,z],[x,0,z+3.2],.07,"#d8d8d8");B.kiste(x-1.3,x-.05,-.02,.02,z+2.25,z+3.1,"#d52b1e",false);
  B.kiste(x-.83,x-.52,-.03,.03,z+2.45,z+2.9,"#ffffff",false);B.kiste(x-.9,x-.45,-.03,.03,z+2.6,z+2.75,"#ffffff",false)}
function bauSchiff(W){const S=W.T,L=W.L,hb=S.b/2,fa=S.farben,B=new Puffer();const R=rumpf(B,{...S,L});const fb=S.fb;
  if(S.art==="faehre"){
    const yh=hb*.42;B.kiste(-L*.3,L*.3,yh,hb-.15,fb,fb+2.6,fa.wand);   // Aufbau an der Seite
    for(let x=-L*.3+.6;x<L*.3-1.5;x+=1.6)B.kiste(x,x+1.2,yh-.04,yh,fb+1.1,fb+2.1,fa.glas);
    B.kiste(-L*.32,L*.32,yh-.2,hb+.1,fb+2.6,fb+2.78,fa.dach,false);
    B.kiste(-L*.06,L*.06,-hb+.3,hb-.2,fb+4.6,fb+6.6,fa.wand);B.kiste(-L*.06-.04,L*.06+.04,-hb+.6,hb-.5,fb+5.4,fb+6.3,fa.glas);   // Brücke quer über das Deck
    B.kiste(-L*.07,L*.07,-hb+.2,hb-.1,fb+6.6,fb+6.8,fa.dach,false);B.kiste(-L*.03,L*.03,-hb+.3,-hb+1.0,fb,fb+4.6,fa.wand);
    const autos=["#b3121b","#2a2d30","#d7d9db","#1f4e8c","#8a8f94","#e6e6e6","#3b5f3a","#5a3b2a"];let k=0;
    for(let y=-hb+1.7;y<yh-1.3;y+=2.5)for(let x=-L*.42;x<L*.42-4.5;x+=5.6){if((k*7+3)%5===0){k++;continue}const c=autos[k++%autos.length];
      B.kiste(x,x+4.4,y-.9,y+.9,fb,fb+.8,c);B.kiste(x+1.1,x+3.4,y-.8,y+.8,fb+.8,fb+1.45,c);B.kiste(x+1.15,x+3.35,y-.82,y+.82,fb+.9,fb+1.35,"#20262b")}
    return B}
  if(S.art==="klein"){haus(B,-L*.32,L*.26,S.b*.78,fb,2.2,fa,[.7,1.85,1.1,.25]);flagge(B,-L/2+.5,fb);return B}
  if(S.art==="dampfer"){
    // Schaufelradkästen (halbe Scheiben quer zum Schiff)
    const xc=-L*.02,Rk=2.7,zc=.2,n=10;for(const sd of [1,-1]){const y0=sd*hb,y1=sd*(hb+1.7);
      for(let i=0;i<n;i++){const a=i/n*Math.PI,b=(i+1)/n*Math.PI,pa=[xc+Rk*Math.cos(a),zc+Rk*Math.sin(a)],pb=[xc+Rk*Math.cos(b),zc+Rk*Math.sin(b)];
        flaeche(B,[[pa[0],y0,pa[1]],[pb[0],y0,pb[1]],[pb[0],y1,pb[1]],[pa[0],y1,pa[1]]],fa.rumpf,[xc,(y0+y1)/2,zc]);
        flaeche(B,[[xc,y1,zc],[pa[0],y1,pa[1]],[pb[0],y1,pb[1]]],i%2?fa.rumpf:fa.streifen,[xc,y0,zc])}}
    haus(B,-L*.38,L*.3,S.b*.86,fb,2.5,fa,[.85,2.0,1.4,.35]);
    haus(B,-L*.2,L*.06,S.b*.62,fb+2.68,2.2,fa,[.7,1.7,1.2,.3]);
    B.kiste(xc-.9,xc+.9,-hb-1.7,hb+1.7,fb+2.68,fb+2.95,fa.dach,false);B.kiste(xc-1.1,xc+1.1,-1.3,1.3,fb+2.95,fb+4.8,fa.wand);B.kiste(xc+1.1,xc+1.14,-1.0,1.0,fb+3.7,fb+4.5,fa.glas);
    zylinder(B,xc-3.2,0,.85,fb+2.6,fb+8.6,fa.kamin);zylinder(B,xc-3.2,0,.87,fb+8.6,fb+9.4,"#1d1d1d","#111111");
    B.stab([L*.36,0,R.Z[28]],[L*.36,0,R.Z[28]+6],.12,"#cfcfcf");flagge(B,-L/2+.6,fb);return B}
  // Motorschiff
  haus(B,-L*.4,L*.22,S.b*.84,fb,2.5,fa,[.85,2.05]);
  haus(B,-L*.28,L*.1,S.b*.7,fb+2.68,2.3,fa,[.8,1.85]);
  haus(B,L*.03,L*.14,S.b*.46,fb+5.16,1.9,fa,[.75,1.55,1.0,.2]);
  B.stab([L*.12,0,fb+7.24],[L*.12,0,fb+10.2],.12,"#d0d0d0");flagge(B,-L/2+.6,fb);return B}
const SCHIFF_FARBEN=(streifen,o={})=>Object.assign({rumpf:"#f3f3f1",streifen,boden:"#26292c",deck:"#9a9fa4",reling:"#e9eaea",wand:"#f1f1ee",glas:"#1d2328",dach:"#d6d9da",kamin:"#d9a92f"},o);
// Unternehmen (GTFS agency_id) → Grösse, Farben, Anteil Raddampfer (welches Schiff auf einer Fahrt läuft, steht nicht im Fahrplan)
const SCHIFF_AG={"185":[50,9.5,"#1b3d7a",.25],"194":[50,9,"#0a59a8",.15],"183":[42,8.2,"#1f6f43",.1],"192":[46,8.6,"#1f6f43",.08],"184":[56,10,"#c4161c",.35],
  "189":[40,8,"#1c4f9c"],"188":[36,7.4,"#003d7c"],"190":[36,7.4,"#003d7c"],"360":[52,10,"#c8102e"],"195":[50,9.6,"#c8102e"],"199":[16,4.6,"#e8b400",0,"klein"],
  "182":[42,8,"#0067b1"],"181":[33,7,"#2a7ab0"],"197":[32,7,"#0a4f8a"],"3181":[22,5.5,"#2f6f9f",0,"klein"],"186":[38,7.5,"#005ca9"],"179":[29,6.5,"#1f6b9a"],
  "191":[56,9.5,"#1b4d9b"],"180":[28,6.4,"#2a6f97"],"193":[40,7.8,"#2e7d32"],"3183":[24,5.6,"#1e5f8c",0,"klein"],"3199":[24,6,"#0e4c7a",0,"klein"],"3182":[13,4.5,"#3c8d2f",0,"klein"]};
const FAEHRE_AG={"196":[60,14],"3190":[44,11],"360":[70,16],"195":[70,16]};
function schiffTyp(ag,fae,schluesselZahl){const a=SCHIFF_AG[ag]||[34,7,"#2b5d8a"];
  let art=a[4]||"ms",L=a[0],b=a[1];if(fae){art="faehre";const f=FAEHRE_AG[ag]||[40,10.5];L=f[0];b=f[1]}
  else if(a[3]&&(schluesselZahl%1000)/1000<a[3]){art="dampfer";L=Math.max(L,58);b=Math.max(8.4,b*.9)}
  const id="schiff_"+ag+"_"+art;if(!T[id])def(id,{name:art==="dampfer"?"Raddampfer":art==="faehre"?"Autofähre":"Motorschiff",schiff:true,art,b,fb:art==="faehre"?1.25:art==="klein"?.9:1.45,
    farben:SCHIFF_FARBEN(a[2],art==="dampfer"?{wand:"#f2ead6",deck:"#a8865a",dach:"#efe7d2"}:art==="faehre"?{deck:"#5a5f64",streifen:"#2b2e31"}:{}),typischL:[L]});return id}

// ---- Bergbahnen: Standseilbahnwagen (wird beim Zeichnen geschert, Wände bleiben senkrecht), Kabinen und Sessel ----
// Kabinen: Ursprung = Tragseil (z = 0), die Kabine hängt darunter.
function bauBergbahn(W){const S=W.T,B=new Puffer(),L=W.L,b=S.b;
  if(S.art==="FUN"){const fa={wand:S.farbe,glas:"#1d2328",dach:"#d6d9da"};
    B.kiste(-L/2+.6,L/2-.6,-b/2+.3,b/2-.3,.1,.75,"#2b2e31");B.kiste(-L/2,L/2,-b/2,b/2,.75,1.5,S.farbe);B.kiste(-L/2,L/2,-b/2,b/2,1.5,3.25,"#f2f2f0");
    for(let x=-L/2+.4;x+1.1<=L/2-.3;x+=1.5){B.kiste(x,x+1.1,b/2,b/2+.04,1.75,2.95,fa.glas);B.kiste(x,x+1.1,-b/2-.04,-b/2,1.75,2.95,fa.glas)}
    for(const e of [-1,1])B.kiste(e>0?L/2:-L/2-.04,e>0?L/2+.04:-L/2,-b/2+.3,b/2-.3,1.7,3.0,fa.glas);
    B.kiste(-L/2-.05,L/2+.05,-b/2-.05,b/2+.05,3.25,3.42,fa.dach,false);return B}
  // Laufwerk am Seil und Gehänge
  const hz=S.haenge;B.kiste(-S.lw/2,S.lw/2,-.25,.25,-.35,.35,"#4a4f54",false);B.stab([0,0,-.2],[0,0,-hz],.18,"#5b6166");
  if(S.art==="SL"){B.kiste(-.35,.35,-b/2,b/2,-hz-.1,-hz+.05,"#3a3f44",false);B.kiste(-.45,.35,-b/2,b/2,-hz-.55,-hz-.4,S.farbe,false);B.kiste(-.5,-.38,-b/2,b/2,-hz-.4,-hz+.2,S.farbe,false);
    B.kiste(.35,.75,-b/2,b/2,-hz-1.25,-hz-1.15,"#3a3f44",false);B.kiste(-.05,.05,-b/2,-b/2+.08,-hz-.05,-hz+1.2,"#3a3f44",false);return B}
  const kh=S.kh,z1=-hz,z0=z1-kh;
  B.kiste(-L/2,L/2,-b/2,b/2,z0,z0+.5,S.farbe,false);B.kiste(-L/2,L/2,-b/2,b/2,z0+.5,z1-.35,"#c9d3d8",false);B.kiste(-L/2+.1,L/2-.1,-b/2+.1,b/2-.1,z1-.35,z1,S.farbe,false);
  const gl="#22303a";for(const e of [-1,1]){B.kiste(-L/2+.15,L/2-.15,e>0?b/2:-b/2-.04,e>0?b/2+.04:-b/2,z0+.65,z1-.5,gl);B.kiste(e>0?L/2:-L/2-.04,e>0?L/2+.04:-L/2,-b/2+.15,b/2-.15,z0+.65,z1-.5,gl)}
  return B}
const BB_TYP={FUN:{art:"FUN",b:2.7,L:16,farbe:"#c8102e"},PB:{art:"PB",b:3.0,L:6.5,haenge:5.2,kh:2.7,lw:4.5,farbe:"#c8102e"},GB:{art:"GB",b:1.9,L:2.3,haenge:2.4,kh:2.1,lw:.9,farbe:"#d01f2a"},
  SL:{art:"SL",b:3.6,L:1.2,haenge:2.4,lw:.7,farbe:"#e8761a"},LB:"PB",SB:"PB",KB:"GB"};
const GONDEL_FARBEN=["#d01f2a","#1f5fae","#e8a317","#2f8f46","#9aa5ab"];
function bergbahnTyp(cat,zahl){let t=BB_TYP[cat];if(typeof t==="string")t=BB_TYP[t];if(!t)t=BB_TYP.PB;
  const farbe=t.art==="GB"?GONDEL_FARBEN[zahl%GONDEL_FARBEN.length]:t.farbe,id="bb_"+t.art+"_"+farbe.slice(1);
  if(!T[id])def(id,Object.assign({name:{FUN:"Standseilbahn",PB:"Luftseilbahn",GB:"Gondelbahn",SL:"Sesselbahn"}[t.art],bergbahn:true,typischL:[t.L]},t,{farbe}));return id}

// ---- Busse: Niederflurbus (Solo 12 m, Gelenkbus 18,5 m aus zwei Teilen, Kleinbus 8 m) ----
// Ursprung Mitte auf der Fahrbahn. Vorne (+x) Frontscheibe und Zielanzeige, Türen rechts (−y), Gelenk mit Faltenbalg.
function bauBus(W){const S=W.T,B=new Puffer(),L=W.L,b=S.b,h=S.h,x0=-L/2,x1=L/2,hb=b/2,gl="#1d2328",vorn=!W.jakobs||!W.jakobs.v,hinten=!W.jakobs||!W.jakobs.h;
  B.kiste(x0,x1,-hb+.04,hb-.04,.28,.55,"#2f3438");B.kiste(x0,x1,-hb,hb,.55,h-.18,S.farbe);B.kiste(x0+.15,x1-.15,-hb+.08,hb-.08,h-.18,h,S.dach);
  if(S.band)B.kiste(x0,x1,-hb-.005,hb+.005,.55,.9,S.band);
  // Fenster (beide Seiten) und Türen rechts
  const tueren=[];if(vorn)tueren.push(x1-1.4);if(L>9)tueren.push(vorn?x1-L*.5:x0+L*.45);if(!vorn&&L<9)tueren.push(x0+L*.55);if(hinten&&L>10&&!vorn)tueren.push(x0+1.8);
  for(let x=x0+.35;x+1.05<=x1-(vorn?2.3:.3);x+=1.35){const offen=tueren.some(t=>Math.abs(x+.52-t)<1.0);
    B.kiste(x,x+1.05,hb,hb+.03,1.15,2.55,gl);if(!offen)B.kiste(x,x+1.05,-hb-.03,-hb,1.15,2.55,gl)}
  for(const t of tueren)B.kiste(t-.6,t+.6,-hb-.035,-hb,.4,2.6,"#2a3a44");
  if(vorn){B.kiste(x1,x1+.03,-hb+.12,hb-.12,.95,2.65,gl);B.kiste(x1,x1+.035,-.85,.85,2.68,2.92,"#f2a900");
    for(const e of [-1,1])B.kiste(x1,x1+.04,e*(hb-.45)-.18,e*(hb-.45)+.18,.6,.75,"#f4f4ea");
    B.kiste(x1-.6,x1-.1,hb,hb+.12,2.2,2.4,"#2b2e31");B.kiste(x1-.6,x1-.1,-hb-.12,-hb,2.2,2.4,"#2b2e31")}   // Spiegel
  if(hinten){B.kiste(x0-.03,x0,-hb+.3,hb-.3,1.7,2.5,gl);for(const e of [-1,1])B.kiste(x0-.04,x0,e*(hb-.3)-.15,e*(hb-.3)+.15,.7,1.0,"#c0152a");
    B.kiste(x0+.4,x0+2.4,-hb+.3,hb-.3,h,h+.35,"#9aa0a4")}   // Motor/Klima
  if(!hinten){B.kiste(x0-.45,x0,-hb+.12,hb-.12,.35,h-.1,"#3a3f44");}   // Faltenbalg zum hinteren Teil
  // Räder (dunkle Blöcke, je Seite)
  const ax=[];if(vorn)ax.push(x1-2.5);if(hinten)ax.push(x0+(vorn?2.9:1.6));if(vorn&&!hinten)ax.push(x0+1.4);
  for(const a of ax)for(const e of [-1,1])B.kiste(a-.48,a+.48,e>0?hb-.3:-hb-.01,e>0?hb+.01:-hb+.3,0,.95,"#1b1d1f",false);
  if(S.troll&&vorn)for(const e of [-.3,.3])B.stab([x0+L*.3,e,h+.05],[x0-L*.25,e*1.2,h+1.25],.07,"#2b2e31");   // Stangen des Trolleybusses
  if(S.troll&&vorn)B.kiste(x0+L*.2,x0+L*.45,-.5,.5,h,h+.3,"#9aa0a4");
  return B}
const BUS_AG={"801":["#ffcc00",null,"#e9e9e9",.25],"3849":["#f3f4f6","#0a59a8","#d9dcde",.6],"849":["#f3f4f6","#0a59a8","#d9dcde",.6],"823":["#1f8a3c",null,"#d9dcde",.6],
  "827":["#dc0018",null,"#e9ecec",.6],"881":["#eceeee","#e84e0f","#d9dcde",.6],"151":["#f1f2f3","#e2001a","#d9dcde",.6],"773":["#f3f4f6","#00a0dc","#d9dcde",.6]};
const TROLLEY={"3849":/^(31|32|33|34|46|72)$/,"849":/^(31|32|33|34|46|72)$/};
function busTyp(cat,linie,ag,zahl){const a=BUS_AG[ag]||["#f1f2f3","#4b5a63","#d9dcde",.35];
  const art=cat==="KLB"?"klein":(zahl%100)/100<a[3]?"gelenk":"solo",troll=!!(TROLLEY[ag]&&TROLLEY[ag].test(linie))&&art!=="klein";
  const id="bus_"+(BUS_AG[ag]?ag:"x")+"_"+art+(troll?"_t":"");if(!T[id])def(id,{name:art==="gelenk"?"Gelenkbus":art==="klein"?"Kleinbus":"Bus",bus:true,jak:true,spalt:.2,b:art==="klein"?2.3:2.55,h:art==="klein"?2.8:3.15,
    farbe:a[0],band:a[1],dach:a[2],troll,typischL:art==="gelenk"?[11.9,7.0]:art==="klein"?[8.0]:[12.1]});return id}

// Rückfall: unbekannter Wagen
def("wagen",{puffer:true,name:"Personenwagen",b:2.85,boden:1.15,hoehe:4.0,front:{art:"stumpf",len:2,breiteSpitze:.82,hoeheSpitze:.86,schraeg:.9,scheibe:[2.4,3.2]},
  tuerB:1.1,fensterTeilung:2.2,lack:{...SBB_FV,fenster:[{z0:2.05,z1:2.95}],baender:[{z0:1.15,z1:1.4,c:"#3a3e42"}],tuerFenster:[2.1,2.95]},typischL:[26.4]});
def("lok",{puffer:true,name:"Lokomotive",b:3.0,boden:1.2,hoehe:4.2,front:{art:"stumpf",len:2.0,breiteSpitze:.75,hoeheSpitze:.82,schraeg:1.1,unten:.3,scheibe:[2.75,3.5],scheibeT:.85},
  lack:{grund:ROT,dach:"#5d6266",unten:"#2b2e31",glas:"#16191c",front:ROT,baender:[{z0:1.2,z1:1.45,c:"#2b2e31"}],fenster:[]},rolle:"lok",strom:2,typischL:[18.5]});

// Fahrzeugtyp aus der Formation (typeCodeName, z. B. «RABe511_1», «Re460», «Bt») → Baureihe
const REGELN=[
  [/RABe?_?501|Giruno/i,"giruno"],[/RABD?e_?502|Twindexx|FV.?Dosto/i,"fvdosto"],[/RABD?e_?500|ICN/i,"icn"],[/RABe?_?503|ETR.?610|Astoro/i,"astoro"],
  [/RABe?_?51[12]|KISS/i,"dosto_rv"],[/RABe?_?514|DTZ/i,"dtz"],[/RABe?_?515|MUTZ/i,"mutz"],[/RABe?_?525|NINA|RABe?_?52[78]|MIKA|RABe?_?535|Lötschberger/i,"bls_flirt"],
  [/RABe?_?52[1234]|FLIRT/i,"flirt"],[/RABe?_?526.?[012]\d\d|Traverso/i,"traverso"],[/RABe?_?52[06]|GTW/i,"gtw"],[/RBDe?_?56[0-2]|Domino|NPZ/i,"domino"],
  [/Re_?4[6]0|Re_?465/i,"re460"],[/Re_?4[24]0|Re_?474|Re_?482|Re_?620|Re_?450|Re_?4\/4|Lok/i,"lok"],
  [/ABe_?8\/12|Allegra|ABe_?4\/16|Capricorn/i,"allegra"],[/Ge_?4\/4/i,"rhb_lok"],[/ABe_?1[3-6]0|ADLER|FINK|SPATZ/i,"zb"],
  [/TGV|Lyria|Euroduplex/i,"tgv"],[/ICE|BR_?4\d\d/i,"ice"],[/Railjet|RJ|Taurus|1116|1216/i,"railjet"],
  [/IC2000|IC.?2000|DB?z|AB?z|Bt_?IC|DPZ|Doppelstock/i,"ic2000"],[/EW.?IV|Bpm|Apm|WRm|Bt/i,"ew4"]];
// Der Dienst nennt die Wagen meist ohne «RABe»: «B524», «Bt523-TRN», «A5(512)», «At1(502)», «ABt526 AKL» … → nach der Baureihennummer
// (live geprüft 27.12.2026; vorher fuhren sie als neutrale Reisezugwagen)
const NUMMERN=[[/526 ?A[JK]/,"thurbo"],[/526/,"traverso"],[/520/,"gtw"],[/52[1-47]|533|31500/,"flirt"],[/51[12]/,"dosto_rv"],[/514/,"dtz"],[/50[2]/,"fvdosto"],[/501/,"giruno"],[/503/,"astoro"],[/(130|150|160|161|162)/,"zb"],[/413/,"ice"],[/2N2/,"tgv"],[/2E/,"ic2000"]];
function baureihe(v,w){const y=v.typ,m=/^RABe/.test(y)?null:/^(?:R?[ABDWR]+[a-z]*|ET)(?:\d{0,2}\(|\d_)?(5[0-3]\d|31500|1[3-6]\d|413|2N2|2E)(?!\d)([^]*)$/.exec(y);
  if(m){const t=m[1]+m[2],n=NUMMERN.find(r=>r[0].test(t));if(n){if(n[1]==="traverso"&&w.some(q=>/526/.test(q.typ)&&!/^[A-Z]*t/.test(q.typ)&&Math.abs(q.L-16.1)<.2))return "flirt";return n[1]}}   // SOB: FLIRT (Mittelwagen 16,1 m) oder Traverso (17,5 m)
  if(/^[AB]+R?p/.test(y)&&v.L>28&&w.some(q=>/\(41\d\)/.test(q.typ)))return "ice";
  if(/^(RBDe|ABt|B|Bt|A|AB)\b/.test(y)&&w.some(q=>/^RBDe/.test(q.typ)))return "domino";   // RBDe + B + ABt
  if(w.some(q=>q.typ==="Bi")){   // RhB: Capricorn (Be … At, ohne Lok) bzw. Wagen hinter Allegra oder Lok
    if(/^ABe/.test(y))return "allegra";if(/^Ge/.test(y))return "rhb_lok";return w.some(q=>/^(Ge|ABe)/.test(q.typ))?"rhb_wagen":"allegra"}
  if(/^(AB|B-NDW|Bt)\+?$/.test(y)&&w.some(q=>/^Re450/.test(q.typ)))return "ic2000";   // Zürcher Doppelstock-Pendelzug
  return (REGELN.find(r=>r[0].test(y))||[0,v.k==="X"?"lok":"wagen"])[1]}
// Rückfall nach Unternehmen / Linie, wenn keine Formation bekannt ist
const AG_FAMILIE={"11":"flirt","65":"thurbo","33":"bls_flirt","82":"traverso","72":"allegra","86":"zb","78":"flirt","22":"schmalspur","88":"schmalspur","35":"schmalspur","48":"schmalspur","93":"schmalspur","55":"schmalspur","23":"schmalspur","43":"schmalspur","29":"schmalspur","53":"schmalspur"};

// Zug ohne Formation: aus Kategorie, Linie und Unternehmen eine plausible Zusammensetzung
function rueckfall(cat,linie,ag,zahl){const fv=/^(IC|IR|EC|ICE|TGV|RJX|RJ|EN|NJ)$/.test(cat);
  if(/^(B|BN|EXB|KLB|EV)$/.test(cat)){const f=busTyp(cat,linie,ag,Math.abs(zahl|0)*2654435761>>>0);return T[f].typischL.map(L=>({f,L,k:"2",g:0}))}
  if(BB_TYP[cat]){const f=bergbahnTyp(cat,Math.abs(zahl|0));return [{f,L:T[f].typischL[0]+(T[f].art==="FUN"?0:.6),k:"2",g:0}]}
  if(/^(BAT|FAE|SCH|Schiff)$/i.test(cat)){const f=schiffTyp(ag,/^FAE$/i.test(cat),Math.abs(zahl|0)*2654435761>>>0);return [{f,L:T[f].typischL[0],k:"2",g:0}]}
  if(cat==="Tram"||cat==="M"){let f=cat==="M"?"metro":TRAM_AG[ag]||(/gen[eè]v|tpg/i.test(ag)?"tram_tpg":"tram");
    if(f==="tram_vbz"&&(+linie)%2===1)f="tram_cobra";   // Zürich: grob Flexity und Cobra gemischt
    return T[f].typischL.map(L=>({f,L,k:"2",g:0}))}
  let f=AG_FAMILIE[ag]||"flirt";
  if(cat==="TGV")f="tgv";else if(cat==="ICE")f="ice";else if(cat==="RJX"||cat==="RJ")f="railjet";
  else if(ag==="11"&&fv){if(cat==="IC"&&/^(5|51|61)$/.test(linie))f="icn";else if(cat==="IC"&&/^(2|21)$/.test(linie))f="giruno";else if(cat==="EC")f="giruno";else if(cat==="IR"&&/^(13|70)$/.test(linie))f="fvdosto";else f="ic2000"}
  else if(ag==="11"&&cat==="S"&&/^(2|3|5|6|7|8|9|11|12|14|15|16|19|20|21|23|24|25|26|29|30|35|36|40|41)$/.test(linie))f="dtz";
  else if(ag==="11"&&(cat==="RE"||cat==="R")&&/^(2|3|5|6|7|8)$/.test(linie))f="dosto_rv";
  else if(ag==="11"&&cat==="IR")f="ic2000";
  const t=T[f];let wagen=t.typischL.map((L,i)=>({f,L,k:"2",g:0}));
  if(f==="ic2000")wagen=[{f:"re460",L:18.5,k:"X",g:0},...Array.from({length:8},(_,i)=>({f:"ic2000",L:26.8,k:i<2?"1":"2",g:1+i}))];
  if(f==="railjet")wagen=[{f:"lok",L:19.3,k:"X",g:0},...Array.from({length:7},(_,i)=>({f:"railjet",L:26.5,k:"2",g:1+i}))];
  return wagen}
// Formation (Kompaktformat vom Server) → Wagenliste
function ausFormation(s){if(!s)return null;const w=s.split(";").map(q=>{const a=q.split(",");return {typ:a[0],L:+a[1]||0,k:a[2]||"2",g:+a[3]||0,von:a[4]?+a[4]:0,bis:a[5]?+a[5]:0}});
  for(const v of w){v.f=baureihe(v,w);if(!v.L)v.L=T[v.f].typischL[0]}
  return w}

// Wagenliste → Bauteile: je Wagen Baureihe, Länge, Führerstände, Türen, Drehgestelle
// Triebzug-Einheiten: der Formation-Dienst gibt oft (~40 % der Züge) jedem Wagen eine eigene Einheit → dann getrennt nur dort,
// wo zwei Endwagen (Bt, ABt, RBDe …) zusammenstossen und der vordere nicht selbst schon der Anfang seiner Einheit ist
const ENDWAGEN=/^(A?B?D?t|RBDe|R[AB]e514|Be$|ET)/;
function einheiten(w){let e=0,von=0;return w.map((v,i)=>{const a=w[i-1];
  if(a&&(a.f!==v.f||(a.g!==v.g&&(!T[v.f].strom||T[v.f].rolle==="lok"||(ENDWAGEN.test(a.typ||"")&&ENDWAGEN.test(v.typ||"")&&i-1>von))))){e++;von=i}return e})}
function wagenTeile(wagen){const n=wagen.length,EH=einheiten(wagen);
  return wagen.map((v,i)=>{const t=T[v.f],vorher=wagen[i-1],nachher=wagen[i+1];
    const gleichV=vorher&&EH[i-1]===EH[i],gleichH=nachher&&EH[i+1]===EH[i];
    const istLok=t.rolle==="lok";
    // Führerstand: Triebzug an den Einheitsenden; Lok immer; Wagenzug: Steuerwagen (Bt/«t» im Typ) am Zugende
    let kabV=istLok||(!gleichV&&t.strom&&!istLok),kabH=istLok||(!gleichH&&t.strom&&!istLok);
    if(!t.strom&&!istLok){const steuer=/t(_|$)|Bt|ABt/i.test(v.typ||"");if(steuer){kabV=!vorher;kabH=!nachher&&!kabV}}
    const sp=t.spalt||.3,L=Math.max(3,v.L-sp*1.7),art=!!t.jak;   // Kasten etwas kürzer als über Puffer
    const tuerAbst=L>20?L/2-3.2:L/2-2.2,tueren=t.tram?(L>=4?[kabV?-.8:kabH?.8:0]:[]):istLok?[]:L<8?[]:t.id==="ew4"||t.id==="wagen"||t.id==="rhb_wagen"?[L/2-.9,-L/2+.9]:[tuerAbst,-tuerAbst];
    return {T:t,L,k:v.k,kabV,kabH,tueren,rolle:istLok?"lok":"wagen",jakobs:art?{v:gleichV,h:gleichH}:null,spalt:sp,strom:t.strom===2||(t.strom&&i===mitteDerEinheit(EH,i))?1:0}})}
function mitteDerEinheit(E,i){return Math.floor((E.indexOf(E[i])+E.lastIndexOf(E[i]))/2)}

// Geometrie eines Wagens (zwischengespeichert nach Baureihe, Länge und Führerständen)
const CACHE={};
const schluessel=(W,fein)=>{const k=W._k||(W._k=[W.T.id,W.L.toFixed(1),+W.kabV,+W.kabH,W.jakobs?(+W.jakobs.v)+""+(+W.jakobs.h):"-",W.strom,W.k==="1"?1:2].join("|"));return fein?k+"|f":k};
// fein: Detailmodell für die Nähe (Front, Fenster- und Türfugen, Räder, Stromabnehmer, Bälge) – zuege3d.js wählt es ab Zoom 16
function bauWagen(W,fein){fein=!!fein&&!(W.T.schiff||W.T.bergbahn||W.T.bus);const k=schluessel(W,fein);if(CACHE[k])return CACHE[k];W={...W,fein};
  const sonder=W.T.schiff||W.T.bergbahn||W.T.bus,B=W.T.schiff?bauSchiff(W):W.T.bergbahn?bauBergbahn(W):W.T.bus?bauBus(W):new Puffer();if(!sonder){kasten(B,W);fahrwerk(B,W);}
  if(W.strom&&!sonder)stromabnehmer(B,W.T,W.T.tram?0:W.rolle==="lok"?W.L/2-4:W.L/4,fein);
  if(!sonder&&W.rolle!=="lok"&&W.T.strom&&W.L>8)dachKiste(B,W.T,-W.L/2+3,-W.L/2+6,1.6,.35,null,fein);
  if(fein&&!sonder&&W.rolle!=="lok"&&!W.T.strom&&W.L>12)dachKiste(B,W.T,W.L/2-5.5,W.L/2-2.5,1.5,.3,null,true);   // Wagen ohne Antrieb: Klimagerät
  if(fein&&!sonder&&W.rolle==="lok")for(const dx of [-2.2,2.2])dachKiste(B,W.T,dx-1,dx+1,1.7,.3,"#6b7074",true);
  const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(B.p,3));g.setAttribute("normal",new THREE.Float32BufferAttribute(B.n,3));g.setAttribute("color",new THREE.Float32BufferAttribute(B.c,3));
  // Fensterglas markieren (leuchtet nachts, lichter.js): Ecken mit einer der Glasfarben
  const GL=GLAS_LIN||(GLAS_LIN=["#16191c","#1b2127","#1d2328",LAMPE].map(h=>new THREE.Color(h))),li=new Float32Array(B.c.length/3);
  for(let i=0;i<li.length;i++){const r=B.c[i*3],gg=B.c[i*3+1],bb=B.c[i*3+2];for(const c of GL)if(Math.abs(c.r-r)<.002&&Math.abs(c.g-gg)<.002&&Math.abs(c.b-bb)<.002){li[i]=1;break}}
  g.setAttribute("licht",new THREE.BufferAttribute(li,1));
  g.computeBoundingSphere();return CACHE[k]=g}
let GLAS_LIN=null;
return {T,bauWagen,schluessel,wagenTeile,ausFormation,rueckfall,REGELN}})();

export { ZM };
