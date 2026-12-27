-- Archivo madre y archivos de trabajo (como Project Sharing de Vectorworks). Ver FORMATO.md, «Archivo madre».
alter table public.dibujos add column if not exists compartido boolean not null default false;
alter table public.dibujos add column if not exists compartido_por uuid;
alter table public.dibujos_versiones add column if not exists nota text;

create table if not exists public.dibujos_trabajo (
  dibujo uuid not null references public.dibujos(id) on delete cascade, usuario uuid not null,
  doc jsonb not null, base jsonb not null, base_version integer not null, rev integer not null default 1,
  pendientes jsonb not null default '[]'::jsonb, actualizado timestamptz not null default now(),
  primary key (dibujo, usuario));
create table if not exists public.dibujos_reservas (
  dibujo uuid not null references public.dibujos(id) on delete cascade, clave text not null, nombre text,
  usuario uuid not null, desde timestamptz not null default now(), primary key (dibujo, clave));
alter table public.dibujos_trabajo enable row level security;
alter table public.dibujos_reservas enable row level security;
revoke all on public.dibujos_trabajo, public.dibujos_reservas from anon, authenticated;

create or replace function public._dib_nombre(p uuid) returns text language sql stable security definer set search_path to '' as
$$ select coalesce(nombre, usuario) from public.usuarios where id = p $$;

-- lo que no cuenta como cambio: la visibilidad de la capa (es de cada uno) y el contenido calculado de las tablas
create or replace function public._dib_limpia(j jsonb) returns jsonb language plpgsql immutable set search_path to '' as $$
begin
  if jsonb_typeof(j) = 'array' then return coalesce((select jsonb_agg(public._dib_limpia(x) order by n) from jsonb_array_elements(j) with ordinality t(x, n)), '[]'::jsonb); end if;
  if jsonb_typeof(j) = 'object' then
    return coalesce((select jsonb_object_agg(k, case when jsonb_typeof(v) in ('array', 'object') then public._dib_limpia(v) else v end) from jsonb_each(j) e(k, v)
      where k <> 'objetos' or j->>'t' is distinct from 'tabla'), '{}'::jsonb);
  end if;
  return j;
end $$;

-- capas de diseño (c:id) y de hoja (h:id) que cambian entre dos documentos
create or replace function public._dib_cambios(a jsonb, b jsonb) returns table (clave text, nombre text, nueva boolean) language sql immutable set search_path to '' as $$
  with x as (select 'c:' || (e->>'id') k, e - 'vis' e from jsonb_array_elements(coalesce(a->'capas', '[]')) e union all select 'h:' || (e->>'id'), e from jsonb_array_elements(coalesce(a->'hojas', '[]')) e),
       y as (select 'c:' || (e->>'id') k, e - 'vis' e from jsonb_array_elements(coalesce(b->'capas', '[]')) e union all select 'h:' || (e->>'id'), e from jsonb_array_elements(coalesce(b->'hojas', '[]')) e)
  select coalesce(x.k, y.k), coalesce(y.e->>'n', x.e->>'n'), x.k is null from x full join y on x.k = y.k
  where x.k is null or y.k is null or (x.e is distinct from y.e and public._dib_limpia(x.e) is distinct from public._dib_limpia(y.e))
$$;

create or replace function public._dib_archiva(p_id uuid, p_nota text) returns void language plpgsql security definer set search_path to '' as $$
begin
  insert into public.dibujos_versiones (dibujo, version, nombre, doc, autor, guardado, nota)
    select id, version, nombre, doc, autor, coalesce(actualizado, now()), p_nota from public.dibujos where id = p_id;
  delete from public.dibujos_versiones where dibujo = p_id and id not in (select id from public.dibujos_versiones where dibujo = p_id order by guardado desc limit 200);
end $$;

create or replace function public._dib_reservas(p_id uuid) returns json language sql stable security definer set search_path to '' as $$
  select coalesce(json_agg(json_build_object('clave', clave, 'nombre', nombre, 'quien', public._dib_nombre(usuario), 'mia', usuario = auth.uid(), 'desde', desde) order by desde), '[]'::json)
  from public.dibujos_reservas where dibujo = p_id $$;
create or replace function public._dib_trabajos(p_id uuid) returns json language sql stable security definer set search_path to '' as $$
  select coalesce(json_agg(json_build_object('quien', public._dib_nombre(usuario), 'mio', usuario = auth.uid(), 'base_version', base_version, 'pendientes', pendientes, 'actualizado', actualizado) order by usuario = auth.uid() desc, actualizado desc), '[]'::json)
  from public.dibujos_trabajo where dibujo = p_id $$;

