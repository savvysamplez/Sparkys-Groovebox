// Turns worlds.mjs and flats.mjs into visuals the player can show: node build.mjs [out.json] [only,these,numbers]
import { writeFileSync } from "node:fs";
import worlds from "./worlds.mjs";
import flats from "./flats.mjs";
import * as tunnels from "./tunnels.mjs";
import * as dives from "./dives.mjs";

const LIB = `
#define tt q1
#define kK q2
#define kS q3
#define kN q4
#define kB q5
#define kM q6
#define kT q7
#define ago q8
#define side q9
#define luck q10
#define kG q11
#define TAU 6.2831853
vec3 G;
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}
float h1(float n){return fract(sin(n*12.9898+4.1)*43758.5453);}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float h3(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*n3(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
vec3 pal(float t){return .5+.5*cos(TAU*(t+vec3(0.,.33,.67)));}
vec2 cm(vec2 a,vec2 b){return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
vec2 cd(vec2 a,vec2 b){return vec2(dot(a,b),a.y*b.x-a.x*b.y)/max(dot(b,b),1e-9);}
vec2 pmod(vec2 p,float n){float s=TAU/n,a=atan(p.y,p.x);a=mod(a+s*.5,s)-s*.5;return length(p)*vec2(cos(a),sin(a));}
vec2 U(vec2 a,vec2 b){return a.x<b.x?a:b;}
float box(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float box2(vec2 p,vec2 b){vec2 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,q.y),0.);}
float cap(vec3 p,vec3 a,vec3 b,float r){vec3 q=p-a,d=b-a;return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.))-r;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec3 stars(vec3 d){vec3 q=d*70.;vec3 i=floor(q);float h=h3(i);vec3 f=fract(q)-.5;return vec3(.8,.9,1.)*step(.985,h)*smoothstep(.35,0.,length(f))*(.5+.5*sin(time*2.+h*900.))*1.3;}
float wave(float r){return exp(-ago*2.2)*exp(-pow(r-ago*9.,2.)*.6);}
vec3 blur1(vec2 u){return texture(sampler_blur1,u).xyz*scale1+bias1;}
vec3 blur2(vec2 u){return texture(sampler_blur2,u).xyz*scale2+bias2;}
vec3 blur3(vec2 u){return texture(sampler_blur3,u).xyz*scale3+bias3;}
vec3 was(vec2 p){p.x*=texsize.y*texsize.z;p.y=-p.y;return texture(sampler_fc_main,p*.5+.5).xyz;}
`;
const SHIPS = `
vec2 saucer(vec3 p,float a){vec3 q=p;float d=length(vec3(p.x,p.y*3.6,p.z))-1.25;d*=.42;d=smin(d,length(p*vec3(1.,1.3,1.)-vec3(0.,.12,0.))-.6,.12);vec2 r=vec2(d,1.);float c=length(p-vec3(0.,.3,0.))-.46;r=U(r,vec2(c,2.));q.xz*=rot(a);q.xz=pmod(q.xz,10.);float l=length(q-vec3(1.12,-.06,0.))-.075;return U(r,vec2(l,3.));}
vec2 shuttle(vec3 p){float w=mix(.34,.1,smoothstep(.2,1.5,p.z));float d=length(max(abs(vec2(length(p.xy*vec2(1.,1.15))-w+.08,max(abs(p.z)-1.4,0.)))-.08,0.))-.03;d=max(d,abs(p.z)-1.5);vec3 q=p;q.x=abs(q.x);float wing=max(max(abs(q.y+.12)-.03,q.x-.95+max(p.z,-.9)*.75),abs(p.z+.55)-.75);float fin=max(max(abs(p.x)-.03,p.y-.85-min(p.z+.9,0.)*0.),max(-p.y,abs(p.z+1.1+p.y*.45)-.3));d=min(d,min(wing,fin))*.6;vec2 r=vec2(d,1.);r=U(r,vec2(length((p-vec3(0.,.17,.75))*vec2(1.,.6).xxy)-.17,2.));float e=length(q-vec3(.17,.02,-1.5))-.11;return U(r,vec2(e,3.));}
vec3 shipc(float m,vec3 p){if(m<1.5)return vec3(.62,.66,.74);if(m<2.5)return vec3(.1,.35,.45);return pal(p.x*.4+tt*.4)*3.;}
`;
const RAVERS = `
vec3 pose(vec3 p,float h){p.y-=.75*kK*(.4+h)+.1*abs(sin(tt*4.+h*9.));p.xy*=rot(.12*sin(tt*3.+h*9.)+.16*side*kK*(h>.5?1.:-1.));p.xz*=rot((h-.5)*.7+.3*side*kK);return p;}
vec2 raver(vec3 p,float h){p=pose(p,h);vec3 q=vec3(abs(p.x),p.yz);float a=.12*sin(tt*5.+h*20.);vec3 hand=vec3(.36+a,1.86+.28*kK,.1);
vec2 r=vec2(box(p-vec3(0.,1.1,0.),vec3(.25,.33,.15),.11),2.);r=U(r,vec2(cap(q,vec3(.24,1.32,0.),vec3(.42,1.5,.04),.085),2.));
r=U(r,vec2(min(length((p-vec3(0.,1.68,0.))*vec3(1.05,.92,1.))-.185,cap(q,vec3(.42,1.5,.04),hand,.055)),3.));
r=U(r,vec2(min(cap(q,vec3(.12,.82,0.),vec3(.15,.08,0.),.105),box(q-vec3(.15,.02,.06),vec3(.09,.07,.17),.05)),1.));
float s=cap(q,hand,hand+vec3(.12,.34,.05),.03);G+=pal(h*5.+.3)*.001/(.004+s*s)*(.7+.7*kK);r=U(r,vec2(s,4.));return vec2(r.x*.75,r.y+h*.9);}
float grin(vec2 f){return min(length(vec2(abs(f.x)-.32,(f.y-.3)*.6))-.15,max(abs(length(f)-.6)-.08,f.y+.05));}
vec3 raverc(float m,vec3 p){float k=floor(m),h=(m-k)/.9;p=pose(p,h);vec3 g=pal(h*3.);if(k<1.5)return vec3(.08,.09,.2)+g*.12;if(k>3.5)return pal(h*5.+.3)*3.;
if(k<2.5){vec2 f=(p.xy-vec2(0.,1.13))/.15;vec3 c=g*(1.3+1.2*kK)+.15;if(p.z>0.&&h>.3)c=mix(c,mix(vec3(.02),vec3(1.7,1.4,.1),smoothstep(-.05,.05,grin(f))),step(length(f),1.));return c;}
vec3 c=mix(vec3(.95,.66,.5),vec3(.3,.17,.1),fract(h*7.3));if(p.y>1.45&&abs(p.x)<.2){if(p.z>0.)c=mix(vec3(.03),c,smoothstep(-.05,.05,grin((p.xy-vec2(0.,1.68))/.15)));if(p.y>1.76-.25*step(p.z,0.))c=pal(h*9.+.5)*.8;}return c;}
`;
/** Every shader gets `p`: 0,0 in the middle and y from -1 to 1. */
const P = (u) => `vec2 p=(${u}*2.-1.)*vec2(texsize.x*texsize.w,-1.);`;

