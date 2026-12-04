'use strict';
/* FAMÍLIAS (Supabase): espaços tipo clã, com fundador, líderes e membros; até 3 por pessoa, uma principal (emoji ao lado do nome nos rankings). Tela #fam, convite ?f=código, filtro de família nos rankings. Banco: supabase/familias.sql */
const FAM_EMOJIS=['🦁','🐻','🐼','🦊','🐯','🐸','🐙','🦉','🐢','🐝','🦄','🐬','🌻','🌵','🍉','🍕','⚡','🔥','⭐','🌈','🏠','🎸','⚽','🚀','👑','💎'];
const FAM_CORES=['#e5483f','#f08c25','#d9a400','#4cbb47','#2cb4d6','#3e6fe0','#8a52d8','#e0569b'];
const FAM_PAPEL={fundador:'👑 Fundador',lider:'🛡️ Líder',membro:'Membro'};
const FAM_MAX=3;
/* id: família aberta (vazio = lista); ver: o que o banco mandou dela; de: tela para onde o voltar leva */
const FM={id:'',ver:null,de:'home',busy:false,carregou:''};
/* minhas famílias guardadas no aparelho: ddb_fam = {k: nome em minúsculas, familias:[...], pedidos:[...]} (vale só com o PIN deste nome) */
function famMinhas(){ const c=store.get('ddb_fam',null); return c&&c.k===myNick().toLowerCase()&&pinTok()?c:{familias:[],pedidos:[]}; }
const famLista=()=>famMinhas().familias||[];
const famDe=id=>famLista().find(f=>f.id===id);
const famLinkUrl=cod=>/^https?:/.test(location.href)?location.origin+location.pathname+'?f='+cod:'';
function famRpc(fn,args){ return rkFetch('rpc/'+fn,{body:Object.assign({p_nome:myNick()},args||{})}); }
function famErro(e){ const m=String(e&&e.message||'');
  return /pin:/.test(m)?'Entre com o PIN do seu nome no Perfil e tente de novo.'
    :/família cheia/.test(m)?'Essa família já tem 30 pessoas, o máximo.'
    :/limite de 3/.test(m)?'Você já está em 3 famílias, o máximo. Saia de uma para entrar em outra.'
    :/nome parecido/.test(m)?'Já existe uma família com esse nome (ou quase igual). Escolha outro.'
    :/nome inválido/.test(m)?'O nome da família precisa ter de 2 a 20 letras.'
    :/link inválido/.test(m)?'Esse convite não vale mais. Peça um novo para alguém da família.'
    :/não é desta família/.test(m)?'Você não está nesta família.'
    :/só os líderes|só o fundador|não pode/.test(m)?'Você não pode fazer isso nesta família.'
    :/ranking 404/.test(m)?'Famílias ainda não estão ligadas no servidor.'
    :/ranking 4/.test(m)?'Não deu certo. Confira e tente de novo.':'Sem internet agora. Tente de novo daqui a pouco.'; }
/* busca minhas famílias no banco e guarda no aparelho */
function famCarregar(){
  if(!rkOn()||!myNick()||!pinTok()) return Promise.resolve(famMinhas());
  const k=myNick().toLowerCase();
  return famRpc('fam_minhas').then(r=>{ if(myNick().toLowerCase()!==k) return famMinhas(); FM.carregou=k;
    store.set('ddb_fam',{k,familias:(r&&r.familias)||[],pedidos:(r&&r.pedidos)||[]}); famBoxRender(); return famMinhas(); });
}
/* família exige PIN: sem PIN, pede para entrar (nome que já tem) ou criar (nome novo) */
function famPin(cb){
  if(pinTok()){ cb(); return; }
  pinEstado().then(r=>{ const e=r&&r.estado;
    if(e==='com_pin') pinAbrir('entrar',cb); else if(e==='sem_pin'||e==='livre'){ toast('🔒 Para entrar em famílias, proteja seu nome com um PIN'); pinAbrir('criar',cb); }
    else toast('Esse apelido não pode ser usado. Troque no Perfil.'); }).catch(()=>toast('Sem internet agora. Tente de novo daqui a pouco.'));
}
const famPronto=cb=>dsNeedNick(()=>famPin(cb));

