// @ts-nocheck
// The Orbit character and its space, drawn with WebGL 2. Hand-written shaders, no libraries.

const BOX = `vec4 place(vec2 uv,float z){ vec2 p=(uBox.xy+vec2(uv.x,-uv.y)*uBox.zw)/uRes*2.-1.; return vec4(p.x,-p.y,z,1.); }`;
const VERT = `#version 300 es
in vec2 a; uniform vec4 uBox; uniform vec2 uRes; out vec2 uv; ${BOX}
void main(){ uv=a; gl_Position=place(a,0.); }`;
const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform float uT,uPx,uPop,uGlow,uAlpha,uLimb,uBurst,uQ,uLife,uForm; uniform vec3 uTint; uniform int uN;
uniform mat3 uHead; uniform vec3 uE[8]; uniform vec3 uC[8];
uniform vec4 uEye;   // size, upper lid, lower lid, squash
uniform vec4 uMouth; // curve, width, open, brow strength
uniform vec4 uLook;  // x, y, brow tilt, brow raise
float hash(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float cap(vec3 p,vec3 a,vec3 b,float r1,float r2){vec3 q=p-a,c=b-a;float h=clamp(dot(q,c)/dot(c,c),0.,1.);return length(q-c*h)-mix(r1,r2,h);}
vec2 mouth(vec2 f){ // distance to the lip line, depth inside the opening
  float u=f.x/uMouth.y,u2=u*u,op=clamp(uMouth.z*9.,0.,1.),sm=smoothstep(.14,.08,uMouth.y),k=sqrt(max(1.-u2,0.))*uMouth.z;
  float up=-.3+uMouth.x*mix(u2,.7+.3*u2,op)+k*.8*sm, lo=-.3+uMouth.x*u2-k, sl=2.*uMouth.x*u/uMouth.y;
  float d=max(abs(f.y-up)/sqrt(1.+sl*sl*(1.-op)),(abs(u)-1.)*uMouth.y);
  return vec2(d,abs(u)<1.?min(up-f.y,f.y-lo):-1.); }
float browD(vec2 f){float x=abs(f.x)-.35;return max(abs(f.y-(.46+uLook.w-x*x*1.3+uLook.z*x)),abs(x)-.13);}
vec3 eyeP(vec3 h){return vec3(abs(h.x)-.35,h.y-.1,h.z-.9);}
float shutE(){return smoothstep(.1,.0,uEye.y-uEye.z);}
vec2 lids(float x){return vec2(uEye.y+mix(-1.1,1.6,shutE())*x*x,uEye.z+mix(.9-3.2*smoothstep(-.14,0.,uEye.z),1.6,shutE())*x*x);}
const vec3 ER=vec3(.205,.27,.165);
float bodyD(vec3 h){
  float r=length(h), d=r-1.03;
  if(r<.8) return d; if(r>1.7) return r-1.5;
  if(h.z>.4&&r<1.3){
    vec2 m=mouth(h.xy); float op=clamp(uMouth.z*9.,0.,1.);
    d+=.02*exp(-m.x*m.x*1400.)*(1.-op*.6)+.17*smoothstep(-.006,.035,m.y)*op;
  }
  vec3 q=h; float far=smoothstep(.95,1.4,r);
  q.x+=far*(.05*sin(uT*1.4+h.y*2.4)+uLimb*.5*sin(uT*10.+h.y*1.2)); q.y+=far*(.045*sin(uT*1.1+h.x*2.1)+uLimb*sin(uT*10.+1.+h.x*.6));
  q.x=abs(q.x);
  float b=cap(q,vec3(.4,.74,-.05),vec3(.64,1.04,0.),.15,.075);
  b=smin(b,cap(q,vec3(.64,1.04,0.),vec3(.57,1.31,.08),.07,.034),.09); b=smin(b,cap(q,vec3(.64,1.04,0.),vec3(.9,1.13,-.05),.07,.034),.09);
  float c=cap(q,vec3(.85,-.12,-.08),vec3(1.16,-.17,-.04),.14,.075);
  c=smin(c,cap(q,vec3(1.16,-.17,-.04),vec3(1.4,.0,.06),.07,.034),.09); c=smin(c,cap(q,vec3(1.16,-.17,-.04),vec3(1.38,-.35,-.06),.07,.034),.09);
  float e=cap(q,vec3(.36,-.8,-.05),vec3(.52,-1.07,.02),.14,.07);
  e=smin(e,cap(q,vec3(.52,-1.07,.02),vec3(.4,-1.32,.08),.065,.034),.09); e=smin(e,cap(q,vec3(.52,-1.07,.02),vec3(.78,-1.22,-.02),.065,.034),.09);
  d=smin(d,min(b,min(c,e)),.12);
  if(h.z>.5){ vec3 y=eyeP(h)/uEye.x; vec2 l=lids(y.x); float s=(length(y/(ER*1.07))-1.)*.15;
    d=smin(d,min(max(s,l.x-y.y),max(s,y.y-l.y))*uEye.x,.035); }
  return d;
}
vec3 toHead(vec3 p){vec3 h=uHead*p; h.y/=uEye.w; h.xz*=sqrt(uEye.w); return h;}
vec2 map(vec3 p){
  vec3 h=toHead(p); float d=bodyD(h),m=1.,arm=1.;
  if(uForm<.999){ arm=smoothstep(.05,.8,uForm); d=mix(length(p)-.62-.05*sin(p.x*5.+uT*5.)*sin(p.y*6.-uT*4.),d,arm); }
  if(h.z>.5&&arm>.6){float e=(length(eyeP(h)/(ER*uEye.x))-1.)*ER.z*uEye.x; if(e<d){d=e;m=2.;}}
  return vec2(d*.8,m);
}
vec3 env(vec3 r,float ro){ // studio: big softbox, strip light, cool floor bounce
  vec3 c=mix(vec3(.004,.01,.035),vec3(.035,.11,.36),smoothstep(-.8,1.,r.y));
  float a=dot(r,normalize(vec3(-.55,.78,.6)));
  c+=vec3(1.,.97,.93)*3.4*smoothstep(.93-ro*.35,.965+ro*.03,a)*(1.-ro*.72);
  vec2 s=vec2(dot(r,normalize(vec3(1.,.1,.22))),r.y-.1);
  c+=vec3(.35,.7,1.)*1.7*smoothstep(.9-ro*.4,.99,s.x)*smoothstep(.75,.35,abs(s.y));
  c+=vec3(.06,.2,.65)*.8*smoothstep(.3,1.,-r.y);
  return c;
}
float ggx(float nh,float a){float d=nh*nh*(a*a-1.)+1.;return a*a/(3.1416*d*d);}
vec3 shade(vec3 p,vec3 rd,float m){
  vec2 e=vec2(1.,-1.)*.0016;
  vec3 n=normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);
  vec3 h=toHead(p), v=-rd; float r=length(h);
  if(m<1.5){ vec3 q=h*30.; float a=noise(q); vec3 g=vec3(noise(q+vec3(.35,0,0)),noise(q+vec3(0,.35,0)),noise(q+vec3(0,0,.35)))-a; n=normalize(n-g*.05*smoothstep(.0,.006,.012-uPx*.4)); }
  float nv=max(dot(n,v),0.), F=.04+.96*pow(1.-nv,5.);
  vec3 L=normalize(vec3(-.52,.78,.72)), H=normalize(L+v), rf=reflect(rd,n);
  float ao=0.,w=.55; for(int i=1;i<5;i++){float s=.07*float(i);ao+=(s*.8-map(p+n*s).x)*w;w*=.62;} ao=clamp(1.-ao*3.6,0.,1.);
  float sh=1.,t=.05; for(int i=0;i<16;i++){float d=map(p+n*.02+L*t).x;sh=min(sh,9.*d/t);t+=clamp(d,.03,.14);if(sh<.02||t>1.4)break;} sh=smoothstep(0.,1.,sh);
  float nl=dot(n,L);
  if(m>1.5){ // eye
    vec3 y=vec3(h.x-sign(h.x)*.35,h.y-.1,0.)/uEye.x; vec2 li=lids(y.x);
    vec2 k=(y.xy-uLook.xy*vec2(.055,.07))/vec2(.142,.168); float d=length(k),an=atan(k.y,k.x);
    float fib=noise(vec3(an*7.,d*2.2,3.))*.6+noise(vec3(an*17.,d*3.,8.))*.4;
    vec3 ir=mix(vec3(.003,.02,.17),vec3(.03,.3,1.05),smoothstep(.25,.85,fib)*.75+.25*smoothstep(.75,.45,d));
    ir*=.45+1.1*smoothstep(.7,-1.,dot(normalize(k+1e-4),normalize(vec2(-.5,.8)))*d);
    ir*=1.-.85*smoothstep(.74,1.,d); ir*=smoothstep(.5,.62,d);
    vec3 sc=mix(vec3(.6,.74,.95),vec3(.9,.95,1.),clamp(nl,0.,1.))*(1.-.3*smoothstep(.1,.2,length(y.xy)));
    vec3 c=mix(ir*1.5,sc,smoothstep(.95,1.05,d));
    float lidSh=smoothstep(-.01,.11,li.x-y.y)*.75+.25;
    c*=(max(nl*.5+.5,0.)*1.35*mix(.7,1.,sh)+.2)*lidSh*mix(.65,1.,ao);
    for(int i=0;i<uN*2;i++){vec3 l=uE[i]-p;float d2=dot(l,l);c+=uC[i]*(sc*.07*max(dot(n,normalize(l)),0.)/(.4+d2)+pow(max(dot(rf,normalize(l)),0.),160.)*.5);}
    c+=env(rf,.0)*(.1+F)*.8; c+=vec3(1.,.98,.95)*2.3*smoothstep(.3,.2,length(k-vec2(-.33,.4)))+vec3(.5,.8,1.)*.5*smoothstep(.16,.08,length(k-vec2(.36,-.4)));
    c*=1.-.8*smoothstep(.018,.0,li.x-y.y);
    return c;
  }
  // skin: soft gel over a deep blue core
  vec3 tip=mix(uTint,vec3(.12,.62,1.),.6), alb=mix(uTint*.82+vec3(.012,.03,.03),tip,smoothstep(1.06,1.4,r));
  alb*=.86+.28*noise(h*5.);
  float lash=0.; if(h.z>.5){ vec3 y=eyeP(h)/uEye.x; lash=shutE()*exp(-pow((y.y-lids(y.x).x)/.017,2.))*smoothstep(.2,.165,abs(y.x)); }
  float op=clamp(uMouth.z*9.,0.,1.),lip=0.,hole=0.,br=0.;
  if(h.z>0.&&r<1.2){ vec2 md=mouth(h.xy); lip=exp(-md.x*md.x*1500.)*(1.-op*.5); hole=smoothstep(0.,.02,md.y)*op; float b=max(browD(h.xy),0.); br=uMouth.w*exp(-b*b*1500.); }
  vec3 wr=vec3(.08,.24,.5), df=clamp((nl+wr)/(1.+wr),0.,1.); df=pow(df,vec3(2.6,2.2,1.9))*mix(vec3(.12,.2,.36),vec3(1.),sh);
  float th=clamp(-map(p-n*.32).x/.26,0.,1.);
  vec3 c=alb*(df*1.95+vec3(.03,.06,.13)*ao*(.6+.4*n.y));
  c+=alb*vec3(.5,1.3,1.2)*(1.-th)*.3*ao;                               // light through the thin arms
  c+=(uTint*.6+vec3(.0,.09,.2))*pow(1.-nv,2.6)*(.55+.9*max(dot(n,normalize(vec3(-.8,.25,-.35))),0.)+1.1*max(dot(n,normalize(vec3(.85,.2,-.3))),0.))*.75*ao;
  vec3 rr=refract(rd,n,.75); float bb=length(cross(p,rr)); float face=smoothstep(.95,.35,length(h.xy*vec2(.9,1.1)-vec2(0.,-.05)))*step(0.,h.z);
  c+=vec3(.05,.34,1.)*exp(-bb*bb*7.)*nv*(.1+uGlow*.75)*(1.-face*.55);   // glowing nucleus
  vec3 vq=(p+rr*.16)*2.7; float vn=1.-abs(2.*noise(vq+vec3(0.,0.,uT*.12))-1.),vm=1.-abs(2.*noise(vq*2.1+7.)-1.);
  float vein=pow(vn,16.)*.8+pow(vm,20.)*.35; c+=vec3(.08,.55,1.)*vein*(.2+uGlow*1.1)*(.55+.45*sin(uT*2.2-r*5.+p.y*3.))*nv*(1.-face*.92);
  c+=(vec3(.04,.4,1.)*pow(1.-nv,1.7)*.9+vec3(.03,.22,.7)*exp(-bb*bb*3.)*.35)*uQ*uQ*(.85+.15*sin(uT*18.))*(1.-face*.6);
  for(int i=0;i<uN*2;i++){ vec3 l=uE[i]-p; float d2=dot(l,l); l/=sqrt(d2); float at=1./(.22+d2*1.5);
    c+=uC[i]*at*(mix(alb,vec3(.2),.4)*max(dot(n,l)*.8+.2,0.)*.2+.05*min(ggx(max(dot(n,normalize(l+v)),0.),.4),2.)*(F+.06))*ao; }
  c=mix(c,c*vec3(.03,.05,.13),lip*.95); c=mix(c,c*vec3(.02,.04,.1),lash*.95); c=mix(c,c*vec3(.06,.1,.22),br*.85);
  vec3 inn=mix(vec3(.001,.003,.014),vec3(.03,.13,.5)*(.25+df.z),smoothstep(-.01,.03,-(length((h.xy-vec2(0.,-.3-uMouth.z*.98))/vec2(uMouth.y*.66,uMouth.z*.5+.001))-1.)*.1)*step(.12,uMouth.y));
  c=mix(c,inn,hole);
  float so=mix(.45,1.,sh)*(1.-hole*.8)*ao;
  c+=vec3(1.,.97,.92)*ggx(max(dot(n,H),0.),.34)*F*2.4*max(nl,0.)*so;
  c+=(env(rf,.55)*(F*.6+.03)+env(rf,.06)*(F*.8+.045))*so;
  return c;
}
void main(){
  vec3 ro=vec3(0.,0.,9.), rd=normalize(vec3(uv*2.6,0.)-ro);
  float b=dot(ro,rd), im=sqrt(max(dot(ro,ro)-b*b,0.)), hh=1.62*1.62-im*im;
  vec3 gl=vec3(.02,.12,.55)*(.16+uGlow*.4)*exp(-max(im-.9,0.)*2.3)*smoothstep(2.6,1.2,im);
  gl+=vec3(.05,.3,1.)*uQ*uQ*.55*exp(-max(im-1.,0.)*3.2)*smoothstep(2.6,1.2,im);
  gl+=vec3(.14,.55,1.)*uBurst*uBurst*1.3*exp(-pow((im-1.05-(1.-uBurst)*1.45)*7.,2.));
  gl*=mix(1.,uLife,step(uLife,.999)); gl+=mix(vec3(.05,.35,1.),uTint*1.6,.4)*(1.-uForm)*(.5*exp(-im*2.1)+.25*exp(-im*.9))*smoothstep(2.6,.8,im);
  vec3 col=vec3(0.); float al=0.,z=-2.7;
  if(hh>0.){
    float s=sqrt(hh),t=-b-s,end=-b+s,cov=9.,tc=t,mc=1.; vec2 q;
    for(int i=0;i<90;i++){ q=map(ro+rd*t); float k=q.x/(uPx*1.1); if(k<cov){cov=k;tc=t;mc=q.y;} if(q.x<.001||t>end)break; t+=q.x; }
    if(cov<1.){ vec3 p=ro+rd*tc; float mk=1.,ed=0.;
      if(uForm<.999){ float n=noise(p*3.2+4.)*.75+noise(p*9.)*.25; mk=smoothstep(-.07,.07,uForm*1.25-.12-n); ed=mk*(1.-mk)*4.; }
      if(mk>.001) col=shade(p,rd,mc);
      if(mk<.999){ float q=dot(p.xy,p.xy); vec3 hot=mix(vec3(.12,.5,1.),uTint*2.2,.45); col=mix(hot*(.5+3.6*exp(-q*4.5))+vec3(1.,1.1,1.2)*2.2*exp(-q*13.)+hot*pow(1.-abs(2.*noise(p*4.+vec3(0.,uT*.9,0.))-1.),7.)*1.3,col,mk); }
      col+=vec3(.35,.95,1.6)*ed*1.6;
      if(uLife<.999){ float lf=smoothstep(0.,.32,uLife*2.5-length(p-vec3(0.,-.15,.55))); float g=dot(col,vec3(.42,.42,.16)); col=mix(vec3(.8,.92,1.1)*g*.8,col,lf)+vec3(.25,.85,1.9)*lf*(1.-lf)*4.*.9; }
      al=1.-smoothstep(.1,1.,cov); if(al>.4)z=p.z; }
  }
  gl_FragDepth=.5-z*.18; o=vec4(col*al+gl*(1.-al),al)*uAlpha;
}`;
// Orbits: thin threads of light, sharp near the focal plane and blurred away from it
const PAL = `const vec3 PAL[6]=vec3[6](vec3(.12,.75,1.),vec3(.75,.32,1.),vec3(.15,.32,1.),vec3(.2,1.,.68),vec3(1.,.3,.62),vec3(.55,.8,1.));`;
const ORB = `uniform vec4 uBox; uniform vec2 uRes; uniform float uT,uPop,uPx,uSpin,uOpen; uniform mat3 uM[4]; uniform float uA[4]; ${BOX}
const float RAD[4]=float[4](1.92,1.7,1.82,1.58);
vec3 orbit(int r,float a,float f){ float R=RAD[r]*(1.+uPop*.14)*mix(.3,1.,uOpen)+.032*f*sin(a*2.+uT*.7+f*2.1+float(r)*1.3);
  return uM[r]*vec3(cos(a)*R,sin(a)*R,.038*f*sin(a*3.-uT*.55+f*1.7)); }