// The music, smoothed. q1 is time that runs faster when it's loud, q2 is a kick that dies away, q3 and q4 count beats,
// q8 is how long ago the last beat was, and q9 leans one way and then the other. A beat is the bass jumping by half as
// much as it has lately, so quiet songs and squashed ones work too. Time itself lurches forward on each one.
const FRAME = `
dt = min(.1, max(0, time-lt)); lt = time;
lo = lo+(min(1.6,max(0,bass_att-.5))-lo)*min(1,dt*7); mi = mi+(min(1.6,max(0,mid_att-.5))-mi)*min(1,dt*7); hi = hi+(min(1.6,max(0,treb_att-.5))-hi)*min(1,dt*5);
since = since+dt; ago = ago+dt;
low = low+(bass-low)*min(1,dt*if(above(bass,low),1.1,7)); top = max(.12,max(bass-low,top*exp(-dt*.4)));
hit = above(bass-low,top*.5)*above(since,.3);
n = n+max(hit,above(since,2)); ago = if(hit,0,ago); goal = if(hit,1,goal*exp(-dt*6.5)); since = if(max(hit,above(since,2)),0,since);
kick = kick+(goal-kick)*min(1,dt*45); s = s+(n-s)*min(1,dt*10); glide = glide+(n-glide)*min(1,dt*2.4); lean = lean+((n%2)*2-1-lean)*min(1,dt*14);
tt = tt+dt*(.35+.4*lo+.15*mi+2.6*kick);
q1 = tt; q2 = kick; q3 = s; q4 = n; q5 = lo; q6 = mi; q7 = hi; q8 = ago; q9 = lean; q10 = luck; q11 = glide;
`;
const START = "lt=0; tt=rand(1000)*.1; n=0; s=0; glide=0; kick=0; goal=0; low=.6; top=.4; ago=9; lean=0; luck=rand(100); lo=.4; mi=.4; hi=.4; since=0;";
const off = { enabled: 0 };
const nothing = () => ({ baseVals: { ...off }, init_eqs_eel: "", frame_eqs_eel: "" });
// What makes them a rave, on top of every one of ours: the picture bounces, a ring bursts out of the middle, colours turn
// on the beat, laser fans jump about, and in each 32 beats there are 8 of kaleidoscope, and about one
// kaleidoscope in three is made of smileys. Half of those sing, and blow away as dust at the end. The few in PARTY
// also get 8 with ravers along the bottom and 4 with a smiley: on all of them it was too much.
// The beat moves things and turns colours. It doesn't make the whole screen brighter, as that would flash.
/** A smiley. `w` opens its mouth to sing, and `e` from 0 to 1 blows it away as dust. */
const SMILE = `
vec3 smile(vec3 c,vec2 q,vec3 y,float w,float e){float g=1.;if(e>.001){vec2 i=floor(q*13.),h=vec2(h2(i+3.),h2(i+17.));float z=length(fract(q*13.)-.5);
g=mix(1.,smoothstep(.75-.6*e,.55-.6*e,z)*step(e,h.x+.08),smoothstep(0.,.15,e));q=q*(1.-.35*e)+(h-.5)*e*1.5;}
float d=length(q),o=.12+.75*w;float f=length(vec2(abs(q.x)-.3,(q.y-.3)*.55))-.13;
f=min(f,w>.02?max(length(vec2(q.x,(q.y+.08)/o))-.55,q.y+.08):max(abs(length(q-vec2(0.,.02))-.6)-.06,q.y+.12));
vec3 k=mix(vec3(.05,.03,0.),vec3(.85,.08,.2),step(.02,w)*smoothstep(.05,-.05,length(vec2(q.x,q.y+.1+o*.5))-.24));
y=mix(k,y*(1.-.22*d*d),smoothstep(-.03,.03,f));y=mix(vec3(.05,.03,0.),y,smoothstep(.98,.92,d));return mix(c,y,smoothstep(1.03,.98,d)*g);}
`;
const RAVE = `${SMILE}
vec2 bounce(vec2 u){float A=texsize.x*texsize.w;
if(mod(floor(kN/8.),4.)==2.){vec2 q=(u-.5)*vec2(A,1.);float n=6.+2.*mod(floor(kN/32.),3.);q*=rot(tt*.12+side*.12*kK);q=pmod(q*(1.-.2*kK),n);q.y=abs(q.y);q*=rot(tt*.07);u=q/vec2(A,1.)*.95+.5;u=1.-abs(1.-mod(u,2.));}
vec2 d=(u-.5)*vec2(A,1.);float r=length(d)+1e-4;float w=exp(-pow((r-ago*1.7)*8.,2.))*exp(-ago*2.6);
u=.5+(u-.5)*(1.-.1*kK)+vec2(.02*side,-.04)*kK-d/r*w*.05;return clamp(u,.002,.998);}
vec3 turn(vec3 c,float a){vec3 k=vec3(.57735);return c*cos(a)+cross(k,c)*sin(a)+k*dot(k,c)*(1.-cos(a));}
//crowd
float seg(vec2 p,vec2 a,vec2 b){vec2 q=p-a,d=b-a;return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.));}
vec3 crowd(vec3 c,vec2 p){for(int k=0;k<2;k++){float z=1.-float(k)*.0+float(k)*.45,w=.4*z;float x=p.x/w+float(k)*.5,i=floor(x),h=h1(i+float(k)*31.);
vec2 q=vec2(fract(x)-.5,(p.y+1.02+float(k)*.2)/w-(.32*kK*(.5+h)+.07*abs(sin(tt*4.+h*9.))));q*=rot(.16*side*(h>.5?1.:-1.));
vec3 g=pal(h*3.+tt*.05);float e=side*(h-.5)*.12,s=box2(q-vec2(0.,.42),vec2(.1,.17))-.05;vec2 a=vec2(abs(q.x),q.y);
s=min(s,seg(a,vec2(.12,.55),vec2(.23,.66))-.05);float arm=seg(a,vec2(.23,.66),vec2(.2+e,.95))-.032;float hd=length(q-vec2(0.,.79))-.1;float leg=seg(a,vec2(.07,.2),vec2(.1,-.5))-.065;
float st=seg(a,vec2(.2+e,.95),vec2(.28+e*2.,1.16))-.016;float t=.012;
c+=g*exp(-max(s,0.)*16.)*(.12+.35*kK)+pal(h*5.+.3)*exp(-max(st,0.)*22.)*(.25+.5*kK);
c=mix(c,vec3(.03,.02,.06),smoothstep(t,0.,min(arm,min(hd,leg))));c=mix(c,g*(.75+.35*kK)+.12,smoothstep(t,0.,s));
vec2 f=(q-vec2(0.,.44))/.085;float sm=min(length(vec2(abs(f.x)-.32,(f.y-.3)*.6))-.15,max(abs(length(f)-.6)-.09,f.y+.05));if(h>.35)c=mix(c,mix(vec3(.05,.03,0.),vec3(1.,.88,.1),smoothstep(-.05,.05,sm)),smoothstep(1.1,.95,length(f)));
c=mix(c,pal(h*5.+.3)*.7+.4,smoothstep(t,0.,st));}return c;}
//end
vec3 rave(vec3 c,vec2 v){vec2 p=(v*2.-1.)*vec2(texsize.x*texsize.w,-1.);float r=length(p),b=mod(kN,32.),g=dot(c,vec3(.3,.59,.11));
c=max(turn(c,kK*.9*side+.45*sin(r*2.5-tt*.8)),0.);c=max(mix(vec3(g),c,1.3),0.);
float m=n3(vec3(p*1.6+vec2(tt*.2,0.),tt*.25));c+=pal(p.x*.18+p.y*.12+tt*.09)*m*(.09+.08*kK)*(1.-min(g*1.3,1.));
if(mod(floor(kN/8.),4.)!=2.){for(int i=0;i<2;i++){float s=float(i)*2.-1.;vec2 q=p-vec2(s*1.25,mod(floor(kN/16.),2.)<.5?1.12:-1.12);
float a=atan(q.x,abs(q.y))+s*.35-.5*sin(tt*.8+s)-(h1(kN+s)-.5)*.7,n=7.;float e=abs(fract(a*n)-.5)/n*length(q);
float l=(.0035/(.0035+e)+.35*exp(-e*28.))*smoothstep(.85,.5,abs(a));c+=pal(h1(floor(kN/4.)+s*3.))*l*(.5+.7*m)*(.25+.6*kK);}}
if(mod(floor(kN/8.),4.)==2.&&h1(floor(kN/32.)+luck)>.66){float n=6.+2.*mod(floor(kN/32.),3.);vec3 y=vec3(1.,.87,.05);float g=step(.5,h1(luck*3.7+floor(kN/32.))),e=g*smoothstep(5.6,7.9,mod(kS,8.));
for(int i=0;i<3;i++){float k=float(i),R=.52+.42*k+.07*kK;vec2 q=pmod(p*rot(tt*(.2-.13*k)*(i==1?-1.:1.)+.15*side*kK),n);q=vec2(q.y,q.x-R)/((.15+.05*k)*(1.+.3*kK));c=smile(c,q,mix(y,pal(k*.3+tt*.06)+.15,i==1?.85:0.),i==1?0.:g*kK,e);}
c=smile(c,p*rot(.35*side)/(.25*(1.+.35*kK)),y,g*kK,e);}
//crowd
if(b>=24.)c=crowd(c,p);
if(b>=28.){vec2 q=p-vec2((h1(kN)-.5)*2.,(h1(kN+7.)-.5)*.7+.16*kK);q*=rot(side*.3);q/=.3*(1.+.35*kK);float d=length(q);
float f=min(length(vec2(abs(q.x)-.3,(q.y-.28)*.55))-.13,max(abs(length(q-vec2(0.,.02))-.6)-.055,q.y+.12));
vec3 y=mix(vec3(.05,.03,0.),vec3(1.,.87,.05)*(1.-.22*d*d),smoothstep(-.02,.02,f));y=mix(vec3(.05,.03,0.),y,smoothstep(.98,.93,d));c=mix(c,y,smoothstep(1.02,.99,d));c+=vec3(1.,.8,.1)*.12*exp(-max(d-1.,0.)*4.)*kK;}
//end
return c/(1.+max(max(c.x,max(c.y,c.z))-.85,0.));}
`;
const base = (own) => ({
  version: 2,
  baseVals: { rating: 5, gammaadj: 1, decay: 1, wave_a: 0, wave_mode: 0, warp: 0, zoom: 1, rot: 0, wrap: 0, echo_alpha: 0, ob_a: 0, ib_a: 0, mv_a: 0, b1ed: 0, darken_center: 0, ...own },
  shapes: [0, 1, 2, 3].map(nothing),
  waves: [0, 1, 2, 3].map(() => ({ ...nothing(), point_eqs_eel: "" })),
  init_eqs_eel: START,
  frame_eqs_eel: FRAME,
  pixel_eqs_eel: "",
});
const shader = (head, body) => `${head}\nshader_body {\n${body}\n}`;