/* ===================== tela ===================== */
function famTela(id,de){ closeEnd(); FM.de=de||'home'; FM.id=''; FM.ver=null; show('fam'); famRender(); window.scrollTo(0,0);
  famCarregar().catch(()=>{}).then(famRender); if(id) famAbrir(id); }
function famAbrir(id){ FM.id=id; FM.ver=null; famRender(); window.scrollTo(0,0);
  famRpc('fam_ver',{p_id:id}).then(v=>{ if(FM.id!==id) return; FM.ver=v||{erro:'Essa família não existe mais.'}; (v&&v.membros||[]).concat(v&&v.pedidos||[]).forEach(m=>{ DS_ALL[m.chave]=Object.assign(DS_ALL[m.chave]||{},{nome:m.nome,mini:m.mini}); }); famRender(); })
    .catch(e=>{ if(FM.id!==id) return; FM.ver={erro:famErro(e)}; famRender(); }); }
function famVoltar(){ if(FM.id){ FM.id=''; FM.ver=null; famRender(); return; } show(FM.de||'home'); if(FM.de==='settings') renderSettings(); }
function famRender(){
  const el=$('#famBody'); if(!el||!$('#fam').classList.contains('active')) return;
  if(FM.id){ famRenderUma(el); return; }
  const M=famMinhas(), L=M.familias||[];
  let corpo;
  if(!rkOn()) corpo='<div class="card"><p class="muted">As famílias precisam do servidor do jogo, que não está ligado aqui.</p></div>';
  else if(!myNick()||!pinTok()) corpo=`<div class="card"><p class="muted">${myNick()?`Para criar ou entrar numa família, o nome <b>${esc(myNick())}</b> precisa estar protegido com um PIN.`:'Para criar ou entrar numa família, coloque seu nome e proteja com um PIN.'}</p><button type="button" class="btn primary" id="famPinB">🔒 Proteger meu nome</button></div>`;
  else corpo=(L.length?'<div class="famlist">'+L.map(f=>`<button type="button" class="famcard" data-id="${esc(f.id)}" style="--fc:${esc(f.cor)}"><span class="famem">${esc(f.emoji)}</span><span class="famtx"><b data-notr>${esc(f.nome)}</b><small>${f.membros} ${f.membros==1?'pessoa':'pessoas'} · ${FAM_PAPEL[f.papel]||''}${f.principal?' · ⭐ principal':''}</small></span>${f.pedidos?`<i class="sgnum">${f.pedidos}</i>`:''}<span class="go" aria-hidden="true">›</span></button>`).join('')+'</div>'
      :'<div class="card dsempty"><span>👨‍👩‍👧</span><p>Você ainda não está em nenhuma família.<br>Crie a sua ou peça um convite para alguém!</p></div>')
    +((M.pedidos||[]).length?`<div class="card"><h2>⏳ Esperando aprovação</h2>${M.pedidos.map(p=>`<div class="kv"><span data-notr>${esc(p.emoji)} ${esc(p.nome)}</span><b>pedido enviado</b></div>`).join('')}</div>`:'')
    +`<div class="row famacts"><button type="button" class="btn primary" id="famNovaB"${L.length>=FAM_MAX?' disabled':''}>➕ Criar família</button><button type="button" class="btn" id="famColarB">🔗 Tenho um convite</button></div>`
    +`<p class="muted" style="font-size:13px">Até ${FAM_MAX} famílias por pessoa. O emoji da sua família ⭐ principal aparece ao lado do seu nome nos rankings, e cada família tem o ranking só dela.</p>`;
  el.innerHTML='<h1>👨‍👩‍👧 Famílias</h1>'+corpo;
  const on=(id,f)=>{ const b=$('#'+id); if(b) b.addEventListener('click',f); };
  on('famPinB',()=>famPronto(()=>famTela('',FM.de))); on('famNovaB',()=>famForm()); on('famColarB',famColar);
  el.querySelectorAll('.famcard').forEach(b=>b.addEventListener('click',()=>famAbrir(b.dataset.id)));
}
/* uma família: pedidos, membros, convite e o que dá para fazer */
function famRenderUma(el){
  const v=FM.ver;
  if(!v){ el.innerHTML='<p class="muted tcenter">Carregando…</p>'; return; }
  if(v.erro){ el.innerHTML=`<div class="card"><p class="reason">${esc(v.erro)}</p></div>`; return; }
  const lider=v.papel!=='membro', fund=v.papel==='fundador', eu=myNick().toLowerCase(), M=v.membros||[], P=v.pedidos||[];
  const quem=(m,extra)=>`<span class="dswho">${dsAv(m.chave,m.nome,32)}<span>${esc(m.nome)}${m.chave===eu?' <small class="muted">(você)</small>':''}${extra||''}</span></span>`;
  let h=`<div class="famhd" style="--fc:${esc(v.cor)}"><span class="famem">${esc(v.emoji)}</span><div><h1 data-notr>${esc(v.nome)}</h1><small>${M.length} ${M.length==1?'pessoa':'pessoas'} · ${FAM_PAPEL[v.papel]||''}${v.principal?' · ⭐ principal':''}</small></div></div>`;
  if(lider&&P.length) h+=`<div class="card"><h2>📨 Pedidos para entrar</h2><div class="rank">${P.map(p=>`<div class="kv">${quem(p,p.estrelas?` <small class="muted">${p.estrelas}⭐</small>`:'')}<span class="row fampd"><button type="button" class="btn small primary" data-ok="${esc(p.chave)}">Aceitar</button><button type="button" class="btn small ghost" data-no="${esc(p.chave)}" aria-label="Recusar">✖</button></span></div>`).join('')}</div></div>`;
  h+=`<button type="button" class="btn primary" id="famRkB">🏆 Ranking da família</button>`;
  h+=`<div class="card"><h2>👥 Quem está na família</h2><div class="rank">${M.map(m=>`<div class="kv fammb${lider&&m.chave!==eu&&m.papel!=='fundador'&&(fund||m.papel==='membro')||fund&&m.chave!==eu?' toca':''}" data-k="${esc(m.chave)}">${quem(m,`<small class="muted fampap">${m.papel!=='membro'?FAM_PAPEL[m.papel]+' · ':''}${m.estrelas||0}⭐ · 🎯 ${fmtN(m.solo||0)}</small>`)}</div>`).join('')}</div>${lider?'<p class="muted" style="font-size:12px">Toque em alguém para ver o que dá para fazer.</p>':''}</div>`;
  h+=`<div class="card"><h2>📲 Convidar</h2><p class="muted">${lider?'O convite normal manda um pedido para os líderes aceitarem. O “entra direto” não precisa de aprovação: mande só para quem é da família.':'Quem abrir o convite manda um pedido para os líderes aceitarem.'}</p>
    <button type="button" class="btn" id="famConvB">📲 Convidar pelo WhatsApp</button>${lider&&v.cod_lider?'<button type="button" class="btn" id="famConvDB">📲 Convite que entra direto</button>':''}<button type="button" class="btn" id="famQrB">🔳 Mostrar QR code</button>${lider?'<button type="button" class="btn ghost" id="famLinkB">🔄 Trocar os links</button>':''}</div>`;
  h+=`<div class="card famopts">${v.principal?'':'<button type="button" class="btn" id="famPrB">⭐ Tornar principal</button>'}${lider?'<button type="button" class="btn" id="famEdB">✏️ Editar nome, emoji e cor</button>':''}<button type="button" class="btn ghost" id="famSaiB">🚪 Sair da família</button>${fund?'<button type="button" class="btn ghost famdel" id="famDelB">🗑️ Apagar a família</button>':''}</div>`;
  el.innerHTML=h;
  const on=(id,f)=>{ const b=$('#'+id); if(b) b.addEventListener('click',f); };
  el.querySelectorAll('[data-ok]').forEach(b=>b.addEventListener('click',()=>famAcao('fam_responder',{p_id:v.id,p_chave:b.dataset.ok,p_aceitar:true},'✅ Pedido aceito!')));
  el.querySelectorAll('[data-no]').forEach(b=>b.addEventListener('click',()=>famAcao('fam_responder',{p_id:v.id,p_chave:b.dataset.no,p_aceitar:false},'Pedido recusado')));
  el.querySelectorAll('.fammb.toca').forEach(b=>b.addEventListener('click',()=>famMembroOps(v,M.find(m=>m.chave===b.dataset.k))));
  on('famRkB',()=>rkOpenGeneral(v.id));
  on('famConvB',()=>famShare(v,false)); on('famConvDB',()=>famShare(v,true)); on('famQrB',()=>famQR(v));
  on('famLinkB',()=>{ if(confirm('Trocar os links de convite? Os convites que você já mandou param de funcionar.')) famAcao('fam_trocar_link',{p_id:v.id},'🔄 Links novos prontos'); });
  on('famPrB',()=>famAcao('fam_principal',{p_id:v.id},`⭐ ${v.emoji} agora aparece ao lado do seu nome`));
  on('famEdB',()=>famForm(v));
  on('famSaiB',()=>{ if(confirm(fund&&M.length>1?`Sair da família ${v.nome}? O posto de fundador passa para outra pessoa.`:M.length>1?`Sair da família ${v.nome}?`:`Você é a última pessoa da família ${v.nome}. Sair apaga a família. Continuar?`)) famAcao('fam_sair',{p_id:v.id},'Você saiu da família',true); });
  on('famDelB',()=>{ if(confirm(`Apagar a família ${v.nome}? Todos saem dela e isso não pode ser desfeito.`)) famAcao('fam_apagar',{p_id:v.id},'Família apagada',true); });
}
/* o que líder e fundador podem fazer com alguém */
function famMembroOps(v,m){
  if(!m) return; const fund=v.papel==='fundador', bs=[];
  if(fund&&m.papel==='membro') bs.push({t:'🛡️ Tornar líder',on:()=>famAcao('fam_papel',{p_id:v.id,p_chave:m.chave,p_papel:'lider'},`${m.nome} agora é líder`)});
  if(fund&&m.papel==='lider') bs.push({t:'Tirar de líder',on:()=>famAcao('fam_papel',{p_id:v.id,p_chave:m.chave,p_papel:'membro'},`${m.nome} agora é membro`)});
  if(fund) bs.push({t:'👑 Passar o posto de fundador',on:()=>{ if(confirm(`Passar o posto de fundador para ${m.nome}? Você continua como líder.`)) famAcao('fam_passar',{p_id:v.id,p_chave:m.chave},`👑 ${m.nome} agora é o fundador`); }});
  if(m.papel==='membro'||fund&&m.papel==='lider') bs.push({t:'Remover da família',on:()=>{ if(confirm(`Remover ${m.nome} da família? Se abrir o convite de novo, vai precisar de aprovação.`)) famAcao('fam_remover',{p_id:v.id,p_chave:m.chave},`${m.nome} saiu da família`); }});
  bs.push({t:'Fechar',cls:'ghost',on:closeEnd});
  openEnd(`<div class="dsvs"><div>${dsAv(m.chave,m.nome,52)}<b>${esc(m.nome)}</b></div></div><p class="muted">${FAM_PAPEL[m.papel]} · ${m.estrelas||0}⭐ · 🎯 ${fmtN(m.solo||0)}</p>`,bs);
}
/* faz uma ação no banco e mostra a família de novo (sair: volta para a lista) */
function famAcao(fn,args,ok,lista){
  if(FM.busy) return; FM.busy=true; closeEnd();
  famRpc(fn,args).then(()=>{ if(ok) toast(ok); if(lista){ FM.id=''; FM.ver=null; } famCarregar().catch(()=>{}).then(famRender); if(!lista&&FM.id) famAbrir(FM.id); })
    .catch(e=>toast(famErro(e))).then(()=>{ FM.busy=false; });
}
/* criar (f vazio) ou editar a família f */
function famForm(f){
  let em=f?f.emoji:FAM_EMOJIS[0], cor=f?f.cor:FAM_CORES[0];
  openEnd(`<h2>${f?'✏️ Editar família':'➕ Nova família'}</h2><input class="code nick" id="famNome" maxlength="20" autocomplete="off" placeholder="Nome (ex.: Família Silva)" style="width:100%;margin:8px 0" value="${f?esc(f.nome):''}">
    <p class="muted famlab">Emoji</p><div class="famems">${FAM_EMOJIS.map(e=>`<button type="button" data-e="${e}" class="${e===em?'sel':''}">${e}</button>`).join('')}</div>
    <p class="muted famlab">Cor</p><div class="famcores">${FAM_CORES.map(c=>`<button type="button" data-c="${c}" class="${c===cor?'sel':''}" style="background:${c}" aria-label="Cor ${c}"></button>`).join('')}</div><p class="muted" id="famMsg" style="min-height:1.3em"></p>`,
    [{t:f?'Salvar':'Criar família',cls:'primary',on:()=>{
      const n=nickLimpo($('#famNome').value).slice(0,20), msg=$('#famMsg'); if(n.length<2){ msg.textContent='O nome precisa ter pelo menos 2 letras.'; return; }
      if(FM.busy) return; FM.busy=true; msg.textContent='Salvando…';
      const q=f?famRpc('fam_editar',{p_id:f.id,p_fnome:n,p_emoji:em,p_cor:cor}).then(()=>f.id):famRpc('fam_criar',{p_fnome:n,p_emoji:em,p_cor:cor});
      q.then(id=>{ FM.busy=false; toast(f?'✅ Família atualizada':'🎉 Família criada! Agora convide o pessoal.'); famCarregar().catch(()=>{}); if(f) { closeEnd(); famAbrir(id); } else famTela(id,FM.de); })
        .catch(e=>{ FM.busy=false; msg.textContent=famErro(e); }); }},{t:'Voltar',cls:'ghost',on:closeEnd}]);
  $$('#endBody .famems button').forEach(b=>b.addEventListener('click',()=>{ em=b.dataset.e; $$('#endBody .famems button').forEach(x=>x.classList.toggle('sel',x===b)); }));
  $$('#endBody .famcores button').forEach(b=>b.addEventListener('click',()=>{ cor=b.dataset.c; $$('#endBody .famcores button').forEach(x=>x.classList.toggle('sel',x===b)); }));
  if(!f) setTimeout(()=>{ const i=$('#famNome'); if(i) i.focus(); },100);
}