create or replace function public.dib_compartir(p_id uuid, p_version integer) returns json language plpgsql security definer set search_path to '' as $$
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  update public.dibujos set compartido = true, compartido_por = auth.uid() where id = p_id and version = p_version and not borrado and not compartido;
  if not found then return json_build_object('conflicto', true); end if;
  return json_build_object('ok', true);
end $$;

create or replace function public.dib_descompartir(p_id uuid) returns json language plpgsql security definer set search_path to '' as $$
declare d record; o text;
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  select id, compartido_por into d from public.dibujos where id = p_id and compartido and not borrado for update;
  if d.id is null then return json_build_object('ok', true); end if;
  if d.compartido_por is distinct from auth.uid() and not exists (select 1 from public.usuarios where id = auth.uid() and admin) then raise exception 'only who shared it, or the administrator, can stop sharing'; end if;
  select string_agg(distinct public._dib_nombre(u), ', ') into o from (select usuario u from public.dibujos_reservas where dibujo = p_id
    union select usuario from public.dibujos_trabajo where dibujo = p_id and jsonb_array_length(pendientes) > 0) q;
  if o is not null then return json_build_object('ocupado', o); end if;
  delete from public.dibujos_trabajo where dibujo = p_id;
  update public.dibujos set compartido = false, compartido_por = null where id = p_id;
  return json_build_object('ok', true);
end $$;

-- abre mi archivo de trabajo (lo crea si no lo tengo)
create or replace function public.dib_trabajo_abrir(p_id uuid) returns json language plpgsql security definer set search_path to '' as $$
declare j json;
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  insert into public.dibujos_trabajo (dibujo, usuario, doc, base, base_version)
    select id, auth.uid(), doc, doc, version from public.dibujos where id = p_id and compartido and not borrado on conflict do nothing;
  select json_build_object('id', d.id, 'nombre', d.nombre, 'version', d.version, 'actualizado', d.actualizado, 'autor', public._dib_nombre(d.autor), 'compartido_por', public._dib_nombre(d.compartido_por),
      'doc', t.doc, 'base', t.base, 'base_version', t.base_version, 'rev', t.rev, 'madre', case when t.base_version < d.version then d.doc end,
      'reservas', public._dib_reservas(p_id), 'trabajos', public._dib_trabajos(p_id),
      'vwx_pedido', d.vwx_pedido, 'vwx_hecho', d.vwx_hecho, 'vwx_ruta', d.vwx_ruta, 'vwx_error', d.vwx_error)
    into j from public.dibujos d join public.dibujos_trabajo t on t.dibujo = d.id and t.usuario = auth.uid() where d.id = p_id and d.compartido and not d.borrado;
  return j;
end $$;

create or replace function public.dib_trabajo_guardar(p_id uuid, p_doc jsonb, p_rev integer, p_base_version integer, p_pendientes jsonb) returns json language plpgsql security definer set search_path to '' as $$
declare d record; t record;
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  select version into d from public.dibujos where id = p_id and compartido and not borrado for share;
  if not found then return json_build_object('no_compartido', true); end if;
  select rev, base_version into t from public.dibujos_trabajo where dibujo = p_id and usuario = auth.uid() for update;
  if t.rev is distinct from p_rev then return json_build_object('conflicto', true); end if;
  if p_base_version <> t.base_version and p_base_version <> d.version then return json_build_object('base_vieja', true); end if;
  update public.dibujos_trabajo set doc = p_doc, rev = rev + 1, actualizado = now(), pendientes = coalesce(p_pendientes, '[]'), base_version = p_base_version,
      base = case when p_base_version <> base_version then (select doc from public.dibujos where id = p_id) else base end
    where dibujo = p_id and usuario = auth.uid();
  return json_build_object('rev', p_rev + 1);
end $$;

create or replace function public.dib_trabajo_estado(p_id uuid) returns json language plpgsql stable security definer set search_path to '' as $$
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  return (select json_build_object('version', d.version, 'actualizado', d.actualizado, 'autor', public._dib_nombre(d.autor), 'compartido', d.compartido,
      'rev', (select rev from public.dibujos_trabajo where dibujo = p_id and usuario = auth.uid()),
      'reservas', public._dib_reservas(p_id), 'trabajos', public._dib_trabajos(p_id),
      'vwx_pedido', d.vwx_pedido, 'vwx_hecho', d.vwx_hecho, 'vwx_ruta', d.vwx_ruta, 'vwx_error', d.vwx_error) from public.dibujos d where id = p_id and not borrado);