vec2 proj(vec3 P){return P.xy*9./(9.-P.z)/2.6;}
float soft(float z){return .0065+.026*pow(abs(z-.75)/2.6,1.25)*2.6;}
float veil(vec3 P){return 1.-.9*smoothstep(1.,.65,length(P.xy))*smoothstep(0.,.5,P.z);}
float dirOf(int r){return r%2==0?1.:-1.;}`;
const OV = `#version 300 es
in vec2 a; ${ORB} out float s; out float ang; out float k; flat out int ring; flat out int fi;
void main(){ ring=gl_InstanceID/4; fi=gl_InstanceID%4; float f=float(fi); ang=a.x*6.28319; s=a.y;
  vec3 P=orbit(ring,ang,f),Q=orbit(ring,ang+.02,f); vec2 p=proj(P),d=proj(Q)-p; vec2 n=normalize(vec2(-d.y,d.x)+1e-6);
  float b=soft(P.z)*(fi==3?3.4:1.), w=max(b,uPx*.75); k=.0062/w*(fi==0?1.:fi==3?.8:.5)*veil(P); if(w>b)k*=1.; k*=smoothstep(.0025,.014,length(d));
  p+=n*s*w*2.4/2.6; gl_Position=place(p,(.5-P.z*.18)*2.-1.); }`;
const OF = `#version 300 es
precision highp float; in float s; in float ang; in float k; flat in int ring; flat in int fi; uniform float uA[4],uGlow,uAlpha,uSpin,uQ,uT,uDim,uLife,uOpen; out vec4 o; ${PAL}
void main(){ float dir=ring%2==0?1.:-1.; vec3 c=vec3(.05,.17,.6)*.55;
  for(int j=0;j<2;j++){ float h=dir*uA[ring]+float(j)*3.1416+float(ring)*.7; float d=mod((h-ang)*dir,6.28319);
    c+=PAL[(ring*2+j)%6]*(exp(-d*(1.5-.45*min(uSpin,2.)))*2.6+exp(-d*9.)*3.)*smoothstep(0.,fi==3?.22:.07,d)*(1.+uGlow*.7)*uDim;
    c+=PAL[(ring*2+j)%6]*smoothstep(uQ*3.2,uQ*3.2-.3,d)*uQ*2.8*(.7+.3*sin(d*20.+uT*16.)); }
  float lf=smoothstep(float(ring)*.2,float(ring)*.2+.4,uLife); c=mix(vec3(.11,.12,.14),c*(1.+3.*lf*(1.-lf)),lf)*smoothstep(float(ring)*.2,float(ring)*.2+.4,uOpen);
  o=vec4(c*exp(-s*s*5.2)*k*uAlpha,0.); }`;
// Orbs, their motion-blur ghosts and the loose coloured specks
const SV = `#version 300 es
in vec2 a; ${ORB} uniform int uN,uS; uniform float uSeed,uQ,uLife; out vec2 q; out vec3 c; out float hot; ${PAL}
float h1(float n){return fract(sin(n*12.9898+uSeed)*43758.5453);}
void main(){ q=a; int E=uN*2*12; vec3 P; float R,lf=1.; hot=0.;
  if(gl_InstanceID<E){ int r=gl_InstanceID/24,j=(gl_InstanceID/12)%2; float g=float(gl_InstanceID%12);
    float an=dirOf(r)*(uA[r]-g*.03*(.6+min(uSpin,4.)))+float(j)*3.1416+float(r)*.7; P=orbit(r,an,0.);
    float b=soft(P.z)*2.2; R=.046*(1.-g*.045)+b; c=PAL[(r*2+j)%6]*exp(-g*.42)*2.4*(.046*.046)/(R*R)*3.; hot=g<.5?1.:0.; lf=smoothstep(float(r)*.2,float(r)*.2+.4,uLife)*smoothstep(float(r)*.2,float(r)*.2+.4,uOpen); hot*=lf; }
  else if(gl_InstanceID>=E+uS){ // charge: sparks falling from the orbits into the core
    float n=float(gl_InstanceID)+.5; int r=gl_InstanceID%uN; float ph=fract(h1(n)+uT*(.55+.5*h1(n+4.))), an=h1(n+1.)*6.283+dirOf(r)*(uA[r]*.5+ph*2.4);
    P=orbit(r,an,0.)*mix(1.18,.5,ph*ph); float b=soft(P.z); R=.014+b; c=PAL[int(h1(n+7.)*5.99)]*uQ*sin(3.1416*ph)*2.6*(.022*.022)/(R*R)*2.4; }
  else { float n=float(gl_InstanceID-E); int r=int(n)%uN; float an=h1(n)*6.283+dirOf(r)*(uT*(.12+.3*h1(n+9.))+uA[r]*.35); P=orbit(r,an,0.)*(1.+(h1(n+3.)-.5)*.22)+vec3(0.,(h1(n+5.)-.5)*.2,0.);
    float b=soft(P.z)*1.5; R=.012+b; c=PAL[int(h1(n+7.)*5.99)]*(.35+.65*pow(.5+.5*sin(uT*(1.+2.*h1(n+2.))+n),2.))*1.5*(.02*.02)/(R*R)*2.2; }
  if(gl_InstanceID>=E&&gl_InstanceID<E+uS) lf=uLife*uOpen; c*=lf;
  R=max(R,uPx*1.1); c*=veil(P); vec2 p=proj(P)+a*R*1.9/2.6; gl_Position=place(p,(.5-P.z*.18)*2.-1.); }`;
const SF = `#version 300 es
precision highp float; in vec2 q; in vec3 c; in float hot; uniform float uAlpha,uGlow; out vec4 o;
void main(){ float d=dot(q,q); if(d>1.)discard; float g=exp(-d*4.5)-.011; o=vec4((c*g+hot*(vec3(1.)*.9+c*.2)*exp(-d*26.)*3.)*(1.+uGlow*.5)*uAlpha,0.); }`;
const RV = `#version 300 es
in vec2 a; uniform vec2 uRes,uP,uQ; uniform float uT,uGrow,uSag,uW,uK,uZ,uArc; uniform vec4 uGo; out float t; out float s; out float ph; flat out int id;
void main(){ id=gl_InstanceID; float f=float(id)-3.; t=a.x*uGrow; s=a.y; vec2 d=uQ-uP,n=normalize(vec2(-d.y,d.x)); ph=t*7.2-uT*.7;
  float w=uW*(.35+.65*sin(3.1416*t)); vec4 e=(vec4(t)-uGo)*15.; w*=1.+1.1*dot(exp(-e*e),vec4(1.)); vec2 c=uP+d*t+n*(uSag*sin(t*6.2832)+uArc*sin(t*3.1416));
  if(id<7) c+=n*(f/3.)*w*cos(ph)+n*s*(1.6+1.6*abs(sin(ph)))*uZ; else c+=n*s*w*cos(ph);
  vec2 p=c/uRes*2.-1.; gl_Position=vec4(p.x,-p.y,0.,1.); }`;
const RF = `#version 300 es
precision highp float; in float t; in float s; in float ph; flat in int id; uniform float uT,uHot,uGrow,uK,uSoft; uniform vec3 uTint,uTo; uniform vec4 uGo,uWay; out vec4 o; ${PAL}
void main(){ float f=sin(ph)*.5+.5, end=smoothstep(0.,.1,t)*smoothstep(1.,.9,t)*step(.01,uGrow); vec3 c, tn=mix(uTint,uTo,t);
  // What is being sent: a bright head with a tail behind it. uGo is where each one is, uWay which way it flies.
  vec4 b=(uGo-vec4(t))*uWay; float tail=dot(smoothstep(-.03,.015,b)*exp(-max(b,0.)*11.),vec4(1.)), head=dot(exp(-b*b*900.),vec4(1.));
  if(id==7){ c=(tn*.16+vec3(.01,.03,.08))*(.25+f)*(1.+uHot)+(tn*.9+vec3(.03,.1,.2))*tail*.5; o=vec4(c*end*.8,.12*end)*uSoft; return; }
  float g=exp(-s*s*4.5),i=float(id); c=vec3(.05,.2,.7)*(.35+.5*f)*(abs(i-3.)>2.5?1.6:.7);
  float z=fract(t*1.3-uT*(.2+.05*mod(i*3.,4.))+i*.37+uK*.21), pu=exp(-(1.-z)*13.)*1.6+exp(-(1.-z)*70.)*5.; c+=PAL[(id+int(uK)*2)%6]*pu*(1.+uHot*.6);
  c+=(tn*1.5+PAL[id%6]*.5)*tail*1.5+(tn+vec3(.75,.9,1.))*head*5.;
  o=vec4(c*g*end*(.7+.5*uHot)*uSoft,0.); }`;
const PV = `#version 300 es
in vec3 a; uniform vec2 uRes,uM,uC; uniform float uT,uD; out float v; flat out int c;
void main(){ float z=.3+a.z; vec2 p=fract(vec2(a.x+uT*.005*z-uC.x*z,a.y-uT*.009*z-uC.y*z))*1.1-.05; p=p*2.-1.+uM*z*.04; gl_Position=vec4(p,0.,1.); float b=pow(a.z,3.); gl_PointSize=(2.2+b*34.)*uD; v=mix(.75,.028,sqrt(b))*(.55+.45*sin(uT*.7+a.x*40.)); c=int(a.y*97.)%6; }`;
const PF = `#version 300 es
precision highp float; in float v; flat in int c; uniform float uLife; out vec4 o; ${PAL} void main(){ float d=length(gl_PointCoord-.5)*2.; o=vec4(mix(vec3(.16,.18,.21),mix(vec3(.12,.35,1.),PAL[c],.55),uLife)*smoothstep(1.,.55,d)*v*.55,0.); }`;
const FV = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv=a*.5+.5; gl_Position=vec4(a,0.,1.); }`;
const DF = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D uS; uniform vec2 uH; out vec4 o;
void main(){ vec4 c=texture(uS,uv)*4.; c+=texture(uS,uv+uH)+texture(uS,uv-uH)+texture(uS,uv+vec2(uH.x,-uH.y))+texture(uS,uv-vec2(uH.x,-uH.y)); o=min(c/8.,vec4(24.)); }`;
const UF = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D uS; uniform vec2 uH; uniform float uK; out vec4 o;
void main(){ vec4 c=texture(uS,uv+vec2(-uH.x*2.,0.))+texture(uS,uv+vec2(uH.x*2.,0.))+texture(uS,uv+vec2(0.,uH.y*2.))+texture(uS,uv-vec2(0.,uH.y*2.));
  c+=2.*(texture(uS,uv+uH)+texture(uS,uv-uH)+texture(uS,uv+vec2(uH.x,-uH.y))+texture(uS,uv-vec2(uH.x,-uH.y))); o=c/12.*uK; }`;