// The scene is worked out in a corner of the picture, at a size the graphics chip can manage, moved a hair each time
// and mixed with the last one, which smooths the edges. The second step spreads it over the screen and adds the glow.
const SMALL = (wide) => `float S=min(1.,${wide.toFixed(1)}*texsize.z);`;
// `prism` is like looking through rainbow specs: a spread of coloured copies either side.
const spread = (wide, glow, prism) => shader(LIB + RAVE, `${SMALL(wide)}
vec2 z=bounce(uv);vec2 e=texsize.zw,u=clamp(z*S,e,S-e*1.5);vec2 o=(z-.5)*S*(.002+.02*kK);vec3 c=vec3(texture(sampler_main,clamp(u+o,e,S-e*1.5)).x,texture(sampler_main,u).y,texture(sampler_main,clamp(u-o,e,S-e*1.5)).z);
vec3 a=(texture(sampler_main,u+vec2(e.x,0.)).xyz+texture(sampler_main,u-vec2(e.x,0.)).xyz+texture(sampler_main,u+vec2(0.,e.y)).xyz+texture(sampler_main,u-vec2(0.,e.y)).xyz)*.25;
${prism ? "for(int i=0;i<10;i++){float k=float(i%5),h=i<5?1.:-1.;vec2 w=vec2(1.,.35)*h*(.03+.011*k)*(1.+.7*kK)*S;vec3 t=texture(sampler_main,clamp(u+w,e,S-e*1.5)).xyz;c+=max(dot(t,vec3(.3,.5,.2))-.3,0.)*clamp(1.2-abs(k/4.-vec3(1.,.5,0.))*2.6,0.,1.)*.42*(1.-dot(c,vec3(.33)));}\n" : ""}c=clamp(c+(c-a)*.45,0.,1.);vec3 b=max(blur1(u)-.35,0.)*${(0.75 * glow).toFixed(2)}+max(blur2(u)-.25,0.)*${(0.6 * glow).toFixed(2)};
c=mix(c,c*c*(3.-2.*c),.55);c=max(mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.18),0.);c=1.-(1.-c)*(1.-min(b,.9));vec2 v=uv-.5;ret=rave(c,uv)*(1.-.55*dot(v,v));`);
const paint = (wide, hold, head, body) => shader(LIB + head, `${SMALL(wide)}
ret=vec3(0.);if(uv_orig.x<S&&uv_orig.y<S){
vec2 v=(uv_orig+(rand_frame.xy-.5)*texsize.zw)/S;${P("v")}p*=rot(.07*kK*side)*(1.-.13*kK);G=vec3(0.);
${body}
col=max(col,0.);col=col/(1.+max(max(col.x,max(col.y,col.z))-.75,0.));col=sqrt(col);
ret=mix(col,texture(sampler_main,uv_orig).xyz,frame<2.?0.:${hold.toFixed(2)})+(rand_frame.z-.5)*.004;}`);