end $$;

create or replace function public.dib_reservar(p_id uuid, p_claves jsonb) returns json language plpgsql security definer set search_path to '' as $$
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  if not exists (select 1 from public.dibujos where id = p_id and compartido and not borrado) then raise exception 'not a shared project'; end if;
  insert into public.dibujos_reservas (dibujo, clave, nombre, usuario) select p_id, x->>'clave', x->>'nombre', auth.uid() from jsonb_array_elements(p_claves) x on conflict do nothing;
  return public._dib_reservas(p_id);
end $$;

-- suelta las mías; el administrador puede soltar las de otro (p_forzar)
create or replace function public.dib_soltar(p_id uuid, p_claves jsonb, p_forzar boolean default false) returns json language plpgsql security definer set search_path to '' as $$
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  delete from public.dibujos_reservas where dibujo = p_id and clave in (select jsonb_array_elements_text(p_claves))
    and (usuario = auth.uid() or (p_forzar and exists (select 1 from public.usuarios where id = auth.uid() and admin)));
  return public._dib_reservas(p_id);
end $$;

-- Save and Commit: lleva mi archivo de trabajo (ya puesto al día) al archivo madre. Solo pasan capas reservadas por mí o nuevas
create or replace function public.dib_enviar(p_id uuid, p_doc jsonb, p_version integer, p_rev integer, p_soltar boolean, p_nota text) returns json language plpgsql security definer set search_path to '' as $$
declare d record; t record; malas text; n integer;
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  select id, version, doc into d from public.dibujos where id = p_id and compartido and not borrado for update;
  if d.id is null then return json_build_object('no_compartido', true); end if;
  select rev into t from public.dibujos_trabajo where dibujo = p_id and usuario = auth.uid() for update;
  if d.version <> p_version or t.rev is distinct from p_rev then return json_build_object('conflicto', true); end if;
  select string_agg(c.nombre || coalesce(' (' || public._dib_nombre(r.usuario) || ')', ''), ', ') into malas
    from public._dib_cambios(d.doc, p_doc) c left join public.dibujos_reservas r on r.dibujo = p_id and r.clave = c.clave
    where not c.nueva and r.usuario is distinct from auth.uid();
  if malas is not null then return json_build_object('sin_reserva', malas); end if;
  if not p_soltar then
    insert into public.dibujos_reservas (dibujo, clave, nombre, usuario) select p_id, clave, nombre, auth.uid() from public._dib_cambios(d.doc, p_doc) where nueva on conflict do nothing;
  end if;
  perform public._dib_archiva(p_id, null);
  update public.dibujos set doc = p_doc, version = version + 1, actualizado = now(), autor = auth.uid(), nombre = coalesce(nullif(p_doc->>'nombre', ''), nombre) where id = p_id returning version into n;
  update public.dibujos_trabajo set doc = p_doc, base = p_doc, base_version = n, rev = rev + 1, pendientes = '[]', actualizado = now() where dibujo = p_id and usuario = auth.uid();
  if p_soltar then delete from public.dibujos_reservas where dibujo = p_id and usuario = auth.uid(); end if;
  delete from public.dibujos_reservas r where r.dibujo = p_id and not exists (select 1 from jsonb_array_elements(p_doc->'capas') e where 'c:' || (e->>'id') = r.clave) and not exists (select 1 from jsonb_array_elements(p_doc->'hojas') e where 'h:' || (e->>'id') = r.clave) and r.usuario = auth.uid();
  return json_build_object('version', n, 'rev', p_rev + 1, 'reservas', public._dib_reservas(p_id));
end $$;

-- quien no cierre a tiempo la app antigua no puede escribir encima del archivo madre
create or replace function public._dib_protege() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.borrado and not old.borrado and old.compartido then raise exception 'shared project: stop sharing it before deleting it'; end if;
  return new;
end $$;
drop trigger if exists dib_protege on public.dibujos;
create trigger dib_protege before update of borrado on public.dibujos for each row execute function public._dib_protege();

