'use strict';
/* ================= CHESS ENGINE =================
   Board: 64 array, 0=a8 ... 63=h1. Safed = bade akshar (PNBRQK), Kaala = chhote. */
const START_FEN='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const VAL={P:100,N:320,B:330,R:500,Q:900,K:20000};
const PST={
P:[0,0,0,0,0,0,0,0,50,50,50,50,50,50,50,50,10,10,20,30,30,20,10,10,5,5,10,25,25,10,5,5,0,0,0,20,20,0,0,0,5,-5,-10,0,0,-10,-5,5,5,10,10,-20,-20,10,10,5,0,0,0,0,0,0,0,0],
N:[-50,-40,-30,-30,-30,-30,-40,-50,-40,-20,0,0,0,0,-20,-40,-30,0,10,15,15,10,0,-30,-30,5,15,20,20,15,5,-30,-30,0,15,20,20,15,0,-30,-30,5,10,15,15,10,5,-30,-40,-20,0,5,5,0,-20,-40,-50,-40,-30,-30,-30,-30,-40,-50],
B:[-20,-10,-10,-10,-10,-10,-10,-20,-10,0,0,0,0,0,0,-10,-10,0,5,10,10,5,0,-10,-10,5,5,10,10,5,5,-10,-10,0,10,10,10,10,0,-10,-10,10,10,10,10,10,10,-10,-10,5,0,0,0,0,5,-10,-20,-10,-10,-10,-10,-10,-10,-20],
R:[0,0,0,0,0,0,0,0,5,10,10,10,10,10,10,5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,0,0,0,5,5,0,0,0],
Q:[-20,-10,-10,-5,-5,-10,-10,-20,-10,0,0,0,0,0,0,-10,-10,0,5,5,5,5,0,-10,-5,0,5,5,5,5,0,-5,0,0,5,5,5,5,0,-5,-10,5,5,5,5,5,0,-10,-10,0,5,0,0,0,0,-10,-20,-10,-10,-5,-5,-10,-10,-20],
K:[-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-20,-30,-30,-40,-40,-30,-30,-20,-10,-20,-20,-20,-20,-20,-20,-10,20,20,0,0,0,0,20,20,20,30,10,0,0,10,30,20],
KE:[-50,-40,-30,-20,-20,-30,-40,-50,-30,-20,-10,0,0,-10,-20,-30,-30,-10,20,30,30,20,-10,-30,-30,-10,30,40,40,30,-10,-30,-30,-10,30,40,40,30,-10,-30,-30,-10,20,30,30,20,-10,-30,-30,-30,0,0,0,0,-30,-30,-50,-30,-30,-30,-30,-30,-30,-50]};
const KN=[[1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]];
const KDIR=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
const isW=p=>p>='A'&&p<='Z';
const fileOf=i=>i&7, rankOf=i=>i>>3;
const sqName=i=>'abcdefgh'[fileOf(i)]+(8-rankOf(i));
function sqFromName(s){return (8-(+s[1]))*8+('abcdefgh'.indexOf(s[0]));}

