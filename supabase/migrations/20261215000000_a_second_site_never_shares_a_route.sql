-- 第二個場地：花創展場。
--
-- 到目前為止整個服務只有一張路線圖（東華校園四站），資料庫用
-- route_graph_one_active 確保「同時只有一張啟用中的圖」，好幾支函式也因此直接
-- `where status = 'active'` 拿那唯一的一張。
--
-- 花創展場是另一個實體場地，有自己的兩站（大門、側門）與兩段路線（大門→側門、
-- 側門→大門）。它**不是**校園路線的延伸：兩張圖之間沒有任何邊，也沒有任何
-- 跨場地的站點配對，所以不可能下出一張從校園送到花創的單。
--
-- 這裡做的事：
--   1. route_graph_versions 加上 site_code；「一張啟用中的圖」改成「每個場地
--      一張」。既有的校園圖歸到 campus，內容不變。
--   2. 站點代碼的 check constraint 補上 MAIN_GATE / SIDE_GATE。
--   3. 寫入花創的路線圖、站點、配對與兩段實體 leg（未簽核，實車能力維持關閉）。
--   4. 會「拿唯一那張啟用圖」的函式改成依站點／leg／回報的版本找圖。
begin;

-- 1. 場地 ------------------------------------------------------------------
alter table public.route_graph_versions
  add column site_code text not null default 'campus',
  add constraint route_graph_site_code check (site_code ~ '^[a-z][a-z0-9-]{1,31}$');
comment on column public.route_graph_versions.site_code is
  '實體場地。每個場地同時最多一張啟用中的圖；不同場地的圖之間沒有任何邊。';

drop index public.route_graph_one_active;
create unique index route_graph_one_active_per_site
  on public.route_graph_versions(site_code) where status = 'active';

-- 2. 站點代碼 ----------------------------------------------------------------
alter table public.delivery_locations drop constraint delivery_location_code;
alter table public.delivery_locations add constraint delivery_location_code
  check (code in ('LIBRARY','ADMIN','HSS1','HSS2','MAIN_GATE','SIDE_GATE'));

alter table public.route_pair_plans drop constraint route_pair_known_stops;
alter table public.route_pair_plans add constraint route_pair_known_stops check (
  from_stop_code in ('LIBRARY','ADMIN','HSS1','HSS2','MAIN_GATE','SIDE_GATE') and
  to_stop_code in ('LIBRARY','ADMIN','HSS1','HSS2','MAIN_GATE','SIDE_GATE')
);

alter table public.route_jobs drop constraint route_job_stops_known;
alter table public.route_jobs add constraint route_job_stops_known check (
  from_stop_code in ('LIBRARY','ADMIN','HSS1','HSS2','MAIN_GATE','SIDE_GATE') and
  to_stop_code in ('LIBRARY','ADMIN','HSS1','HSS2','MAIN_GATE','SIDE_GATE') and
  from_stop_code <> to_stop_code
);

alter table public.vehicles drop constraint vehicles_current_stop_known;
alter table public.vehicles add constraint vehicles_current_stop_known check (
  current_stop_code is null or current_stop_code in ('LIBRARY','ADMIN','HSS1','HSS2','MAIN_GATE','SIDE_GATE'));
alter table public.vehicles drop constraint vehicles_home_stop_known;
alter table public.vehicles add constraint vehicles_home_stop_known check (
  home_stop_code is null or home_stop_code in ('LIBRARY','ADMIN','HSS1','HSS2','MAIN_GATE','SIDE_GATE'));

-- 校園的實體站是 A–D；花創是 HC_MAIN（大門）與 HC_SIDE（側門）。
alter table public.physical_route_legs drop constraint physical_route_legs_physical_from_check;
alter table public.physical_route_legs drop constraint physical_route_legs_physical_to_check;
alter table public.physical_route_legs add constraint physical_route_legs_physical_from_check
  check (physical_from in ('A','B','C','D','HC_MAIN','HC_SIDE'));