/* ===================== convites ===================== */
function famShare(v,direto){
  const l=famLinkUrl(direto?v.cod_lider:v.cod); if(!l){ toast('Abra o jogo pelo site para mandar convites'); return; }
  shareText((direto?`👨‍👩‍👧 Entre na família ${v.emoji} ${v.nome} no Duelo de Blocos! Toque no link:`:`👨‍👩‍👧 Venha para a família ${v.emoji} ${v.nome} no Duelo de Blocos! Toque no link e peça para entrar:`)+'\n'+l);
}
function famQR(v){
  const l=famLinkUrl(v.cod), ld=v.cod_lider?famLinkUrl(v.cod_lider):''; if(!l){ toast('Abra o jogo pelo site para mostrar o QR code'); return; }
  openEnd(`<h2>🔳 Convite para ${esc(v.emoji)} <span data-notr>${esc(v.nome)}</span></h2><p class="muted">Aponte a câmera do outro celular para o código.</p><div id="famQr1"></div>${ld?'<p class="muted" style="margin-top:12px">Este entra direto, sem esperar aprovação:</p><div id="famQr2"></div>':''}`,[{t:'Fechar',cls:'ghost',on:closeEnd}]);
  renderQr($('#famQr1'),l); if(ld) renderQr($('#famQr2'),ld);
}
/* colar um link ou código de convite */
function famColar(){
  openEnd('<h2>🔗 Tenho um convite</h2><p class="muted">Cole aqui o link que recebeu.</p><input class="code" id="famCod" autocomplete="off" spellcheck="false" style="width:100%;margin-top:8px">',
    [{t:'Continuar',cls:'primary',on:()=>{ const v=$('#famCod').value.trim(), m=/(?:[?&]f=)?([0-9a-f]{10})\b/.exec(v); if(!m){ toast('Não achei um convite de família nesse texto'); return; } famConvite(m[1]); }},{t:'Voltar',cls:'ghost',on:closeEnd}]);
  setTimeout(()=>{ const i=$('#famCod'); if(i) i.focus(); },100);
}
/* mostra a família do convite e o botão de entrar (ou pedir) */
function famConvite(cod){
  openEnd('<h2>👨‍👩‍👧 Convite de família</h2><p class="muted">Carregando…</p>',[{t:'Fechar',cls:'ghost',on:closeEnd}]);
  rkFetch('rpc/fam_link',{body:{p_cod:cod}}).then(f=>{
    if(!f){ openEnd('<h2>👨‍👩‍👧 Convite de família</h2><p class="reason">Esse convite não vale mais. Peça um novo para alguém da família.</p>',[{t:'Fechar',cls:'ghost',on:closeEnd}]); return; }
    openEnd(`<div class="famhd" style="--fc:${esc(f.cor)}"><span class="famem">${esc(f.emoji)}</span><div><h2 data-notr>${esc(f.nome)}</h2><small>${f.membros} ${f.membros==1?'pessoa':'pessoas'}</small></div></div><p class="muted">${f.direto?'Você foi convidado para esta família. Com este convite, você entra direto.':'Você foi convidado para esta família. Os líderes recebem o seu pedido e aceitam.'}</p>`,
      [{t:f.direto?'Entrar na família':'Pedir para entrar',cls:'primary',on:()=>famPronto(()=>famEntrar(cod))},{t:'Agora não',cls:'ghost',on:closeEnd}]);
  }).catch(e=>openEnd(`<h2>👨‍👩‍👧 Convite de família</h2><p class="reason">${esc(famErro(e))}</p>`,[{t:'Fechar',cls:'ghost',on:closeEnd}]));
}
function famEntrar(cod){
  famRpc('fam_entrar',{p_cod:cod}).then(r=>{ famCarregar().catch(()=>{});
    if(r&&r.estado==='pedido') openEnd('<h2>📨 Pedido enviado!</h2><p class="muted">Os líderes da família vão ver o seu pedido. Você recebe um aviso quando aceitarem.</p>',[{t:'Ver minhas famílias',on:()=>famTela()},{t:'Fechar',cls:'ghost',on:closeEnd}]);
    else { toast(r&&r.estado==='ja'?'Você já está nesta família':'🎉 Você entrou na família!'); famTela(r&&r.id); } })
    .catch(e=>openEnd(`<h2>👨‍👩‍👧 Convite de família</h2><p class="reason">${esc(famErro(e))}</p>`,[{t:'Fechar',cls:'ghost',on:closeEnd}]));
}
/* abriu o jogo por um convite (?f=código) */
function famFromLink(){
  let c=null; try{ c=new URLSearchParams(location.search).get('f'); }catch(e){}
  if(!c||!/^[0-9a-f]{10}$/.test(c)) return;
  try{ history.replaceState(null,'',location.pathname+location.hash); }catch(e){}
  famConvite(c);
}

