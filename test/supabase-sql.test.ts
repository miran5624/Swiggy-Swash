import { describe, expect, it } from 'vitest';
import migrationSql from '../supabase/migrations/20261222000100_init_schema.sql?raw';
import rpcSql from '../supabase/migrations/20261222000200_rpc_functions.sql?raw';
import realtimeSql from '../supabase/migrations/20261222000300_realtime_window_counts.sql?raw';
import opsSql from '../supabase/migrations/20261222000400_ops_and_arrival_alert.sql?raw';
import demoPanelSql from '../supabase/migrations/20261222000500_demo_panel.sql?raw';
import hardeningSql from '../supabase/migrations/20261222000600_security_hardening.sql?raw';
import polishSql from '../supabase/migrations/20261222000700_audit_polish.sql?raw';
import seedSql from '../supabase/seed.sql?raw';
import sqlTests from '../supabase/tests/rpc_and_rls.test.sql?raw';
import auditTests from '../supabase/tests/security_audit.test.sql?raw';

describe('Supabase migration schema & security invariants', () => {
  const tables = [
    'profiles',
    'gates',
    'restaurants',
    'menu_items',
    'drop_windows',
    'fee_tiers',
    'orders',
    'order_items',
    'order_pins',
  ];

  for (const table of tables) {
    it(`creates and enables RLS on public.${table}`, () => {
      expect(migrationSql).toContain(`create table public.${table}`);
      expect(migrationSql).toContain(`alter table public.${table} enable row level security;`);
    });
  }

  it('stores money as integer paise and enforces lock_at = drop_at - 20 minutes', () => {
    expect(migrationSql).toContain('price_paise integer not null');
    expect(migrationSql).toContain('fee_paise integer not null');
    expect(migrationSql).toContain('food_total_paise integer not null');
    expect(migrationSql).toContain('final_fee_paise integer');
    expect(migrationSql).toContain('unit_price_paise integer not null');
    expect(migrationSql).toContain("lock_at = drop_at - interval '20 minutes'");
    expect(migrationSql).toContain("new.lock_at := new.drop_at - interval '20 minutes';");
  });

  it('prevents client role changes and direct order mutations', () => {
    expect(migrationSql).toContain('grant update (name) on public.profiles to authenticated;');
    expect(migrationSql).toContain('create trigger profiles_prevent_role_change');
    expect(migrationSql).not.toMatch(/on\s+public\.orders\s+for\s+(insert|update|delete)/i);
    expect(migrationSql).not.toMatch(/on\s+public\.order_items\s+for\s+(insert|update|delete)/i);
    expect(migrationSql).not.toMatch(/on\s+public\.order_pins\s+for\s+(insert|update|delete)/i);
    expect(migrationSql).not.toMatch(/on\s+public\.profiles\s+for\s+insert/i);
  });

  it('restricts order_pins reads strictly to owning student (not rider/admin)', () => {
    const pinPolicyMatch = migrationSql.match(
      /create policy "order_pins_select_student_own_only"[\s\S]*?;/,
    );
    expect(pinPolicyMatch).not.toBeNull();
    const pinPolicy = pinPolicyMatch?.[0] ?? '';
    expect(pinPolicy).toContain("current_user_role()) = 'student'");
    expect(pinPolicy).toContain('o.user_id = (select auth.uid())');
    expect(pinPolicy).not.toContain('rider');
    expect(pinPolicy).not.toContain('admin');
  });

  it('creates profiles on signup with student role and generates IST windows', () => {
    expect(migrationSql).toContain('on auth.users');
    expect(migrationSql).toContain("values (new.id, v_name, 'student')");
    expect(migrationSql).toContain("timezone('Asia/Kolkata'");
    expect(migrationSql).toContain("time '20:30'");
    expect(migrationSql).toContain("time '21:45'");
    expect(migrationSql).toContain("time '23:00'");
    expect(migrationSql).toContain('values (0), (1)');
  });
});