function parseFEN(fen){
  const parts=fen.trim().split(/\s+/);
  const board=new Array(64).fill('.');
  let i=0;
  for(const ch of parts[0]){
    if(ch==='/')continue;
    if(ch>='1'&&ch<='8'){i+=+ch;}
    else board[i++]=ch;
  }
  return {board,turn:parts[1]||'w',castling:parts[2]==='-'?'':(parts[2]||''),ep:parts[3]&&parts[3]!=='-'?sqFromName(parts[3]):-1,half:+(parts[4]||0),full:+(parts[5]||1)};
}
function attacked(board,sq,byWhite){
  const f=fileOf(sq),r=rankOf(sq);
  // pawn
  const pr=byWhite?r+1:r-1, pawn=byWhite?'P':'p';
  if(pr>=0&&pr<8)for(const df of[-1,1]){const pf=f+df;if(pf>=0&&pf<8&&board[pr*8+pf]===pawn)return true;}
  const knight=byWhite?'N':'n';
  for(const[df,dr]of KN){const nf=f+df,nr=r+dr;if(nf>=0&&nf<8&&nr>=0&&nr<8&&board[nr*8+nf]===knight)return true;}
  const king=byWhite?'K':'k';
  for(const[df,dr]of KDIR){const nf=f+df,nr=r+dr;if(nf>=0&&nf<8&&nr>=0&&nr<8&&board[nr*8+nf]===king)return true;}
  const rook=byWhite?'R':'r',bishop=byWhite?'B':'b',queen=byWhite?'Q':'q';
  for(const[df,dr]of[[1,0],[-1,0],[0,1],[0,-1]]){
    let nf=f+df,nr=r+dr;
    while(nf>=0&&nf<8&&nr>=0&&nr<8){const p=board[nr*8+nf];if(p!=='.'){if(p===rook||p===queen)return true;break;}nf+=df;nr+=dr;}
  }
  for(const[df,dr]of[[1,1],[1,-1],[-1,1],[-1,-1]]){
    let nf=f+df,nr=r+dr;
    while(nf>=0&&nf<8&&nr>=0&&nr<8){const p=board[nr*8+nf];if(p!=='.'){if(p===bishop||p===queen)return true;break;}nf+=df;nr+=dr;}
  }
  return false;
}
function kingSq(board,white){const k=white?'K':'k';for(let i=0;i<64;i++)if(board[i]===k)return i;return -1;}
function inCheck(st,white){return attacked(st.board,kingSq(st.board,white),!white);}

