-- Versão 1.33: FAMÍLIAS (espaços tipo clã). Rode depois de sugestoes-e-nomes.sql: "SQL Editor" → "New query", cole tudo e "Run". Pode rodar de novo sem problema.
--
-- Como funciona:
--   • Cada pessoa participa de até 3 famílias; uma delas é a principal (o emoji dela aparece ao lado do nome nos rankings: jogadores.fam_emoji).
--   • Família é privada: ninguém lê as tabelas direto (sem regra de leitura); tudo passa pelas funções, que conferem o PIN (família exige PIN).
--   • Papéis: fundador (um só), líderes e membros. Líder aceita/recusa pedidos, remove membros, edita e troca o link. Só o fundador promove/rebaixa líderes,
--     passa o posto de fundador e apaga a família.
--   • Dois links de convite: ?f=cod (vira pedido para os líderes) e ?f=cod_lider (entra direto; só os líderes veem). Quem foi removido sempre vira pedido.
--   • Até 30 pessoas por família. Se nenhum líder jogou em 60 dias, o membro mais antigo que jogou vira líder (conferido ao abrir a família).
--   • Trocar o nome (trocar_nome) leva a família junto (on update cascade).

create table if not exists familias (
  id text primary key,
  nome text not null,
  emoji text not null,
  cor text not null,
  cod text not null unique,          -- link normal (pedido)
  cod_lider text not null unique,    -- link que entra direto
  criada timestamptz not null default now()
);
create table if not exists fam_membros (
  fam text not null references familias(id) on delete cascade,
  chave text not null references jogadores(chave) on delete cascade on update cascade,
  papel text not null check (papel in ('fundador', 'lider', 'membro')),
  principal boolean not null default false,
  entrou timestamptz not null default now(),
  primary key (fam, chave)
);
create index if not exists fam_membros_chave on fam_membros(chave);
create unique index if not exists fam_membros_principal on fam_membros(chave) where principal;
create table if not exists fam_pedidos (
  fam text not null references familias(id) on delete cascade,
  chave text not null references jogadores(chave) on delete cascade on update cascade,
  quando timestamptz not null default now(),
  primary key (fam, chave)
);
create table if not exists fam_removidos (
  fam text not null references familias(id) on delete cascade,
  chave text not null references jogadores(chave) on delete cascade on update cascade,
  primary key (fam, chave)
);
alter table familias enable row level security;
alter table fam_membros enable row level security;
alter table fam_pedidos enable row level security;
alter table fam_removidos enable row level security;
-- sem "create policy": ninguém lê direto, só as funções abaixo

/* emoji da família principal, ao lado do nome nos rankings (público: só o emoji, nunca o nome da família) */
alter table jogadores add column if not exists fam_emoji text;

-- ===== ajudantes (não podem ser chamados de fora) =====
create or replace function fam_cod() returns text language sql volatile as $$ select substr(md5(random()::text || clock_timestamp()::text), 1, 10) $$;
revoke all on function fam_cod() from public, anon, authenticated;

/* quem chama: confere o nome e o PIN (família exige PIN) e devolve a chave */
create or replace function fam_eu(p_nome text) returns text
language plpgsql security definer set search_path = public as $$
declare k text := rk_chave(p_nome);
begin
  perform salvar_jogador(p_nome, 0, 0);
  perform rk_dono(k, true);
  return k;
end $$;
revoke all on function fam_eu(text) from public, anon, authenticated;

create or replace function fam_papel_de(p_fam text, p_chave text) returns text
language sql stable security definer set search_path = public as $$ select papel from fam_membros where fam = p_fam and chave = p_chave $$;
revoke all on function fam_papel_de(text,text) from public, anon, authenticated;

/* confere se quem chama é da família (p_lider: precisa ser líder ou fundador; 'fundador': só o fundador) e devolve a chave */
create or replace function fam_confere(p_nome text, p_fam text, p_precisa text default null) returns text
language plpgsql security definer set search_path = public as $$
declare k text := fam_eu(p_nome); p text := fam_papel_de(p_fam, k);
begin
  if p is null then raise exception 'fam: você não é desta família'; end if;
  if p_precisa = 'lider' and p = 'membro' then raise exception 'fam: só os líderes podem'; end if;
  if p_precisa = 'fundador' and p <> 'fundador' then raise exception 'fam: só o fundador pode'; end if;
  return k;
