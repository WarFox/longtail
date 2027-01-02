// GLSL for Longtail. Every uniform is computed in Blood and arrives as one array, U.
const HEAD = `#version 300 es
precision highp float;precision highp int;
uniform vec4 U[21];
#define EYE U[4].xyz
#define T U[4].w
#define DIST U[5].z
#define BOOST U[5].w
#define SUN U[6].xyz
#define STARS U[6].w
#define TOP U[7].rgb
#define HOR U[8].rgb
#define SUNC U[9].rgb
#define BEAT U[9].w
vec3 bend(vec3 p){float d=max(0.,-p.z+4.);p.x+=U[5].x*d*d;p.y+=U[5].y*d*d;return p;}
vec4 proj(vec3 p){return U[0].xyzz*0.+vec4(dot(vec4(U[0].x,U[1].x,U[2].x,U[3].x),vec4(p,1.)),dot(vec4(U[0].y,U[1].y,U[2].y,U[3].y),vec4(p,1.)),dot(vec4(U[0].z,U[1].z,U[2].z,U[3].z),vec4(p,1.)),dot(vec4(U[0].w,U[1].w,U[2].w,U[3].w),vec4(p,1.)));}
vec3 air(vec3 d){float y=abs(d.y);vec3 c=mix(HOR,TOP,pow(clamp(y*1.7,0.,1.),.6));float s=max(dot(vec3(d.x,y,d.z),SUN),0.);return c+SUNC*(pow(s,8.)*.12+pow(s,48.)*.28);}
vec3 lantern(vec3 c,vec3 p){float d=max(0.,-p.z)+.5*length(p.xy-U[18].xy),r=U[11].w;return c*mix(vec3(1.),vec3(1.2,1.05,.85)*max(.045,exp(-d*d/(r*r))),U[10].w);}
vec3 fog(vec3 c,vec3 p){vec3 r=p-EYE;float d=length(r);float f=1.-exp(-pow(d*.0082,2.2));return mix(c,air(r/d),f);}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
vec3 light(vec3 col,vec3 n,vec3 p,float glow){
  vec3 v=normalize(EYE-p);if(dot(n,v)<0.)n=-n;
  float w=dot(n,SUN)*.5+.5;w*=w;
  vec3 amb=mix(HOR*.55+TOP*.2,TOP*.75+HOR*.25,n.y*.5+.5)*.5+.04;
  vec3 c=col*(amb+SUNC*w*1.05);
  float rim=pow(1.-max(dot(n,v),0.),3.);
  c+=(HOR*.5+col*.5)*rim*.38;
  return c+col*glow;
}
`;
export const SH = {
sky: [`${HEAD}out vec3 d;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;d=U[17].xyz+p.x*U[15].xyz+p.y*U[16].xyz;gl_Position=vec4(p,1.,1.);}`,
`${HEAD}in vec3 d;out vec4 o;uniform float lite;
float fbm(vec2 p){return vnoise(p)*.55+vnoise(p*2.1+7.)*.28+vnoise(p*4.3+3.)*.17;}
void main(){
  vec3 r=normalize(d);bool below=r.y<0.;r.y=abs(r.y);
  if(below)r=normalize(r+vec3(.012*sin(r.y*190.+T*2.),0.,0.));
  vec3 c=air(r);
  if(STARS>.01){
    vec2 g=r.xz/(r.y+.35)*46.;vec2 i=floor(g);float h=hash(i);vec2 q=fract(g)-.5-(vec2(hash(i+3.),hash(i+9.))-.5)*.6;
    c+=STARS*step(.82,h)*smoothstep(.12,.0,length(q))*(.6+.6*sin(T*3.+h*40.))*vec3(1.,.95,.9)*1.6;
    float a=r.x*2.2+.6*sin(r.x*3.+T*.25);float band=exp(-pow((r.y-.34-.12*sin(a*1.7+T*.2))*7.,2.));
    float curtain=.45+.55*sin(a*17.+3.*sin(a*4.+T*.7));
    c+=STARS*band*curtain*mix(vec3(.05,1.,.55),vec3(.9,.15,1.),smoothstep(.25,.55,r.y))*.85;
  }
  // A ringed neighbour world, low on the far side from the sun.
  vec3 pc=normalize(vec3(-SUN.x*1.5-.12,.42,-1.));vec3 px=normalize(cross(pc,vec3(0,1,0)));vec3 py=cross(px,pc);
  vec2 q=vec2(dot(r,px),dot(r,py))/.17;float l=length(q);
  if(dot(r,pc)>.5&&l<2.4){
    vec2 e=mat2(.94,-.34,.34,.94)*q;float rr=length(e*vec2(1.,3.6));float ring=smoothstep(1.35,1.42,rr)*smoothstep(2.12,2.05,rr)*(.55+.35*sin(rr*26.));
    vec3 pa=mix(U[12].rgb,U[10].rgb,.5+.5*sin(e.y*8.+.6*sin(e.x*3.)));
    float z=sqrt(max(0.,1.-l*l));float li=.35+.85*max(0.,dot(vec3(q,z),normalize(vec3(sign(SUN.x)*.7,.3,.5))));
    vec3 body=mix(pa*li,HOR,.35);float disc=smoothstep(1.,.985,l);
    float front=e.y<0.?1.:0.;
    c=mix(c,mix(U[11].rgb,HOR,.3)*1.1,ring*.8*(1.-front));c=mix(c,body,disc*.92);c=mix(c,mix(U[11].rgb,HOR,.3)*1.1,ring*.8*front);
  }
  float s=dot(r,SUN);
  c=mix(c,SUNC*1.55,smoothstep(.9925,.9935,s));
  c+=SUNC*.16*smoothstep(.978,.9785,s)+SUNC*.09*smoothstep(.955,.9555,s);
  vec2 cp=r.xz/(r.y+.16)*1.15+vec2(U[5].z*.0006,-U[5].z*.002);
  float n,m;if(lite>.5){n=vnoise(cp*1.6);m=n-.12;}else{n=fbm(cp+vec2(T*.01,0.));m=fbm(cp+SUN.xz*vec2(.22,-.1)+vec2(T*.01,0.));}
  float cl=smoothstep(.5,.66,n)*smoothstep(.015,.16,r.y);
  vec3 cc=mix(mix(HOR,TOP,.35)*.92,SUNC*.55+HOR*.6,clamp(.55+(n-m)*3.2,0.,1.));
  c=mix(c,cc,cl*.82*(1.-.6*STARS));
  o=vec4(below?c*.93:c,1.);
}`],
land: [`${HEAD}layout(location=0)in vec2 a;out vec3 w;out vec3 v;
float ground(vec2 p){float q=abs(p.x+3.*sin(p.y*.021));float s=smoothstep(8.5,25.,q);return s*(6.5+3.2*sin(p.x*.11+p.y*.043)+2.4*sin(p.y*.087-p.x*.06))-1.3;}
void main(){float zr=14.-a.y*2.+mod(DIST,2.);w=vec3(a.x,0.,DIST-zr);w.y=max(ground(w.xz),0.);v=bend(vec3(w.xy,zr));gl_Position=proj(v);}`,
`${HEAD}in vec3 w;in vec3 v;out vec4 o;
float ground(vec2 p){float q=abs(p.x+3.*sin(p.y*.021));float s=smoothstep(8.5,25.,q);return s*(6.5+3.2*sin(p.x*.11+p.y*.043)+2.4*sin(p.y*.087-p.x*.06))-1.3;}
void main(){
  float h=ground(w.xz);vec3 ray=normalize(v-EYE);
  // Soft shadow of the dragon, sampled along its spine.
  float zr=DIST-w.z,sh=0.;
  for(int i=0;i<4;i++){vec2 c=vec2(U[19][i],1.5+float(i)*2.4);float r=1.1+U[20][i]*.12;sh+=exp(-dot(vec2(w.x,zr)-c,vec2(w.x,zr)-c)/(r*r*1.6))/(1.+U[20][i]*.12);}
  sh=min(sh,1.)*.55;
  if(h<0.){
    float d=length(v-EYE);float far=smoothstep(110.,20.,d);
    vec2 p=w.xz;
    vec2 g=vec2(cos(p.x*1.1+p.y*.6+T*1.7)+.6*cos(p.x*2.7-p.y*1.9+T*2.3),cos(p.y*1.4+p.x*.5+T*1.3)+.6*cos(p.y*3.1+p.x*1.2-T*2.))*.05*far;
    vec3 n=normalize(vec3(g.x,1.,-g.y));
    float fr=pow(1.-max(dot(n,-ray),0.),3.);
    vec3 r=reflect(ray,n);
    float gl=pow(max(dot(normalize(vec3(r.x,abs(r.y),r.z)),SUN),0.),150.);
    float tw=step(.985,vnoise(p*3.+T*.8))*far;
    vec3 c=U[13].rgb*(.5+.35*SUNC)+SUNC*(gl*2.4+tw*.5);
    c*=1.-sh*.7;
    // Foam where water meets land, and rings that run out from the banks with the beat.
    float foam=smoothstep(-.17,-.03,h+.05*sin(p.y*1.7+T*2.));
    float lap=smoothstep(.06,.0,abs(fract(h*1.5+T*.22)-.5))*smoothstep(-1.15,-.2,h)*.3;
    c=mix(c,mix(HOR,vec3(1.),.6),clamp(foam*.85+lap,0.,1.));
    float a=mix(.58,.2,fr)+foam*.6+lap+gl+tw*.4+sh*.3;
    c=lantern(c,v);
    float f=1.-exp(-pow(d*.0082,2.2));
    o=vec4(mix(c,air(ray),f),clamp(max(a,f),0.,1.));return;
  }
  float e=.35;vec3 n=normalize(vec3(ground(w.xz-vec2(e,0))-ground(w.xz+vec2(e,0)),2.*e,-(ground(w.xz-vec2(0,e))-ground(w.xz+vec2(0,e)))));
  // Flower-field rows that follow the river.
  float x=(w.x+3.*sin(w.z*.021))/2.6;float id=floor(x),fx=fract(x);
  float aa=fwidth(x);float k=hash(vec2(id,2.));
  vec3 col=k<.38?U[10].rgb:k<.7?U[11].rgb:U[12].rgb;
  float gap=1.-smoothstep(.06,.1+aa,min(fx,1.-fx))*1.;
  vec2 dots=vec2(fx*5.,w.z*1.9);float dt=smoothstep(.42,.2,length(fract(dots)-.5));float nearf=smoothstep(60.,12.,length(v-EYE));
  col*=mix(.94,.74+.5*dt,nearf);
  col=mix(col,U[14].rgb*.8,gap*(1.-smoothstep(.15,.5,aa)));
  col=mix(vec3(1.,.86,.6)*mix(vec3(1.),SUNC,.4),col,smoothstep(.25,.6,h+.08*sin(w.z*2.)));
  vec3 c=lantern(light(col,n,v,.03),v);c*=1.-sh;
  o=vec4(fog(c,v),1.);
}`],
inst: [`${HEAD}layout(location=0)in vec3 a;layout(location=1)in vec3 b;layout(location=2)in vec2 t;
layout(location=3)in vec4 i0;layout(location=4)in vec4 i1;layout(location=5)in vec4 i2;
uniform int kind;uniform float mir;
out vec3 v;out vec3 n;out vec3 col;out float glow;flat out float tint;out vec3 lp;
void main(){
  vec3 p=a;float an=i1.w;
  if(kind==0&&t.y>.5){float r=mix(.2,1.,an);p.xz*=r;p.y=1.+(p.y-1.)*mix(2.6,1.,an)+(1.-an)*length(a.xz)*.5;}
  if(kind==7){if(t.y>.5){float k=-p.y;p.x+=sin(an-k*1.6)*.16*k;p.z+=cos(an*.8-k*1.4)*.14*k;}else{float s=sin(an);p.xz*=1.+.09*s;p.y*=1.-.1*s;}}
  if(kind==10){p.y+=sin(an-p.z*.5)*.3*smoothstep(-1.,4.5,p.z);if(t.y>.5)p.y+=sin(an*.7)*abs(p.x)*.35;}
  lp=p;
  float cy=cos(i1.x),sy=sin(i1.x),cp=cos(i1.y),sp=sin(i1.y),cr=cos(i1.z),sr=sin(i1.z);
  mat3 R=mat3(cy,0,-sy,0,1,0,sy,0,cy)*mat3(1,0,0,0,cp,sp,0,-sp,cp)*mat3(cr,sr,0,-sr,cr,0,0,0,1);
  p=R*p*i0.w+i0.xyz;n=R*b;
  if(mir>.5){p.x+=.1*sin(p.y*3.+T*3.);p.y=-p.y;n.y=-n.y;}
  v=bend(p);col=i2.rgb;glow=i2.a;tint=t.x;gl_Position=proj(v);
}`,
`${HEAD}in vec3 v;in vec3 n;in vec3 col;in float glow;flat in float tint;in vec3 lp;out vec4 o;uniform float mir;uniform int kind;
void main(){
  vec3 c=col;float g=.04;int t=int(tint+.5);
  if(t==1)c=mix(U[14].rgb,U[12].rgb,.2);
  else if(t==2){c=vec3(1.,.9,.74);g=.05;}
  else if(t==3)c=kind==8?vec3(.035,.012,.05):mix(vec3(.05,.012,.075),TOP*.12,.4);
  else if(t==4)g=glow;
  else if(t==5){c=vec3(1.,.72,.09);g=.22;}
  else if(t==6)c=mix(vec3(.42,.2,.16),U[10].rgb,.25);
  else if(t==7){c=vec3(1.);g=1.2;}
  vec3 m=normalize(n);
  if(kind==8&&t==0){float s=.5+.5*sin(lp.z*22.)*sin(lp.x*22.);c*=.9+.16*s;g=.08+glow*.4;}
  vec3 r=light(c,m,v,g);
  vec3 e=normalize(EYE-v);vec3 f=dot(m,e)<0.?-m:m;
  if(kind==2){float s=pow(max(dot(reflect(-e,f),SUN),0.),12.);r+=s*1.5+c*pow(1.-max(dot(f,e),0.),2.)*1.2;}
  if(kind==8)r+=SUNC*pow(max(dot(reflect(-e,f),SUN),0.),28.)*.5;
  if(kind==4&&t==3)r+=vec3(1.,.05,.18)*pow(1.-max(dot(f,e),0.),2.5)*.9;
  if(kind==5&&t==3)r+=vec3(.8,.08,.4)*pow(1.-max(dot(f,e),0.),2.5)*.5;
  // Gems, hoops and jellies shine by themselves in the dark; everything else needs the lantern.
  if(kind!=2&&kind!=3&&kind!=7&&kind!=11)r=lantern(r,v);
  o=vec4(fog(r,v),1.);
  if(mir>.5)o.rgb*=.82;
}`],
skin: [`${HEAD}layout(location=0)in vec3 a;layout(location=1)in vec3 b;layout(location=2)in vec4 c;layout(location=3)in vec2 t;uniform float mir;
out vec3 v;out vec3 n;out vec4 col;out vec2 uv;
void main(){vec3 p=a;n=b;if(mir>.5){p.x+=.1*sin(p.y*3.+T*3.);p.y=-p.y;n.y=-n.y;}v=bend(p);col=c;uv=t;gl_Position=proj(v);}`,
`${HEAD}in vec3 v;in vec3 n;in vec4 col;in vec2 uv;out vec4 o;uniform float mir;
void main(){
  vec3 c=col.rgb;vec3 m=normalize(n);float g=col.a*.38;
  if(uv.y>-.5){
    // Overlapping round scales.
    vec2 s=vec2(uv.y*16.,uv.x*4.2);float row=floor(s.y);s.x+=.5*mod(row,2.);vec2 f=fract(s)-vec2(.5,.15);
    float d=length(f*vec2(1.,.8));float edge=smoothstep(.38,.6,d);
    float belly=smoothstep(.2,.45,c.g*step(.8,c.r));
    c*=1.+.28*(1.-edge)-.34*edge*(1.-belly*.6);
    m=normalize(m+vec3(f.x,0.,f.y)*.35);
  }
  vec3 r=light(c,m,v,g+.06);
  vec3 e=normalize(EYE-v);if(dot(m,e)<0.)m=-m;
  r+=SUNC*pow(max(dot(reflect(-e,m),SUN),0.),26.)*.55;
  if(uv.y<-.5)r+=c*pow(max(dot(-e,SUN),0.),3.)*.8; // light through the membranes
  o=vec4(fog(r,v),1.);if(mir>.5)o.rgb*=.82;
}`],
spark: [`${HEAD}layout(location=0)in vec4 a;layout(location=1)in vec4 c;uniform float px;out vec4 col;
void main(){vec3 p=bend(a.xyz);gl_Position=proj(p);gl_PointSize=clamp(a.w*px*2./max(gl_Position.w,.5),1.,px*.09);col=c;col.a*=smoothstep(.6,3.,gl_Position.w);}`,
`${HEAD}in vec4 col;out vec4 o;void main(){float d=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,.0,d);a=a*a+.9*smoothstep(.42,.3,d);o=vec4(col.rgb*a*col.a*1.25,0.);}`],
down: [`#version 300 es
out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0.,1.);}`,
`#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D s;uniform vec2 h;uniform float cut;
vec3 g(vec2 p){vec3 c=min(texture(s,p).rgb,vec3(9.));if(cut<=0.)return c;float l=max(c.r,max(c.g,c.b));return c*max(l-cut,0.)/max(l,.001);}
void main(){vec3 c=g(uv)*4.+g(uv-h)+g(uv+h)+g(uv+vec2(h.x,-h.y))+g(uv+vec2(-h.x,h.y));o=vec4(c/8.,1.);}`],
up: [null,`#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D s;uniform vec2 h;
void main(){vec3 c=texture(s,uv+vec2(-h.x*2.,0)).rgb+texture(s,uv+vec2(h.x*2.,0)).rgb+texture(s,uv+vec2(0,h.y*2.)).rgb+texture(s,uv+vec2(0,-h.y*2.)).rgb
+2.*(texture(s,uv+h).rgb+texture(s,uv-h).rgb+texture(s,uv+vec2(-h.x,h.y)).rgb+texture(s,uv+vec2(h.x,-h.y)).rgb);o=vec4(c/12.,1.);}`],
final: [null,`#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D s;uniform sampler2D b;uniform float glow;uniform vec4 fx;uniform vec2 asp;uniform float calm;
float h1(float x){return fract(sin(x*91.7)*4358.5);}
void main(){
  vec2 q=uv-.5;float r=dot(q,q);float ab=(.003+.016*fx.x*(1.-calm)+.02*fx.z*(1.-calm))*r*4.;
  vec3 c=vec3(texture(s,uv-q*ab).r,texture(s,uv).g,texture(s,uv+q*ab).b);
  if(glow>.5)c+=texture(b,uv).rgb*(.34+.06*fx.x);
  vec2 k=q*asp;float a=atan(k.y,k.x)*9.;float i=floor(a*3.);float ln=smoothstep(.5,.0,abs(fract(a*3.)-.5))*step(.72,h1(i+floor(fx.w*14.)));
  c+=ln*smoothstep(.09,.5,r*2.)*fx.x*.28*(1.-calm);
  c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(1.1,.35,.5),fx.z*.55*smoothstep(.02,.4,r));
  c+=fx.y*.5;
  c*=1.-r*.38;
  // Soft shoulder that keeps hot colours saturated.
  float l=dot(c,vec3(.25,.65,.1));c=max(mix(vec3(l),c,1.28),0.);vec3 t=c/(1.+c*.3)*1.2;t=mix(t,t*t*(3.-2.*min(t,vec3(1.))),.38);
  t=min(t,vec3(1.));
  o=vec4(pow(t,vec3(1./2.2))+(h1(uv.x*913.+uv.y*7919.)-.5)/255.,1.);
}`]};
SH.up[0] = SH.final[0] = SH.down[0];