function pseudoMoves(st){
  const moves=[],board=st.board,white=st.turn==='w';
  const mine=p=>p!=='.'&&isW(p)===white;
  const foe=p=>p!=='.'&&isW(p)!==white;
  for(let i=0;i<64;i++){
    const p=board[i];if(!mine(p))continue;
    const f=fileOf(i),r=rankOf(i),t=p.toUpperCase();
    if(t==='P'){
      const dir=white?-1:1,startRank=white?6:1,promoRank=white?0:7;
      const one=i+dir*8;
      if(one>=0&&one<64&&board[one]==='.'){
        if(rankOf(one)===promoRank)for(const pr of['Q','R','B','N'])moves.push({from:i,to:one,promo:white?pr:pr.toLowerCase()});
        else moves.push({from:i,to:one});
        const two=i+dir*16;
        if(r===startRank&&board[two]==='.')moves.push({from:i,to:two,double:true});
      }
      for(const df of[-1,1]){
        const nf=f+df;if(nf<0||nf>7)continue;
        const to=i+dir*8+df;if(to<0||to>63)continue;
        if(foe(board[to])){
          if(rankOf(to)===promoRank)for(const pr of['Q','R','B','N'])moves.push({from:i,to,promo:white?pr:pr.toLowerCase()});
          else moves.push({from:i,to});
        }else if(to===st.ep){
          moves.push({from:i,to,ep:true});
        }
      }
    }else if(t==='N'||t==='K'){
      for(const[df,dr]of(t==='N'?KN:KDIR)){
        const nf=f+df,nr=r+dr;if(nf<0||nf>7||nr<0||nr>7)continue;
        const to=nr*8+nf;if(!mine(board[to]))moves.push({from:i,to});
      }
      if(t==='K'){
        const home=white?60:4;
        if(i===home&&!attacked(board,home,!white)){
          const ks=white?'K':'k',qs=white?'Q':'q';
          if(st.castling.includes(ks)&&board[home+1]==='.'&&board[home+2]==='.'&&board[home+3]===(white?'R':'r')
             &&!attacked(board,home+1,!white)&&!attacked(board,home+2,!white))
            moves.push({from:i,to:home+2,castle:'K'});
          if(st.castling.includes(qs)&&board[home-1]==='.'&&board[home-2]==='.'&&board[home-3]==='.'&&board[home-4]===(white?'R':'r')
             &&!attacked(board,home-1,!white)&&!attacked(board,home-2,!white))
            moves.push({from:i,to:home-2,castle:'Q'});
        }
      }
    }else{
      const dirs=t==='B'?[[1,1],[1,-1],[-1,1],[-1,-1]]:t==='R'?[[1,0],[-1,0],[0,1],[0,-1]]:KDIR;
      for(const[df,dr]of dirs){
        let nf=f+df,nr=r+dr;
        while(nf>=0&&nf<8&&nr>=0&&nr<8){
          const to=nr*8+nf;
          if(mine(board[to]))break;
          moves.push({from:i,to});
          if(foe(board[to]))break;
          nf+=df;nr+=dr;
        }
      }
    }
  }
  return moves;
}
function makeMove(st,m){
  const board=st.board.slice(),white=st.turn==='w';
  const piece=board[m.from];
  let captured=board[m.to];
  board[m.from]='.';
  if(m.ep){const capSq=m.to+(white?8:-8);captured=board[capSq];board[capSq]='.';}
  board[m.to]=m.promo||piece;
  if(m.castle==='K'){const h=white?60:4;board[h+1]=board[h+3];board[h+3]='.';}
  if(m.castle==='Q'){const h=white?60:4;board[h-1]=board[h-4];board[h-4]='.';}
  let castling=st.castling;
  if(piece==='K')castling=castling.replace('K','').replace('Q','');
  if(piece==='k')castling=castling.replace('k','').replace('q','');
  const rookHome={63:'K',56:'Q',7:'k',0:'q'};
  if(rookHome[m.from])castling=castling.replace(rookHome[m.from],'');
  if(rookHome[m.to])castling=castling.replace(rookHome[m.to],'');
  return {board,turn:white?'b':'w',castling,
    ep:m.double?(m.from+m.to)/2:-1,
    half:(piece.toUpperCase()==='P'||captured!=='.')?0:st.half+1,
    full:st.full+(white?0:1)};
}
function legalMoves(st){
  const white=st.turn==='w';
  return pseudoMoves(st).filter(m=>{
    const ns=makeMove(st,m);
    return !attacked(ns.board,kingSq(ns.board,white),!white);
  });
}
function moveToSAN(st,m){
  if(m.castle==='K')return'O-O';if(m.castle==='Q')return'O-O-O';
  const piece=st.board[m.from],t=piece.toUpperCase();
  const isCap=st.board[m.to]!=='.'||m.ep;
  let s='';
  if(t==='P'){
    if(isCap)s+='abcdefgh'[fileOf(m.from)]+'x';
    s+=sqName(m.to);
    if(m.promo)s+='='+m.promo.toUpperCase();
  }else{
    s+=t;
    const others=legalMoves(st).filter(x=>x.to===m.to&&x.from!==m.from&&st.board[x.from]===piece);
    if(others.length){
      const sameFile=others.some(x=>fileOf(x.from)===fileOf(m.from));
      const sameRank=others.some(x=>rankOf(x.from)===rankOf(m.from));
      if(!sameFile)s+='abcdefgh'[fileOf(m.from)];
      else if(!sameRank)s+=(8-rankOf(m.from));
      else s+=sqName(m.from);
    }
    if(isCap)s+='x';
    s+=sqName(m.to);
  }
  const ns=makeMove(st,m);
  const oppWhite=ns.turn==='w';
  if(inCheck(ns,oppWhite))s+=legalMoves(ns).length===0?'#':'+';
  return s;
}
function insufficientMaterial(board){
  const pcs=board.filter(p=>p!=='.'&&p.toUpperCase()!=='K');
  if(pcs.length===0)return true;
  if(pcs.length===1&&'BN'.includes(pcs[0].toUpperCase()))return true;
  if(pcs.every(p=>p.toUpperCase()==='B')){
    const colors=new Set();
    board.forEach((p,i)=>{if(p.toUpperCase()==='B')colors.add((fileOf(i)+rankOf(i))%2);});
    if(colors.size===1)return true;
  }
  return false;
}
/* ---------- Evaluation ---------- */
function evaluate(st){
  let score=0,phase=0,queens=0,wb=0,bb=0;
  const board=st.board;
  const wPawnMask=new Array(8).fill(0),bPawnMask=new Array(8).fill(0);
  for(let i=0;i<64;i++){
    const p=board[i];if(p==='.')continue;
    const t=p.toUpperCase();
    if(t==='P'){(p==='P'?wPawnMask:bPawnMask)[fileOf(i)]|=1<<rankOf(i);}
    else if(t==='B'){if(p==='B')wb++;else bb++;phase+=1;}
    else if(t==='N')phase+=1;
    else if(t==='R')phase+=2;
    else if(t==='Q'){phase+=4;queens++;}
  }
  const endgame=queens===0||phase<=6;
  for(let i=0;i<64;i++){
    const p=board[i];if(p==='.')continue;
    const t=p.toUpperCase(),white=isW(p),r=rankOf(i),f=fileOf(i);
    const table=t==='K'&&endgame?PST.KE:PST[t];
    let v=VAL[t]+(white?table[i]:table[(7-r)*8+f]);
    if(t==='P'){
      const foeMask=white?bPawnMask:wPawnMask;
      let ahead=0;
      for(const df of[-1,0,1]){const nf=f+df;if(nf>=0&&nf<8)ahead|=foeMask[nf];}
      const blocked=white?(ahead&((1<<r)-1))!==0:(ahead&(~((1<<(r+1))-1)))!==0;
      if(!blocked)v+=[0,60,40,25,15,8,4,0][white?r:7-r]||0;
    }
    score+=white?v:-v;
  }
  if(wb>=2)score+=30;if(bb>=2)score-=30;
  return st.turn==='w'?score:-score;
}
/* ---------- Search: alpha-beta + quiescence + TT + iterative deepening ---------- */
let TT=new Map(),nodes=0,deadline=0;
function orderMoves(st,moves,ttMove){
  for(const m of moves){
    let s=0;
    const cap=m.ep?'P':st.board[m.to];
    if(cap!=='.')s=10000+VAL[cap.toUpperCase()]*10-VAL[st.board[m.from].toUpperCase()]/10;
    if(m.promo)s+=9000+VAL[m.promo.toUpperCase()];
    if(ttMove&&m.from===ttMove.from&&m.to===ttMove.to)s+=100000;
    m._s=s;
  }
  moves.sort((a,b)=>b._s-a._s);
  return moves;
}
function quiesce(st,alpha,beta,ply){
  if((++nodes&2047)===0&&Date.now()>deadline)throw'TIME';
  const stand=evaluate(st);
  if(stand>=beta)return beta;
  if(stand>alpha)alpha=stand;
  const white=st.turn==='w';
  const moves=orderMoves(st,pseudoMoves(st).filter(m=>st.board[m.to]!=='.'||m.ep||m.promo),null);
  for(const m of moves){
    const ns=makeMove(st,m);
    if(attacked(ns.board,kingSq(ns.board,white),!white))continue;
    const sc=-quiesce(ns,-beta,-alpha,ply+1);
    if(sc>=beta)return beta;
    if(sc>alpha)alpha=sc;
  }
  return alpha;
}
function search(st,depth,alpha,beta,ply){
  if((++nodes&2047)===0&&Date.now()>deadline)throw'TIME';
  if(st.half>=100||insufficientMaterial(st.board))return 0;
  if(depth<=0)return quiesce(st,alpha,beta,ply);
  const key=st.board.join('')+st.turn+st.castling+st.ep;
  const hit=TT.get(key);
  if(hit&&hit.depth>=depth&&ply>0){
    if(hit.flag===0)return hit.score;
    if(hit.flag===1&&hit.score>=beta)return hit.score;
    if(hit.flag===2&&hit.score<=alpha)return hit.score;
  }
  const white=st.turn==='w';
  const moves=orderMoves(st,pseudoMoves(st),hit&&hit.move);
  const alpha0=alpha;let best=null,legalCount=0;
  for(const m of moves){
    const ns=makeMove(st,m);
    if(attacked(ns.board,kingSq(ns.board,white),!white))continue;
    legalCount++;
    const sc=-search(ns,depth-1,-beta,-alpha,ply+1);
    if(sc>alpha){alpha=sc;best=m;}
    if(alpha>=beta)break;
  }
  if(legalCount===0)return inCheck(st,white)?-100000+ply:0;
  const flag=alpha>=beta?1:alpha<=alpha0?2:0;
  if(TT.size>400000)TT.clear();
  TT.set(key,{depth,score:alpha,flag,move:best});
  return alpha;
}
/* Opening book: mashhoor shuruaati linein (UCI chaalein) */
const BOOK=[
 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8',
 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 a7a6',
 'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5',
 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5',
 'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5',
 'e2e4 c7c5 c2c3 g8f6 e4e5 f6d5 d2d4 c5d4',
 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 e4e5 f6d7',
 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5',
 'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6',
 'e2e4 g7g6 d2d4 f8g7 b1c3 d7d6 f2f4 g8f6',
 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8',
 'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4',
 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5',
 'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8',
 'd2d4 f7f5 g2g3 g8f6 f1g2 e7e6 c2c4 d7d5',
 'c2c4 e7e5 b1c3 g8f6 g2g3 d7d5 c4d5 f6d5 f1g2',
 'c2c4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7',
 'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7',
 'e2e4 e7e5 f2f4 e5f4 g1f3 g7g5 h2h4 g5g4',
 'e2e4 e7e5 b1c3 g8f6 f2f4 d7d5 f4e5 f6e4'
].map(s=>s.split(' '));
function bookMove(historyUCI){
  const opts=[];
  for(const line of BOOK){
    if(historyUCI.length<line.length&&line.slice(0,historyUCI.length).join(' ')===historyUCI.join(' '))
      opts.push(line[historyUCI.length]);
  }
  if(!opts.length)return null;
  return opts[Math.floor(Math.random()*opts.length)];
}
function uciToMove(st,uci){
  const from=sqFromName(uci.slice(0,2)),to=sqFromName(uci.slice(2,4));
  const promo=uci[4]?uci[4].toUpperCase():null;
  return legalMoves(st).find(m=>m.from===from&&m.to===to&&(!promo||(m.promo&&m.promo.toUpperCase()===promo)))||null;
}
function moveToUCI(m){return sqName(m.from)+sqName(m.to)+(m.promo?m.promo.toLowerCase():'');}

