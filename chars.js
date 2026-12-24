/* ---------- مكتبة أشكال الوكلاء (20 شخصية) ----------
   نفس المشهد والكاميرا بتاعة مكتب MONO. كل شكل دالة build(g) بترسم على Group.
   الاستخدام: const L = MonoChars(THREE); L.SPECS[i].build(group); */
window.MonoChars = function (T) {
const C={ floor:'#DCCDB0', wall:'#F8F2E4', desk:'#B99B6E', deskTop:'#CBAA7E', chair:'#CFC2A8',
  hair:'#2A3340', hair2:'#3B2A20', skin:'#EBD9C4', dark:'#37474F', bg:'#EFEDE8', paper:'#F6F2E6' };

function shade(hex,amt){const h=hex.replace('#','');const n=parseInt(h,16);
  let r=(n>>16)&255,g=(n>>8)&255,b=n&255;
  const f=v=>Math.max(0,Math.min(255,Math.round(amt>=0?v+(255-v)*amt:v*(1+amt))));
  return '#'+[f(r),f(g),f(b)].map(v=>v.toString(16).padStart(2,'0')).join('');}

function bx(g,w,h,d,c,x,y,z){const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color:c}));m.position.set(x,y,z);g.add(m);return m;}
function sp(g,r,c,x,y,z,o){o=o||{};const m=new T.Mesh(new T.SphereGeometry(r,o.seg||10,o.seg2||7),new T.MeshLambertMaterial({color:c}));m.position.set(x,y,z);
  if(o.sy)m.scale.y=o.sy; if(o.sx)m.scale.x=o.sx; if(o.sz)m.scale.z=o.sz; g.add(m);return m;}
function cy(g,r1,r2,h,c,x,y,z,seg){const m=new T.Mesh(new T.CylinderGeometry(r1,r2,h,seg||8),new T.MeshLambertMaterial({color:c}));m.position.set(x,y,z);g.add(m);return m;}

/* ================= جسم: قاعد على كرسي ================= */
function seated(g,o){
  const col=o.col, tw=o.torsoW||0.44, sh=o.shoulderW||(tw+0.1), sk=o.skin||C.skin;
  /* كرسي */
  bx(g,0.56,0.07,0.46,C.chair,0,0.45,0.02);
  bx(g,0.56,0.5,0.07,C.chair,0,0.70,-0.22);
  cy(g,0.045,0.06,0.44,C.chair,0,0.22,0.02);
  /* جسم */
  bx(g,tw,0.46,0.27,col,0,0.87,0);
  bx(g,sh*0.92,0.09,0.26,shade(col,-0.1),0,1.07,0);
  [-1,1].forEach(sd=>sp(g,0.085,shade(col,-0.06),sd*(sh/2-0.05),1.04,0,{seg:10,seg2:7,sy:0.9}));
  /* دراعات على المكتب + إيدين */
  const ax=(o.armSpread||tw/2+0.03);
  [-ax,ax].forEach(dx=>{
    const upper=cy(g,0.058,0.05,0.19,o.sleeve||shade(col,-0.05),dx,0.98,0.075,8);
    upper.rotation.x=2.36;
    sp(g,0.056,o.sleeve||shade(col,-0.05),dx,0.925,0.135,{seg:6,seg2:4});
    const fore=cy(g,0.047,0.042,0.28,o.forearm||shade(col,-0.05),dx,0.845,0.262,8);
    fore.rotation.x=2.17;
    sp(g,o.handR||0.05,o.hand||sk,dx,0.735,0.385,{seg:8,seg2:6,sy:0.82});
  });
  /* رقبة + راس */
  cy(g,0.052,0.058,0.09,sk,0,1.16,0);
  const hy=o.headY||1.325;
  const head=sp(g,o.headR||0.168,sk,0,hy,0,{sy:1.05});
  head.rotation.y=o.headTurn||0;
  /* ودان + مناخير + حواجب + عينين */
  const ez=0.158;
  [-0.166,0.166].forEach(dx=>sp(g,0.032,sk,dx,hy-0.012,0.005,{seg:6,seg2:5}));
  sp(g,0.028,shade(sk,-0.08),0,hy-0.018,ez+0.022,{seg:6,seg2:5,sy:0.85});
  [-0.066,0.066].forEach(dx=>bx(g,0.042,0.009,0.009,'#4A3B32',dx,hy+0.072,ez+0.006));
  [-0.064,0.064].forEach(dx=>sp(g,0.022,'#22303C',dx,hy+0.015,ez,{seg:6,seg2:5}));
  return {col,head,hy,ez,tw,sk};
}