alter table public.physical_route_legs add constraint physical_route_legs_physical_to_check
  check (physical_to in ('A','B','C','D','HC_MAIN','HC_SIDE'));

-- 3. 花創展場的路線圖 ------------------------------------------------------
insert into public.route_graph_versions(version, checksum, status, site_code, graph, activated_at)
values (
  'huachuang-two-stop-route-v1',
  'sha256:213495fbc05faf8d4f2a799e99e644fcf08e67d597da3c03747aa4c5caabfb04',
  'active',
  'huachuang',
  '{"viewBox":[0,0,1000,650],"source":"contracts/route-graph.huachuang-v1.json","physicalCalibration":"pending","visibleStops":["MAIN_GATE","SIDE_GATE"],"edgeIds":["edge-main-gate-side-gate"]}'::jsonb,
  now()
)
on conflict (version) do update set
  checksum = excluded.checksum,
  status = 'active',
  site_code = excluded.site_code,
  graph = excluded.graph,
  activated_at = excluded.activated_at;

insert into public.delivery_locations(route_graph_version_id, code, name, detail, route_node_id, active)
select graph.id, location.code, location.name, location.detail, location.node_id, true
from public.route_graph_versions graph
cross join (values
  ('MAIN_GATE', '大門', '花創展場正門', 'MAIN_GATE'),
  ('SIDE_GATE', '側門', '花創展場側門', 'SIDE_GATE')
) as location(code, name, detail, node_id)
where graph.version = 'huachuang-two-stop-route-v1'
on conflict (route_graph_version_id, code) do update set
  name = excluded.name,
  detail = excluded.detail,
  route_node_id = excluded.route_node_id,
  active = true;

insert into public.route_pair_plans(route_graph_version_id, from_stop_code, to_stop_code, allowed_segment_ids)
select graph.id, plan.from_code, plan.to_code, plan.edges
from public.route_graph_versions graph
cross join (values
  ('MAIN_GATE','SIDE_GATE',array['edge-main-gate-side-gate']::text[]),
  ('SIDE_GATE','MAIN_GATE',array['edge-main-gate-side-gate']::text[])
) as plan(from_code, to_code, edges)
where graph.version = 'huachuang-two-stop-route-v1'
on conflict (route_graph_version_id, from_stop_code, to_stop_code) do update set
  allowed_segment_ids = excluded.allowed_segment_ids;

-- 兩段實體 leg，未簽核：沒有站點對應、沒有 allowed segments，實車能力維持關閉。
insert into public.physical_route_legs(route_graph_version_id, leg_id, physical_from, physical_to)
select graph.id, leg.leg_id, leg.from_code, leg.to_code
from public.route_graph_versions graph
cross join (values
  ('HC_MAIN_SIDE','HC_MAIN','HC_SIDE'),
  ('HC_SIDE_MAIN','HC_SIDE','HC_MAIN')
) as leg(leg_id, from_code, to_code)
where graph.version = 'huachuang-two-stop-route-v1'
on conflict (route_graph_version_id, leg_id) do nothing;

-- 開放下單的兩組。taught_at 留空：車上還沒有花創的 .stcm 與 plan，現場示教
-- 完成後再補上日期。派車仍受實體能力閘門控制，不會因為這兩列就讓車出發。
insert into public.serviceable_stop_pairs(from_stop_code, to_stop_code, leg_id, taught_at, note) values
  ('MAIN_GATE', 'SIDE_GATE', 'HC_MAIN_SIDE', null, '花創展場：大門 → 側門（尚未示教）'),
  ('SIDE_GATE', 'MAIN_GATE', 'HC_SIDE_MAIN', null, '花創展場：側門 → 大門（尚未示教）')
on conflict (from_stop_code, to_stop_code) do nothing;

