'use strict';
/* PIN DO NOME e PROGRESSO NA NUVEM (Supabase): PIN de 4 números que "fecha" o nome; com ele, estrelas, temas, conquistas e recordes ficam guardados no servidor. Banco: supabase/pin-e-progresso.sql */
/* Ao acertar o PIN, o servidor dá um token (senha longa) que fica em ddb_pins {nome em minúsculas: token} e vai em todo pedido (cabeçalho x-pin, em rkFetch).
   O progresso é juntado sempre pelo melhor dos dois lados (estrela maior, tema ganho em qualquer um, recorde maior): nunca se perde nada. */
const pinChave=()=>myNick().toLowerCase();
function pinSalvar(chave,tok){ const m=store.get('ddb_pins',{}); if(tok) m[chave]=tok; else delete m[chave]; store.set('ddb_pins',m); }
function pinEstado(){ return rkFetch('rpc/pin_estado',{body:{p_nome:myNick()}}); }
/* o servidor recusou o token (PIN trocado em outro aparelho ou apagado): pede o PIN de novo */
function pinPerdeu(){ if(!pinTok()) return; const velho=myNick();
  /* antes de esquecer o PIN: o nome pode ter sido trocado em outro aparelho (aí só passa para o nome novo) */
  pinEstado().then(r=>{ if(!(r&&r.estado==='trocado'&&r.nome&&myNick()===velho)) throw 0; nickAdotar(velho,r.nome); toast(`Seu nome mudou para ${r.nome} em outro aparelho`); })
    .catch(()=>{ if(myNick()!==velho||!pinTok()) return; pinSalvar(pinChave(),''); toast('🔒 O PIN do seu nome mudou. Entre de novo no Perfil.'); pinRender(); }); }

