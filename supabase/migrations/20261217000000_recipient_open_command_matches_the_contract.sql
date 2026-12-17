-- 收件人輸入取件碼後排出的 OPEN_COMPARTMENT 要符合契約。
--
-- 原本的 payload 是 {actor, credentialType}，但 delivery-command.schema.json 的
-- payload 是 additionalProperties:false，沒有 credentialType。robot-api 的
-- GET /commands 會先把每一道指令拿去驗證契約，只要佇列裡有這一筆，整批回 500
-- SERVER_COMMAND_SCHEMA_INVALID —— 車上 agent 和置物艙電鎖都收不到任何指令。
-- 之前沒人碰到，是因為 GBM-01 的 has_compartment = false，這條路徑從沒走過；
-- 裝上 ESP32 電鎖、把 has_compartment 打開後第一個收件人就會踩到。
--
-- 這裡只改 payload（只留 actor）並補上與寄件人路徑相同的 preconditions，
-- 其餘邏輯與 20260901050000 一字不差。取件碼種類本來就記在
-- private.pickup_credentials.type，不需要送到車上。
begin;

create or replace function public.redeem_pickup_credential(
  p_public_ref uuid,
  p_digest bytea,
  p_attempt_id uuid,
  p_rate_scope bytea
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  delivery_row public.deliveries;
  credential_row private.pickup_credentials;
  created_command_id uuid;
  vehicle_has_compartment boolean;
begin
  insert into private.pickup_rate_limits(scope_hash, attempts)
  values (p_rate_scope, 1)
  on conflict (scope_hash) do update set attempts = private.pickup_rate_limits.attempts + 1;
  if (select attempts from private.pickup_rate_limits where scope_hash = p_rate_scope) > 20 then
    raise exception 'RATE_LIMITED';
  end if;
  select * into delivery_row from public.deliveries where public_ref = p_public_ref for update;
  if delivery_row.id is null or delivery_row.status <> 'awaiting_recipient' then
    raise exception 'PICKUP_CREDENTIAL_INVALID';
  end if;
  select * into credential_row from private.pickup_credentials
  where delivery_id = delivery_row.id and type = 'human_code' and state in ('active', 'locked')
  for update;
  if credential_row.id is null or credential_row.expires_at <= now() or credential_row.state = 'locked' then
    raise exception 'PICKUP_CREDENTIAL_INVALID';
  end if;

  if credential_row.digest <> p_digest then
    update private.pickup_credentials
    set attempts = least(attempts + 1, 5), state = case when attempts + 1 >= 5 then 'locked'::public.credential_state else state end
    where id = credential_row.id;
    insert into public.audit_logs(actor_type, intent, target_type, target_id, request_id, result)
    values ('recipient', 'REDEEM_PICKUP_CREDENTIAL', 'delivery', delivery_row.id, p_attempt_id, 'invalid');
    return jsonb_build_object('authorized', false);
  end if;

  select vehicle.has_compartment into vehicle_has_compartment
  from public.vehicles vehicle where vehicle.id = delivery_row.vehicle_id;
  if not coalesce(vehicle_has_compartment, true) then
    -- 沒有艙門，車上是開放式載台：驗證碼本來就是唯一的關卡，這裡不再多發
    -- 一道車輛必定拒絕的開艙指令，改為直接開放取件並記成人工證據。
    update private.pickup_credentials set state = 'used', used_at = now(),
      verified_attempt_id = coalesce(verified_attempt_id, p_attempt_id),
      delete_after = now() + interval '24 hours'
    where id = credential_row.id;
    if delivery_row.status = 'awaiting_recipient' then
      update public.deliveries set status = 'compartment_open_for_recipient', version = version + 1, updated_at = now()
      where id = delivery_row.id returning * into delivery_row;
      insert into public.delivery_status_history(delivery_id, version, from_status, to_status, event, actor_type, safe_metadata)
      values (
        delivery_row.id, delivery_row.version, 'awaiting_recipient', 'compartment_open_for_recipient',
        'RECIPIENT_OPEN_COMPLETED', 'recipient',
        jsonb_build_object('compartment', 'absent', 'assertedBy', 'recipient')
      );
      perform private.broadcast_delivery_projection(delivery_row.id);
    end if;
    insert into public.audit_logs(actor_type, intent, target_type, target_id, request_id, result)
    values ('recipient', 'REDEEM_PICKUP_CREDENTIAL', 'delivery', delivery_row.id, p_attempt_id, 'verified_open_without_compartment');
    return jsonb_build_object(
      'authorized', true,
      'requestId', p_attempt_id,
      'delivery', jsonb_build_object('publicRef', delivery_row.public_ref, 'status', delivery_row.status, 'version', delivery_row.version),
      'commandState', 'completed',
      'recipientAttempt', jsonb_build_object('verified', true, 'phase', 'open')
    );
  end if;

  if credential_row.verified_attempt_id is not null then
    select vehicle_command.command_id into created_command_id from public.vehicle_commands vehicle_command
    where vehicle_command.idempotency_key = credential_row.verified_attempt_id::text and vehicle_command.delivery_id = delivery_row.id;
  else
    update private.pickup_credentials set verified_attempt_id = p_attempt_id where id = credential_row.id;
    insert into public.vehicle_commands(
      correlation_id, delivery_id, vehicle_id, type, idempotency_key,
      expected_vehicle_state, expected_delivery_version, expires_at, payload,
      schema_version, preconditions
    ) values (
      gen_random_uuid(), delivery_row.id, delivery_row.vehicle_id, 'OPEN_COMPARTMENT', p_attempt_id::text,
      'arrived_dropoff', delivery_row.version, least(credential_row.expires_at, now() + interval '5 minutes'),
      jsonb_build_object('actor', 'recipient'),
      2, jsonb_build_object('allowedVehicleStates', jsonb_build_array('at_stop'))
    ) returning command_id into created_command_id;
  end if;

  insert into public.audit_logs(actor_type, intent, target_type, target_id, request_id, result)
  values ('recipient', 'REDEEM_PICKUP_CREDENTIAL', 'delivery', delivery_row.id, p_attempt_id, 'verified_open_pending');
  return jsonb_build_object(
    'authorized', true,
    'requestId', p_attempt_id,
    'delivery', jsonb_build_object('publicRef', delivery_row.public_ref, 'status', delivery_row.status, 'version', delivery_row.version),
    'commandState', 'queued',
    'recipientAttempt', jsonb_build_object('verified', true, 'phase', 'opening')
  );
exception
  when others then
    if sqlerrm like 'PICKUP_CREDENTIAL_%' then
      raise exception 'PICKUP_CREDENTIAL_INVALID';
    end if;
    raise;
end;
$$;
revoke all on function public.redeem_pickup_credential(uuid,bytea,uuid,bytea) from public, anon, authenticated;
grant execute on function public.redeem_pickup_credential(uuid,bytea,uuid,bytea) to service_role;

-- 已經排進佇列、還沒處理完的舊格式指令也一併修正，否則它會繼續讓整批 500。
update public.vehicle_commands
set payload = payload - 'credentialType'
where type = 'OPEN_COMPARTMENT'
  and payload ? 'credentialType'
  and status in ('queued', 'accepted');

commit;