-- 4. 不再假設只有一張啟用中的圖 -------------------------------------------
-- 4a. 下單：路線圖由放件站決定（body 取自 202608220002，只改選圖那幾行）。
create or replace function public.create_and_confirm_delivery_unlocked(
  p_pickup_code text,
  p_dropoff_code text,
  p_recipient_name text,
  p_phone_e164 text,
  p_recipient_email text,
  p_email_consent boolean,
  p_item_type public.item_type,
  p_note text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_row public.profiles;
  graph_id uuid;
  pickup_id uuid;
  dropoff_id uuid;
  delivery_id uuid;
  request_hash text;
  prior_response jsonb;
begin
  if auth.uid() is null then raise exception 'RLS_DENIED' using errcode = '42501'; end if;
  select * into profile_row from public.profiles where id = auth.uid() for update;
  if profile_row.account_status <> 'active' or profile_row.auth_assurance not in ('google_hd', 'app_email_verified') then
    raise exception 'AUTH_DOMAIN_NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_pickup_code = p_dropoff_code then raise exception 'DELIVERY_VALIDATION_FAILED'; end if;
  if char_length(trim(p_recipient_name)) not between 1 and 50 then raise exception 'DELIVERY_VALIDATION_FAILED'; end if;
  if p_phone_e164 !~ '^\+8869[0-9]{8}$' then raise exception 'DELIVERY_VALIDATION_FAILED'; end if;
  if char_length(coalesce(p_note, '')) > 300 then raise exception 'DELIVERY_VALIDATION_FAILED'; end if;

  request_hash := encode(extensions.digest(concat_ws('|', p_pickup_code, p_dropoff_code, p_recipient_name, p_phone_e164, coalesce(p_recipient_email, ''), p_item_type, p_note), 'sha256'), 'hex');
  select response_data into prior_response from private.idempotency_records
  where actor_scope = auth.uid()::text and operation = 'CREATE_AND_CONFIRM'
    and idempotency_key = p_idempotency_key and expires_at > now();
  if prior_response is not null then return prior_response; end if;

  -- 啟用中的路線圖不只一張（每個場地一張）。路線圖由放件站決定；收件站必須
  -- 在同一張圖上 —— 跨場地的組合在這裡就查不到收件站，直接拒絕。
  select location.route_graph_version_id, location.id into graph_id, pickup_id
  from public.delivery_locations location
  join public.route_graph_versions graph on graph.id = location.route_graph_version_id and graph.status = 'active'
  where location.code = p_pickup_code and location.active;
  select id into dropoff_id from public.delivery_locations where route_graph_version_id = graph_id and code = p_dropoff_code and active;
  if pickup_id is null or dropoff_id is null then raise exception 'DELIVERY_VALIDATION_FAILED'; end if;

  insert into public.deliveries(sender_id, pickup_location_id, dropoff_location_id, route_graph_version_id, status, version, item_type, note, confirmed_at)
  values (auth.uid(), pickup_id, dropoff_id, graph_id, 'confirmed', 2, p_item_type, trim(coalesce(p_note, '')), now())
  returning id into delivery_id;

  insert into private.delivery_recipients(delivery_id, recipient_name, phone_e164, email, email_notification_consent)
  values (delivery_id, normalize(trim(p_recipient_name), NFC), p_phone_e164, nullif(lower(trim(p_recipient_email)), ''), p_email_consent);

  insert into public.delivery_status_history(delivery_id, version, from_status, to_status, event, actor_type, actor_id)
  values (delivery_id, 2, 'draft', 'confirmed', 'CONFIRM', 'sender', auth.uid());

  prior_response := private.safe_delivery_projection(delivery_id);
  insert into private.idempotency_records(actor_scope, operation, idempotency_key, request_hash, response_data, response_reference)
  values (auth.uid()::text, 'CREATE_AND_CONFIRM', p_idempotency_key, request_hash, prior_response, delivery_id);
  insert into public.audit_logs(actor_type, actor_id, intent, target_type, target_id, request_id, result)
  values ('sender', auth.uid(), 'CREATE_AND_CONFIRM', 'delivery', delivery_id, gen_random_uuid(), 'success');
  return prior_response;
exception
  when unique_violation then
    raise exception 'DELIVERY_CONFLICT';
end;
$$;

-- 4b. 路線驗證：由 legId 找出所屬的圖（body 取自 202608280008，只改選圖那幾行）。
create or replace function public.create_route_validation_job_unlocked(
  p_vehicle_id uuid,
  p_leg_id text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  vehicle_row public.vehicles;
  graph_row public.route_graph_versions;
  manifest_leg public.physical_route_legs;
  created_job_id uuid;
  prior_response jsonb;
begin
  if not private.is_active_operator('operator') then raise exception 'RLS_DENIED' using errcode = '42501'; end if;
  select response_data into prior_response from private.idempotency_records
  where actor_scope = auth.uid()::text and operation = 'CREATE_ROUTE_VALIDATION'
    and idempotency_key = p_idempotency_key and expires_at > now();
  if prior_response is not null then return prior_response; end if;
  select * into vehicle_row from public.vehicles where id = p_vehicle_id for update;
  -- 每個場地各有一張啟用中的圖；legId 全域唯一，由它找出所屬的圖。
  select graph.* into graph_row from public.route_graph_versions graph
  join public.physical_route_legs leg on leg.route_graph_version_id = graph.id
  where graph.status = 'active' and leg.leg_id = p_leg_id;
  select * into manifest_leg from public.physical_route_legs
  where route_graph_version_id = graph_row.id and leg_id = p_leg_id;
  if vehicle_row.id is null or not vehicle_row.active or vehicle_row.operational_status <> 'available' then raise exception 'VEHICLE_UNAVAILABLE'; end if;
  if not vehicle_row.route_validation_enabled or not manifest_leg.mapping_approved then raise exception 'PHYSICAL_CAPABILITY_DISABLED'; end if;
  if exists (select 1 from public.physical_route_legs where route_graph_version_id = graph_row.id and not mapping_approved) then
    raise exception 'PHYSICAL_MAPPING_UNAPPROVED';
  end if;
  insert into public.route_jobs(
    vehicle_id, kind, route_graph_version_id, route_graph_checksum,
    from_stop_code, to_stop_code, leg_count, initiated_by
  ) values (
    vehicle_row.id, 'validation', graph_row.id, graph_row.checksum,
    manifest_leg.from_stop_code, manifest_leg.to_stop_code, 1, auth.uid()
  ) returning id into created_job_id;
  insert into public.route_job_legs(route_job_id, leg_index, leg_id, from_stop_code, to_stop_code, allowed_segment_ids)
  values (created_job_id, 0, manifest_leg.leg_id, manifest_leg.from_stop_code, manifest_leg.to_stop_code, manifest_leg.allowed_segment_ids);
  insert into public.vehicle_reservations(vehicle_id, route_job_id) values (vehicle_row.id, created_job_id);
  update public.vehicles set operational_status = 'reserved', updated_at = now() where id = vehicle_row.id;
  perform private.enqueue_route_job_leg(created_job_id, 0);
  prior_response := private.safe_route_job_projection(created_job_id);
  insert into private.idempotency_records(actor_scope, operation, idempotency_key, request_hash, response_data, response_reference)
  values (
    auth.uid()::text, 'CREATE_ROUTE_VALIDATION', p_idempotency_key,
    encode(extensions.digest(concat_ws('|',p_vehicle_id,p_leg_id), 'sha256'), 'hex'),
    prior_response, created_job_id
  );
  insert into public.audit_logs(actor_type, actor_id, intent, target_type, target_id, request_id, result)
  values ('operator', auth.uid(), 'CREATE_ROUTE_VALIDATION', 'route_job', created_job_id, gen_random_uuid(), 'success');
  perform private.broadcast_route_job_projection(created_job_id);
  return prior_response;
end;
$$;

-- 4c. 營運端工作區：只要有任一場地的圖全數簽核，就能開驗證；leg 標上場地。
create or replace function public.get_operator_route_validation_workspace()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.is_active_operator('operator') then
    jsonb_build_object('error','RLS_DENIED')
  else jsonb_build_object(
    'capabilityEnabled', exists (
      select 1 from public.vehicles vehicle
      where vehicle.active and vehicle.route_validation_enabled
    ) and exists (
      select 1 from public.route_graph_versions graph
      where graph.status = 'active'
        and exists (select 1 from public.physical_route_legs leg where leg.route_graph_version_id = graph.id)
        and not exists (
          select 1 from public.physical_route_legs leg
          where leg.route_graph_version_id = graph.id and not leg.mapping_approved
        )
    ),
    'mappingStatus', case when exists (
      select 1 from public.physical_route_legs leg
      join public.route_graph_versions graph on graph.id = leg.route_graph_version_id and graph.status = 'active'
      where not leg.mapping_approved
    ) then 'unapproved' else 'approved' end,
    'vehicles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', vehicle.id,
        'code', vehicle.code,
        'displayName', vehicle.display_name,
        'operationalStatus', vehicle.operational_status,
        'routeValidationEnabled', vehicle.route_validation_enabled
      ) order by vehicle.code)
      from public.vehicles vehicle where vehicle.active
    ), '[]'::jsonb),
    'legs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'legId', leg.leg_id,
        'siteCode', graph.site_code,
        'physicalFrom', leg.physical_from,
        'physicalTo', leg.physical_to,
        'fromStopCode', leg.from_stop_code,
        'toStopCode', leg.to_stop_code,
        'mappingApproved', leg.mapping_approved
      ) order by graph.site_code, leg.leg_id)
      from public.physical_route_legs leg
      join public.route_graph_versions graph on graph.id = leg.route_graph_version_id and graph.status = 'active'
    ), '[]'::jsonb),
    'activeRun', (
      select private.safe_route_job_projection(job.id)
      from public.route_jobs job
      where job.kind = 'validation' and job.state in ('queued','running','safe_stop_requested')
      order by job.created_at desc limit 1
    )
  ) end;