// One loop does the slope, the shade in corners and the shadow, so the shape is only written out twice: that halves
// the time a graphics chip takes to get it ready.
function world({ m, c, cam, sky, pre = "", o = {} }) {
  const { steps = 72, fog = 0.03, shine = 0.18, eps = 0.0012, noao = 0, bank = 0, wide = 900, sharp = 0, punch = 0, prism = 0 } = o;
  const head = `${/saucer|shuttle|shipc/.test(m + c) ? SHIPS : ""}${/raver/.test(m + c) ? RAVERS : ""}${pre}
vec3 sky(vec3 rd){${sky}}
${punch ? `vec2 shape(vec3 p){${m}}
vec2 map(vec3 p){float s=1.+${punch.toFixed(2)}*kK;vec2 h=shape(p/s);h.x*=s;return h;}` : `vec2 map(vec3 p){${m}}`}
vec3 skin(float m,vec3 p,vec3 n){${c}}`;
  const body = `vec3 ro,ta;${cam}
vec3 f=normalize(ta-ro),r=normalize(cross(f,vec3(${bank ? ".25*sin(time*.3)" : "0."},1.,0.))),w=cross(r,f);vec3 rd=normalize(p.x*r+p.y*w+1.75*f);
float t=.02,mt=-1.;for(int i=0;i<${steps};i++){vec2 h=map(ro+rd*t);if(h.x<${eps}*(1.+t)){mt=h.y;break;}t+=h.x;if(t>40.)break;}
vec3 g=min(G,vec3(1.6));vec3 bg=sky(rd),col=bg;if(t<40.&&(mt>-.5||mt<-1.5)){vec3 q=ro+rd*t;vec3 n=vec3(0.),l=normalize(vec3(.55,.8,.35));float ao=1.,sh=1.,k=.04;
for(int i=0;i<${noao ? 4 : 16};i++){vec3 e=.5773*(2.*vec3(((i+3)>>1)&1,(i>>1)&1,i&1)-1.);float d=.09*float((i-3)*(i-3));
float h=map(i<4?q+e*${(eps * 1.2).toFixed(5)}*(1.+t):i<7?q+n*d:q+n*.02+l*k).x;
if(i<4){n+=e*h;if(i==3)n=normalize(n);}else if(i<7)ao-=max(0.,d-h)*.55/float(i-3);else{sh=min(sh,.5+7.*h/k*.5);k+=clamp(h,.05,.45);if(h<.001||k>5.)break;}}
vec3 s=skin(mt,${punch ? `q/(1.+${punch.toFixed(2)}*kK)` : "q"},n);ao=clamp(ao,.12,1.);sh=clamp(sh,.12,1.);
float df=max(dot(n,l),0.)*sh,am=.5+.5*n.y,fr=pow(clamp(1.+dot(n,rd),0.,1.),4.);vec3 rf=reflect(rd,n);
col=s*(df*vec3(1.35,1.2,1.05)+ao*(.1+am*vec3(.2,.25,.36))+ao*.12*max(0.,dot(n,normalize(vec3(-l.x,0.,-l.z)))));
col=mix(col,sky(rf)*(.6+s*.6),clamp(${shine.toFixed(2)}*(.35+.65*fr)*1.5,0.,.92)*ao);col+=pow(max(dot(rf,l),0.),48.)*sh*(${(0.25 + shine).toFixed(2)})+fr*ao*.12*(.5+bg);
col=mix(bg,col,exp(-t*t*${(fog * fog).toFixed(6)}*2.));}
col+=g;`;
  return { ...base(), warp: paint(wide, sharp ? 0.2 : 0.45, head, body), comp: spread(wide, 1, prism) };
}
function flat({ f, pre = "", o = {} }) {
  const { wide = 1000, hold = 0.45, prism = 0 } = o;
  return { ...base(), warp: paint(wide, hold, `${(pre + f).includes("smile(") ? SMILE : ""}${pre}\nvec3 draw(vec2 p){${f}}`, "vec3 col=draw(p);"), comp: spread(wide, 0.8, prism) };
}
function loop({ w, l }) {
  return { ...base(), warp: shader(`${LIB}vec3 step_(vec2 uv_orig,vec2 p){${w}}`, `${P("uv_orig")}ret=clamp(step_(uv_orig,p),0.,1.);`), comp: shader(`${LIB}${RAVE}vec3 look(vec2 uv,vec2 p){${l}}`, `vec2 z=bounce(uv);${P("z")}ret=rave(max(look(z,p),0.),uv);`) };
}
function dots({ points, decay, line, bold }) {
  const made = { ...base(), warp: shader(LIB, `ret=texture(sampler_main,.5+(uv_orig-.5)*(1.-.012*kK)).xyz*(${decay}-.05*kK)-.002;`), comp: shader(LIB + RAVE, "vec2 z=bounce(uv);vec3 c=texture(sampler_main,z).xyz;vec3 b=blur1(z)*.7+blur2(z)*.6;c=c*1.1+b*(.4+.25*kK);ret=c/(1.+max(max(c.x,max(c.y,c.z))-.8,0.))+vec3(.012,.01,.03);ret=rave(ret,uv);") };
  made.waves = [0, 1, 2, 3].map((i) => {
    const own = (text) => text.replace(/\bq31\b/g, String(i));
    return {
      baseVals: { enabled: 1, samples: 512, sep: 0, spectrum: 0, usedots: line ? 0 : 1, thick: line || bold ? 1 : 0, additive: 1, scaling: 1, smoothing: 0, r: 1, g: 1, b: 1, a: line ? 0.13 : bold ? 1 : 0.5 },
      init_eqs_eel: own(points.start),
      frame_eqs_eel: own(points.frame),
      point_eqs_eel: own(`${points.point} x=.5+(x-.5)*(1+.25*q2); y=.5+(y-.5)*(1+.25*q2); hh=(${points.hue})*6.28318; r=.5+.5*cos(hh); g=.5+.5*cos(hh+2.07); b=.5+.5*cos(hh+4.2);`),
    };
  });
  return made;
}