/* ================= الستة ================= */
function hcap(g,hy,c,r){sp(g,r||0.185,c,0,hy+0.075,-0.045,{sy:0.72});}
function hlong(g,hy,c){hcap(g,hy,c);bx(g,0.34,0.30,0.10,c,0,hy-0.13,-0.10);[-0.165,0.165].forEach(d=>bx(g,0.08,0.34,0.11,c,d,hy-0.10,0));}
function hbob(g,hy,c){hcap(g,hy,c);[-0.17,0.17].forEach(d=>bx(g,0.07,0.20,0.15,c,d,hy-0.02,0));bx(g,0.30,0.13,0.10,c,0,hy-0.07,-0.13);}
/* خصلات جانبية بتنزل لحد الكتف — بتخلي الشكل الأنثوي يبان من قدام */
function hlocks(g,hy,c){[-1,1].forEach(s=>{bx(g,0.075,0.32,0.125,c,s*0.158,hy-0.125,0.005);bx(g,0.062,0.10,0.10,c,s*0.148,hy-0.30,0.0);});bx(g,0.36,0.16,0.11,c,0,hy-0.06,-0.115);}
function hbun(g,hy,c){hcap(g,hy,c);hlocks(g,hy,c);sp(g,0.095,c,0,hy+0.155,-0.13,{seg:8,seg2:6});}
function hpony(g,hy,c){hcap(g,hy,c);hlocks(g,hy,c);bx(g,0.09,0.24,0.09,c,0,hy-0.09,-0.19);sp(g,0.07,c,0,hy-0.21,-0.20,{seg:6,seg2:4});}
function hcurl(g,hy,c){sp(g,0.205,c,0,hy+0.07,-0.05,{sy:0.80,seg:8,seg2:5});[[-0.16,0.045],[0.16,0.045],[0,0.145]].forEach(p=>sp(g,0.082,c,p[0],hy+p[1],-0.02,{seg:6,seg2:4}));hlocks(g,hy,c);}
function hbald(g,hy,sk){[-0.152,0.152].forEach(d=>bx(g,0.045,0.09,0.11,shade(sk,-0.32),d,hy+0.02,-0.03));}
function hijab(g,hy,c){sp(g,0.196,c,0,hy+0.025,-0.078,{sy:1.04,sz:1.0,seg:10,seg2:7});bx(g,0.44,0.28,0.14,c,0,hy-0.19,-0.10);bx(g,0.36,0.085,0.13,c,0,hy+0.175,-0.04);bx(g,0.32,0.045,0.045,c,0,hy+0.152,0.105);}
const SPECS=[];
SPECS.push(
{g:'رجل',cap:'نحيف وطويل، نضارة، قميص أزرق، شعر قصير.',build(g){
  const b=seated(g,{col:'#2563EB',torsoW:0.38,shoulderW:0.46,skin:'#E8D2BB',headY:1.35});
  [-0.06,0.06].forEach(dx=>{const p=bx(g,0.07,0.09,0.02,shade('#2563EB',0.45),dx,1.03,0.14);p.rotation.z=dx>0?-0.55:0.55;});
  bx(g,0.03,0.05,0.02,'#F2F4F7',0,1.05,0.145);
  hcap(g,b.hy,C.hair);
  [-0.155,0.155].forEach(dx=>bx(g,0.035,0.10,0.16,C.hair,dx,b.hy+0.02,-0.02));
  [-0.072,0.072].forEach(dx=>{bx(g,0.078,0.006,0.008,'#2B3642',dx,b.hy+0.045,b.ez+0.012);
    bx(g,0.078,0.006,0.008,'#2B3642',dx,b.hy-0.016,b.ez+0.012);
    bx(g,0.006,0.058,0.008,'#2B3642',dx-0.037,b.hy+0.015,b.ez+0.012);
    bx(g,0.006,0.058,0.008,'#2B3642',dx+0.037,b.hy+0.015,b.ez+0.012);});
  bx(g,0.03,0.006,0.008,'#2B3642',0,b.hy+0.02,b.ez+0.012);
  bx(g,0.32,0.19,0.018,'#2F3B45',-0.02,0.80,0.30);
  bx(g,0.27,0.14,0.004,'#4C7FB8',-0.02,0.80,0.292);
  bx(g,0.32,0.014,0.12,'#455A64',-0.02,0.71,0.37);}},
{g:'رجل',cap:'أعرض، جاكيت مفتوح، شعر أكثف، كوباية.',build(g){
  const b=seated(g,{col:'#1D4ED8',torsoW:0.56,shoulderW:0.64,armSpread:0.35,skin:'#D9B08C',headY:1.31});
  bx(g,0.16,0.40,0.02,'#EEF1F5',0,0.88,0.145);
  [-0.13,0.13].forEach(dx=>{const l=bx(g,0.13,0.40,0.03,shade('#1D4ED8',0.25),dx,0.90,0.15);l.rotation.z=dx>0?-0.14:0.14;});
  hcap(g,b.hy,C.hair2,0.19);
  [-0.16,0.16].forEach(dx=>bx(g,0.035,0.11,0.16,C.hair2,dx,b.hy+0.01,-0.02));
  cy(g,0.05,0.042,0.12,'#B9583F',0.47,0.745,0.40);
  cy(g,0.052,0.052,0.012,'#F2EDE4',0.47,0.81,0.40);}},
{g:'رجل',cap:'أكبر سنًا، بصلعة خفيفة، لحية، كوب شاي.',build(g){
  const b=seated(g,{col:'#3B5B7A',torsoW:0.50,shoulderW:0.57,skin:'#C99B75',headY:1.32});
  hbald(g,b.hy,b.sk);
  bx(g,0.115,0.075,0.03,'#6E6A63',0,b.hy-0.105,b.ez-0.035);
  bx(g,0.075,0.022,0.02,'#6E6A63',0,b.hy-0.048,b.ez+0.006);
  [-0.066,0.066].forEach(dx=>bx(g,0.046,0.010,0.010,'#8A857C',dx,b.hy+0.072,b.ez+0.006));
  bx(g,0.30,0.18,0.018,'#2F3B45',0.03,0.80,0.30);
  bx(g,0.25,0.13,0.004,'#4C7FB8',0.03,0.80,0.292);
  cy(g,0.042,0.036,0.07,'#E8DFCF',-0.36,0.735,0.40);
  bx(g,0.05,0.012,0.05,'#8C6A4A',-0.36,0.70,0.40);}},
{g:'رجل',cap:'شنب، كم مرفوع، بيبص على شاشتين.',build(g){
  const b=seated(g,{col:'#475569',torsoW:0.46,shoulderW:0.53,armSpread:0.28,forearm:'#E2C7AC',hand:'#E2C7AC',skin:'#E2C7AC',headTurn:0.42});
  bx(g,0.088,0.018,0.018,'#2A241E',0,b.hy-0.045,b.ez+0.008);
  bx(g,0.05,0.03,0.016,'#2A241E',0,b.hy-0.105,b.ez-0.01);
  hcap(g,b.hy,'#2A241E');
  bx(g,0.26,0.17,0.018,'#1B2730',-0.42,0.85,0.20);
  bx(g,0.22,0.13,0.004,'#3F6E9E',-0.42,0.85,0.192);
  bx(g,0.26,0.014,0.10,'#111B23',-0.42,0.76,0.25);
  bx(g,0.32,0.18,0.018,'#2F3B45',0.02,0.80,0.30);
  bx(g,0.27,0.13,0.004,'#4C7FB8',0.02,0.80,0.292);
  bx(g,0.32,0.013,0.11,'#455A64',0.02,0.71,0.37);}},
{g:'رجل',cap:'شاب، شعر مبعكش، هودي، قلم ورا الودن.',build(g){
  const b=seated(g,{col:'#0EA5E9',torsoW:0.44,shoulderW:0.51,skin:'#A9744F',headY:1.30});
  hcap(g,b.hy,'#241A14',0.185);
  [[-0.09,0.05],[0.03,0.08]].forEach(p=>sp(g,0.058,'#241A14',p[0],b.hy+0.13-p[1]*0.2,0.04,{sy:0.85,seg:6,seg2:4}));
  const pen=bx(g,0.016,0.15,0.016,'#E8B93B',0.165,b.hy+0.025,0.03); pen.rotation.z=0.4;
  bx(g,0.30,0.17,0.018,'#2F3B45',-0.02,0.78,0.30);
  bx(g,0.25,0.12,0.004,'#4C7FB8',-0.02,0.78,0.292);
  bx(g,0.30,0.013,0.11,'#455A64',-0.02,0.70,0.36);}},
{g:'رجل',cap:'بشرة غامقة، تيشيرت أبيض، موبايل على المكتب.',build(g){
  const b=seated(g,{col:'#E8E6E0',torsoW:0.52,shoulderW:0.59,skin:'#8D5524',headY:1.33});
  bx(g,0.16,0.06,0.02,shade('#E8E6E0',-0.12),0,1.07,0.135);
  hcap(g,b.hy,'#1C1410',0.19);
  [-0.16,0.16].forEach(dx=>bx(g,0.035,0.10,0.16,'#1C1410',dx,b.hy+0.01,-0.02));
  bx(g,0.075,0.14,0.014,'#1E2A33',-0.36,0.735,0.40);
  bx(g,0.065,0.115,0.004,'#5FA8E8',-0.36,0.74,0.393);
  bx(g,0.30,0.17,0.018,'#2F3B45',0.06,0.78,0.30);
  bx(g,0.25,0.12,0.004,'#4C7FB8',0.06,0.78,0.292);}}
);
SPECS.push(
{g:'رجل',cap:'طويل جدًا، قميص أبيض، هيدفونز على رقبته.',build(g){
  const b=seated(g,{col:'#F2F1EC',torsoW:0.36,shoulderW:0.44,skin:'#F0D8BE',headY:1.37});
  hcap(g,b.hy,'#2B3642',0.183);
  bx(g,0.16,0.05,0.02,'#D8D5CC',0,1.07,0.135);
  const band=cy(g,0.15,0.15,0.032,'#1E2A33',0,1.14,-0.02,10); band.rotation.x=Math.PI/2;
  [-0.155,0.155].forEach(dx=>bx(g,0.05,0.10,0.08,'#1E2A33',dx,1.14,0.02));
  bx(g,0.30,0.17,0.018,'#2F3B45',0.02,0.80,0.30);
  bx(g,0.25,0.12,0.004,'#4C7FB8',0.02,0.80,0.292);}},
{g:'رجل',cap:'لحية كاملة، جاكيت رمادي، نوتة على المكتب.',build(g){
  const b=seated(g,{col:'#4A5563',torsoW:0.54,shoulderW:0.61,skin:'#C08A5E',headY:1.32});
  bx(g,0.115,0.10,0.03,'#2A211B',0,b.hy-0.115,b.ez-0.04);
  bx(g,0.085,0.022,0.02,'#2A211B',0,b.hy-0.048,b.ez+0.006);
  hcap(g,b.hy,'#2A211B',0.19);
  bx(g,0.24,0.018,0.26,C.paper,0.32,0.715,0.34);
  bx(g,0.24,0.012,0.26,'#E5DCC4',0.32,0.695,0.34);}},
{g:'رجل',cap:'قصير، بشرة غامقة، تيشيرت أزرق، كوب شاي.',build(g){
  const b=seated(g,{col:'#2563EB',torsoW:0.50,shoulderW:0.57,skin:'#7A4A22',headY:1.27});
  hcap(g,b.hy,'#170F0A',0.185);
  [-0.155,0.155].forEach(dx=>bx(g,0.035,0.09,0.15,'#170F0A',dx,b.hy+0.01,-0.02));
  cy(g,0.042,0.036,0.07,'#E8DFCF',-0.34,0.735,0.40);
  bx(g,0.05,0.012,0.05,'#8C6A4A',-0.34,0.70,0.40);
  bx(g,0.30,0.17,0.018,'#2F3B45',0.04,0.78,0.30);
  bx(g,0.25,0.12,0.004,'#4C7FB8',0.04,0.78,0.292);}},
{g:'رجل',cap:'شعر أبيض، نضارة، كوباية قهوة.',build(g){
  const b=seated(g,{col:'#1D4ED8',torsoW:0.52,shoulderW:0.59,skin:'#D2A57C',headY:1.31});
  hcap(g,b.hy,'#D8D5CF',0.19);
  [-0.072,0.072].forEach(dx=>{bx(g,0.076,0.006,0.008,'#2B3642',dx,b.hy+0.045,b.ez+0.012);
    bx(g,0.076,0.006,0.008,'#2B3642',dx,b.hy-0.016,b.ez+0.012);
    bx(g,0.006,0.056,0.008,'#2B3642',dx-0.036,b.hy+0.015,b.ez+0.012);
    bx(g,0.006,0.056,0.008,'#2B3642',dx+0.036,b.hy+0.015,b.ez+0.012);});
  cy(g,0.05,0.042,0.12,'#B9583F',0.36,0.745,0.40);
  cy(g,0.052,0.052,0.012,'#F2EDE4',0.36,0.81,0.40);}}
);
SPECS.push(
{g:'ست',cap:'شعر طويل، كارديجان فاتح، نوتة على المكتب.',build(g){
  const b=seated(g,{col:'#0369A1',torsoW:0.42,shoulderW:0.48,skin:'#C99B75',headY:1.30});
  bx(g,0.18,0.44,0.02,'#F4F1E7',0,0.87,0.145);
  [-0.15,0.15].forEach(dx=>bx(g,0.12,0.46,0.035,'#C9D8E2',dx,0.87,0.15));
  hlong(g,b.hy,'#2E241C');
  bx(g,0.24,0.018,0.28,C.paper,-0.31,0.715,0.34);
  bx(g,0.24,0.012,0.28,'#E5DCC4',-0.31,0.695,0.34);}},
{g:'ست',cap:'حجاب، بلوزة فاتحة، كوب شاي.',build(g){
  const b=seated(g,{col:'#31527A',torsoW:0.42,shoulderW:0.48,skin:'#E8D2BB',headY:1.31});
  hijab(g,b.hy,'#6B7C93');
  bx(g,0.20,0.34,0.02,'#EDE7DA',0,0.86,0.145);
  cy(g,0.042,0.036,0.07,'#E8DFCF',0.34,0.735,0.40);
  bx(g,0.05,0.012,0.05,'#8C6A4A',0.34,0.70,0.40);}},
{g:'ست',cap:'شعر مربوط، نضارة، لابتوب.',build(g){
  const b=seated(g,{col:'#0B6FA8',torsoW:0.40,shoulderW:0.46,skin:'#EBD9C4',headY:1.32});
  hbun(g,b.hy,'#241C16');
  [-0.072,0.072].forEach(dx=>{bx(g,0.076,0.006,0.008,'#2B3642',dx,b.hy+0.045,b.ez+0.012);
    bx(g,0.076,0.006,0.008,'#2B3642',dx,b.hy-0.016,b.ez+0.012);
    bx(g,0.006,0.056,0.008,'#2B3642',dx-0.036,b.hy+0.015,b.ez+0.012);
    bx(g,0.006,0.056,0.008,'#2B3642',dx+0.036,b.hy+0.015,b.ez+0.012);});
  bx(g,0.30,0.18,0.018,'#2F3B45',0.02,0.80,0.30);
  bx(g,0.25,0.13,0.004,'#4C7FB8',0.02,0.80,0.292);}},
{g:'ست',cap:'شعر قصير، أكبر سنًا، هيدفونز على رقبتها.',build(g){
  const b=seated(g,{col:'#3E6E8E',torsoW:0.44,shoulderW:0.50,skin:'#D9B08C',headY:1.30});
  hbob(g,b.hy,'#4A4038');
  [-0.066,0.066].forEach(dx=>bx(g,0.044,0.010,0.010,'#8A857C',dx,b.hy+0.072,b.ez+0.006));
  const band=cy(g,0.14,0.14,0.035,'#1E2A33',0,1.14,-0.02,10); band.rotation.x=Math.PI/2;
  [-0.145,0.145].forEach(dx=>bx(g,0.05,0.10,0.08,'#1E2A33',dx,1.14,0.02));}},
{g:'ست',cap:'شعر كيرلي، بشرة غامقة، هودي، موبايل.',build(g){
  const b=seated(g,{col:'#1D4ED8',torsoW:0.43,shoulderW:0.49,skin:'#8D5524',headY:1.29});
  hcurl(g,b.hy,'#1C1410');
  bx(g,0.075,0.14,0.014,'#1E2A33',0.34,0.735,0.40);
  bx(g,0.065,0.115,0.004,'#5FA8E8',0.34,0.74,0.393);}},
{g:'ست',cap:'شعر بربط، بلوزة فاتحة، كوباية قهوة.',build(g){
  const b=seated(g,{col:'#5B7FA6',torsoW:0.41,shoulderW:0.47,skin:'#B07B52',headY:1.33});
  hpony(g,b.hy,'#2A211B');
  bx(g,0.20,0.36,0.02,'#F1EDE4',0,0.87,0.145);
  cy(g,0.05,0.042,0.12,'#B9583F',-0.34,0.745,0.40);
  cy(g,0.052,0.052,0.012,'#F2EDE4',-0.34,0.81,0.40);}}
);
SPECS.push(
{g:'ست',cap:'حجاب فاتح، كارديجان، لابتوب.',build(g){
  const b=seated(g,{col:'#31527A',torsoW:0.40,shoulderW:0.46,skin:'#E8D2BB',headY:1.30});
  hijab(g,b.hy,'#D9CDB8');
  [-0.14,0.14].forEach(dx=>bx(g,0.11,0.42,0.03,'#AFC3D6',dx,0.86,0.15));
  bx(g,0.30,0.18,0.018,'#2F3B45',0.02,0.80,0.30);
  bx(g,0.25,0.13,0.004,'#4C7FB8',0.02,0.80,0.292);}},
{g:'ست',cap:'ضفيرة على كتفها، نضارة، نوتة.',build(g){
  const b=seated(g,{col:'#0B6FA8',torsoW:0.41,shoulderW:0.47,skin:'#C99B75',headY:1.31});
  hpony(g,b.hy,'#241C16');
  [-0.072,0.072].forEach(dx=>{bx(g,0.076,0.006,0.008,'#2B3642',dx,b.hy+0.045,b.ez+0.012);
    bx(g,0.076,0.006,0.008,'#2B3642',dx,b.hy-0.016,b.ez+0.012);
    bx(g,0.006,0.056,0.008,'#2B3642',dx-0.036,b.hy+0.015,b.ez+0.012);
    bx(g,0.006,0.056,0.008,'#2B3642',dx+0.036,b.hy+0.015,b.ez+0.012);});
  bx(g,0.22,0.018,0.26,C.paper,-0.32,0.715,0.34);
  bx(g,0.22,0.012,0.26,'#E5DCC4',-0.32,0.695,0.34);}},
{g:'ست',cap:'شعر كيرلي، هيدفونز، كوب شاي.',build(g){
  const b=seated(g,{col:'#3E6E8E',torsoW:0.43,shoulderW:0.49,skin:'#B07B52',headY:1.30});
  hcurl(g,b.hy,'#2A211B');
  const band=cy(g,0.148,0.148,0.032,'#1E2A33',0,1.15,-0.02,10); band.rotation.x=Math.PI/2;
  [-0.152,0.152].forEach(dx=>bx(g,0.05,0.10,0.08,'#1E2A33',dx,1.15,0.02));
  cy(g,0.042,0.036,0.07,'#E8DFCF',0.34,0.735,0.40);
  bx(g,0.05,0.012,0.05,'#8C6A4A',0.34,0.70,0.40);}},
{g:'ست',cap:'شعر قصير، بشرة غامقة، هودي، موبايل.',build(g){
  const b=seated(g,{col:'#1D4ED8',torsoW:0.44,shoulderW:0.50,skin:'#7A4A22',headY:1.29});
  hbob(g,b.hy,'#170F0A');
  bx(g,0.075,0.14,0.014,'#1E2A33',-0.34,0.735,0.40);
  bx(g,0.065,0.115,0.004,'#5FA8E8',-0.34,0.74,0.393);
  bx(g,0.30,0.17,0.018,'#2F3B45',0.06,0.78,0.30);
  bx(g,0.25,0.12,0.004,'#4C7FB8',0.06,0.78,0.292);}}
);

  function triCount(g){ let n=0; g.traverse(o=>{ if(o.geometry){ const i=o.geometry.index; n += i ? i.count/3 : o.geometry.attributes.position.count/3; } }); return Math.round(n); }
  return { SPECS: SPECS, C: C, triCount: triCount, byIndex: function(i){ return SPECS[(i-1+SPECS.length)%SPECS.length]; } };
};