end $$;
revoke all on function fam_confere(text,text,text) from public, anon, authenticated;

/* acerta a família principal de alguém (a mais antiga, se ficou sem) e o emoji dela no ranking */
create or replace function fam_acerta(p_chave text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from fam_membros where chave = p_chave and principal) then
    update fam_membros set principal = true where (fam, chave) = (select fam, chave from fam_membros where chave = p_chave order by entrou limit 1);
  end if;
  update jogadores set fam_emoji = (select f.emoji from fam_membros m join familias f on f.id = m.fam where m.chave = p_chave and m.principal limit 1) where chave = p_chave;
end $$;
revoke all on function fam_acerta(text) from public, anon, authenticated;

/* nome, emoji e cor válidos (p_id: a própria família, quando edita) */
create or replace function fam_valida(p_nome text, p_emoji text, p_cor text, p_id text default null) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if char_length(p_nome) < 2 or char_length(p_nome) > 20 or p_nome ~ '\s\s' then raise exception 'fam: nome inválido'; end if;
  if rk_tem_adm(p_nome) then raise exception 'fam: nome inválido'; end if;
  if exists (select 1 from familias where rk_base(nome) = rk_base(p_nome) and id is distinct from p_id) then raise exception 'fam: nome parecido'; end if;
  if char_length(coalesce(p_emoji, '')) not between 1 and 8 then raise exception 'fam: emoji inválido'; end if;
  if coalesce(p_cor, '') !~ '^#[0-9a-f]{6}$' then raise exception 'fam: cor inválida'; end if;
end $$;
revoke all on function fam_valida(text,text,text,text) from public, anon, authenticated;

/* entra como membro (já conferido) e acerta a principal */
create or replace function fam_poe(p_fam text, p_chave text, p_papel text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from fam_membros where fam = p_fam) >= 30 then raise exception 'fam: família cheia'; end if;
  if (select count(*) from fam_membros where chave = p_chave) >= 3 then raise exception 'fam: limite de 3'; end if;
  insert into fam_membros(fam, chave, papel) values (p_fam, p_chave, p_papel) on conflict do nothing;
  delete from fam_pedidos where fam = p_fam and chave = p_chave;
  delete from fam_removidos where fam = p_fam and chave = p_chave;
  perform fam_acerta(p_chave);
end $$;
revoke all on function fam_poe(text,text,text) from public, anon, authenticated;

/* avisa os líderes (menos p_menos) */
create or replace function fam_avisa_lideres(p_fam text, p_title text, p_body text, p_menos text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform mandar_avisos((select jsonb_agg(aviso_para(m.chave, p_title, p_body, '?fam=' || p_fam, 'fam-' || p_fam)) from fam_membros m
    where m.fam = p_fam and m.papel in ('fundador', 'lider') and m.chave is distinct from p_menos));
end $$;
revoke all on function fam_avisa_lideres(text,text,text,text) from public, anon, authenticated;

-- ===== o que o jogo chama =====
/* cria a família; quem cria é o fundador. Responde o id */
create or replace function fam_criar(p_nome text, p_fnome text, p_emoji text, p_cor text) returns text
language plpgsql security definer set search_path = public as $$
declare k text := fam_eu(p_nome); v_id text := substr(md5(random()::text || clock_timestamp()::text), 1, 8); n text := regexp_replace(btrim(coalesce(p_fnome, '')), '\s+', ' ', 'g');
begin
  perform fam_valida(n, p_emoji, p_cor);
  if (select count(*) from fam_membros where chave = k) >= 3 then raise exception 'fam: limite de 3'; end if;
  insert into familias(id, nome, emoji, cor, cod, cod_lider) values (v_id, n, p_emoji, p_cor, fam_cod(), fam_cod());
  perform fam_poe(v_id, k, 'fundador');
  return v_id;
end $$;

/* minhas famílias e meus pedidos esperando resposta */
create or replace function fam_minhas(p_nome text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := fam_eu(p_nome);
begin
  return jsonb_build_object(
    'familias', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome, 'emoji', f.emoji, 'cor', f.cor, 'papel', m.papel, 'principal', m.principal,
        'membros', (select count(*) from fam_membros x where x.fam = f.id),
        'pedidos', case when m.papel <> 'membro' then (select count(*) from fam_pedidos p where p.fam = f.id) else 0 end) order by m.entrou)
      from fam_membros m join familias f on f.id = m.fam where m.chave = k), '[]'::jsonb),
    'pedidos', coalesce((select jsonb_agg(jsonb_build_object('nome', f.nome, 'emoji', f.emoji, 'cor', f.cor) order by p.quando)
      from fam_pedidos p join familias f on f.id = p.fam where p.chave = k), '[]'::jsonb));