/* ===================== janela do PIN ===================== */
/* modo: 'entrar' (nome já tem PIN), 'criar' (nome ainda sem PIN) ou 'trocar'. ok: chamado depois de dar certo */
function pinAbrir(modo,ok){
  const nome=myNick(); if(!nome){ toast('Coloque seu nome no Perfil primeiro'); return; }
  const campo=(id,ph)=>`<input class="code pin" id="${id}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="${ph}">`;
  const txt={entrar:`<h2>🔒 PIN de ${esc(nome)}</h2><p class="muted">Esse nome tem PIN. Digite os 4 números para entrar e trazer seu progresso para este aparelho.</p>${campo('pinA','• • • •')}`,
    criar:`<h2>🔒 Criar PIN de ${esc(nome)}</h2><p class="muted">Com o PIN, ninguém mais usa o seu nome, e suas estrelas, temas, conquistas e recordes ficam guardados na nuvem. Trocou de celular? É só pôr o nome e o PIN.</p>${campo('pinA','4 números')}${campo('pinB','repita o PIN')}<p class="muted" style="font-size:12px">Escolha um que você lembre e não conte para ninguém.</p>`,
    trocar:`<h2>🔒 Trocar o PIN</h2><p class="muted">Os outros aparelhos onde você entrou vão pedir o PIN novo.</p>${campo('pinA','PIN novo')}${campo('pinB','repita o PIN novo')}`}[modo];
  openEnd(txt+'<p class="muted" id="pinMsg" style="min-height:1.3em;margin-top:8px"></p>'+(modo==='entrar'?'<p class="muted" style="font-size:12px">Esqueceu? Peça para quem cuida do jogo apagar o PIN do seu nome.</p>':''),
    [{t:modo==='entrar'?'Entrar':modo==='criar'?'Criar PIN':'Trocar',cls:'primary',on:()=>pinEnviar(modo,ok)},{t:'Agora não',cls:'ghost',on:closeEnd}]);
  const a=$('#pinA'), b=$('#pinB');
  [a,b].forEach(i=>{ if(!i) return; i.addEventListener('input',()=>{ i.value=i.value.replace(/\D/g,'').slice(0,4); if(i.value.length===4){ if(i===a&&b) b.focus(); else pinEnviar(modo,ok); } }); });
  setTimeout(()=>{ if(a) a.focus(); },100);
}
let pinBusy=false;
async function pinEnviar(modo,ok){
  if(pinBusy) return; const a=$('#pinA'), b=$('#pinB'), msg=$('#pinMsg'), pin=a?a.value:'', nome=myNick(), chave=pinChave();
  if(!/^\d{4}$/.test(pin)){ msg.textContent='O PIN tem 4 números.'; a.focus(); return; }
  if(b&&b.value!==pin){ msg.textContent='Os dois PINs ficaram diferentes. Digite de novo.'; b.value=''; b.focus(); return; }
  pinBusy=true; msg.textContent='Conferindo…';
  try{
    if(modo==='trocar'){ await rkFetch('rpc/trocar_pin',{body:{p_nome:nome,p_pin:pin}}); closeEnd(); toast('🔒 PIN trocado!'); pinRender(); return; }
    const r=await rkFetch('rpc/entrar_pin',{body:{p_nome:nome,p_pin:pin,p_novo:modo==='criar'}});
    if(!r||!r.ok){ const e=r&&r.erro;
      msg.textContent=e==='errado'?`PIN errado. ${r.restam==1?'Falta 1 tentativa':'Faltam '+r.restam+' tentativas'} antes de ter que esperar.`
        :e==='espera'?`Muitas tentativas erradas. Espere ${r.minutos} minutos e tente de novo.`
        :e==='tem_pin'?'Esse nome já tem PIN. Use "Entrar com PIN".':e==='sem_pin'?'Esse nome ainda não tem PIN. Crie um.':'Não deu certo. Confira e tente de novo.';
      a.value=''; if(b) b.value=''; a.focus(); return; }
    pinSalvar(chave,r.token); closeEnd();
    /* o que foi recusado enquanto estava sem PIN volta para a fila de envio; o nome e a foto vão de novo */
    const par=store.get('ddb_rkpin',[]), meus=par.filter(x=>String(x.args.p_nome||'').toLowerCase()===chave);
    store.set('ddb_rkpin',par.filter(x=>!meus.includes(x))); if(meus.length){ store.set('ddb_rkq',store.get('ddb_rkq',[]).concat(meus)); rkFlush(); }
    store.set('ddb_rksync',''); store.set('ddb_rkfoto',''); await pinFoto();
    const antes=campTotal(campLoad('solo')), sync=await pgSync(), depois=campTotal(campLoad('solo'));
    if(!pgConf) toast(modo==='criar'?'🔒 PIN criado! Seu progresso está guardado na nuvem.':!sync?'🔒 Entrou! O progresso vai para a nuvem quando a internet voltar.':depois>antes?`☁️ Progresso recuperado: ${depois} ⭐`:'🔒 Entrou! Progresso em dia.');
    rkSyncMe(); admConferir().then(pinRender); pinRender(); if(ok) ok();
  }catch(e){ msg.textContent=/pin:/.test(e.message)?'O PIN mudou em outro aparelho. Entre de novo.':'Sem internet agora. Tente de novo daqui a pouco.'; if(/pin:/.test(e.message)) pinSalvar(chave,''); }
  finally{ pinBusy=false; }
}
/* aparelho novo: traz a foto do perfil que já estava no servidor */
function pinFoto(){ if(store.get('ddb_photo','')) return Promise.resolve();
  return rkFetch(`jogadores?chave=eq.${encodeURIComponent(pinChave())}&select=foto`).then(r=>{ const f=r&&r[0]&&r[0].foto; if(f) store.set('ddb_photo',f); }).catch(()=>{}); }
/* antes de gravar com o nome (desafios, avisos): se o nome tem PIN e este aparelho não entrou, pede o PIN */
function pinGarantir(cb){
  if(!rkOn()||!myNick()||pinTok()){ cb(); return; }
  pinEstado().then(r=>{ if(r&&r.estado==='com_pin') pinAbrir('entrar',cb); else cb(); }).catch(()=>cb());
}
async function pinSair(){
  if(!confirm('Sair do nome neste aparelho? O progresso continua aqui e na nuvem; para gravar com esse nome de novo, vai precisar do PIN.')) return;
  rkFetch('rpc/sair_pin',{body:{}}).catch(()=>{}); pinSalvar(pinChave(),''); toast('Saiu do nome neste aparelho'); pinRender();
}