/* ===================== quadro no Perfil ===================== */
function famBoxRender(){
  const box=$('#famBox'); if(!box) return; box.hidden=!rkOn(); if(!rkOn()) return;
  const L=famLista(), ped=L.reduce((a,f)=>a+(f.pedidos||0),0);
  if(pinTok()&&myNick()&&FM.carregou!==myNick().toLowerCase()){ FM.carregou=myNick().toLowerCase(); famCarregar().catch(()=>{}); }
  box.innerHTML=`<h3 class="pinh">👨‍👩‍👧 Famílias</h3><p class="muted">${!pinTok()?'Com o PIN, você pode criar uma família ou entrar na de alguém, com ranking só de vocês.'
    :L.length?L.map(f=>`<span class="famchip" style="--fc:${esc(f.cor)}" data-notr>${f.principal?'⭐ ':''}${esc(f.emoji)} ${esc(f.nome)}</span>`).join(' '):'Crie uma família ou entre na de alguém: cada família tem o ranking só dela.'}${ped?` <b>· ${ped} ${ped==1?'pedido':'pedidos'} para responder</b>`:''}</p><div class="row" style="margin-top:8px"><button type="button" class="btn small" id="famAbreB">👨‍👩‍👧 Abrir famílias</button></div>`;
  $('#famAbreB').addEventListener('click',()=>famTela('',$('#settings').classList.contains('active')?'settings':'home'));
}