$$;

-- 4d. 遙測：車子沒有進行中的工作時，用它回報的版本找圖（body 取自
-- 20260902020000，只改選圖那幾行）。
create or replace function public.ingest_robot_telemetry_v2(p_vehicle_id uuid, p_envelope jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  graph_version text;
  current_row public.vehicle_state_current;
  job_row public.route_jobs;
  leg_row public.route_job_legs;
  delivery_row public.deliveries;
  inserted_count integer;
  incoming_quality text;
  route_payload jsonb;
  received_at timestamptz := now();
  observed_at timestamptz;
  incoming_boot_id uuid;
  incoming_sequence bigint;
  route_segment text;
  route_progress numeric;
  route_lateral numeric;
  graph_id uuid;
begin
  if (p_envelope ->> 'schemaVersion')::integer <> 2 or p_envelope ->> 'vehicleId' <> p_vehicle_id::text then
    raise exception 'ROBOT_SCOPE_DENIED' using errcode = '42501';
  end if;
  observed_at := (p_envelope ->> 'observedAt')::timestamptz;
  incoming_boot_id := (p_envelope ->> 'bootId')::uuid;
  incoming_sequence := (p_envelope ->> 'sequence')::bigint;
  incoming_quality := p_envelope ->> 'quality';
  if incoming_quality not in ('valid','degraded','invalid','off_route') then raise exception 'TELEMETRY_SCHEMA_INVALID'; end if;
  route_payload := p_envelope -> 'route';

  if route_payload is not null and jsonb_typeof(route_payload) <> 'null' then
    select * into job_row from public.route_jobs
    where vehicle_id = p_vehicle_id and state in ('queued','running','safe_stop_requested')
      and id = (select current_route_job_id from public.vehicle_state_current where vehicle_id = p_vehicle_id)
    for update;
    if job_row.id is null then
      select * into job_row from public.route_jobs
      where vehicle_id = p_vehicle_id and state in ('queued','running','safe_stop_requested')
      order by created_at desc limit 1 for update;
    end if;
    if job_row.id is null then
      -- 沒有進行中的工作，不代表車子不在路上。停著的車也有位置 —— 這裡先前
      -- 直接拒絕整包遙測，於是車輛只要沒在送件，地圖上就找不到它。
      --
      -- 沒有工作就沒有 allowed_segment_ids 可比對，改用路線圖本身驗證：這條邊
      -- 必須真的存在於目前啟用的圖裡。位置只寫進車輛自己的狀態，不碰
      -- delivery_progress —— 那是投遞的進度，不是車輛的位置。
      -- 啟用中的圖不只一張（每個場地一張），所以用車子回報的版本去找，而不是
      -- 隨便拿第一張：拿錯場地的圖會把另一個場地的車整包遙測拒掉。
      select version, id into graph_version, graph_id
      from public.route_graph_versions
      where status = 'active' and version = route_payload ->> 'routeGraphVersion';
      if route_payload ->> 'routeGraphVersion' is distinct from graph_version then
        raise exception 'ROUTE_VERSION_MISMATCH';
      end if;
      route_segment := route_payload ->> 'segmentId';
      -- 存下來的圖是 edgeIds（字串陣列），不是 edges（物件陣列）。
      if not exists (
        select 1 from public.route_graph_versions graph,
             lateral jsonb_array_elements_text(graph.graph -> 'edgeIds') edge_id
        where graph.id = graph_id and edge_id = route_segment
      ) then
        raise exception 'ROUTE_SEGMENT_NOT_ALLOWED';
      end if;
      route_progress := (route_payload ->> 'progress')::numeric;
      route_lateral := (route_payload ->> 'lateralM')::numeric;
    else
      -- 有工作：位置是這一段路的進度，仍然用該段的 allowed_segment_ids 驗證。
      select version into graph_version from public.route_graph_versions where id = job_row.route_graph_version_id;
      select * into leg_row from public.route_job_legs
      where route_job_id = job_row.id and leg_index = job_row.current_leg_index for update;
      if route_payload ->> 'routeGraphVersion' is distinct from graph_version
        or route_payload ->> 'routeGraphChecksum' <> job_row.route_graph_checksum then
        raise exception 'ROUTE_VERSION_MISMATCH';
      end if;
      if route_payload ->> 'legId' <> leg_row.leg_id then raise exception 'ROUTE_SEGMENT_NOT_ALLOWED'; end if;
      route_segment := route_payload ->> 'segmentId';
      route_progress := (route_payload ->> 'progress')::numeric;
      route_lateral := (route_payload ->> 'lateralM')::numeric;
      if not route_segment = any(leg_row.allowed_segment_ids) then
        incoming_quality := 'off_route';
        insert into public.robot_faults(vehicle_id, delivery_id, route_job_id, type, severity, safe_evidence, observed_at)
        values (p_vehicle_id, job_row.delivery_id, job_row.id, 'ROUTE_SEGMENT_NOT_ALLOWED', 'warning', jsonb_build_object('legId',leg_row.leg_id), observed_at);
      end if;
    end if;
  end if;

  insert into public.vehicle_telemetry(
    vehicle_id, boot_id, sequence, message_id, frame_id, pose_x, pose_y, heading,
    speed, battery, battery_voltage, quality, vehicle_state, route_job_id, leg_id,
    segment_id, progress, lateral_m, route_graph_version, route_graph_checksum,
    observed_at, received_at
  ) values (
    p_vehicle_id, incoming_boot_id, incoming_sequence, (p_envelope ->> 'messageId')::uuid,
    p_envelope #>> '{pose,frameId}', (p_envelope #>> '{pose,x}')::double precision,
    (p_envelope #>> '{pose,y}')::double precision, (p_envelope #>> '{pose,heading}')::double precision,
    (p_envelope ->> 'speedMps')::double precision, (p_envelope #>> '{battery,percent}')::numeric,
    (p_envelope #>> '{battery,voltageV}')::numeric, incoming_quality,
    (p_envelope ->> 'vehicleState')::public.vehicle_runtime_state,
    job_row.id, leg_row.leg_id, route_segment, route_progress, route_lateral,
    route_payload ->> 'routeGraphVersion', route_payload ->> 'routeGraphChecksum',
    observed_at, received_at
  ) on conflict do nothing;
  get diagnostics inserted_count = row_count;
  if inserted_count = 0 then return jsonb_build_object('accepted',true,'duplicate',true,'currentUpdated',false); end if;

  select * into current_row from public.vehicle_state_current where vehicle_id = p_vehicle_id for update;
  if current_row.vehicle_id is not null and current_row.boot_id = incoming_boot_id
    and current_row.sequence >= incoming_sequence then
    return jsonb_build_object(
      'accepted', false, 'duplicate', false, 'rawRecorded', true,
      'currentUpdated', false, 'errorCode', 'TELEMETRY_OUT_OF_ORDER'
    );
  end if;
  if current_row.vehicle_id is not null and current_row.boot_id <> incoming_boot_id and (
    current_row.observed_at >= observed_at or exists (
      select 1 from public.vehicle_boot_sessions boot
      where boot.vehicle_id = p_vehicle_id and boot.boot_id = incoming_boot_id
    )
  ) then
    return jsonb_build_object(
      'accepted', false, 'duplicate', false, 'rawRecorded', true,
      'currentUpdated', false, 'errorCode', 'TELEMETRY_OUT_OF_ORDER'
    );
  end if;

  if current_row.vehicle_id is null then
    insert into public.vehicle_boot_sessions(
      vehicle_id, boot_id, first_observed_at, last_observed_at, last_sequence
    ) values (p_vehicle_id, incoming_boot_id, observed_at, observed_at, incoming_sequence)
    on conflict (vehicle_id, boot_id) do update set
      last_observed_at = greatest(public.vehicle_boot_sessions.last_observed_at, excluded.last_observed_at),
      last_sequence = greatest(public.vehicle_boot_sessions.last_sequence, excluded.last_sequence);
  elsif current_row.boot_id <> incoming_boot_id then
    update public.vehicle_boot_sessions
    set retired_at = coalesce(retired_at, received_at)
    where vehicle_id = p_vehicle_id and boot_id = current_row.boot_id;
    insert into public.vehicle_boot_sessions(
      vehicle_id, boot_id, first_observed_at, last_observed_at, last_sequence
    ) values (p_vehicle_id, incoming_boot_id, observed_at, observed_at, incoming_sequence);
  else
    update public.vehicle_boot_sessions
    set last_observed_at = greatest(last_observed_at, observed_at),
        last_sequence = greatest(last_sequence, incoming_sequence)
    where vehicle_id = p_vehicle_id and boot_id = incoming_boot_id;
  end if;

  insert into public.vehicle_state_current(
    vehicle_id, boot_id, sequence, frame_id, pose_x, pose_y, heading, battery,
    battery_voltage, vehicle_state, quality, current_route_job_id, current_leg_id,
    segment_id, segment_progress, lateral_m,
    connectivity, observed_at, received_at
  ) values (
    p_vehicle_id, incoming_boot_id, incoming_sequence, p_envelope #>> '{pose,frameId}',
    (p_envelope #>> '{pose,x}')::double precision, (p_envelope #>> '{pose,y}')::double precision,
    (p_envelope #>> '{pose,heading}')::double precision, (p_envelope #>> '{battery,percent}')::numeric,
    (p_envelope #>> '{battery,voltageV}')::numeric, (p_envelope ->> 'vehicleState')::public.vehicle_runtime_state,
    incoming_quality, job_row.id, leg_row.leg_id,
    route_segment, route_progress, route_lateral,
    'online', observed_at, received_at
  ) on conflict (vehicle_id) do update set
    boot_id = excluded.boot_id,
    sequence = excluded.sequence,
    frame_id = excluded.frame_id,
    pose_x = excluded.pose_x,
    pose_y = excluded.pose_y,
    heading = excluded.heading,
    battery = excluded.battery,
    battery_voltage = excluded.battery_voltage,
    vehicle_state = excluded.vehicle_state,
    quality = excluded.quality,
    current_route_job_id = excluded.current_route_job_id,
    current_leg_id = excluded.current_leg_id,
    -- 位置只在這一筆真的帶了位置時才覆蓋 —— 否則車子一停下來（不再送 route），
    -- 地圖上的它就會消失，而它其實還在原地。
    segment_id = coalesce(excluded.segment_id, public.vehicle_state_current.segment_id),
    segment_progress = coalesce(excluded.segment_progress, public.vehicle_state_current.segment_progress),
    lateral_m = coalesce(excluded.lateral_m, public.vehicle_state_current.lateral_m),
    connectivity = 'online',
    observed_at = excluded.observed_at,
    received_at = excluded.received_at;

  if job_row.delivery_id is not null then
    select * into delivery_row from public.deliveries where id = job_row.delivery_id;
    insert into public.delivery_progress_current(
      delivery_id, version, segment_id, progress, connectivity, position_quality,
      observed_at, updated_at, route_job_id, leg_id, leg_index, leg_count, lateral_m,
      route_adherence, boot_id, sequence, last_known_good_at,
      route_graph_version, route_graph_checksum, projection_version
    ) values (
      delivery_row.id, delivery_row.version,
      case when incoming_quality in ('valid','degraded') then route_segment else null end,
      case when incoming_quality in ('valid','degraded') then route_progress else null end,
      'online', incoming_quality::public.position_quality, observed_at, received_at,
      job_row.id, leg_row.leg_id, leg_row.leg_index, job_row.leg_count, route_lateral,
      case when incoming_quality = 'off_route' then 'off_route' else 'on_route' end,
      incoming_boot_id, incoming_sequence,
      case when incoming_quality in ('valid','degraded') then observed_at else null end,
      graph_version, job_row.route_graph_checksum, 1
    ) on conflict (delivery_id) do update set
      version = excluded.version,
      segment_id = case when incoming_quality in ('valid','degraded') then excluded.segment_id else public.delivery_progress_current.segment_id end,
      progress = case when incoming_quality in ('valid','degraded') then excluded.progress else public.delivery_progress_current.progress end,
      connectivity = 'online',
      position_quality = excluded.position_quality,
      observed_at = excluded.observed_at,
      updated_at = excluded.updated_at,
      route_job_id = excluded.route_job_id,
      leg_id = excluded.leg_id,
      leg_index = excluded.leg_index,
      leg_count = excluded.leg_count,
      lateral_m = excluded.lateral_m,
      route_adherence = excluded.route_adherence,
      boot_id = excluded.boot_id,
      sequence = excluded.sequence,
      last_known_good_at = case when incoming_quality in ('valid','degraded') then excluded.last_known_good_at else public.delivery_progress_current.last_known_good_at end,
      route_graph_version = excluded.route_graph_version,
      route_graph_checksum = excluded.route_graph_checksum,
      projection_version = public.delivery_progress_current.projection_version + 1;
    perform private.broadcast_delivery_projection(delivery_row.id);
  end if;
  if job_row.kind = 'validation' then perform private.broadcast_route_job_projection(job_row.id); end if;
  return jsonb_build_object('accepted',true,'duplicate',false,'currentUpdated',true);
end;
$$;

-- 4e. 給畫面用的可下單組合，多帶場地，前端據此只列出同場地的站。
create or replace function public.get_serviceable_stop_pairs()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'fromStopCode', pair.from_stop_code,
    'toStopCode', pair.to_stop_code,
    'siteCode', (
      select graph.site_code from public.delivery_locations location
      join public.route_graph_versions graph on graph.id = location.route_graph_version_id and graph.status = 'active'
      where location.code = pair.from_stop_code limit 1
    )
  ) order by pair.from_stop_code, pair.to_stop_code), '[]'::jsonb)
  from public.serviceable_stop_pairs pair;
$$;

commit;