/* ===================== quadro no Perfil (Configurações) ===================== */
let pinRT=0;
function pinRender(){
  if(typeof famBoxRender==='function') famBoxRender(); /* quadro das famílias (js/31-familias.js) fica logo abaixo e depende do PIN */
  const box=$('#pinBox'); if(!box) return; box.hidden=!rkOn(); if(!rkOn()) return;
  const nome=myNick(), q=store.get('ddb_pgquando',0);
  const bt=(id,t,cls)=>`<button type="button" class="btn small ${cls||''}" id="${id}">${t}</button>`;
  const poe=(html,ev)=>{ box.innerHTML='<h3 class="pinh">🔒 PIN e progresso na nuvem</h3>'+html; (ev||[]).forEach(([id,f])=>{ const b=$('#'+id); if(b) b.addEventListener('click',f); }); };
  if(!nome){ poe('<p class="muted">Coloque seu apelido acima para criar um PIN e guardar seu progresso na nuvem.</p>'); return; }
  if(pinTok()){ poe(`<p class="muted">✅ <b>${esc(nome)}</b> está protegido com PIN. ☁️ Progresso guardado na nuvem${q?' '+pgQuando(q):''}.</p>${souAdm()?'<p class="muted">⭐ Você cuida do jogo: responde as sugestões e recebe aviso de sugestão nova.</p>':''}<p class="muted" style="font-size:12px">Quer outro nome? É só mudar o apelido acima: estrelas, recordes, desafios e o PIN vão junto.</p><div class="row" style="margin-top:8px">${bt('pgNow','☁️ Salvar agora')}${bt('pinTroca','Trocar PIN')}${bt('pinSai','Sair do nome','ghost')}</div>`,
    [['pgNow',()=>{ toast('☁️ Salvando…'); pgSync().then(ok=>{ if(pgConf) return; toast(ok?'☁️ Progresso salvo na nuvem!':'Sem internet agora. Tente de novo daqui a pouco.'); pinRender(); }); }],['pinTroca',()=>pinAbrir('trocar')],['pinSai',pinSair]]); return; }
  poe('<p class="muted">Conferindo…</p>');
  clearTimeout(pinRT); pinRT=setTimeout(()=>pinEstado().then(r=>{ if(nome!==myNick()) return;
    if(r&&r.estado==='trocado'&&r.guardado) poe(`<p class="muted">“${esc(nome)}” agora se chama <b>${esc(r.nome)}</b>. Se é você, use o nome novo; se não, escolha outro apelido.</p>`);
    else if(r&&r.estado==='adm') poe('<p class="muted">“ADM” no nome é só para quem cuida do jogo. Escolha outro apelido.</p>');
    else if(r&&r.estado==='parecido') poe(`<p class="muted">Já existe <b>${esc(r.nome)}</b>, quase igual a esse nome. Se é você, escreva exatamente “${esc(r.nome)}”; se não, escolha outro apelido.</p>`);
    else if(r&&r.estado==='com_pin') poe(`<p class="muted">Esse nome já tem PIN. Se é você, entre com o PIN para trazer seu progresso para este aparelho. Se não é, escolha outro apelido.</p><div class="row" style="margin-top:8px">${bt('pinIn','🔒 Entrar com PIN','primary')}</div>`,[['pinIn',()=>pinAbrir('entrar')]]);
    else poe(`<p class="muted">Crie um PIN de 4 números para ninguém usar o seu nome e para guardar estrelas, temas, conquistas e recordes na nuvem. Trocou de celular? É só pôr o nome e o PIN.</p><div class="row" style="margin-top:8px">${bt('pinNew','🔒 Criar PIN','primary')}</div>`,[['pinNew',()=>pinAbrir('criar')]]);
  }).catch(()=>poe('<p class="muted">Sem internet agora. O PIN e a nuvem aparecem aqui quando a internet voltar.</p>')),400);
}
function pgQuando(t){ const m=Math.round((Date.now()-t)/60000); return m<1?'agora mesmo':m<60?`há ${m} min`:m<1440?`há ${Math.round(m/60)} h`:`em ${new Date(t).toLocaleDateString('pt-BR')}`; }

