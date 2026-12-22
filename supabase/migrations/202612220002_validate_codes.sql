create or replace function private.valid_snapshot(data jsonb) returns boolean language plpgsql
immutable set search_path = '' as $$
declare
  item jsonb;
  seen int[] := '{}';
  n int := 0;
  k int;
begin
  if jsonb_typeof(data) <> 'array' or jsonb_array_length(data) <> 4
    or data->0 <> '1'::jsonb or jsonb_typeof(data->1) <> 'number'
    or (data->>1) !~ '^[0-9]{1,14}$' or jsonb_typeof(data->2) <> 'string'
    or (data->>2) !~ '^[a-f0-9]{12}$' or jsonb_typeof(data->3) <> 'array'
    or jsonb_array_length(data->3) not between 1 and 16 then return false; end if;
  for item in select jsonb_array_elements(data->3) loop
    if jsonb_typeof(item) <> 'array' or jsonb_array_length(item) <> 2
      or jsonb_typeof(item->0) <> 'number' or (item->>0) !~ '^([0-9]|1[0-5])$'
      or jsonb_typeof(item->1) <> 'string' or (item->>1) !~ '^[0-578ab]+$'
      then return false; end if;
    k := (item->>0)::int;
    if k = any(seen) then return false; end if;
    seen := array_append(seen,k);
    n := n + length(item->>1);
  end loop;
  return n between 1 and 500;
end $$;
