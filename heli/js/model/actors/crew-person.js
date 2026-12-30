// Flight-line technician. Bind coordinates in metres match crew-moves.js.
export const JOINTS = {
  hips:  {parent:null,    at:[0,.96,0]},
  spine: {parent:'hips',  at:[0,1.04,0]},
  chest: {parent:'spine', at:[0,1.25,0]},
  neck:  {parent:'chest', at:[0,1.5,0]},
  head:  {parent:'neck',  at:[0,1.555,0]}
};
export const POINTS = {};
for (const [side,s] of [['L',1],['R',-1]]) {
  const limb=(name,parent,x,y)=>JOINTS[name+side]={parent,at:[s*x,y,0]};
  limb('shoulder','chest',.23,1.45);
  limb('elbow','shoulder'+side,.23,1.15);
  limb('wrist','elbow'+side,.23,.89);
  limb('hip','hips',.1,.96);
  limb('knee','hip'+side,.1,.52);
  limb('ankle','knee'+side,.1,.08);
  POINTS['hand'+side]={joint:'wrist'+side,at:[s*.23,.81,0]};
  POINTS['sole'+side]={joint:'ankle'+side,at:[s*.1,0,.045]};
}

export function build(add,{variant=0,detail=true}={}) {
  // Dimensions below in mm. Rings specify height, half-width, half-depth,
  // forward offset and optional lateral offset. Triangulate changing tapers.
  const cloth=0x586349, fold=0x424d39, sage=0x778060, web=0x363d2f;
  const boot=0x564536, sole=0x262925, black=0x20272a, leather=0x9e774b;
  const vest=0xe97724, trim=0xac481f, tape=0xeee8ba, lime=0xe4c445;
  const skin=0xcb8960, beard=0x684836, hair=0x3e3127, steel=0x85877c;
  const unit=n=>n*.001;
  const oct=[[-.64,-1],[-1,-.48],[-1,.48],[-.64,1],[.64,1],[1,.48],[1,-.48],[.64,-1]];
  const hex=[[-.61,-1],[-1,0],[-.61,1],[.61,1],[1,0],[.61,-1]];
  function shape(x,c,rows,low=null){
    if(!detail&&!low)return;
    const tag=low?'body':'fine';
    const edges=detail?oct:hex;
    let prev;
    for(const [y,w,d,z=0,dx=0] of (detail?rows:low.map(i=>rows[i]))){
      const ring=edges.map(([i,k])=>[unit(x+dx+w*i),unit(y),unit(z+d*k)]);
      if(!prev)add.face(c,tag,...ring.slice().reverse());
      else for(let i=0;i<ring.length;i++){
        const j=(i+1)%ring.length;
        add.face(c,tag,prev[i],prev[j],ring[j]);
        add.face(c,tag,prev[i],ring[j],ring[i]);
      }
      prev=ring;
    }
    add.face(c,tag,...prev);
  }
  const box=(c,x,y,z,w,h,d,a=0)=>{if(detail)add.box(...[x,y,z,w,h,d].map(unit),c,'fine',a)};
  const bar=(c,a,b,r)=>{if(detail)add.cyl(...a.map(unit),...b.map(unit),unit(r),c,'fine')};
  const panel=(c,...pts)=>{if(detail)add.face(c,'fine',...pts.map(p=>p.map(unit)))};
  const job=n=>add.joint(n);

  job('hips');
  shape(0,fold,[[864,137,85,-7],[921,181,129,-12],[986,179,123],[1045,164,112]],[0,1,3]);
  shape(0,web,[[983,183,127],[1031,177,122]]);
  box(black,0,1005,128,85,45,13);
  box(steel,0,1006,136,59,29,8);
  box(web,0,1006,141,38,14,6);
  for(const s of [-1,1]){
    box(cloth,109*s,1005,122,21,55,13);
    box(boot,s*156,985,-75,65,115,93,s*.17);
    box(web,s*161,1012,-76,67,54,96,s*.17);
    box(steel,s*196,1004,-80,7,12,12);
  }
  job('spine');
  shape(0,vest,[[1010,165,113],[1066,182,126],[1150,167,115],[1249,189,130],[1281,177,118]],[0,3]);
  shape(0,trim,[[1040,177,122],[1055,183,127]]);
  shape(0,lime,[[1108,179,124],[1161,173,121]]);
  shape(0,tape,[[1118,180,125],[1150,176,123]]);
  box(trim,0,1140,124,28,204,14);
  box(black,0,1140,133,7,208,6);
  for(const s of [-1,1]){
    box(trim,s*80,1083,119,105,15,18,-s*.08);
    box(web,s*89,1082,129,78,7,5,-s*.08);
  }
  job('chest');
  shape(0,vest,[[1212,179,121],[1260,194,131],[1383,218,141,4],[1448,222,114],[1476,189,102],[1510,79,76,-6]],[0,2,5]);
  shape(0,fold,[[1460,107,91],[1526,87,78,-10]]);
  shape(0,cloth,[[1498,104,88,-4],[1520,98,83,-4]]);
  // High visibility braces follow the chest and return over the shoulders.
  for(const s of [-1,1]){
    const strip=(w,color,lift)=>{
      const path=[[1218,123,86],[1260,133,90],[1383,147,109],[1448,116,119],
        [1478,103,121],[1498,5,116],[1478,-105,121],[1448,-116,119],
        [1383,-139,109],[1260,-133,90],[1218,-123,86]];
      let back;
      for(const [h,z,x] of path){
        const pos=z+Math.sign(z)*lift;
        const pair=[[-w+s*x,h+lift,pos],[w+s*x,h+lift,pos]];
        if(back){
          panel(color,back[0],back[1],pair[1]);
          panel(color,back[0],pair[1],pair[0]);
        }
        back=pair;
      }
    };
    strip(27,lime,1);strip(17,tape,3);
    box(trim,s*65,1310,138,96,65,20);
    box(0xf58a30,s*65,1328,151,99,24,9);
    box(black,s*65,1324,157,10,10,4);
  }
  for(const [a,b,z,Z] of [[1219,1260,125,136],[1260,1383,136,150],[1383,1448,150,119],[1448,1504,119,80]]){
    for(const [w,c,l] of [[14,trim,0],[4,web,2]])panel(c,[-w,a,z+l],[w,a,z+l],[w,b,Z+l],[-w,b,Z+l]);
  }
  box(web,0,1390,-138,159,61,15);
  box(0x2062a3,0,1401,-148,96,22,6);
  box(0xffd252,0,1379,-148,96,22,6);
  // A clipped radio and push-to-talk lead.
  box(black,-119,1370,149,55,93,32);
  box(web,-119,1382,166,45,54,6);
  for(let i=0;i<4;i++)box(black,-119,1372+8*i,170,37,4,4);
  box(0x90c380,-119,1350,166,22,9,5);
  bar(black,[-134,1413,145],[-140,1480,111],4);

  job('neck');
  shape(0,skin,[[1474,62,62],[1589,61,63,11]],[0,1]);
  job('head');
  shape(0,skin,[[1543,38,38,48],[1564,62,65,27],[1617,81,91,6],
    [1663,81,95,3],[1714,78,89],[1750,57,71,-7],[1763,30,40]],[0,2,5]);
  shape(0,beard,[[1538,35,34,51],[1553,55,49,44],[1576,70,68,28],[1599,76,82,14]]);
  shape(0,hair,[[1588,68,49,-34],[1665,84,64,-33],[1720,77,64,-29]]);
  // Nose, moustache and chin.
  shape(0,skin,[[1598,14,10,100],[1608,17,17,104],[1643,9,8,96]]);
  box(beard,0,1594,97,54,11,10);
  box(0x492f26,0,1584,98,39,4,6);
  box(0xb97654,0,1579,97,28,5,5);
  for(const s of [-1,1]){
    box(black,s*39,1641,94,77,44,16,s*.24);
    box(0x293f47,s*39,1641,103,64,33,9,s*.24);
    box(0x597780,s*39,1650,108,58,6,3,s*.24);
    box(black,s*79,1646,49,11,12,77);
    box(hair,s*75,1610,47,14,46,23);
    bar(black,[s*80,1643,0],[s*109,1643,0],56);
    bar(0xce571b,[s*108,1643,0],[s*132,1643,0],49);
    bar(0xe48128,[s*129,1643,0],[s*138,1643,0],36);
    box(web,s*138,1646,0,7,35,15);
    bar(black,[s*109,1680,0],[s*93,1734,0],9);
    bar(black,[s*93,1734,0],[s*38,1771,0],8);
  }
  bar(black,[-38,1771,0],[38,1771,0],9);
  bar(black,[-113,1626,19],[-95,1571,103],4);
  bar(black,[-95,1571,103],[-43,1570,121],4);
  box(black,-39,1571,121,37,18,18,-.24);
  shape(0,cloth,[[1675,91,104,3],[1709,93,103,1],[1747,78,88,-4],[1768,43,57,-6]],[0,2]);
  shape(0,fold,[[1676,93,107,1],[1689,94,107,1]]);
  shape(0,cloth,[[1671,88,57,104],[1682,89,58,104]]);
  box(fold,0,1715,103,51,37,8);
  box(0x266bb9,0,1722,108,38,12,5);
  box(0xffcf38,0,1710,108,38,12,5);

  for(const [side,s] of [['L',1],['R',-1]]){
    const x=s*230,u=s*100;
    job('shoulder'+side);
    shape(x,cloth,[[1100,42,43],[1153,68,70],[1202,63,72,-4],[1326,75,84],
      [1427,82,90,0,-9*s],[1477,66,73,0,-19*s],[1496,32,47,0,-33*s]],[0,4,6]);
    shape(x,fold,[[1167,69,73],[1197,68,75,-5]]);
    box(fold,x+71*s,1334,0,28,113,111);
    box(sage,x+85*s,1373,0,17,35,116);
    box(web,x+89*s,1331,0,8,50,80);
    box(0x236ab5,x+95*s,1341,0,6,20,70);
    box(0xfad044,x+95*s,1321,0,6,20,70);
    job('elbow'+side);
    shape(x,cloth,[[878,46,49],[939,56,60],[972,51,55],[1058,67,70,-6],[1138,67,71],[1192,51,55]],[0,5]);
    shape(x,sage,[[961,56,60],[992,62,64,-3]]);
    shape(x,fold,[[891,54,54],[923,56,56]]);
    box(web,x,1124,-57,80,88,26);
    job('wrist'+side);
    shape(x,web,[[760,28,38,5],[777,41,49],[838,39,52],[871,33,41],[909,43,44]],[0,4]);
    shape(x,leather,[[858,42,47],[890,46,48]]);
    box(boot,x+s*32,820,-2,22,58,75);
    for(let n=0;n<4;n++)box(leather,x-s*9,787,33-21*n,55,42,19);
    bar(leather,[x-s*24,838,25],[x-s*39,808,88],18);
    job('hip'+side);
    shape(u,cloth,[[465,53,54],[526,74,78],[591,79,85],[739,94,110,4],
      [864,96,122,-4],[944,94,117,-7],[991,72,82]],[0,4,6]);
    box(fold,u+92*s,722,1,41,154,145);
    box(sage,u+103*s,722,1,35,136,131);
    box(cloth,u+112*s,775,1,29,46,151);
    box(web,u+127*s,767,1,6,16,24);
    shape(u,fold,[[566,81,86],[594,83,89]]);
    job('knee'+side);
    shape(u,cloth,[[148,55,63],[216,71,78],[249,63,73],[371,78,87,-13],
      [455,67,78,-4],[520,77,78],[572,57,61]],[0,3,6]);
    shape(u,fold,[[441,73,85,-4],[468,73,84,-4]]);
    shape(u,web,[[445,43,24,62],[481,65,31,65],[545,60,32,66],[573,42,25,61]]);
    box(fold,u,512,97,81,60,12);
    for(const y of [495,512,529])box(sage,u,y,105,72,6,5);
    job('ankle'+side);
    shape(u,boot,[[0,68,137,53],[33,70,136,53],[60,67,132,51],[84,62,110,32],
      [116,60,79],[171,62,75,-7],[203,68,77,-5]],[0,3,6]);
    shape(u,sole,[[0,69,139,53],[21,73,141,53],[34,71,138,53]]);
    shape(u,web,[[164,68,81,-5],[187,69,82,-5]]);
    box(sole,u,51,178,87,36,22);
    for(let n=0;n<4;n++)box(leather,u,91+n*18,117-13*n,75,7,15);
  }
  add.joint(null);
}