create or replace function public.dib_guardar(p_id uuid, p_nombre text, p_doc jsonb, p_version integer) returns json language plpgsql security definer set search_path to '' as $$
declare r record; v record;
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  if p_id is null then
    insert into public.dibujos (nombre, doc, autor) values (coalesce(nullif(p_nombre, ''), 'Sin título'), p_doc, auth.uid()) returning id, version into r;
    return json_build_object('id', r.id, 'version', r.version);
  end if;
  if exists (select 1 from public.dibujos where id = p_id and compartido) then return json_build_object('conflicto', true, 'compartido', true); end if;
  select id, version, nombre, doc, autor, actualizado into v from public.dibujos where id = p_id and version = p_version and not borrado;
  if v.id is not null and (v.autor is distinct from auth.uid() or not exists (
      select 1 from public.dibujos_versiones where dibujo = p_id and guardado > now() - interval '10 minutes')) then
    perform public._dib_archiva(p_id, null);
  end if;
  update public.dibujos set doc = p_doc, nombre = coalesce(nullif(p_nombre, ''), nombre), version = version + 1, actualizado = now(), autor = auth.uid()
    where id = p_id and version = p_version and not borrado and not compartido returning id, version into r;
  if r.id is null then
    return json_build_object('conflicto', true, 'version', (select version from public.dibujos where id = p_id));
  end if;
  return json_build_object('id', r.id, 'version', r.version);
end $$;

-- Claude: en un archivo madre no toca lo que tenga reservado otra persona (sí lo del administrador, que es para quien dibuja)
create or replace function public._dib_ops_reserva() returns trigger language plpgsql security definer set search_path to '' as $$
declare malas text;
begin
  if new.compartido and old.compartido and new.doc is distinct from old.doc and exists (select 1 from public.usuarios where id = new.autor and es_claude_de is not null) and auth.uid() is null then
    select string_agg(c.nombre || ' (' || public._dib_nombre(r.usuario) || ')', ', ') into malas from public._dib_cambios(old.doc, new.doc) c
      join public.dibujos_reservas r on r.dibujo = new.id and r.clave = c.clave join public.usuarios u on u.id = r.usuario where not u.admin;
    if malas is not null then raise exception 'layers checked out by someone else: %', malas; end if;
  end if;
  return new;
end $$;
drop trigger if exists dib_ops_reserva on public.dibujos;
create trigger dib_ops_reserva before update of doc on public.dibujos for each row execute function public._dib_ops_reserva();

create or replace function public.dib_lista() returns json language plpgsql security definer set search_path to '' as $$
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'nombre', nombre, 'proyecto', proyecto, 'version', version, 'compartido', compartido, 'autor', public._dib_nombre(autor),
      'trabajos', case when compartido then public._dib_trabajos(id) end, 'actualizado', actualizado, 'vwx_pedido', vwx_pedido, 'vwx_hecho', vwx_hecho, 'vwx_ruta', vwx_ruta, 'vwx_error', vwx_error) order by actualizado desc)
    from public.dibujos where not borrado), '[]'::json);
end $$;
create or replace function public.dib_abrir(p_id uuid) returns json language plpgsql security definer set search_path to '' as $$
declare j json;
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  select json_build_object('id', id, 'nombre', nombre, 'proyecto', proyecto, 'version', version, 'doc', doc, 'compartido', compartido, 'actualizado', actualizado,
    'vwx_pedido', vwx_pedido, 'vwx_hecho', vwx_hecho, 'vwx_ruta', vwx_ruta, 'vwx_error', vwx_error) into j from public.dibujos where id = p_id and not borrado;
  return j;
end $$;
create or replace function public.dib_estado(p_id uuid) returns json language plpgsql stable security definer set search_path to '' as $$
begin
  if not public._dib_ok() then raise exception 'sin acceso'; end if;
  return (select json_build_object('id', id, 'version', version, 'compartido', compartido, 'actualizado', actualizado, 'vwx_pedido', vwx_pedido,
    'vwx_hecho', vwx_hecho, 'vwx_ruta', vwx_ruta, 'vwx_error', vwx_error) from public.dibujos where id = p_id and not borrado);
end $$;

do $$ declare f record; begin
  for f in select oid::regprocedure s, proname n from pg_proc where pronamespace = 'public'::regnamespace and (proname in ('dib_compartir', 'dib_descompartir', 'dib_trabajo_abrir', 'dib_trabajo_guardar', 'dib_trabajo_estado', 'dib_reservar', 'dib_soltar', 'dib_enviar')
      or proname in ('_dib_nombre', '_dib_limpia', '_dib_cambios', '_dib_archiva', '_dib_reservas', '_dib_trabajos', '_dib_protege', '_dib_ops_reserva')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s);
    if f.n not like '\_%' then execute format('grant execute on function %s to authenticated, service_role', f.s); end if;
  end loop;
end $$;