/* ===================== progresso na nuvem ===================== */
/* chaves guardadas: as de PG_KEYS (02-core.js), sem o "ddb_" */
function pgLocal(){ const o={}; PG_KEYS.forEach(k=>{ const v=store.get(k,null); if(v!=null) o[k.slice(4)]=v; }); return o; }
/* junta dois valores pegando o melhor: número maior, lista com tudo, sim ganha de não */
function pgJunta(a,b){
  if(a==null) return b; if(b==null) return a;
  if(typeof a==='number'&&typeof b==='number') return Math.max(a,b);
  if(typeof a==='boolean'||typeof b==='boolean') return !!a||!!b;
  if(Array.isArray(a)&&Array.isArray(b)) return [...new Set([...a,...b])];
  if(typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){ const o={}; new Set([...Object.keys(a),...Object.keys(b)]).forEach(k=>o[k]=pgJunta(a[k],b[k])); return o; }
  return a;
}
/* recorde de fase ({s:estrelas, v:valor}) e Desafio do dia ({score,…}): fica o resultado inteiro melhor, sem misturar dois */
function pgRkMelhor(k,x,y){ if(!x||!y) return x||y; if(x.s!==y.s) return x.s>y.s?x:y;
  const [w,ph]=k.split('-').map(Number), def=CWORLDS[w-1]&&CWD(w).phases[ph-1], menor=!def||def.st.by!=='lines'; return (menor?y.v<x.v:y.v>x.v)?y:x; }
function pgMerge(loc,nuv){
  const m=pgJunta(loc,nuv||{}), por=(key,f)=>{ const a=loc[key]||{}, b=(nuv||{})[key]||{}; if(!loc[key]&&!(nuv||{})[key]) return; m[key]={}; new Set([...Object.keys(a),...Object.keys(b)]).forEach(k=>m[key][k]=f(k,a[k],b[k])); };
  por('rkbest',pgRkMelhor);
  por('daily',(k,x,y)=>!x||!y?x||y:(y.score>x.score?y:x));
  return m;
}
/* JSON com as chaves em ordem: o banco reordena as chaves, então compara assim */
function pgTxt(v){ return Array.isArray(v)?'['+v.map(pgTxt).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+pgTxt(v[k])).join(',')+'}':JSON.stringify(v); }
/* controle no aparelho: ddb_pglocal = quando o progresso daqui mudou por último (jogando); ddb_pgsujo = tem mudança daqui que a nuvem ainda não tem;
   ddb_pgoff = essa mudança foi feita sem internet; ddb_pgrev = {k: nome em minúsculas, rev: versão da nuvem com que este aparelho está em dia} */
let pgAplicando=false;
/* grava no aparelho o progresso m e libera os temas ganhos. exato: fica igual a m (o que m não tem é apagado daqui, inclusive temas) */
function pgAplicar(m,exato){
  let mudou=false; pgAplicando=true;
  try{ PG_KEYS.forEach(k=>{ const v=m[k.slice(4)]; if(v!=null){ if(pgTxt(v)!==pgTxt(store.get(k,null))){ store.set(k,v); mudou=true; } } else if(exato&&store.get(k,null)!=null){ store.del(k); mudou=true; } });
    if(mudou&&exato){ WON.clear(); GOLDS.clear(); SKIN_REW.forEach(k=>{ const i=SKINS.indexOf(k); if(i>=0) SKINS.splice(i,1); }); }
    if(mudou){ (m.won||[]).forEach(k=>unlockSkin(k)); if(m.bear) unlockSkin('bear'); (m.gold||[]).forEach(k=>unlockGold(k)); } }finally{ pgAplicando=false; }
  if(!mudou) return false;
  if($('#home').classList.contains('active')) renderHome(); else if($('#settings').classList.contains('active')) renderSettings();
  return true;
}
let pgBusy=false, pgT=0, pgMais=false, pgConf=null;
/* algo do progresso mudou de verdade (store.set de uma chave de PG_KEYS): anota quando e manda daqui a pouco */
function pgAgendar(){ if(pgAplicando) return; store.set('ddb_pglocal',Date.now()); store.set('ddb_pgsujo',true); if(!navigator.onLine) store.set('ddb_pgoff',true);
  if(!rkOn()||!pinTok()) return; clearTimeout(pgT); pgT=setTimeout(pgSync,4000); }