const CF = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D uS,uB; uniform float uT; out vec4 o;
vec3 film(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){ vec4 s=texture(uS,uv); vec3 b=texture(uB,uv).rgb; vec3 c=pow(film((s.rgb+b*.095)*.8),vec3(1./2.2));
  float g=fract(sin(dot(gl_FragCoord.xy+fract(uT)*61.,vec2(12.9898,78.233)))*43758.5453)-.5; float l=max(c.r,max(c.g,c.b)); c+=g*.018*smoothstep(0.,.08,l);
  c=max(c,0.); o=vec4(c,clamp(max(s.a,max(c.r,max(c.g,c.b))),0.,1.)); }`;
const PALJ = [[0.12, 0.75, 1], [0.75, 0.32, 1], [0.15, 0.32, 1], [0.2, 1, 0.68], [1, 0.3, 0.62], [0.55, 0.8, 1]];
const RADJ = [1.92, 1.7, 1.82, 1.58];

const FACE = {
  idle:     { up: 0.262, lo: -0.25, curve: 0.085, mw: 0.19, op: 0, br: 0, bt: 0, by: 0.06, tilt: 0, lx: 0, ly: 0, spin: 1, glow: 0.2 },
  thinking: { up: 0.245, lo: -0.22, curve: -0.012, mw: 0.1, op: 0, br: 1, bt: 0.12, by: 0.11, tilt: -0.1, lx: 0.55, ly: 0.8, spin: 1.5, glow: 0.45 },
  working:  { up: 0.175, lo: -0.18, curve: 0.05, mw: 0.13, op: 0, br: 1, bt: 0.38, by: 0.02, tilt: 0, lx: 0, ly: -0.5, spin: 1.3, glow: 0.35 },
  happy:    { up: 0.25, lo: -0.02, curve: 0.09, mw: 0.23, op: 0.15, br: 0, bt: 0, by: 0.1, tilt: 0, lx: 0, ly: 0.25, spin: 1.9, glow: 0.7 },
  asking:   { up: 0.27, lo: -0.26, curve: 0.01, mw: 0.065, op: 0.075, br: 1, bt: -0.12, by: 0.15, tilt: 0.18, lx: 0, ly: 0.15, spin: 0.8, glow: 0.4 },
  worried:  { up: 0.232, lo: -0.24, curve: -0.07, mw: 0.15, op: 0, br: 1, bt: -0.5, by: 0.1, tilt: 0, lx: 0, ly: -0.25, spin: 0.5, glow: 0.08 },
  asleep:   { up: -0.07, lo: -0.085, curve: 0.03, mw: 0.08, op: 0, br: 0, bt: 0, by: 0.05, tilt: 0.12, lx: 0, ly: 0, spin: 0.2, glow: 0 },
};
// 3x3 matrices, row-major here and transposed on upload
export const mul = (a, b) => { const r = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[j + 3] + a[i * 3 + 2] * b[j + 6]); return r; };
export const rx = (t) => { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, c, -s, 0, s, c]; };
export const ry = (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rz = (t) => { const c = Math.cos(t), s = Math.sin(t); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const rgb = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));


// Idle acts: [seconds, (progress, out, direction)]. yaw/pit steer the head; turn/tilt/hop/sq move the body.
const env = (u, k = 5) => { const v = Math.min(1, Math.max(0, Math.min(u, 1 - u) * k)); return v * v * (3 - 2 * v); };
const ACT = {
  look: [3.2, (u, o, d) => { const s = Math.sin(u * 6.283) * env(u); o.yaw = 0.5 * s * d; o.lx = 0.75 * s * d; o.pit = -0.1 * env(u); }],
  glance: [1.5, (u, o, d) => { const e = env(u); o.lx = 0.8 * e * d; o.ly = 0.35 * e; o.yaw = 0.16 * e * d; }],
  watch: [4.2, (u, o) => { o.watch = env(u); o.up = 0.03 * env(u); o.curve = 0.015 * env(u); }],
  peek: [2.6, (u, o) => { const e = env(u); o.peek = e; o.tilt = 0.08 * e; o.curve = 0.02 * e; }],
  hop: [1.5, (u, o) => { const h = Math.abs(Math.sin(u * 6.283)); o.hop = 0.3 * h * env(u, 8); o.sq = (h - 0.45) * 0.1 * env(u, 8); o.limb = 0.05 * env(u); }],
  twirl: [1.7, (u, o, d) => { const v = u * u * (3 - 2 * u); o.turn = 6.2832 * v * d; o.hop = 0.22 * Math.sin(u * 3.1416); o.sq = 0.06 * Math.sin(u * 3.1416); o.limb = 0.05 * env(u); }],
  wave: [2.4, (u, o, d) => { const e = env(u); o.limb = 0.13 * e; o.tilt = (0.1 + 0.07 * Math.sin(u * 22)) * e * d; o.op = 0.11 * e; o.mw = 0.03 * e; }],
  giggle: [1.8, (u, o) => { const e = env(u); o.op = 0.12 * e; o.mw = 0.035 * e; o.lo = 0.21 * e; o.sq = 0.03 * Math.sin(u * 62) * e; o.tilt = 0.05 * Math.sin(u * 31) * e; }],
  stretch: [2.6, (u, o) => { const e = env(u, 4); o.sq = 0.1 * e; o.limb = 0.025 * e; o.up = -0.52 * e; o.hop = 0.05 * e; o.pit = -0.14 * e; o.curve = 0.02 * e; }],
  yawn: [3.2, (u, o) => { const e = env(u, 3.2); o.op = 0.15 * e; o.mw = -0.105 * e; o.curve = -0.05 * e; o.up = -0.52 * e; o.pit = -0.16 * e; o.sq = 0.05 * e; o.tilt = 0.06 * e; }],
  doze: [6.5, (u, o) => { const k = Math.min(1, Math.max(0, (u - 0.05) / 0.5)), a = u < 0.8 ? k : 0, w = u >= 0.8 ? env((u - 0.8) / 0.2, 4) : 0; o.up = -0.48 * a + 0.05 * w; o.lo = 0.02 * a; o.pit = (0.34 + 0.06 * Math.sin(u * 40)) * a - 0.08 * w; o.tilt = 0.16 * a; o.hop = 0.12 * w; o.sq = 0.05 * w; }],
};
const PLAY = {
  idle: ['look', 'glance', 'watch', 'watch', 'peek', 'hop', 'twirl', 'wave', 'giggle', 'stretch', 'yawn'],
  happy: ['hop', 'twirl', 'giggle', 'wave', 'peek', 'look'], asking: ['wave', 'peek', 'glance', 'hop'], worried: ['look', 'glance', 'peek'], working: ['glance'], asleep: [], thinking: [],
};
const ease = (u) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };
export const GATHER = 1.7, FLY = 1.5, FORM = 1.7, BORN = GATHER + FLY + FORM + 1.5, WAKE = 5.4;
const CHARGE = { thinking: 2.3, working: 3.8 };
export class Engine {
  constructor(canvas) {
    this.cv = canvas; this.chars = []; this.ptr = { x: 0, y: 0, on: false }; this.t = 0; this.scale = 1; this.follow = true; this.seen = 0; this.nodes = []; this.links = []; this.sent = []; this.lit = 1; this.cam = { x: 0, y: 0, z: 1, ox: 0, oy: 0, vx: 0, vy: 0, vz: 0, vox: 0, voy: 0, tx: 0, ty: 0, tz: 1, tox: 0, toy: 0 };
    const gl = this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return;
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const prog = (v, f) => { const p = gl.createProgram(); [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(([k, src]) => { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p)); const u = {}; return { p, u: (n) => n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n)) }; };
    const mesh = (data, n) => { const o = gl.createVertexArray(); gl.bindVertexArray(o); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); return { o, c: data.length / n }; };
    this.pc = prog(VERT, FRAG); this.po = prog(OV, OF); this.ps = prog(SV, SF); this.pr = prog(RV, RF); this.pp = prog(PV, PF);
    this.pd = prog(FV, DF); this.pu = prog(FV, UF); this.pf = prog(FV, CF);
    this.quad = mesh([-1, -1, 1, -1, -1, 1, 1, 1], 2);
    const st = []; for (let i = 0; i <= 180; i++) st.push(i / 180, -1, i / 180, 1); this.strip = mesh(st, 2);
    const pts = []; for (let i = 0; i < 90; i++) pts.push(Math.random(), Math.random(), Math.random()); this.dust = mesh(pts, 3);
    this.fbo = [];
  }
  target(i, w, h) {
    const gl = this.gl; let f = this.fbo[i];
    if (!f) { f = this.fbo[i] = { b: gl.createFramebuffer(), t: gl.createTexture() }; if (!i) f.z = gl.createRenderbuffer(); }
    if (f.w === w && f.h === h) return f; f.w = w; f.h = h;
    gl.bindTexture(gl.TEXTURE_2D, f.t); gl.texImage2D(gl.TEXTURE_2D, 0, this.hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, f.t, 0);
    if (!i) { gl.bindRenderbuffer(gl.RENDERBUFFER, f.z); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, f.z); }
    return f;
  }
  add(o) { const c = { x: 0, y: 0, s: 0, vx: 0, vy: 0, vs: 0, tx: 0, ty: 0, ts: 0, grow: 0, tint: '#0f56ff', rings: 4, mood: 'idle', f: { ...FACE.idle }, G: [1, 0, 0, 0, 1, 0, 0, 0, 1], wx: 0, wy: 0, yaw: 0, pit: 0, pop: 0, vp: 0, a: [0, 2.1, 4.2, 1], pr: [0.4, 1.7, 2.9, 4.4], seed: this.chars.length * 1.37, q: 0, dim: 1, burst: 0, hold: 0, at: 0, gx: 0, gy: 0, gt: 0, live: 0, act: null, rest: 1.2 + this.chars.length * 1.1, fx: {}, bt: 1 + this.chars.length * 0.7, e0: [0, 0, 1], life: 1, tlife: 1, form: 1, open: 1, bn: null, wk: null, as: null, want: null, X: 0, Y: 0, S: 0, ...o }; this.chars.push(c); return c; }
  size() { const w = this.cv.clientWidth, h = this.cv.clientHeight; this.d = Math.max(Math.min(Math.max(window.devicePixelRatio || 1, 1.6), 2) * this.scale, 0.8); const W = Math.round(w * this.d), H = Math.round(h * this.d); if (W && (this.cv.width !== W || this.cv.height !== H)) { this.cv.width = W; this.cv.height = H; } this.w = w; this.h = h; }
  touch() { this.seen = this.t; }
  begin(c, name, extra) { c.act = { name, t: 0, d: Math.random() < 0.5 ? -1 : 1, ...extra }; }
  // Birth: the core gathers energy, a spark splits off along a new thread, then light condenses into a body
  birth(c, dt) {
    const main = this.chars[0], a = c.bn, b = c.bn += dt, hit = (t) => a < t && b >= t;
    if (b < GATHER) { c.s = 0; c.x = main.x; c.y = main.y; c.vx = c.vy = c.vs = 0; c.form = c.open = c.grow = 0; c.as = 'asleep'; return; }
    if (hit(GATHER)) { main.burst = 1; main.vp += 9; main.q = 0.15; main.hold = 0; c.vp = 0; this.begin(main, 'peek', { mood: main.want || 'idle', who: c }); }
    if (b < GATHER + FLY) {
      const u = (b - GATHER) / FLY, e = 1 - Math.pow(1 - u, 2.4), dx = c.tx - main.x, dy = c.ty - main.y, l = Math.hypot(dx, dy) || 1, k = main.s * 0.3 / l, w = Math.sin(e * 3.1416) * l * 0.13 * (c.tx < main.x ? 1 : -1);
      const m = k + (1 - k) * e; c.x = main.x + dx * m - dy / l * w; c.y = main.y + dy * m + dx / l * w; c.s = c.ts * (0.5 + 0.2 * e); c.vx = c.vy = c.vs = 0; c.grow = 1; c.form = 0; c.open = 0.12 * u; return;
    }
    const u = (b - GATHER - FLY) / FORM; c.fly = false;
    if (hit(GATHER + FLY)) { c.vp = 5; c.burst = 0.7; this.begin(main, 'peek', { mood: main.want || 'idle', who: c }); this.chars.forEach((m) => { if (m !== c && m !== main && m.bn === null && m.sec === c.sec && m.ts > 0 && !m.act && (PLAY[m.mood] || []).length) this.begin(m, 'peek', { mood: m.mood, who: c, t: -Math.random() * 0.4 }); }); }
    c.form = ease(u * 1.05); c.open = ease((u - 0.15) / 0.85); c.q = Math.max(0, Math.sin(Math.min(1, u) * 3.1416)) * 0.95; c.rel = false; c.hold = 0;
    if (hit(GATHER + FLY + FORM)) { c.burst = 1; c.vp += 6; c.q = 0; }
    if (hit(GATHER + FLY + FORM + 0.25)) c.as = 'idle';
    if (hit(GATHER + FLY + FORM + 0.7)) { c.as = 'happy'; c.vp += 4; main.vp += 3; }
    if (b > BORN) this.settle(c);
  }
  // Waking: two heartbeats, colour floods out of the nucleus, orbits light one by one, eyes open
  waking(c, dt) {
    const a = c.wk, b = c.wk += dt, hit = (t) => a < t && b >= t, beat = (t) => Math.exp(-Math.pow((b - t) * 5, 2));
    if (hit(0.5) || hit(1.3)) c.vp += 3; if (hit(0.6) || hit(1.4)) c.burst = 0.4;
    c.life = Math.max(0.24 * beat(0.6) + 0.3 * beat(1.4), ease((b - 1.8) / 1.9)); c.as = 'asleep';
    if (b > 2.2) c.q = Math.min(1, (b - 2.2) / 1.5) * 0.9;
    if (hit(3.7)) { c.burst = 1; c.vp += 9; c.q = 0; } if (b >= 3.7) { c.q = 0; c.as = b < 4.5 ? 'asking' : 'happy'; } c.rel = false; c.hold = 0;
    if (b > WAKE) this.settle(c);
  }
  settle(c) { if (c.bn !== null) { c.bn = null; c.form = c.open = c.grow = 1; } if (c.wk !== null) { c.wk = null; c.life = 1; } c.as = null; c.q = 0; }
  // Orbits fill with light, the core glows, then everything is released in one pulse
  charge(c, dt, still) {
    const T = c.bn !== null || c.wk !== null ? 0 : c.as === 'thinking' ? GATHER * 0.8 : CHARGE[c.mood]; if (c.wk !== null || c.bn !== null) { c.burst *= Math.exp(-dt * 2.1); c.dim += (1 + c.q * 0.4 - c.dim) * (1 - Math.exp(-dt * 6)); return; }
    c.dim += ((T ? 0.4 + 0.8 * c.q : 1) + c.burst * 0.8 - c.dim) * (still ? 1 : 1 - Math.exp(-dt * 6));
    if (still) { c.q = T ? 0.75 : 0; c.burst = 0; return; }
    c.burst *= Math.exp(-dt * 2.1); if (c.burst < 0.01) c.burst = 0;
    const fire = () => { c.burst = 1; c.vp += 3.2; c.rel = true; c.hold = 0; };
    if (c.rel) { c.q -= dt * 1.7; if (c.q <= 0.04) { c.q = Math.max(0, c.q); c.rel = false; } }
    else if (T) { c.q = Math.min(1, c.q + dt / T); if (c.q === 1 && c.as !== 'thinking' && (c.hold += dt) > 0.45) fire(); }
    else if (c.q > 0.35) fire(); else c.q = Math.max(0, c.q - dt * 1.7);
  }
  idle(c, dt, still) {
    if (still) { c.fx = {}; c.act = null; c.live = c.at = 0; c.gx = c.gy = 0; return; }
    const quiet = this.t - this.seen, calm = !c.held && c.grow > 0.9 && c.ts > 0 && (!this.follow || quiet > 2.5);
    c.at += ((this.follow && this.ptr.on && quiet < 2.5 ? 1 : 0) - c.at) * (1 - Math.exp(-dt * 3));
    c.live += ((calm ? 1 : 0) - c.live) * (1 - Math.exp(-dt * (calm ? 4 : 7)));
    if ((c.gt -= dt) < 0) { c.gt = 0.9 + Math.random() * 2.4; const away = Math.random() < 0.65; c.gx = away ? (Math.random() - 0.5) * 0.5 : 0; c.gy = away ? (Math.random() - 0.5) * 0.26 : 0; }
    if ((c.bt -= dt) < -0.24) c.bt = Math.random() < 0.18 ? 0.09 : 1.6 + Math.random() * 3.6;
    if (c.act && (c.act.mood !== c.mood || (!calm && c.live < 0.05))) { c.act = null; c.rest = 0.8; }
    if (!c.act && calm && (c.rest -= dt) < 0) {
      const all = PLAY[c.mood] || [], mates = this.chars.filter((m) => m !== c && m.ts > 0 && m.grow > 0.9);
      let list = all.filter((n) => n !== c.last && (n !== 'peek' || mates.length)); if (c.mood === 'idle' && quiet > 22) list = list.concat(['doze', 'doze', 'yawn']);
      if (list.length) {
        const n = list[Math.floor(Math.random() * list.length)]; c.last = n; const o = { mood: c.mood };
        if (n === 'peek') { const m = o.who = mates[Math.floor(Math.random() * mates.length)]; if (!m.act && (PLAY[m.mood] || []).includes('peek')) this.begin(m, 'peek', { mood: m.mood, who: c, t: -0.35 }); }
        this.begin(c, n, o);
      }
      c.rest = 1.4 + Math.random() * 3.4;
    }
    const o = c.fx = {};
    if (c.act) {
      const a = c.act, A = ACT[a.name]; a.t += dt; const u = a.t / A[0];
      if (u >= 1) c.act = null;
      else if (u > 0) {
        A[1](u, o, a.d); for (const n in o) o[n] *= c.live;
        if (o.watch) { o.yaw = c.e0[0] / 1.9 * 0.42 * o.watch; o.pit = -c.e0[1] / 1.9 * 0.32 * o.watch; o.lx = c.e0[0] / 1.9 * 0.5 * o.watch; o.ly = c.e0[1] / 1.9 * 0.5 * o.watch; }
        if (o.peek && a.who) { const dx = a.who.x - c.x, dy = a.who.y - c.y, l = Math.hypot(dx, dy) || 1; o.yaw = dx / l * 0.48 * o.peek; o.pit = dy / l * 0.34 * o.peek; o.lx = dx / l * 0.35 * o.peek; }
      }
    }
  }
  /** Something goes from one to the other along the ribbon between them. 'orbit' is the core. */
  send(a, b) {
    const same = this.sent.filter((f) => f.a === a && f.b === b); if (same.length > 3) return;
    this.sent.push({ a, b, t: Math.min(0, ...same.map((f) => f.t - 0.3)), age: 0 });
  }
  who(id) { return id === 'orbit' ? this.chars[0] : this.chars.find((c) => c.id === id && !c.gone); }
  flights(dt, still) {
    if (still) { this.sent = []; for (const l of this.links) l.g = l.on ? 1 : 0; }
    for (const f of this.sent) {
      const a = this.who(f.a), b = this.who(f.b), was = f.t; f.age += dt;
      // It waits for someone who is still being born.
      if (!a || !b || a.bn !== null || b.bn !== null || a.wk !== null || b.grow < 0.9) { if (f.age > 20) f.t = 9; continue; }
      f.t += dt / 1.5;
      if (was <= 0 && f.t > 0) { a.vp += 3.5; a.burst = Math.max(a.burst, 0.45); }
      if (was < 0.94 && f.t >= 0.94 && f.t < 2) { b.vp += 5; b.burst = 0.8; }
    }
    this.sent = this.sent.filter((f) => f.t < 1.12);
    for (const l of this.links) l.g += ((l.on ? 1 : 0) - l.g) * (still ? 1 : 1 - Math.exp(-dt * 2.6));
    this.links = this.links.filter((l) => l.on || l.g > 0.01);
  }
  step(dt, still) {
    this.flights(dt, still);
    this.t += still ? 0 : dt;
    const main = this.chars[0], K = this.cam, far = Math.min(1, Math.hypot(K.tx - K.x, K.ty - K.y) / 1100);
    if (still) this.chars.forEach((c) => this.settle(c));
    this.gather = this.chars.some((c) => c.bn !== null && c.bn > 0 && c.bn < GATHER); if (main && main.wk === null) main.as = this.gather ? 'thinking' : null;
    const cs = (p, t, st) => { if (still) { K[p] = t; K['v' + p] = 0; return; } K['v' + p] += ((t - K[p]) * st - K['v' + p] * 2 * Math.sqrt(st)) * dt; K[p] += K['v' + p] * dt; };
    cs('x', K.tx, 9); cs('y', K.ty, 9); cs('z', K.tz * (1 - 0.42 * far), 11); cs('ox', K.tox, 14); cs('oy', K.toy, 14);
    const ls = still ? 1 : 1 - Math.exp(-dt * 1.6); if (main) this.lit += (main.life - this.lit) * (still ? 1 : 1 - Math.exp(-dt * 5));
    for (const n of this.nodes) n.g += ((n.on ? 1 : 0) - n.g) * (still ? 1 : 1 - Math.exp(-dt * 2.2));
    for (const c of this.chars) {
      if (c.bn !== null) this.birth(c, dt); else if (c.wk !== null) this.waking(c, dt); else c.life += (c.tlife - c.life) * ls;
      if (c.want) c.mood = c.as || c.want;
      this.charge(c, dt, still); this.idle(c, dt, still);
      const T = FACE[c.mood] || FACE.idle, k = still ? 1 : 1 - Math.exp(-dt * 7);
      for (const n in T) c.f[n] += (T[n] - c.f[n]) * k;
      const sp = (p, v, t, st, da) => { if (still) { c[p] = t; c[v] = 0; return; } c[v] += ((t - c[p]) * st - c[v] * da) * dt; c[p] += c[v] * dt; };
      if (c.bn === null || c.bn >= GATHER + FLY) { const st = c === main ? 15 : 46, da = c === main ? 7.2 : 10; sp('x', 'vx', c.tx, st, da); sp('y', 'vy', c.ty, st, da); sp('s', 'vs', c.ts, 60, 12); } sp('pop', 'vp', 0, 70, 8);
      if (c.bn === null) c.grow += ((c.ts > 0 ? 1 : 0) - c.grow) * (still ? 1 : 1 - Math.exp(-dt * 3));
      const dx = this.ptr.on ? this.ptr.x - c.X : 0, dy = this.ptr.on ? this.ptr.y - c.Y : 0, l = Math.hypot(dx, dy) || 1, m = Math.min(1, l / 300);
      const ix = Math.sin(this.t * 0.43 + c.seed) * 0.07, iy = Math.sin(this.t * 0.31 + c.seed * 2) * 0.05, kk = still ? 1 : 1 - Math.exp(-dt * 4.5);
      const z = c.mood === 'asleep' ? 0 : (1 - c.at) * (c.act ? 0.25 : 1);
      c.yaw += ((dx / l) * m * 0.5 * c.at + ix + c.gx * z + (c.fx.yaw || 0) - c.yaw) * kk; c.pit += ((dy / l) * m * 0.36 * c.at + iy + c.gy * z + (c.fx.pit || 0) - c.pit) * kk;
      c.boost = (c.hot ? 1.8 : 1) * c.f.spin * (1 + Math.min(4, Math.abs(c.pop) * 3)) * (1 + c.q * c.q * 2) + Math.min(2.5, Math.hypot(c.wx, c.wy) * 0.35) + (c === main ? Math.min(3, Math.hypot(c.vx, c.vy) * 0.002) : 0); c.boost *= 0.12 + 0.88 * c.life;
      if (!still) for (let i = 0; i < 4; i++) { c.a[i] += dt * c.boost * [1.15, 0.95, 1.35, 1.6][i]; c.pr[i] += dt * Math.min(c.boost, 3) * [0.3, -0.24, 0.2, -0.34][i]; }
      if (!c.held) { c.wx *= Math.exp(-dt * 0.9); c.wy *= Math.exp(-dt * 0.9); }
      if (c.wx || c.wy) c.G = mul(mul(rx(c.wy * dt), ry(c.wx * dt)), c.G);
    }
  }
  project() { const K = this.cam; for (const c of this.chars) { c.X = (c.x - K.x) * K.z + K.ox; c.Y = (c.y - K.y) * K.z + K.oy; c.S = c.s * K.z; } for (const n of this.nodes) { n.X = (n.x - K.x) * K.z + K.ox; n.Y = (n.y - K.y) * K.z + K.oy; } }
  draw(still) {
    this.project(); const gl = this.gl; if (!gl) return; this.size(); if (!this.w) return; const K = this.cam;
    const W = this.cv.width, H = this.cv.height, main = this.chars[0]; if (!main || !W || !H) return;
    const F = this.target(0, W, H), L = []; for (let i = 1, w = W, h = H; i < 7; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); L.push(this.target(i, w, h)); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.b); gl.viewport(0, 0, W, H); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
    const use = (p) => { gl.useProgram(p.p); gl.uniform2f(p.u('uRes'), this.w, this.h); gl.uniform1f(p.u('uT'), this.t); };
    use(this.pp); gl.uniform1f(this.pp.u('uD'), this.d); const px0 = this.follow && this.ptr.on ? [this.ptr.x / this.w - 0.5, this.ptr.y / this.h - 0.5] : [0, 0], par = this.par = this.par || [0, 0]; par[0] += (px0[0] - par[0]) * 0.08; par[1] += (px0[1] - par[1]) * 0.08; gl.uniform2f(this.pp.u('uM'), par[0], par[1]); gl.uniform2f(this.pp.u('uC'), K.x * 0.00042, K.y * 0.00042); gl.uniform1f(this.pp.u('uLife'), this.lit); gl.bindVertexArray(this.dust.o); gl.drawArrays(gl.POINTS, 0, this.dust.c);
    use(this.pr); gl.bindVertexArray(this.strip.o);
    // Where the things on their way from a to b, or back, are now.
    const way = (a, b) => { const go = [-9, -9, -9, -9], dir = [1, 1, 1, 1]; let i = 0; for (const f of this.sent) { const on = f.a === a && f.b === b, back = f.a === b && f.b === a; if ((!on && !back) || f.t <= 0 || i > 3) continue; const u = f.t < 1 ? f.t * f.t * (3 - 2 * f.t) : 1 + (f.t - 1) * 2; go[i] = on ? 0.08 + 0.86 * u : 0.92 - 0.86 * u; dir[i++] = on ? 1 : -1; } return [go, dir, i]; };
    const wide = Math.min(1.1, K.z * 1.15), rib = (ax, ay, bx, by, grow, k, tint, hot, w, soft, arc = 0, to = tint, go = null) => { if (grow < 0.02 || Math.max(ax, bx) < -40 || Math.min(ax, bx) > this.w + 40 || Math.max(ay, by) < -40 || Math.min(ay, by) > this.h + 40) return; const p = this.pr; gl.uniform2f(p.u('uP'), ax, ay); gl.uniform2f(p.u('uQ'), bx, by); gl.uniform1f(p.u('uGrow'), grow); gl.uniform1f(p.u('uK'), k); gl.uniform1f(p.u('uSag'), (k % 2 ? -1 : 1) * Math.min(26, this.w * 0.03) * wide * w); gl.uniform1f(p.u('uW'), Math.min(17, this.w * 0.022) * wide * w); gl.uniform1f(p.u('uZ'), Math.max(0.45, Math.min(1, wide))); gl.uniform1f(p.u('uHot'), hot); gl.uniform1f(p.u('uSoft'), soft); gl.uniform3fv(p.u('uTint'), tint); gl.uniform3fv(p.u('uTo'), to); gl.uniform1f(p.u('uArc'), arc); gl.uniform4fv(p.u('uGo'), go ? go[0] : [-9, -9, -9, -9]); gl.uniform4fv(p.u('uWay'), go ? go[1] : [1, 1, 1, 1]); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.strip.c, 8); };
    const lk = Math.min(1, Math.max(0, (0.72 - K.z) / 0.16));
    // In an organization everything flows down from the person: to each chief, to its leaders, to their sub-agents.
    const you = this.chars.find((c) => c.you && !c.gone && c.s > 1); if (you) { const go = way('you', 'orbit'); this.nodes.forEach((n, i) => rib(you.X, you.Y, n.X, n.Y, n.g * main.life * you.grow, i + 3, rgb('#ffb23f'), 1, 1.2, 1, 0, rgb('#4f9bff'), go)); }
    this.nodes.forEach((n, i) => { if (i && !you && this.nodes[n.up || 0]) { const m = this.nodes[n.up || 0]; rib(m.X, m.Y, n.X, n.Y, n.g * main.life, i, rgb('#2f80ff'), 0, 0.7 + 0.8 * lk, 0.22 + 0.78 * lk); } });
    this.chars.slice(1).forEach((c, i) => { if (c.node || c.you || c.chief || c.s < 2) return; const up = c.boss && this.who(c.boss), n = (up && up.s > 2 ? up : null) || this.nodes[c.sec] || main; const go = way(up ? c.boss : 'orbit', c.id); rib(n.X, n.Y, c.X, c.Y, c.grow, i, rgb(c.tint), c.hot || c.sel || go[2] ? 1 : 0, up ? 0.6 : 1, 1, 0, rgb(c.tint), go); });
    // Teammates: the link bends around the core and takes the colour of whoever is near.
    this.links.forEach((l, i) => {
      const a = this.who(l.a), b = this.who(l.b); if (!a || !b || a.s < 2 || b.s < 2 || l.g < 0.02) return;
      const dx = b.X - a.X, dy = b.Y - a.Y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d, side = ((a.X + b.X) / 2 - main.X) * nx + ((a.Y + b.Y) / 2 - main.Y) * ny, out = side < 0 ? -1 : 1;
      const need = Math.max(0, main.S * 0.56 - Math.abs(side)), arc = out * (Math.abs(dx) > Math.abs(dy) ? Math.max(d * 0.09, need) : Math.max(d * 0.38, 78 * K.z)) * (0.55 + 0.45 * l.g), go = way(l.a, l.b);
      rib(a.X, a.Y, b.X, b.Y, Math.min(a.grow, b.grow), i + 2, rgb(a.tint), go[2] ? 1 : 0.25, 0.72, l.g * (go[2] ? 1 : 0.8) * (this.org ? 1 : Math.min(1, Math.max(0, (K.z - 0.4) / 0.2))), arc, rgb(b.tint), go);
    });
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    for (const c of [...this.chars.slice(1), main]) {
      if (c.S < 4 || c.X < -c.S * 1.4 || c.X > this.w + c.S * 1.4 || c.Y < -c.S * 1.4 || c.Y > this.h + c.S * 1.4) continue; const f = c.f, x = c.fx, F0 = (n) => x[n] || 0, t = this.t + c.seed, r = c.S / 2, happy = c.mood === 'happy', px = 5.2 / (c.S * this.d);
      const hop = still || !happy ? 0 : Math.pow(Math.abs(Math.sin(t * 3)), 0.8), nap = c.mood === 'asleep', shake = still ? 0 : Math.max(0, c.q - 0.6) * 0.02 * Math.sin(this.t * 55), bob = (still ? 0 : Math.sin(t * 1.25) * 0.04 + hop * 0.08) + F0('hop'), pp = c.pop - c.q * 0.45;
      const sq = still ? 1 : 1 + Math.sin(t * 1.25 + 0.8) * 0.012 + (happy ? (hop - 0.5) * 0.035 : 0) + c.pop * 0.06 + F0('sq') + (nap && !still ? Math.sin(t * 1.25) * 0.02 : 0) - c.q * 0.02, glow = Math.max(0, f.glow + c.pop * 0.6 + c.q * 0.85 + c.burst * 0.5 + (c.hot ? 0.3 : 0)), al = c.form < 0.99 ? Math.min(1, c.S / 14) : Math.min(1, c.S / 34);
      const M = [], E = [], C = [], tb = [1.2, 1.02, 1.36, 0.8], tz = [0.5, -0.7, 1.5, -1.6];
      for (let i = 0; i < 4; i++) { const m = mul(mul(c.G, ry(-c.pr[i])), mul(rz(-tz[i] - Math.sin(c.pr[i]) * 0.4), rx(-tb[i]))); M.push(...m); if (i < c.rings) for (let j = 0; j < 2; j++) { const an = (i % 2 ? -1 : 1) * c.a[i] + j * Math.PI + i * 0.7, R = RADJ[i] * (1 + pp * 0.14) * (0.3 + 0.7 * c.open), lv = c.life * c.open, ex = Math.cos(an) * R, ey = Math.sin(an) * R; E.push(m[0] * ex + m[1] * ey, m[3] * ex + m[4] * ey, m[6] * ex + m[7] * ey); C.push(...PALJ[(i * 2 + j) % 6].map((v) => v * (0.8 + glow * 0.6) * lv)); } }
      c.e0 = E.slice(0, 3); while (E.length < 24) { E.push(9); C.push(0); }
      const specks = c.rings > 2 ? 70 : 18, sparks = c.q > 0.02 ? c.rings * 16 : 0;
      const set = (p) => { use(p); gl.uniform4f(p.u('uBox'), c.X + shake * r, c.Y - bob * r * c.form, r, r); gl.uniform1f(p.u('uPx'), px); gl.uniform1f(p.u('uPop'), pp); gl.uniform1f(p.u('uQ'), c.q); gl.uniform1f(p.u('uDim'), c.dim); gl.uniform1i(p.u('uS'), specks); gl.uniform1f(p.u('uLife'), c.life); gl.uniform1f(p.u('uForm'), c.form); gl.uniform1f(p.u('uOpen'), c.open); gl.uniform1f(p.u('uGlow'), glow); gl.uniform1f(p.u('uAlpha'), al); gl.uniform1f(p.u('uSpin'), c.boost || 1); gl.uniform1i(p.u('uN'), c.rings); gl.uniform1f(p.u('uSeed'), c.seed); gl.uniformMatrix3fv(p.u('uM[0]'), true, M); gl.uniform1fv(p.u('uA[0]'), c.a); return p; };
      gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const p = set(this.pc), u = (n) => p.u(n); gl.bindVertexArray(this.quad.o);
      gl.uniform3fv(u('uTint'), rgb(c.tint)); gl.uniform3fv(u('uE[0]'), E); gl.uniform3fv(u('uC[0]'), C);
      gl.uniformMatrix3fv(u('uHead'), true, mul(rz(f.tilt + F0('tilt') + (still ? 0 : Math.sin(t * 0.6) * 0.03)), mul(rx(-c.pit), ry(-c.yaw - F0('turn')))));
      gl.uniform1f(u('uLimb'), F0('limb')); gl.uniform1f(u('uBurst'), c.burst);
      const bl = still || c.bt > 0 ? 1 : Math.pow(Math.min(1, Math.abs(c.bt + 0.12) / 0.12), 1.4), lo = f.lo + F0('lo');
      const up = lo + 0.012 + Math.max(0, f.up + F0('up') - lo - 0.012) * bl, shut = 1 - Math.min(1, Math.max(0, (up - lo) / 0.3)); gl.uniform4f(u('uEye'), 1 - 0.17 * shut, up, lo, sq); gl.uniform4f(u('uMouth'), f.curve + F0('curve'), f.mw + F0('mw'), f.op + F0('op') + (nap && !still ? 0.02 + 0.02 * Math.sin(t * 1.25) : 0), f.br);
      gl.uniform4f(u('uLook'), f.lx + c.yaw * 1.3 + F0('lx'), f.ly - c.pit * 1.5 + F0('ly'), f.bt, f.by); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.depthMask(false); gl.blendFunc(gl.ONE, gl.ONE);
      set(this.po); gl.bindVertexArray(this.strip.o); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, this.strip.c, c.rings * 4);
      set(this.ps); gl.bindVertexArray(this.quad.o); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, c.rings * 24 + specks + sparks);
    }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(this.quad.o); gl.activeTexture(gl.TEXTURE0);
    const pass = (p, src, dst, k) => { gl.useProgram(p.p); gl.bindFramebuffer(gl.FRAMEBUFFER, dst.b); gl.viewport(0, 0, dst.w, dst.h); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(p.u('uS'), 0); gl.uniform2f(p.u('uH'), 0.5 / (k ? src.w : dst.w), 0.5 / (k ? src.h : dst.h)); if (k) gl.uniform1f(p.u('uK'), k); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
    L.forEach((l, i) => pass(this.pd, i ? L[i - 1] : F, l));
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = L.length - 1; i > 0; i--) pass(this.pu, L[i], L[i - 1], 0.8); gl.disable(gl.BLEND);
    gl.useProgram(this.pf.p); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.bindTexture(gl.TEXTURE_2D, F.t); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, L[0].t); gl.uniform1i(this.pf.u('uS'), 0); gl.uniform1i(this.pf.u('uB'), 1); gl.uniform1f(this.pf.u('uT'), still ? 0 : this.t); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.activeTexture(gl.TEXTURE0);
  }
}
