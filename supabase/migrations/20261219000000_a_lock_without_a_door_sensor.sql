-- 有電鎖、沒有門感測器的置物艙。
--
-- GBM-01 裝上 ESP32 電鎖後 has_compartment 改成 true：開艙改走 OPEN_COMPARTMENT
-- 指令，由電鎖執行。但流程把「有艙門」等同於「有關門感測器」——
--   * 寄件端：has_compartment = true 時，LOAD_CONFIRMED 之後要等
--     record_departure_ready（只收 operator／service_role）。電鎖不會回報關門，
--     網站也沒有任何地方呼叫它，所以每一筆投遞都停在 loaded，畫面一直顯示
--     「正在確認艙門與移動條件」。2026-12-19 的 4d3979d0 就是這樣卡住的。
--   * 收件端：confirm_recipient_pickup 在 has_compartment = true 時一律拒絕，
--     收件人開了艙也沒有按鈕可以結束。
--
-- 這裡把兩件事分開：新增 vehicles.has_door_sensor（預設 false，現在沒有任何
-- 車有門感測器）。有艙門「而且」有門感測器才等感測器；否則照沒有艙門時的
-- 做法由當事人確認，證據如實記成 lock_without_door_sensor + assertedBy，
-- 不偽造感測器讀值。開艙仍然走指令，由電鎖執行。
--
-- 四個函式以 staging 上的現行定義（pg_get_functiondef）為底，只改上述判斷與
-- 投影欄位，其餘一字不差。
begin;

alter table public.vehicles add column if not exists has_door_sensor boolean not null default false;
comment on column public.vehicles.has_door_sensor is
  '置物艙是否有關門感測器會回報關門。false 時放件／取件完成由當事人確認（證據記為宣稱），開艙仍走 OPEN_COMPARTMENT 指令。';