const DIFF={
  easy:{time:120,maxDepth:2,blunder:0.45,topN:6},
  medium:{time:500,maxDepth:3,blunder:0.12,topN:3},
  hard:{time:1800,maxDepth:7,blunder:0,topN:1},
  impossible:{time:3500,maxDepth:12,blunder:0,topN:1}
};
function findBestMove(st,diffKey,historyUCI){
  const cfg=DIFF[diffKey]||DIFF.hard;
  const legal=legalMoves(st);
  if(!legal.length)return null;
  if(legal.length===1)return{move:legal[0],score:0,depth:0};
  if(diffKey!=='easy'){
    const bm=bookMove(historyUCI||[]);
    if(bm){const m=uciToMove(st,bm);if(m)return{move:m,score:0,depth:0,book:true};}
  }
  TT=new Map();nodes=0;deadline=Date.now()+cfg.time;
  let bestMoves=orderMoves(st,legal.slice(),null),bestScore=0,depthReached=0;
  try{
    for(let depth=1;depth<=cfg.maxDepth;depth++){
      const scored=[];
      let alpha=-Infinity;
      for(const m of bestMoves){
        let sc;
        if(alpha===-Infinity)sc=-search(makeMove(st,m),depth-1,-Infinity,Infinity,1);
        else{
          sc=-search(makeMove(st,m),depth-1,-alpha-1,-alpha,1);
          if(sc>alpha)sc=-search(makeMove(st,m),depth-1,-Infinity,-alpha,1);
        }
        scored.push({m,sc});
        if(sc>alpha)alpha=sc;
      }
      scored.sort((a,b)=>b.sc-a.sc);
      bestMoves=scored.map(x=>x.m);bestScore=scored[0].sc;depthReached=depth;
      var lastScored=scored;
      if(Math.abs(bestScore)>90000)break;
      if(Date.now()>deadline)break;
    }
  }catch(e){/* time khatm — pichli depth ka best chalega */}
  let chosen=bestMoves[0];
  if(cfg.blunder>0&&Math.random()<cfg.blunder&&typeof lastScored!=='undefined'&&lastScored.length>1){
    const pool=lastScored.slice(0,Math.min(cfg.topN,lastScored.length));
    chosen=pool[Math.floor(Math.random()*pool.length)].m;
  }
  return{move:chosen,score:bestScore,depth:depthReached,nodes};
}
if(typeof module!=='undefined'&&module.exports){
  module.exports={parseFEN,legalMoves,makeMove,moveToSAN,findBestMove,evaluate,inCheck,insufficientMaterial,START_FEN,sqName,sqFromName,moveToUCI,uciToMove,kingSq};
}