const all = [...[...worlds, ...tunnels.worlds, ...dives.worlds].map(([name, v]) => ({ name, preset: world(v) })), ...[...flats, ...tunnels.flats, ...dives.flats].map(([name, v]) => ({ name, preset: (v.f ? flat : v.w ? loop : dots)(v) }))];
const PARTY = ["Block Party", "The Fleet Arrives", "Lift Off!", "Neon City Express", "Crystal Cavern", "Hole in the Middle of Everything"];
for (const name of PARTY) if (!all.some((v) => v.name === name)) throw new Error(`There's no ${name}`);
for (const { name, preset } of all) {
  const parts = preset.comp.split(/\/\/crowd\n[^]*?\/\/end\n/);
  if (parts.length !== 3) throw new Error(`${name} has lost its crowd`);
  preset.comp = PARTY.includes(name) ? preset.comp.replace(/\/\/(crowd|end)\n/g, "") : parts.join("");
}
const [, , out, only] = process.argv;
const picked = only ? only.split(",").map((i) => all[Number(i)]) : all;
if (new Set(all.map((v) => v.name)).size !== all.length) throw new Error("Two have the same name");
if (out) writeFileSync(out, JSON.stringify(picked));
console.log(`${worlds.length} worlds, ${flats.length} flat ones, ${tunnels.worlds.length + tunnels.flats.length} tunnels and ${dives.worlds.length + dives.flats.length} fractal dives`);