CREATE OR REPLACE FUNCTION public.execute_delivery_intent_unlocked(p_delivery_id uuid, p_intent text, p_expected_version integer, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  delivery_row public.deliveries;
  prior_status public.delivery_status;
  next_status public.delivery_status;
  selected_vehicle public.vehicles;
  pickup_code text;
  selected_route_job_id uuid;
  created_command_id uuid;
  vehicle_has_compartment boolean;
  vehicle_has_door_sensor boolean;
  intent_evidence jsonb := '{}'::jsonb;
  prior_response jsonb;
begin
  if auth.uid() is null then raise exception 'RLS_DENIED' using errcode = '42501'; end if;
  select response_data into prior_response from private.idempotency_records
  where actor_scope = auth.uid()::text and operation = p_intent
    and idempotency_key = p_idempotency_key and expires_at > now();
  if prior_response is not null then return prior_response; end if;

  select * into delivery_row from public.deliveries where id = p_delivery_id for update;
  if delivery_row.id is null or delivery_row.sender_id <> auth.uid() then raise exception 'RLS_DENIED' using errcode = '42501'; end if;
  if delivery_row.version <> p_expected_version then raise exception 'DELIVERY_CONFLICT'; end if;
  prior_status := delivery_row.status;
  select code into pickup_code from public.delivery_locations where id = delivery_row.pickup_location_id;

  case p_intent
    when 'REQUEST_DISPATCH' then
      if delivery_row.status <> 'confirmed' then raise exception 'DELIVERY_INVALID_TRANSITION'; end if;
      select vehicle.* into selected_vehicle from public.vehicles vehicle
      where vehicle.active and vehicle.operational_status = 'available' and vehicle.current_stop_code is not null
        and not exists (
          select 1 from public.vehicle_reservations reservation
          where reservation.vehicle_id = vehicle.id and reservation.state = 'active'
        )
      order by vehicle.code for update skip locked limit 1;
      if selected_vehicle.id is null then raise exception 'VEHICLE_UNAVAILABLE'; end if;
      insert into public.vehicle_reservations(vehicle_id, delivery_id)
      values (selected_vehicle.id, p_delivery_id);
      update public.vehicles set operational_status = 'reserved', updated_at = now() where id = selected_vehicle.id;
      if selected_vehicle.current_stop_code = pickup_code then
        next_status := 'arrived_pickup';
      else
        -- 車子還得先開到放件站，而那一段同樣需要示教過。車停在人社一館、
        -- 放件站在圖資中心時沒有地圖也沒有路徑 —— 派出去只會在車端被拒絕。
        if not exists (
          select 1 from public.serviceable_stop_pairs pair
          where pair.from_stop_code = selected_vehicle.current_stop_code
            and pair.to_stop_code = pickup_code
        ) then
          raise exception 'NO_TAUGHT_ROUTE_TO_PICKUP';
        end if;
        selected_route_job_id := private.create_schematic_route_job(
          p_delivery_id, selected_vehicle.id, 'to_pickup', selected_vehicle.current_stop_code, pickup_code, auth.uid()
        );
        update public.vehicle_reservations set route_job_id = selected_route_job_id
        where delivery_id = p_delivery_id and state = 'active';
        next_status := 'dispatching';
      end if;
    when 'REQUEST_SENDER_OPEN' then
      if delivery_row.status <> 'arrived_pickup' then raise exception 'DELIVERY_INVALID_TRANSITION'; end if;
      select vehicle.has_compartment into vehicle_has_compartment
      from public.vehicles vehicle where vehicle.id = delivery_row.vehicle_id;
      if not coalesce(vehicle_has_compartment, true) then
        -- 沒有艙門就沒有東西可以開，也沒有指令可以等。原本這裡會送出一道車輛
        -- 必定以 COMMAND_TYPE_UNSUPPORTED 拒絕的指令，把投遞留在 arrived_pickup。
        next_status := 'compartment_open_for_sender';
        intent_evidence := jsonb_build_object('compartment', 'absent', 'assertedBy', 'sender');
      else
        insert into public.vehicle_commands(
          correlation_id, delivery_id, vehicle_id, type, idempotency_key,
          expected_delivery_version, schema_version, preconditions, expires_at, payload
        ) values (
          gen_random_uuid(), p_delivery_id, delivery_row.vehicle_id, 'OPEN_COMPARTMENT', p_idempotency_key,
          delivery_row.version, 2, jsonb_build_object('allowedVehicleStates', jsonb_build_array('at_stop')),
          now() + interval '5 minutes', jsonb_build_object('actor','sender')
        ) returning command_id into created_command_id;
        next_status := delivery_row.status;
      end if;
    when 'LOAD_CONFIRMED' then
      if delivery_row.status <> 'compartment_open_for_sender' then raise exception 'DELIVERY_INVALID_TRANSITION'; end if;
      next_status := 'loaded';
    when 'REQUEST_CANCEL' then
      if delivery_row.status = 'confirmed' and delivery_row.vehicle_id is null then
        next_status := 'cancelled';
      elsif delivery_row.status in ('dispatching','arrived_pickup','compartment_open_for_sender','loaded','in_transit') then
        next_status := 'cancel_requested';
        select id into selected_route_job_id from public.route_jobs
        where delivery_id = delivery_row.id and state in ('queued','running','safe_stop_requested')
        order by created_at desc limit 1 for update;
        insert into public.vehicle_commands(
          correlation_id, delivery_id, route_job_id, vehicle_id, type, idempotency_key,
          expected_delivery_version, schema_version, preconditions, expires_at, payload
        ) values (
          gen_random_uuid(), p_delivery_id, selected_route_job_id, delivery_row.vehicle_id, 'CANCEL', p_idempotency_key,
          delivery_row.version, 2, '{}'::jsonb, now() + interval '30 minutes', '{}'::jsonb
        ) returning command_id into created_command_id;
        if selected_route_job_id is not null then
          update public.route_jobs set state = 'safe_stop_requested', updated_at = now() where id = selected_route_job_id;
        end if;
      else
        raise exception 'DELIVERY_INVALID_TRANSITION';
      end if;
    else
      raise exception 'DELIVERY_INVALID_TRANSITION';
  end case;

  update public.deliveries set
    status = next_status,
    version = version + 1,
    vehicle_id = coalesce(public.deliveries.vehicle_id, selected_vehicle.id),
    updated_at = now(),
    terminal_reason = case when next_status = 'cancelled' then 'cancelled_before_reservation' else terminal_reason end
  where id = p_delivery_id returning * into delivery_row;

  insert into public.delivery_status_history(delivery_id, version, from_status, to_status, event, actor_type, actor_id, safe_metadata)
  values (
    p_delivery_id, delivery_row.version, prior_status, next_status,
    case when next_status = 'arrived_pickup' then 'VEHICLE_ARRIVED_PICKUP' else p_intent end,
    case when next_status = 'arrived_pickup' then 'system'::public.actor_type else 'sender'::public.actor_type end,
    auth.uid(), intent_evidence
  );

  -- 沒有關門感測器（沒有艙門，或只有電鎖沒有門感測器）：寄件人按下「關閉置物櫃」
  -- 是最後一個訊號，出發只能由這裡帶出去，否則投遞會停在 loaded 等一個永遠不會來
  -- 的回報。證據如實記成寄件人宣稱。
  if p_intent = 'LOAD_CONFIRMED' then
    select vehicle.has_compartment, vehicle.has_door_sensor
      into vehicle_has_compartment, vehicle_has_door_sensor
    from public.vehicles vehicle where vehicle.id = delivery_row.vehicle_id;
    if not coalesce(vehicle_has_compartment, true) or not coalesce(vehicle_has_door_sensor, true) then
      perform private.depart_from_pickup(
        p_delivery_id, 'sender'::public.actor_type,
        jsonb_build_object(
          'compartment', case when coalesce(vehicle_has_compartment, true) then 'lock_without_door_sensor' else 'absent' end,
          'assertedBy', 'sender')
      );
    end if;
  end if;

  prior_response := private.safe_delivery_projection(p_delivery_id);
  insert into private.idempotency_records(actor_scope, operation, idempotency_key, request_hash, response_data, response_reference)
  values (
    auth.uid()::text, p_intent, p_idempotency_key,
    encode(extensions.digest(concat_ws('|', p_delivery_id, p_expected_version, p_intent), 'sha256'), 'hex'),
    prior_response, p_delivery_id
  );
  insert into public.audit_logs(actor_type, actor_id, intent, target_type, target_id, request_id, result)
  values ('sender', auth.uid(), p_intent, 'delivery', p_delivery_id, gen_random_uuid(), 'success');
  perform private.broadcast_delivery_projection(p_delivery_id);
  return prior_response;
end;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_recipient_pickup(p_public_ref uuid, p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  delivery_row public.deliveries;
  has_compartment boolean;
  has_door_sensor boolean;
begin
  if auth.role() <> 'service_role' then raise exception 'RLS_DENIED' using errcode = '42501'; end if;
  select * into delivery_row from public.deliveries where public_ref = p_public_ref for update;
  if delivery_row.id is null or delivery_row.status <> 'compartment_open_for_recipient' then
    raise exception 'DELIVERY_INVALID_TRANSITION';
  end if;
  select vehicle.has_compartment, vehicle.has_door_sensor into has_compartment, has_door_sensor
  from public.vehicles vehicle where vehicle.id = delivery_row.vehicle_id;
  if coalesce(has_compartment, true) and coalesce(has_door_sensor, true) then
    -- 有艙門而且有門感測器：取件完成要由感測器回報，網頁不得代替它宣告。
    raise exception 'DELIVERY_INVALID_TRANSITION';
  end if;

  -- 沒有門可關，「已取出」和「已結束」之間沒有任何東西 —— 中間再放一個沒人
  -- 能離開的狀態，就是重蹈這次要修的覆轍。
  update public.deliveries
  set status = 'completed', version = version + 1, completed_at = now(), updated_at = now(),
      terminal_reason = coalesce(terminal_reason, 'recipient_confirmed_pickup')
  where id = delivery_row.id returning * into delivery_row;
  insert into public.delivery_status_history(
    delivery_id, version, from_status, to_status, event, actor_type, safe_metadata)
  values (
    delivery_row.id, delivery_row.version, 'compartment_open_for_recipient', 'completed',
    'RECIPIENT_PICKUP_CONFIRMED', 'recipient',
    jsonb_build_object(
      'compartment', case when coalesce(has_compartment, true) then 'lock_without_door_sensor' else 'absent' end,
      'assertedBy', 'recipient')
  );
  update private.pickup_credentials
  set state = 'used', used_at = coalesce(used_at, now()), delete_after = now() + interval '24 hours'
  where delivery_id = delivery_row.id and state <> 'used';
  insert into public.audit_logs(actor_type, intent, target_type, target_id, request_id, result)
  values ('recipient', 'CONFIRM_PICKUP', 'delivery', delivery_row.id, p_attempt_id, 'completed');
  perform private.broadcast_delivery_projection(delivery_row.id);
  return private.safe_delivery_projection(delivery_row.id);
end;
$function$;

CREATE OR REPLACE FUNCTION private.safe_delivery_projection(p_delivery_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'delivery', jsonb_build_object(
      'id', delivery.id,
      'publicRef', delivery.public_ref,
      -- 寄信失敗改人工轉交時，寄件人要同時給代號和取件碼。
      'pickupRef', delivery.pickup_ref,
      'status', delivery.status,
      'version', delivery.version,
      'pickupCode', pickup.code,
      'dropoffCode', dropoff.code,
      'itemType', delivery.item_type,
      'createdAt', delivery.created_at,
      'updatedAt', delivery.updated_at,
      'completedAt', delivery.completed_at,
      'terminalReason', delivery.terminal_reason
    ),
    'telemetry', jsonb_build_object(
      'projectionVersion', coalesce(progress.projection_version, 0),
      'position', case when progress.position_quality in ('valid','degraded') and progress.segment_id is not null
        then jsonb_build_object('segmentId', progress.segment_id, 'progress', progress.progress) else null end,
      'observedAt', progress.observed_at,
      -- 車輛還在不在，是車輛自己的事。progress 那一列是「這段路」的快照，
      -- 路跑完就凍結了 —— 拿它當車輛的連線狀態，會在車子好端端回報的時候
      -- 對使用者大字宣告「車輛目前離線」。
      'connectivity', coalesce(vehicle_state.connectivity, progress.connectivity, 'offline'::public.connectivity_state),
      'positionQuality', coalesce(progress.position_quality, 'pending'::public.position_quality),
      'activeEdgeIds', coalesce(to_jsonb(leg.allowed_segment_ids), '[]'::jsonb),
      'routePhase', job.kind,
      'routeFromStopCode', job.from_stop_code,
      'routeToStopCode', job.to_stop_code,
      'legIndex', progress.leg_index,
      'legCount', progress.leg_count,
      'vehicleState', vehicle_state.vehicle_state,
      -- 車輛自己在哪，跟這筆投遞走到哪是兩件事。停著的車沒有投遞進度，
      -- 但它仍然在某個地方 —— 地圖要畫得出來。
      'vehiclePosition', case when vehicle_state.segment_id is not null
        then jsonb_build_object('segmentId', vehicle_state.segment_id,
                                'progress', vehicle_state.segment_progress)
        else null end
    ),
    -- 最近一筆指令。errorCode 取該指令最後一個帶錯誤碼的事件，
    -- 讓畫面能說出車輛拒絕的理由，而不是靜靜地把按鈕重新打開。
    'command', (
      select jsonb_build_object(
        'type', latest_command.type,
        'state', latest_command.status,
        'issuedAt', latest_command.issued_at,
        'errorCode', (
          select event.error_code from public.vehicle_command_events event
          where event.command_id = latest_command.command_id and event.error_code is not null
          order by event.source_sequence desc limit 1
        )
      )
      from public.vehicle_commands latest_command
      where latest_command.delivery_id = delivery.id
      order by latest_command.issued_at desc, latest_command.command_id desc
      limit 1
    ),
    -- 這台車有沒有可遙控的置物艙。畫面要據此決定是等車輛開艙，還是請寄件人自己確認。
    'vehicle', jsonb_build_object('hasCompartment', coalesce(vehicle.has_compartment, true),
                               -- 沒有門感測器時，放件／取件完成由當事人確認。
                               'hasDoorSensor', coalesce(vehicle.has_door_sensor, true)),
    -- 寄件人看得到通知怎麼了，但看不到取件碼本身。
    'notification', (
      select jsonb_build_object(
        'state', notification.state,
        'channel', notification.channel,
        'maskedDestination', notification.masked_destination,
        'updatedAt', notification.updated_at
      )
      from public.notifications notification
      where notification.delivery_id = delivery.id
      order by notification.created_at desc limit 1
    ),
    'notificationState', (
      select notification.state from public.notifications notification
      where notification.delivery_id = delivery.id
      order by notification.created_at desc limit 1
    )
  )
  from public.deliveries delivery
  join public.delivery_locations pickup on pickup.id = delivery.pickup_location_id
  join public.delivery_locations dropoff on dropoff.id = delivery.dropoff_location_id
  left join public.delivery_progress_current progress on progress.delivery_id = delivery.id
  left join public.route_jobs job on job.id = progress.route_job_id
  left join public.route_job_legs leg on leg.route_job_id = job.id and leg.leg_index = progress.leg_index
  left join public.vehicle_state_current vehicle_state on vehicle_state.vehicle_id = delivery.vehicle_id
  left join public.vehicles vehicle on vehicle.id = delivery.vehicle_id
  where delivery.id = p_delivery_id;
$function$;

CREATE OR REPLACE FUNCTION public.get_pickup_context(p_public_ref uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'delivery', jsonb_build_object(
      'publicRef', delivery.public_ref,
      'pickupRef', delivery.pickup_ref,
      'status', delivery.status,
      'version', delivery.version,
      'dropoffCode', dropoff.code
    ),
    'pickupContext', jsonb_build_object(
      'stopName', dropoff.name,
      'stopDetail', dropoff.detail,
      'vehicleDisplayName', vehicle.display_name,
      'ready', delivery.status in ('awaiting_recipient','compartment_open_for_recipient','picked_up','completed'),
      -- 沒有艙門就沒有關門感測器可以等，取件頁要據此決定顯示什麼。
      'hasCompartment', coalesce(vehicle.has_compartment, true),
      'hasDoorSensor', coalesce(vehicle.has_door_sensor, true)
    ),
    'recipientAttempt', jsonb_build_object('attempts', 0, 'verified', false, 'phase', 'idle', 'error', '')
  )
  from public.deliveries delivery
  join public.delivery_locations dropoff on dropoff.id = delivery.dropoff_location_id
  left join public.vehicles vehicle on vehicle.id = delivery.vehicle_id
  where delivery.public_ref = p_public_ref
    and delivery.status in ('arrived_dropoff','awaiting_recipient','compartment_open_for_recipient','picked_up','completed');
$function$;

commit;