const pgVazio=o=>!o||!Object.keys(o).length;
/* aparelho e nuvem iguais na versão rev. t0: quando o progresso daqui tinha mudado ao começar; se mudou de novo no meio, continua marcado para mandar */
function pgEmDia(k,rev,t0){ store.set('ddb_pgrev',{k,rev:rev||0}); store.set('ddb_pgquando',Date.now()); if(store.get('ddb_pglocal',0)===t0){ store.set('ddb_pgsujo',false); store.set('ddb_pgoff',false); } }
async function pgGravar(nome,k,m,rev,t0){ const s=await rkFetch('rpc/salvar_progresso',{body:{p_nome:nome,p_dados:m,p_rev:rev||0}}); if(!s||!s.ok) return false; pgEmDia(k,s.rev,t0); return true; }
/* lê a nuvem e decide: nada a fazer, trazer o da nuvem, mandar o daqui ou perguntar qual fica. Se outro celular gravou no meio, lê de novo. Responde true se ficou em dia. */
async function pgSync(){
  if(!rkOn()||!pinTok()) return false; if(pgConf){ pgPerguntar(); return false; } if(pgBusy){ pgMais=true; return false; }
  pgBusy=true; const nome=myNick(), k=pinChave();
  try{
    for(let i=0;i<5;i++){
      const r=await rkFetch('rpc/ler_progresso',{body:{p_nome:nome}}), t0=store.get('ddb_pglocal',0), loc=pgLocal(), nuv=r.dados, ref=store.get('ddb_pgrev',null);
      const ligado=!!ref&&ref.k===k, sujo=store.get('ddb_pgsujo',false), off=store.get('ddb_pgoff',false), mudouLa=!ligado||ref.rev!==(r.rev||0);
      let usar;
      if(pgVazio(nuv)) usar=pgVazio(loc)?'nada':'local';
      else if(pgVazio(loc)||pgTxt(loc)===pgTxt(nuv)) usar='nuvem';
      else if(!ref&&store.get('ddb_pgquando',0)) usar='juntar'; /* aparelho que já usava a nuvem antes da 1.15: junta pelo melhor, como antes, uma vez */
      else if(pgTxt(pgMerge(loc,nuv))===pgTxt(nuv)) usar='nuvem'; /* tudo o que tem aqui já está na nuvem */
      else if(ligado&&!sujo) usar='nuvem'; /* nada novo aqui: vale o da nuvem (mais novo, de outro aparelho) */
      else if(ligado&&!off&&!mudouLa) usar='local'; /* jogou aqui com internet e ninguém mexeu na nuvem: só manda */
      else usar='perguntar'; /* jogou sem internet, os dois lados mudaram, ou é a primeira vez deste aparelho com essa nuvem */
      if(usar==='perguntar'){ pgConf={nuvem:nuv,quando:r.atualizado?Date.parse(r.atualizado):0}; pgPerguntar(); return false; }
      if(usar==='nada'||usar==='nuvem'){ if(usar==='nuvem') pgAplicar(nuv,true); pgEmDia(k,r.rev,t0); return true; }
      const m=usar==='juntar'?pgMerge(loc,nuv):loc; if(usar==='juntar') pgAplicar(m);
      if(await pgGravar(nome,k,m,r.rev,t0)) return true;
    }
    return false;
  }catch(e){ if(/pin:/.test(e.message)) pinPerdeu(); else if(store.get('ddb_pgsujo',false)) store.set('ddb_pgoff',true); return false; }
  finally{ pgBusy=false; if(pgMais){ pgMais=false; pgAgendar(); } }
}
/* ===================== qual progresso fica: este aparelho ou a nuvem ===================== */
function pgData(t){ const d=new Date(t); return `Atualizado em ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`; }
function pgResumo(o){ const st=Object.values((o&&o.camp_solo&&o.camp_solo.stars)||{}).reduce((a,b)=>a+b,0), so=(o&&o.solo)||{};
  return `⭐ ${st} estrelas · 🏆 recorde ${fmtN(so.bestScore||0)} · 🎮 ${fmtN(so.games||0)} partidas`; }