describe('Supabase seed data invariants', () => {
  it('seeds required gates and fee tiers in integer paise', () => {
    expect(seedSql).toContain("('Hostel-J')");
    expect(seedSql).toContain("('Hostel-I')");
    expect(seedSql).toContain("('Main Gate')");
    expect(seedSql).toContain('(1, 4500)');
    expect(seedSql).toContain('(5, 2500)');
    expect(seedSql).toContain('(10, 1000)');
  });

  it('seeds 3 fake Adityapur restaurants in one cluster and 15 items priced Rs 99..180', () => {
    const restaurantMatches = seedSql.match(/\(Demo\)', 'adityapur-main', true\)/g) ?? [];
    expect(restaurantMatches).toHaveLength(3);

    const itemPrices = [...seedSql.matchAll(/\(Demo\)', '[^']+', (\d+), (\d+)\)/g)].map((m) => ({
      price: Number(m[1]),
      prep: Number(m[2]),
    }));
    expect(itemPrices).toHaveLength(15);
    for (const item of itemPrices) {
      expect(Number.isInteger(item.price)).toBe(true);
      expect(item.price).toBeGreaterThanOrEqual(9900);
      expect(item.price).toBeLessThanOrEqual(18000);
      expect(item.prep).toBeGreaterThan(0);
    }
    expect(seedSql).toContain('select public.generate_drop_windows(now());');
  });
});

describe('Supabase RPC functions & SQL test suite invariants', () => {
  const rpcs = [
    'place_order',
    'cancel_order',
    'window_stats',
    'lock_window',
    'verify_pin',
    'claim_demo_role',
  ];

  for (const fn of rpcs) {
    it(`defines public.${fn} as security definer with auth check and fixed search_path`, () => {
      const fnMatch = rpcSql.match(
        new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`),
      );
      expect(fnMatch).not.toBeNull();
      const body = fnMatch?.[0] ?? '';
      expect(body).toContain('security definer');
      expect(body).toContain('set search_path =');
      expect(body).toContain('auth.uid()');
      expect(rpcSql).toContain(`revoke all on function public.${fn}`);
    });
  }

  it('stores no demo passcode or hash in the repo and locks down demo_role_secrets', () => {
    expect(rpcSql).toContain('alter table public.demo_role_secrets enable row level security;');
    expect(rpcSql).toContain('revoke all on public.demo_role_secrets from public, anon, authenticated;');
    expect(rpcSql).not.toMatch(/insert\s+into\s+public\.demo_role_secrets/i);
  });

  it('enforces one active order per user per window and covers all requested SQL tests', () => {
    expect(rpcSql).toContain('orders_one_active_per_user_window_idx');
    expect(sqlTests).toContain('begin;');
    expect(sqlTests).toContain('rollback;');
    expect(sqlTests).toContain('PASS TEST 1: late order');
    expect(sqlTests).toContain('PASS TEST 2: forged price');
    expect(sqlTests).toContain('PASS TEST 3a: fee tiers verified at 4/5/9/10');
    expect(sqlTests).toContain('PASS TEST 4: PIN RLS');
    expect(sqlTests).toContain('PASS TEST 5: wrong PIN locks out');
    expect(sqlTests).toContain('PASS TEST 6: student calling verify_pin');
  });

  it('broadcasts only aggregate window counts via realtime.send with no PII', () => {
    expect(realtimeSql).toContain('realtime.send(');
    expect(realtimeSql).toContain("'window-counts'");
    expect(realtimeSql).toContain("'counts_updated'");
    expect(realtimeSql).toContain('security definer');
    expect(realtimeSql).toContain('set search_path =');
    const payloadMatch = realtimeSql.match(/v_payload := jsonb_build_object\([\s\S]*?\);/);
    expect(payloadMatch).not.toBeNull();
    const payload = payloadMatch?.[0] ?? '';
    expect(payload).toContain("'order_count'");
    expect(payload).toContain("'current_fee_paise'");
    expect(payload).not.toMatch(/user_id|order_id|'pin'|'name'/i);
  });

  it('keeps order_pins completely out of get_window_manifest and PII out of send_arrival_alert', () => {
    const manifestMatch = opsSql.match(
      /create or replace function public\.get_window_manifest[\s\S]*?\$\$;/,
    );
    expect(manifestMatch).not.toBeNull();
    const manifestBody = manifestMatch?.[0] ?? '';
    expect(manifestBody).toContain('security definer');
    expect(manifestBody).toContain('set search_path =');
    expect(manifestBody).toContain('auth.uid()');
    expect(manifestBody).toContain("('rider', 'admin')");
    expect(manifestBody).not.toMatch(/from\s+public\.order_pins|join\s+public\.order_pins/i);
    expect(manifestBody).not.toContain("'pin'");

    const alertMatch = opsSql.match(
      /create or replace function public\.send_arrival_alert[\s\S]*?\$\$;/,
    );
    expect(alertMatch).not.toBeNull();
    const alertBody = alertMatch?.[0] ?? '';
    expect(alertBody).toContain('security definer');
    expect(alertBody).toContain('realtime.send(');
    expect(alertBody).toContain("'window-alerts'");
    expect(alertBody).toContain("'arriving_soon'");
    const payloadMatch = alertBody.match(/v_payload := jsonb_build_object\([\s\S]*?\);/);
    const payload = payloadMatch?.[0] ?? '';
    expect(payload).not.toMatch(/user_id|order_id|'pin'|student/i);
  });

  it('guards admin demo panel RPCs and never deletes non-demo accounts or orders', () => {
    for (const fn of [
      'admin_create_demo_window',
      'admin_add_demo_student',
      'admin_reset_demo_data',
    ]) {
      const fnMatch = demoPanelSql.match(
        new RegExp(`create or replace function public\\.${fn}[\\s\\S]*?\\$\\$;`),
      );
      expect(fnMatch).not.toBeNull();
      const body = fnMatch?.[0] ?? '';
      expect(body).toContain('security definer');
      expect(body).toContain('set search_path =');
      expect(body).toContain('auth.uid()');
      expect(body).toContain("v_role is distinct from 'admin'");
      expect(demoPanelSql).toContain(`revoke all on function public.${fn}`);
    }

    expect(demoPanelSql).toContain("interval '23 minutes'");
    expect(demoPanelSql).toContain('is_demo = true');
    expect(demoPanelSql).toContain("email like 'sim-%@demo.invalid'");
    expect(demoPanelSql).toContain('o.is_demo = false');
    expect(demoPanelSql).not.toMatch(/return jsonb_build_object\([\s\S]*?'pin'/i);
  });

  it('hardens claim_demo_role with rate limiting and includes anon/student/rider audit tests', () => {
    expect(hardeningSql).toContain('create table if not exists public.demo_role_rate_limits');
    expect(hardeningSql).toContain(
      'alter table public.demo_role_rate_limits enable row level security;',
    );
    expect(hardeningSql).toContain(
      'revoke all on public.demo_role_rate_limits from public, anon, authenticated;',
    );
    expect(hardeningSql).toContain("'rate_limited'");
    expect(hardeningSql).toContain('v_user_limit integer := 5');
    expect(hardeningSql).toContain('v_global_limit integer := 25');
    expect(hardeningSql).toContain('and ft.fee_paise < v_current_fee_paise');
    expect(hardeningSql).toContain('char_length(name) <= 80');
    expect(hardeningSql).toContain("'^([1-9]|1[0-9]|20)$'");
    expect(auditTests).toContain('PASS AUDIT 1: anon blocked');
    expect(auditTests).toContain('PASS AUDIT 2: student blocked');
    expect(auditTests).toContain('PASS AUDIT 3: quantity > 20 rejected');
    expect(auditTests).toContain('PASS AUDIT 4: claim_demo_role locks out');
    expect(auditTests).toContain('PASS AUDIT 5: rider blocked');
  });

  it('uses a monotonic sequence for simulated student names with no PIN returned', () => {
    expect(polishSql).toContain('create sequence if not exists public.demo_student_seq');
    expect(polishSql).toContain(
      'revoke all on sequence public.demo_student_seq from public, anon, authenticated;',
    );
    expect(polishSql).toContain("nextval('public.demo_student_seq')");
    expect(polishSql).toContain("v_role is distinct from 'admin'");
    expect(polishSql).not.toMatch(/return jsonb_build_object\([\s\S]*?'pin'/i);
  });
});