/* بيانات الشكل للعرض (من غير three.js) */
window.MonoCharsMeta = [{i:1,g:'رجل',cap:'نحيف وطويل، نضارة، قميص أزرق، شعر قصير.'},{i:2,g:'رجل',cap:'أعرض، جاكيت مفتوح، شعر أكثف، كوباية.'},{i:3,g:'رجل',cap:'أكبر سنًا، بصلعة خفيفة، لحية، كوب شاي.'},{i:4,g:'رجل',cap:'شنب، كم مرفوع، بيبص على شاشتين.'},{i:5,g:'رجل',cap:'شاب، شعر مبعكش، هودي، قلم ورا الودن.'},{i:6,g:'رجل',cap:'بشرة غامقة، تيشيرت أبيض، موبايل على المكتب.'},{i:7,g:'رجل',cap:'طويل جدًا، قميص أبيض، هيدفونز على رقبته.'},{i:8,g:'رجل',cap:'لحية كاملة، جاكيت رمادي، نوتة على المكتب.'},{i:9,g:'رجل',cap:'قصير، بشرة غامقة، تيشيرت أزرق، كوب شاي.'},{i:10,g:'رجل',cap:'شعر أبيض، نضارة، كوباية قهوة.'},{i:11,g:'ست',cap:'شعر طويل، كارديجان فاتح، نوتة على المكتب.'},{i:12,g:'ست',cap:'حجاب، بلوزة فاتحة، كوب شاي.'},{i:13,g:'ست',cap:'شعر مربوط، نضارة، لابتوب.'},{i:14,g:'ست',cap:'شعر قصير، أكبر سنًا، هيدفونز على رقبتها.'},{i:15,g:'ست',cap:'شعر كيرلي، بشرة غامقة، هودي، موبايل.'},{i:16,g:'ست',cap:'شعر بربط، بلوزة فاتحة، كوباية قهوة.'},{i:17,g:'ست',cap:'حجاب فاتح، كارديجان، لابتوب.'},{i:18,g:'ست',cap:'ضفيرة على كتفها، نضارة، نوتة.'},{i:19,g:'ست',cap:'شعر كيرلي، هيدفونز، كوب شاي.'},{i:20,g:'ست',cap:'شعر قصير، بشرة غامقة، هودي، موبايل.'}];