end $$;

/* uma família: membros, pedidos (para líderes) e links. Aqui também passa a liderança se nenhum líder joga há 60 dias */
create or replace function fam_ver(p_nome text, p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id); f familias; p text; novo text;
begin
  if not exists (select 1 from fam_membros m join jogadores j on j.chave = m.chave where m.fam = p_id and m.papel <> 'membro' and j.atualizado > now() - interval '60 days') then
    select m.chave into novo from fam_membros m join jogadores j on j.chave = m.chave where m.fam = p_id and m.papel = 'membro' and j.atualizado > now() - interval '60 days' order by m.entrou limit 1;
    if novo is not null then update fam_membros set papel = 'lider' where fam = p_id and chave = novo; end if;
  end if;
  select * into f from familias where id = p_id; p := fam_papel_de(p_id, k);
  return jsonb_build_object('id', f.id, 'nome', f.nome, 'emoji', f.emoji, 'cor', f.cor, 'papel', p, 'cod', f.cod,
    'cod_lider', case when p <> 'membro' then f.cod_lider end,
    'principal', (select principal from fam_membros where fam = p_id and chave = k),
    'membros', (select jsonb_agg(jsonb_build_object('chave', j.chave, 'nome', j.nome, 'mini', j.mini, 'papel', m.papel, 'estrelas', j.estrelas, 'solo', j.solo, 'jogou', j.atualizado)
      order by case m.papel when 'fundador' then 0 when 'lider' then 1 else 2 end, j.estrelas desc, j.nome)
      from fam_membros m join jogadores j on j.chave = m.chave where m.fam = p_id),
    'pedidos', case when p <> 'membro' then coalesce((select jsonb_agg(jsonb_build_object('chave', j.chave, 'nome', j.nome, 'mini', j.mini, 'estrelas', j.estrelas, 'quando', q.quando) order by q.quando)
      from fam_pedidos q join jogadores j on j.chave = q.chave where q.fam = p_id), '[]'::jsonb) else '[]'::jsonb end);
end $$;