/* espera estar no menu (não interrompe partida) e mostra os dois lados, com a data da última atualização de cada um */
let pgEsperaT=0;
function pgPerguntar(){
  clearTimeout(pgEsperaT); if(!pgConf) return;
  if(!$('#home').classList.contains('active')||$('#end').classList.contains('show')){ pgEsperaT=setTimeout(pgPerguntar,2000); return; }
  const loc=pgLocal(), tl=store.get('ddb_pglocal',0)||store.get('ddb_pgquando',0), tn=pgConf.quando, off=store.get('ddb_pgoff',false);
  const lado=(ic,tit,t,o,novo)=>`<div class="pgop${novo?' novo':''}"><b>${ic} ${tit}</b>${novo?'<em>mais recente</em>':''}<span>${t?pgData(t):'Sem data'}</span><span>${pgResumo(o)}</span></div>`;
  openEnd('<h2>☁️ Qual progresso usar?</h2><p class="muted">'+(off?'<b>Você jogou sem internet.</b> ':'')+'O progresso deste aparelho ficou diferente do que está guardado na nuvem. Escolha qual fica: o outro é substituído.</p>'
    +lado('📱','Este aparelho',tl,loc,tl>tn)+lado('☁️','Nuvem',tn,pgConf.nuvem,tn>tl),
    [{t:'📱 Usar o deste aparelho',cls:tl>tn?'primary':'',on:()=>pgEscolher('local')},{t:'☁️ Usar o da nuvem',cls:tn>tl?'primary':'',on:()=>pgEscolher('nuvem')},
     {t:'🔀 Juntar o melhor dos dois',cls:'ghost',on:()=>pgEscolher('juntar')},{t:'Decidir depois',cls:'ghost',on:()=>{ pgConf=null; closeEnd(); }}]);
}
async function pgEscolher(op){
  if(pgBusy) return; pgBusy=true; const nome=myNick(), k=pinChave(); toast('☁️ Salvando…');
  try{
    let ok=false;
    for(let i=0;i<5&&!ok;i++){
      const r=await rkFetch('rpc/ler_progresso',{body:{p_nome:nome}}), t0=store.get('ddb_pglocal',0), loc=pgLocal();
      if(op==='nuvem'&&!pgVazio(r.dados)){ pgAplicar(r.dados,true); pgEmDia(k,r.rev,t0); ok=true; break; }
      const m=op==='juntar'?pgMerge(loc,r.dados):loc; if(op==='juntar') pgAplicar(m);
      ok=await pgGravar(nome,k,m,r.rev,t0);
    }
    if(!ok){ toast('Não deu certo agora. Tente de novo.'); return; }
    pgConf=null; closeEnd(); pinRender();
    toast(op==='nuvem'?'☁️ Pronto! Este aparelho está com o progresso da nuvem.':op==='local'?'☁️ Pronto! A nuvem agora tem o progresso deste aparelho.':'☁️ Pronto! Juntamos o melhor dos dois.');
  }catch(e){ if(/pin:/.test(e.message)){ pgConf=null; closeEnd(); pinPerdeu(); } else toast('Sem internet agora. Tente de novo daqui a pouco.'); }
  finally{ pgBusy=false; }
}
/* ao abrir o jogo: com PIN, sincroniza; sem PIN, convida (uma vez por dia) ou pede o PIN se o nome já tem */
function pinInicio(){
  if(!rkOn()||!myNick()) return;
  if(pinTok()){ pinEstado().then(r=>{ if(r&&r.estado==='trocado'&&r.nome) nickAdotar(myNick(),r.nome); }).catch(()=>{}).then(()=>{ pgSync(); admConferir(); }); return; }
  const livre=()=>$('#home').classList.contains('active')&&!$('#end').classList.contains('show');
  pinEstado().then(r=>{ if(!r||!livre()||pinTok()) return;
    if(r.estado==='com_pin') pinAbrir('entrar');
    else if(store.get('ddb_pinconvite','')!==diaBR()){ store.set('ddb_pinconvite',diaBR()); pinAbrir('criar'); } }).catch(()=>{});
}
if(rkOn()){ setTimeout(pinInicio,3500); window.addEventListener('online',()=>{ if(pinTok()){ clearTimeout(pgT); pgT=setTimeout(pgSync,2000); } }); }