/* ===================== filtro nos rankings ===================== */
/* família escolhida no filtro (vazio = todos); só vale se a pessoa ainda está nela */
function famFiltro(){ const id=store.get('ddb_famfiltro',''); return id&&famDe(id)?id:''; }
/* chips "🌎 Todos · 🦁 Família" (vazio se não está em nenhuma) */
function famChips(){ const L=famLista(); if(!L.length) return ''; const cur=famFiltro();
  return `<div class="famfil"><button type="button" class="chip${cur?'':' sel'}" data-fam="">🌎 Todos</button>${L.map(f=>`<button type="button" class="chip${cur===f.id?' sel':''}" data-fam="${esc(f.id)}" data-notr>${esc(f.emoji)} ${esc(f.nome)}</button>`).join('')}</div>`; }
function famChipsLiga(box,cb){ box.querySelectorAll('.famfil [data-fam]').forEach(b=>b.addEventListener('click',()=>{ store.set('ddb_famfiltro',b.dataset.fam);
  box.querySelectorAll('.famfil [data-fam]').forEach(x=>x.classList.toggle('sel',x===b)); cb(b.dataset.fam); })); }
/* ranking da família: guarda a última resposta no aparelho (ddb_famrk) para mostrar sem internet (rows.velho = é a guardada) */
function famRk(fn,args){
  const key=fn+'|'+JSON.stringify(args);
  return famRpc(fn,args).then(r=>{ const c=store.get('ddb_famrk',{}); c[key]=r||[]; const ks=Object.keys(c); if(ks.length>40) delete c[ks[0]]; store.set('ddb_famrk',c); return r||[]; })
    .catch(e=>{ if(/não é desta família/.test(e.message)){ store.set('ddb_famfiltro',''); famCarregar().catch(()=>{}); throw e; }
      const c=store.get('ddb_famrk',{})[key]; if(c&&!/ranking 4/.test(e.message)){ const r=c.slice(); r.velho=true; return r; } throw e; });
}
const famVelho=rows=>rows&&rows.velho?'<p class="muted" style="font-size:12px">📴 Sem internet: mostrando o ranking guardado da última vez.</p>':'';

if(rkOn()){ setTimeout(()=>{ if(pinTok()&&myNick()) famCarregar().catch(()=>{}); },4000); setTimeout(famFromLink,800); }
$('#famBack').addEventListener('click',famVoltar);
