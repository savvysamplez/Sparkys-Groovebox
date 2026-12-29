// Fractals you fall into. Each fall is 32 beats: it starts with the whole shape far off and goes in and in, and then the
// next one opens in the middle and takes over. DD is how deep, as a power of e, and ID counts the falls.
//
// A graphics chip only keeps about seven digits, so zooming in the plain way goes blocky after a few seconds. The flat
// ones fall towards a point that the sum sends back to itself, or on to a point that does. That point is worked out here to
// 16 digits, and the shader follows only `d`, how far each pixel is from it, which can be as small as it likes.
const add = (a, b) => [a[0] + b[0], a[1] + b[1]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a, b) => { const d = b[0] ** 2 + b[1] ** 2; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const size = (a) => Math.hypot(...a), polar = (r, t) => [r * Math.cos(t), r * Math.sin(t)];
const root = (a) => polar(Math.sqrt(size(a)), Math.atan2(a[1], a[0]) / 2);
const num = (x) => { const s = Number(x.toPrecision(10)).toString(); return /[.e]/.test(s) ? s : `${s}.`; };
const v2 = (a) => `vec2(${a.map(num)})`, v3 = (a) => `vec3(${a.map(num)})`;
function newton(f, c) {
  for (let i = 0; i < 60; i++) { const v = f(c), h = 1e-6; if (size(v) < 1e-15) break; c = sub(c, div(v, div(sub(f(add(c, [h, 0])), f(sub(c, [h, 0]))), [2 * h, 0]))); }
  if (!(size(f(c)) < 1e-12)) throw new Error("No such point"); return c;
}
const still = (c) => div(sub([1, 0], root(sub([1, 0], mul([4, 0], c)))), [2, 0]);
/** The path of 0 under z*z+c, for the c near `guess` whose path stops at the still point after `k` steps. */
function path(guess, k) {
  const run = (c, n) => { let z = [0, 0]; for (let i = 0; i < n; i++) z = add(mul(z, z), c); return z; };
  const c = newton((c) => add(run(c, k), still(c)), guess), a = still(c);
  if (size(sub(c, guess)) > 1e-3) throw new Error("Went off somewhere else");
  return { c, a, z: Array.from({ length: 10 }, (_, i) => (i < k ? run(c, i) : i === k ? sub([0, 0], a) : a)) };
}
const spots = [path([0.437924, 0.341892], 5), path([-0.101096, 0.956287], 3), path([-0.562203, 0.642817], 5), path([0.366363, 0.591534], 4), path([0.443169, 0.231625], 7)];
const ships = [path([-1.54368901, 0], 2)];
const table = (all) => `const vec2 REF[${all.length * 10}]=vec2[${all.length * 10}](${all.flatMap((s) => s.z.map(v2))});vec2 ref(int m,int k){return REF[m*10+min(k,9)];}`;

const FALL = (rate, spin) => `float DD,ID;vec3 see(vec2 p);
vec3 fall(vec2 p){float b=mod(kG,32.),i=floor(kG/32.),R=2.6*pow(smoothstep(27.,31.6,b),2.2),r=length(p);if(r<R){b-=32.;i+=1.;}ID=i+floor(luck);DD=b*${num(rate)};
return see(p*rot(tt*${num(spin)}))+pal(tt*.1)*.014/(abs(r-R)+.014)*smoothstep(0.,.05,R)*(.5+kK);}
`;
const fall = (body, { pre = "", rate = 0.6, spin = 0.06, wide = 1200 } = {}) => ({ pre: `${FALL(rate, spin)}${pre}vec3 see(vec2 p){${body}}`, f: "return fall(p);", o: { wide } });
const steps = (n, body) => `for(int j=0;j<${n};j++){${body}}`;
const smooth = "n+=1.-log2(log2(r)*.5);";
// Colour that turns as you go deeper, with a bright line at each step
const bands = (f, t) => `(pal(n*${f}-tt*.12)*(.22+.78*pow(.5+.5*cos(n*${t}),1.5)))`;

const magnetC = [1.6019, 0.8825], magnet = (z) => { const u = div(add(mul(z, z), sub(magnetC, [1, 0])), add(mul([2, 0], z), sub(magnetC, [2, 0]))); return mul(u, u); };
const mz = newton((z) => sub(magnet(z), z), [-0.4491, 0.0874]), mu = div(add(mul(mz, mz), sub(magnetC, [1, 0])), add(mul([2, 0], mz), sub(magnetC, [2, 0])));
const px = polar(1.24, 2.15), pk = -0.42, pz = div(sub(px, div([pk, 0], px)), [2, 0]);
const cube = root(div(polar(1.38, 1.95), [3, 0])), tower = polar(1.42, 2.2), tz = polar(Math.exp(tower[0]), tower[1]);
const nl = sub([1, 0], div([1, 0.55], [5, 0])), nL = -Math.log(size(nl));
const bubble = (Math.sqrt(8 + 4 * 1.18) - Math.sqrt(8)) / 2 / Math.SQRT2;

export const flats = [
["Mandelbrot Elevator", fall(`int m=int(mod(ID,5.)),k=0;vec2 c=p*1.5*exp(-DD),d=vec2(0.);float n=0.,o=9.,r=0.;${steps(230, "d=2.*cm(ref(m,k),d)+cm(d,d)+c;k++;vec2 z=ref(m,k)+d;r=dot(z,z);if(r>256.)break;if(r<dot(d,d)){d=z;k=0;}o=min(o,r);n+=1.;")}if(n>229.)return pal(sqrt(o)*2.+tt*.1)*.3;${smooth}return ${bands(".037", ".9")}*(.9+.5*kK)+pal(n*.037+.4)*.012/(sqrt(o)+.03);`, { pre: table(spots), wide: 1280 })],
["Julia Changes Her Mind", fall(`int m=int(mod(ID,5.));vec2 a=ref(m,9),d=p*1.5*exp(-DD);float n=0.,o=9.,l=9.,r=0.;${steps(210, "d=2.*cm(a,d)+cm(d,d);vec2 z=a+d;r=dot(z,z);if(r>256.)break;o=min(o,abs(z.x));l=min(l,abs(r-.3));n+=1.;")}vec3 g=.018/(o+.018)*pal(l+tt*.08)*(.5+.8*kK);if(n>209.)return g;${smooth}return ${bands(".05", ".7")}*.95+g*.6;`, { pre: table(spots), wide: 1280 })],
["Burning Ship at Anchor", fall(`vec2 c=vec2(p.x,-p.y)*1.3*exp(-DD),d=vec2(0.);int k=0;float n=0.,r=0.,o=9.;${steps(90, "float X=ref(0,k).x;d=vec2(2.*X*d.x+d.x*d.x-d.y*d.y,2.*abs(X+d.x)*abs(d.y))+c;k++;vec2 z=vec2(ref(0,k).x+d.x,d.y);r=dot(z,z);if(r>256.)break;if(r<dot(d,d)){d=z;k=0;}o=min(o,length(z-vec2(.3,0.)));n+=1.;")}if(n>89.)return vec3(.05,.01,.02)+vec3(1.,.3,.05)*.02/(o+.02);${smooth}float h=.5-.5*cos(n*.8-tt*.25);return (mix(vec3(.1,.01,.25),vec3(1.1,.12,.03),smoothstep(0.,.6,h))+vec3(.1,.75,.05)*smoothstep(.55,1.,h))*(.6+.4*kK)*(.45+.55*smoothstep(0.,12.,n));`, { pre: table(ships), spin: 0, wide: 1280 })],
["Newton Loses an Argument", fall(`const vec2 L=${v2(nl)};float m=floor(max(DD-3.,0.)/${num(nL)});vec2 z=cd(vec2(1.,0.),p*1.1*exp(-DD+m*${num(nL)}));float w=m*${num(Math.atan2(nl[1], nl[0]))};z=cm(z,vec2(cos(w),sin(w)));float n=0.;vec2 e;${steps(46, "vec2 a=cm(z,z),b=cm(L,z)+cd(vec2(.2,.11),cm(a,a));e=b-z;z=b;if(dot(e,e)<1e-5)break;n+=1.;")}float t=floor(atan(z.y,z.x)/TAU*5.+.5);n+=log2(1.+dot(e,e)*1e5)*.3;return pal(t*.2+(n+m)*.02+tt*.03)*(.12+1.*pow(.5+.5*cos(n*.75),1.3))*(.9+.5*kK)+.3*smoothstep(26.,44.,n);`)],
["Phoenix Preening", fall(`const vec2 Z=${v2(pz)};vec2 d=p*1.4*exp(-DD),y=cd(d,${v2(px)});float n=0.,o=9.,r=0.;${steps(130, `vec2 t=2.*cm(Z,d)+cm(d,d)+${num(pk)}*y;y=d;d=t;vec2 z=Z+d;r=dot(z,z);o=min(o,abs(z.x+z.y));if(r>256.)break;n+=1.;`)}vec3 g=mix(vec3(1.,.2,.02),vec3(1.,.85,.3),smoothstep(.2,0.,o))*(.09/(o*6.+.09))*(.8+.7*kK);if(n>129.)return g;${smooth}float h=.5-.5*cos(n*.55-tt*.3);return g*g*.5+mix(vec3(.02,.01,.14),mix(vec3(.75,.02,.4),vec3(1.,.4,.02),h),h*h)*.8;`, { wide: 1280 })],
["Magnet Under the Table", fall(`const vec2 Z=${v2(mz)},U=${v2(mu)},M=${v2(add(mul([2, 0], mz), sub(magnetC, [2, 0])))};vec2 d=p*1.7*exp(-DD);float n=0.,i=0.;${steps(90, "vec2 e=cd(2.*cm(Z,d)+cm(d,d)-2.*cm(d,U),M+2.*d);d=2.*cm(U,e)+cm(e,e);vec2 z=Z+d;if(dot(z,z)>1e4)break;if(length(z-vec2(1.,0.))<.01){i=1.;break;}n+=1.;")}return mix(pal(n*.045+tt*.07),pal(n*.045+.5-tt*.05).zyx,i)*(.25+.75*fract(n*.5)*1.6+.4*kK);`)],
["Zircon Weather", fall(`vec2 a=vec2(3.52,3.6)+p*rot(.785)*.55*exp(-DD);float x=.5,l=0.;${steps(96, "float r=(j%5<3+int(mod(ID,2.)))?a.x:a.y;x=r*x*(1.-x);l+=log(abs(r*(1.-2.*x))+1e-6);")}l/=96.;if(l>0.)return vec3(.02,.02,.1)+pal(l*1.5+tt*.05)*exp(-l*5.)*(.4+.6*kK);l=-l;return pal(l*.9+.05+tt*.03)*pow(clamp(l*1.3,0.,1.),.5)*1.2+vec3(.9,.95,1.)*smoothstep(1.2,3.,l);`, { rate: 0.17 })],
["Pickover's Pets", fall(`const vec2 Z=${v2(cube)};vec2 d=p*1.8*exp(-DD);float n=0.;vec2 z;${steps(80, "vec2 a=cm(d,d);d=3.*cm(cm(Z,Z),d)+3.*cm(Z,a)+cm(a,d);z=Z+d;if(abs(z.x)>9.&&abs(z.y)>9.||dot(z,z)>3e3)break;n+=1.;")}float b=min(abs(z.x),abs(z.y));vec3 g=pal(n*.07+.55+tt*.03);return mix(g*(.1+.35*fract(n*.5)),mix(vec3(.6,1.,.35),pal(n*.07+.2),.5)*(.7+.5*sin(b*1.4-tt*3.)),smoothstep(9.,8.,b))*(.85+.5*kK);`)],
["Tower of Powers", fall(`const vec2 Z=${v2(tz)},L=${v2(div(tower, tz))};vec2 d=p*2.4*exp(-DD);float n=0.,o=9.,u_=0.;${steps(80, "vec2 u=cm(d,L);if(u.x>14.){u_=u.y*.1;break;}vec2 e;if(dot(u,u)<.003){vec2 q=cm(u,u);e=u+q*.5+cm(q,u)/6.;}else e=exp(u.x)*vec2(cos(u.y),sin(u.y))-vec2(1.,0.);d=cm(Z,e);o=min(o,abs(length(Z+d)-.6));n+=1.;")}vec3 g=pal(o*1.5+tt*.05)*.03/(o+.03);if(n<80.)return pal(n*.13+tt*.06)*(.06+.94*pow(.5+.5*sin(n*1.571+u_*3.),2.))*(.8+.5*kK)+g*.8;return g+pal(length(d)*.4+tt*.08)*.35;`)],
["Nursery for Stars", { f: `vec3 c=vec3(0.);${steps(6, "float f=float(j),d=fract(f/6.+tt*.045);vec2 z=p*rot(f*1.3+tt*.03)*4.*pow(.012,d)+vec2(f*.7+.31,f*.43+.2);z=abs(mod(z,3.)-1.5);float s=0.,l=0.;for(int k=0;k<12;k++){z=abs(z)/max(dot(z,z),1e-3)-vec2(.78+.02*sin(tt*.2),.62);float r=length(z);s+=abs(r-l);l=r;}s*=s*s*.00006;c+=(pal(d*.6+f*.17)*s+pow(s,2.)*.4)*sin(d*3.1416);")}c*=.055;return c/(1.+.5*c)*(.8+.6*kK);`, o: { wide: 960 } }],
["Bubbles All the Way Down", fall(`const vec2 Z=vec2(${num(bubble)});vec2 d=p*1.1*exp(-DD),z;float s=1.,o=9.,k1=0.,q=dot(Z,Z);int near_=1;${steps(24, "float f;if(near_==1&&dot(d,d)<.002){float r=dot(Z+d,Z+d);f=1.18/r;d=1.18*(d*q-Z*(2.*dot(Z,d)+dot(d,d)))/(q*r);k1+=1.;}else{if(near_==1){z=Z+d;near_=0;}if(j>20)break;z=mod(z+1.,2.)-1.;float r=dot(z,z);f=1.18/r;z*=f;if(r<o){o=r;k1+=1.;}}s*=f;if(near_==0&&s>4e4*exp(DD))break;")}if(near_==1)z=Z+d;float e=abs(z.y)/s*exp(DD);return pal(k1*.13+sqrt(o)*.5+tt*.05)*(.12+.9*sqrt(o))+pal(k1*.13+.45)*.005/(e+.005)*(.4+kK);`)],
["Koch's Cold Snap", { f: `vec3 c=mix(vec3(.01,.02,.09),vec3(.05,.04,.2),p.y*.5+.5);${steps(5, "float f=float(j),t=fract(tt*.05+f*.2);vec2 q=p*rot(tt*.1*(mod(f,2.)*2.-1.)+f)*5.*pow(.01,t);q.y+=.57735;float s=1.,d;q.x=abs(q.x);q.y-=.28868;vec2 m=vec2(.5,-.8660254);q-=max(0.,dot(q-vec2(.5,0.),m))*m*2.;m=vec2(.8660254,-.5);q.x+=.5;for(int k=0;k<8;k++){q*=3.;s*=3.;q.x-=1.5;q.x=abs(q.x)-.5;q-=min(0.,dot(q,m))*m*2.;}d=length(q-vec2(clamp(q.x,-1.,1.),0.))/s/(5.*pow(.01,t))*2.;float a=sin(t*3.1416);c+=a*(mix(vec3(1.),pal(f*.2+tt*.05),.6)*.006/(d+.006)+pal(f*.2+tt*.05)*(q.y<0.?.32:.1)*exp(-d*5.))*(.7+.8*kK);")}return c;`, o: { wide: 1200 } }],
];

// The solid ones. The fall is towards a place on the surface found by sending a straight line in from outside, so there's
// always clear space between the camera and it. The tries are marked on how craggy they are at every size on the way down.
const len = (a) => Math.hypot(...a), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => a.map((x) => x / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], go = (o, u, t) => o.map((x, i) => x + u[i] * t);
const turn = (z, i, j, a) => { const x = z[i], y = z[j]; z[i] = x * Math.cos(a) - y * Math.sin(a); z[j] = x * Math.sin(a) + y * Math.cos(a); };
function aim(far, clear, start) {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const hit = (o, u, max, eps) => { let t = 0; for (let i = 0; i < 260; i++) { const h = far(go(o, u, t)); if (h < eps) return t; t += h; if (t > max) return max; } return t; };
  let best = { score: -1 };
  for (let k = 0; k < 90; k++) {
    const d = unit([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]), o = start ? start.map((x) => x + (rnd() - 0.5) * 2) : go([0, 0, 0], d, 7), u = start ? d : unit(d.map((x) => -x + (rnd() - 0.5) * 0.25));
    if (far(o) < 0.02) continue;
    const t = hit(o, u, 14, 1e-7); if (t > 13 || t < clear) continue;
    const at = go(o, u, t), a = unit(cross(u, [0.31, 0.9, 0.2])), b = cross(u, a); let score = 0;
    for (let s = 0; s < 7; s++) {
      const z = Math.exp(-s), from = go(at, u, -2.2 * Math.min(z, clear / 2.2)); let lo = 9, hi = 0, miss = 0;
      for (let i = 0; i < 12; i++) { const h = hit(go(go(from, a, Math.cos(i * 2.4) * 0.16 * Math.sqrt(i + 1) * z), b, Math.sin(i * 2.4) * 0.16 * Math.sqrt(i + 1) * z), u, 6 * z, 1e-4 * z) / z; if (h >= 5.9) miss++; else { lo = Math.min(lo, h); hi = Math.max(hi, h); } }
      score += Math.min(1.2, Math.max(0, hi - lo)) - 0.12 * miss - (lo < 0.7 ? 0.8 : 0);
    }
    if (score > best.score) best = { score, at, to: u.map((x) => -x) };
  }
  if (best.score < 0) throw new Error("Nowhere to land"); return best;
}
/** `from` is how deep it is at the start and `rate` how much deeper each beat. */
const plunge = ({ at, to }, form, c, sky, o = {}, from = -1.1, rate = 0.25) => ({
  pre: `float DZ;vec2 form(vec3 p){${form}}`,
  m: `vec2 h=form(${v3(at)}+p*DZ);h.x/=DZ;return h;`, c, sky,
  cam: `float b=mod(kG,32.),R=2.6*pow(smoothstep(27.,31.6,b),2.2),r0=length(p);G+=pal(tt*.1)*.014/(abs(r0-R)+.014)*smoothstep(0.,.05,R)*(.5+kK);if(r0<R)b-=32.;DZ=exp(${num(-from)}-b*${num(rate)});p*=rot(tt*.07);
const vec3 N=${v3(unit(to))};vec3 a=normalize(cross(N,vec3(.31,.9,.2)));ro=N*2.2+(a*sin(time*.31)+cross(N,a)*cos(time*.23))*.4;ta=vec3(0.);`,
  o: { steps: 90, eps: 0.0016, fog: 0.05, ...o },
});
const times = (n, f) => { for (let k = 0; k < n; k++) if (f(k) === false) break; };
const bulb = (p) => { let z = [...p], d = 1, r = 0; times(12, () => { r = len(z); if (r > 2) return false; const t = Math.acos(z[1] / r) * 8, f = Math.atan2(z[2], z[0]) * 8, w = r ** 8; d = r ** 7 * 8 * d + 1; z = [w * Math.sin(t) * Math.cos(f) + p[0], w * Math.cos(t) + p[1], w * Math.sin(f) * Math.sin(t) + p[2]]; }); return 0.45 * Math.log(Math.max(r, 1.0001)) * r / d; };
const mbox = (p) => { let z = [...p], s = 1; times(14, () => { z = z.map((x) => Math.min(1, Math.max(-1, x)) * 2 - x); const f = Math.min(1, Math.max(0.25 / dot(z, z), 0.25)) * 4 * -1.8; z = z.map((x, i) => x * f + p[i]); s = s * Math.abs(f) + 1; }); return (len(z) - 3) / s * 0.8; };
const apollo = (p) => { let z = [...p], s = 1; times(12, () => { z = z.map((x) => 2 * (x * 0.5 + 0.5 - Math.floor(x * 0.5 + 0.5)) - 1); const f = 1.2 / dot(z, z); z = z.map((x) => x * f); s *= f; }); return 0.3 * Math.abs(z[1]) / s; };
const pebble = (p) => { const c = [-0.3, 0.42, 0.28, 0.1]; let z = [...p, 0.05], d = 1, r = z.reduce((a, x) => a + x * x, 0); times(15, () => { d *= 4 * r; const [x, a, b, e] = z; z = [x * x - a * a - b * b - e * e + c[0], 2 * x * a + c[1], 2 * x * b + c[2], 2 * x * e + c[3]]; r = z.reduce((q, y) => q + y * y, 0); if (r > 8) return false; }); return 0.22 * Math.sqrt(r / d) * Math.log(Math.max(r, 1.0001)); };
const coral = (p) => { let z = [...p], s = 1; times(14, () => { z = z.map(Math.abs); turn(z, 0, 2, 0.83); turn(z, 0, 1, 0.28); if (z[0] < z[1]) z = [z[1], z[0], z[2]]; if (z[0] < z[2]) z = [z[2], z[1], z[0]]; z = [z[0] * 1.95 - 1.45, z[1] * 1.95 - 0.55, z[2] * 1.95 - 0.53]; s *= 1.95; }); return (len(z) - 1) / s * 0.8; };
const flake = (p) => { let z = [...p], s = 1; times(9, () => { const w = Math.PI / 3, a = Math.atan2(z[1], z[0]) + w / 2, b = a - w * Math.floor(a / w) - w / 2, r = Math.hypot(z[0], z[1]); z = [r * Math.cos(b) * 2.35 - 2.15, Math.abs(r * Math.sin(b)) * 2.35, z[2] * 2.35]; s *= 2.35; turn(z, 0, 2, 0.07); }); const q = [Math.abs(z[0]) - 1.45, Math.abs(z[1]) - 0.25, Math.abs(z[2]) - 0.27]; return (len(q.map((x) => Math.max(x, 0))) + Math.min(Math.max(...q), 0) - 0.05) / s * 0.7; };
const dusk = "return vec3(.015,.008,.05)+pal(rd.x*.4+rd.y*.3+tt*.04)*.22*pow(1.-abs(rd.y),3.)+stars(rd);";

export const worlds = [
["Mandelbulb Breathing", plunge(aim(bulb, 2.2), `vec3 z=p;float d=1.,r=0.,o=9.;for(int k=0;k<12;k++){r=length(z);if(r>2.)break;float t=acos(clamp(z.y/r,-1.,1.))*8.,f=atan(z.z,z.x)*8.,w=pow(r,7.);d=w*8.*d+1.;z=w*r*vec3(sin(t)*cos(f),cos(t),sin(f)*sin(t))+p;o=min(o,length(z));}return vec2(.45*log(max(r,1.0001))*r/d,o);`, `return pal(m*2.2+tt*.06+length(p)*.08)*(.35+m)*1.3;`, dusk)],
["Mandelbox Cathedral", plunge(aim(mbox, 2.2), `vec3 z=p;float s=1.,o=9.;for(int k=0;k<14;k++){z=clamp(z,-1.,1.)*2.-z;float r=dot(z,z);float f=clamp(max(.25/r,.25),0.,1.)*7.2;z=p-z*f;s=s*f+1.;o=min(o,r);}return vec2((length(z)-3.)/s*.8,o);`, `return pal(sqrt(m)*1.1+tt*.05+length(p)*.1)*1.2;`, dusk)],
["Pyramid Folded Forever", plunge({ at: [1.05, 1.05, 1.05], to: [0.55, 1.2, 0.8] }, `vec3 z=p;float s=1.,o=9.;for(int k=0;k<17;k++){if(z.x+z.y<0.)z.xy=-z.yx;if(z.x+z.z<0.)z.xz=-z.zx;if(z.y+z.z<0.)z.zy=-z.yz;z=z*2.-vec3(1.05);s*=2.;o=min(o,length(z.xy)+.4*abs(z.z));if(s>3e3/DZ)break;}return vec2((length(z)-1.8)/s*.8,o);`, `return pal(m*.5+tt*.07+p.y*.12)*1.35;`, dusk, { shine: 0.4 })],
["Apollo's Cathedral", plunge(aim(apollo, 0.85, [2, 0.42, 2]), `vec3 z=p;float s=1.,o=9.;for(int k=0;k<12;k++){z=2.*fract(z*.5+.5)-1.;float r=dot(z,z);o=min(o,r);float f=1.2/r;z*=f;s*=f;}return vec2(.3*abs(z.y)/s,o);`, `return mix(vec3(1.,.75,.4),pal(sqrt(m)*1.3+tt*.05),.75)*1.2;`, "return vec3(.12,.04,.12);", { fog: 0.12, steps: 110 }, 2.3, 0.15)],
["Four-Dimensional Pebble", plunge(aim(pebble, 2.2), `vec4 c=vec4(-.3,.42,.28,.1),z=vec4(p,.05);float d=1.,r=dot(z,z),o=9.;for(int k=0;k<15;k++){d*=4.*r;z=vec4(z.x*z.x-dot(z.yzw,z.yzw),2.*z.x*z.yzw)+c;r=dot(z,z);o=min(o,abs(z.y)+abs(z.z));if(r>8.)break;}return vec2(.22*sqrt(r/d)*log(max(r,1.0001)),o);`, `return pal(m*1.6+.5+tt*.06)*1.25;`, dusk, { shine: 0.45 })],
["Coral From Another Sea", plunge(aim(coral, 2.2), `vec3 z=p;float s=1.,o=9.;for(int k=0;k<14;k++){z=abs(z);z.xz*=rot(.83);z.xy*=rot(.28);if(z.x<z.y)z.xy=z.yx;if(z.x<z.z)z.xz=z.zx;z=z*1.95-vec3(1.45,.55,.53);s*=1.95;o=min(o,length(z.yz));if(s>250./DZ)break;}return vec2((length(z)-1.)/s*.8,o);`, `vec3 w=mix(vec3(1.,.1,.3),vec3(0.,.65,.75),smoothstep(0.,.5,m));return w*w*.9+.18*pal(m*2.+length(p)*.2+tt*.07);`, "return mix(vec3(0.,.02,.09),vec3(.03,.25,.4),pow(rd.y*.5+.5,3.));")],
["Snowflake Engine", plunge(aim(flake, 2.2), `vec3 z=p;float s=1.,o=9.;for(int k=0;k<9;k++){z.xy=pmod(z.xy,6.);z.y=abs(z.y);z=z*2.35-vec3(2.15,0.,0.);s*=2.35;z.xz*=rot(.07);o=min(o,abs(z.y)+abs(z.z));}return vec2(box(z,vec3(1.5,.3,.32),.05)/s*.7,o);`, `return mix(vec3(.75,.9,1.),pal(m*.8+.55+tt*.05),.7)*1.25;`, dusk, { shine: 0.5 })],
["Fractal in Rainbow Specs", plunge({ at: [1.15, 1.15, 1.15], to: [0.75, 1.1, 0.95] }, `float d=box(p,vec3(1.15),.0),s=1.,o=9.;vec3 z=p/1.15;for(int k=0;k<9;k++){vec3 a=mod(z*s,2.)-1.;s*=3.;vec3 r=abs(1.-3.*abs(a));o=min(o,length(a));float c=(min(max(r.x,r.y),min(max(r.y,r.z),max(r.z,r.x)))-1.)/s*1.15;d=max(d,c);if(s>400./DZ)break;}return vec2(d*.9,o);`, `return pal(m*.9+p.y*.2+tt*.12)*1.4;`, "vec2 g=abs(fract(vec2(atan(rd.x,rd.z)*4.,rd.y*6.+tt*.3))-.5);return vec3(.02,.01,.07)+pal(rd.y*.4+tt*.05)*.35*smoothstep(.06,0.,.5-max(g.x,g.y))+stars(rd);", { prism: 1, shine: 0.35 })],
];