/* ===================== trocar o nome e quem cuida do jogo (ADM) ===================== */
/* nome com um espaço só entre as palavras; nickBase = sem acento e minúsculo (para comparar) */
const nickLimpo=v=>String(v||'').replace(/\s+/g,' ').trim().slice(0,16);
const nickBase=v=>nickLimpo(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
/* "ADM" (ou "ADMIN") como palavra do nome, ou colado no fim: só para quem cuida do jogo (igual a rk_tem_adm no banco) */
const nickTemAdm=v=>/(^|[^a-z0-9])adm(in)?([^a-z0-9]|$)|adm(in)?$/.test(nickBase(v));
/* ddb_adm = nome (em minúsculas) que o banco disse ser de quem cuida do jogo */
const souAdm=()=>!!pinTok()&&store.get('ddb_adm','')===pinChave();
function admConferir(){ if(!rkOn()||!pinTok()) return Promise.resolve(false); const k=pinChave();
  return rkFetch('rpc/sou_adm',{body:{}}).then(r=>{ if(pinChave()===k) store.set('ddb_adm',r?k:''); return !!r; }).catch(()=>souAdm()); }
/* o apelido mudou (Perfil ou sala). antes = o nome de quando começou a digitar.
   Barra o "ADM" de quem não cuida do jogo e, se o nome antigo tem PIN neste aparelho, troca o nome no servidor levando tudo junto */
async function nickDefinir(v,campo,antes){
  const novo=nickLimpo(v), velho=nickLimpo(antes), kv=velho.toLowerCase(), tok=store.get('ddb_pins',{})[kv];
  const volta=msg=>{ store.set('ddb_nick',velho); if(campo) campo.value=velho; if(msg) toast(msg); profileChanged(true); };
  if(campo&&campo.value!==novo) campo.value=novo;
  if(nickTemAdm(novo)&&!(tok&&store.get('ddb_adm','')===kv)) return volta('“ADM” no nome é só para quem cuida do jogo');
  if(!tok||novo.toLowerCase()===kv){ store.set('ddb_nick',novo); profileChanged(true); return; }
  if(!novo) return volta('Seu nome tem PIN: para trocar, escreva o nome novo');
  store.set('ddb_nick',velho); /* o pedido vai com o PIN do nome antigo */
  if(!confirm(`Trocar seu nome de “${velho}” para “${novo}”? Estrelas, recordes, desafios, foto, avisos e o PIN vão junto para o nome novo.`)) return volta();
  try{
    const r=await rkFetch('rpc/trocar_nome',{body:{p_antigo:velho,p_novo:novo}});
    if(!r||!r.ok) return volta({usado:'Esse nome já é de outra pessoa. Escolha outro.',parecido:`Já existe “${r&&r.nome}”, quase igual. Escolha outro nome.`,guardado:'Esse nome foi trocado há pouco e fica guardado por algumas horas. Escolha outro ou tente mais tarde.',adm:'“ADM” no nome é só para quem cuida do jogo'}[r&&r.erro]||'Esse nome não dá. Escolha outro.');
    nickAdotar(velho,r.nome); if(campo) campo.value=r.nome; toast(`✅ Pronto! Agora você é ${r.nome}`);
  }catch(e){ volta(/pin:/.test(e.message)?'O PIN do seu nome mudou. Entre de novo no Perfil.':'Sem internet agora. Tente trocar o nome de novo depois.'); }
}
/* o nome foi trocado no servidor (aqui ou em outro aparelho): passa o PIN, os avisos e o que falta enviar para o nome novo */
function nickAdotar(velho,novo){
  const kv=nickLimpo(velho).toLowerCase(), kn=nickLimpo(novo).toLowerCase(), m=store.get('ddb_pins',{});
  if(m[kv]){ m[kn]=m[kv]; if(kn!==kv) delete m[kv]; store.set('ddb_pins',m); }
  if(store.get('ddb_adm','')===kv) store.set('ddb_adm',kn);
  const ref=store.get('ddb_pgrev',null); if(ref&&ref.k===kv) store.set('ddb_pgrev',{k:kn,rev:ref.rev});
  if(store.get('ddb_avnome','')===kv) store.set('ddb_avnome',kn);
  ['ddb_rkq','ddb_rkpin'].forEach(f=>store.set(f,store.get(f,[]).map(x=>String(x.args.p_nome||'').toLowerCase()===kv?{fn:x.fn,args:Object.assign({},x.args,{p_nome:novo})}:x)));
  store.set('ddb_rksync',''); store.set('ddb_nick',nickLimpo(novo)); profileChanged(true);
  const pn=$('#profNick'); if(pn&&document.activeElement!==pn) pn.value=myNick(); avBellLoad();
}