/* o que aparece ao abrir um link de convite (não precisa de PIN): nome, emoji, cor, quantas pessoas e se o link entra direto */
create or replace function fam_link(p_cod text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('nome', f.nome, 'emoji', f.emoji, 'cor', f.cor, 'direto', f.cod_lider = p_cod,
    'membros', (select count(*) from fam_membros m where m.fam = f.id)) from familias f where f.cod = p_cod or f.cod_lider = p_cod $$;

/* abriu o link e tocou em entrar. Responde {estado: 'entrou' | 'pedido' | 'ja', id} */
create or replace function fam_entrar(p_nome text, p_cod text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := fam_eu(p_nome); f familias; nm text;
begin
  select * into f from familias where cod = p_cod or cod_lider = p_cod;
  if not found then raise exception 'fam: link inválido'; end if;
  if exists (select 1 from fam_membros where fam = f.id and chave = k) then return jsonb_build_object('estado', 'ja', 'id', f.id); end if;
  if (select count(*) from fam_membros where fam = f.id) >= 30 then raise exception 'fam: família cheia'; end if;
  if (select count(*) from fam_membros where chave = k) >= 3 then raise exception 'fam: limite de 3'; end if;
  if f.cod_lider = p_cod and not exists (select 1 from fam_removidos where fam = f.id and chave = k) then
    perform fam_poe(f.id, k, 'membro');
    return jsonb_build_object('estado', 'entrou', 'id', f.id);
  end if;
  if not exists (select 1 from fam_pedidos where fam = f.id and chave = k) then
    insert into fam_pedidos(fam, chave) values (f.id, k);
    select nome into nm from jogadores where chave = k;
    perform fam_avisa_lideres(f.id, '👨‍👩‍👧 Pedido para entrar', nm || ' quer entrar na família ' || f.emoji || ' ' || f.nome || '.', k);
  end if;
  return jsonb_build_object('estado', 'pedido', 'id', f.id);
end $$;

/* líder aceita ou recusa um pedido */
create or replace function fam_responder(p_nome text, p_id text, p_chave text, p_aceitar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id, 'lider'); f familias;
begin
  if not exists (select 1 from fam_pedidos where fam = p_id and chave = p_chave) then return; end if;
  if p_aceitar then
    perform fam_poe(p_id, p_chave, 'membro');
    select * into f from familias where id = p_id;
    perform mandar_avisos(jsonb_build_array(aviso_para(p_chave, '✅ Você entrou na família', f.emoji || ' ' || f.nome || ' aceitou o seu pedido.', '?fam=' || p_id, 'fam-' || p_id)));
  else
    delete from fam_pedidos where fam = p_id and chave = p_chave;
  end if;
end $$;

/* líder tira alguém (o fundador não sai assim; líder só o fundador tira). Quem foi removido, se abrir o link de novo, vira pedido */
create or replace function fam_remover(p_nome text, p_id text, p_chave text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id, 'lider'); p text := fam_papel_de(p_id, p_chave);
begin
  if p is null then return; end if;
  if p = 'fundador' or p_chave = k then raise exception 'fam: não pode remover'; end if;
  if p = 'lider' and fam_papel_de(p_id, k) <> 'fundador' then raise exception 'fam: só o fundador pode'; end if;
  delete from fam_membros where fam = p_id and chave = p_chave;
  insert into fam_removidos(fam, chave) values (p_id, p_chave) on conflict do nothing;
  perform fam_acerta(p_chave);
end $$;

/* fundador torna alguém líder ou membro */
create or replace function fam_papel(p_nome text, p_id text, p_chave text, p_papel text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id, 'fundador');
begin
  if p_papel not in ('lider', 'membro') or p_chave = k then raise exception 'fam: não pode'; end if;
  update fam_membros set papel = p_papel where fam = p_id and chave = p_chave;
end $$;

/* fundador passa o posto para outra pessoa da família (e vira líder) */
create or replace function fam_passar(p_nome text, p_id text, p_chave text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id, 'fundador');
begin
  if p_chave = k or fam_papel_de(p_id, p_chave) is null then raise exception 'fam: não pode'; end if;
  update fam_membros set papel = 'lider' where fam = p_id and chave = k;
  update fam_membros set papel = 'fundador' where fam = p_id and chave = p_chave;
end $$;

/* líder muda nome, emoji e cor */
create or replace function fam_editar(p_nome text, p_id text, p_fnome text, p_emoji text, p_cor text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id, 'lider'); n text := regexp_replace(btrim(coalesce(p_fnome, '')), '\s+', ' ', 'g');
begin
  perform fam_valida(n, p_emoji, p_cor, p_id);
  update familias set nome = n, emoji = p_emoji, cor = p_cor where id = p_id;
  update jogadores j set fam_emoji = p_emoji from fam_membros m where m.fam = p_id and m.principal and j.chave = m.chave;
end $$;

/* líder troca os dois links (os antigos param de funcionar) */
create or replace function fam_trocar_link(p_nome text, p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id, 'lider');
begin
  update familias set cod = fam_cod(), cod_lider = fam_cod() where id = p_id;
end $$;

/* sair: o fundador passa o posto ao líder mais antigo (ou ao membro mais antigo); o último a sair apaga a família */
create or replace function fam_sair(p_nome text, p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id); novo text;
begin
  if fam_papel_de(p_id, k) = 'fundador' then
    select chave into novo from fam_membros where fam = p_id and chave <> k order by case papel when 'lider' then 0 else 1 end, entrou limit 1;
    if novo is not null then update fam_membros set papel = 'fundador' where fam = p_id and chave = novo; end if;
  end if;
  delete from fam_membros where fam = p_id and chave = k;
  if not exists (select 1 from fam_membros where fam = p_id) then delete from familias where id = p_id; end if;
  perform fam_acerta(k);
end $$;

/* fundador apaga a família (todos saem) */
create or replace function fam_apagar(p_nome text, p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id, 'fundador'); ks text[];
begin
  select array_agg(chave) into ks from fam_membros where fam = p_id;
  delete from familias where id = p_id;
  perform fam_acerta(x) from unnest(ks) x;
end $$;

/* escolhe a família principal */
create or replace function fam_principal(p_nome text, p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := fam_confere(p_nome, p_id);
begin
  update fam_membros set principal = false where chave = k and principal;
  update fam_membros set principal = true where chave = k and fam = p_id;
  perform fam_acerta(k);
end $$;

-- ===== rankings da família (só para quem é dela) =====
/* ranking geral: 'estrelas' (campanha) ou 'solo' (recorde do Sozinho) */
create or replace function fam_rank_geral(p_nome text, p_id text, p_tipo text) returns table(nome text, estrelas int, solo int, fam_emoji text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform fam_confere(p_nome, p_id);
  return query select j.nome, j.estrelas, j.solo, j.fam_emoji from fam_membros m join jogadores j on j.chave = m.chave
    where m.fam = p_id and (case when p_tipo = 'solo' then j.solo else j.estrelas end) > 0
    order by case when p_tipo = 'solo' then j.solo else j.estrelas end desc, j.atualizado asc limit 30;
end $$;

/* recorde de uma fase da campanha ("mundo-fase") */
create or replace function fam_rank_fase(p_nome text, p_id text, p_fase text, p_menor boolean) returns table(nome text, estrelas int, valor numeric, fam_emoji text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform fam_confere(p_nome, p_id);
  return query select j.nome, r.estrelas, r.valor, j.fam_emoji from fam_membros m join recordes r on r.chave = m.chave join jogadores j on j.chave = m.chave
    where m.fam = p_id and r.fase = p_fase
    order by r.estrelas desc, case when p_menor then r.valor else -r.valor end asc, r.quando asc limit 30;
end $$;

/* Desafio do dia de um dia */
create or replace function fam_rank_dia(p_nome text, p_id text, p_dia date, p_var text) returns table(nome text, pontos int, linhas int, fam_emoji text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform fam_confere(p_nome, p_id);
  return query select j.nome, d.pontos, d.linhas, j.fam_emoji from fam_membros m join diario d on d.chave = m.chave join jogadores j on j.chave = m.chave
    where m.fam = p_id and d.dia = p_dia and d.var = p_var order by d.pontos desc, d.quando asc limit 30;
end $$;

/* quem ficou em 1º da família em cada dia do mês (sem o dia de hoje): serve para as medalhas do calendário e para as vitórias do mês */
create or replace function fam_vencedores_mes(p_nome text, p_id text, p_mes date, p_var text) returns table(dia date, chave text, nome text, fam_emoji text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform fam_confere(p_nome, p_id);
  return query select w.dia, w.chave, j.nome, j.fam_emoji from (
    select distinct on (d.dia) d.dia, d.chave from diario d join fam_membros m on m.chave = d.chave and m.fam = p_id
    where d.var = p_var and d.dia >= date_trunc('month', p_mes)::date and d.dia < (date_trunc('month', p_mes) + interval '1 month')::date and d.dia < hoje_br()
    order by d.dia, d.pontos desc, d.quando asc) w join jogadores j on j.chave = w.chave order by w.dia;
end $$;

-- ===== permissões: só as funções do jogo podem ser chamadas =====
do $$ declare f text; begin
  foreach f in array array['fam_criar(text,text,text,text)', 'fam_minhas(text)', 'fam_ver(text,text)', 'fam_link(text)', 'fam_entrar(text,text)',
    'fam_responder(text,text,text,boolean)', 'fam_remover(text,text,text)', 'fam_papel(text,text,text,text)', 'fam_passar(text,text,text)',
    'fam_editar(text,text,text,text,text)', 'fam_trocar_link(text,text)', 'fam_sair(text,text)', 'fam_apagar(text,text)', 'fam_principal(text,text)',
    'fam_rank_geral(text,text,text)', 'fam_rank_fase(text,text,text,boolean)', 'fam_rank_dia(text,text,date,text)', 'fam_vencedores_mes(text,text,date,text)'] loop
    execute 'revoke all on function ' || f || ' from public';
    execute 'grant execute on function ' || f || ' to anon, authenticated';
  end loop;
end $$;
