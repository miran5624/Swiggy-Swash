import { useState } from 'react';
import { formatRupees } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { Gate } from '../lib/types';
import { BrutalButton, BrutalCard, BrutalModal, BrutalSelect } from './ui';

export interface DemoPanelProps {
  gates: Gate[];
  selectedWindowId: string;
  selectedWindowOpen: boolean;
  onWindowCreated: (windowId: string) => Promise<void>;
  onDataChanged: () => Promise<void>;
  onNotify: (message: string, tone: 'neutral' | 'success' | 'error') => void;
}

export function DemoPanel({
  gates,
  selectedWindowId,
  selectedWindowOpen,
  onWindowCreated,
  onDataChanged,
  onNotify,
}: DemoPanelProps) {
  const [gateId, setGateId] = useState(gates[0]?.id ?? '');
  const [busy, setBusy] = useState<'window' | 'student' | 'reset' | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  async function handleCreateDemoWindow() {
    if (!supabase) return;
    setBusy('window');
    const { data, error } = await supabase.rpc('admin_create_demo_window', {
      p_gate_id: gateId || null,
    });
    setBusy(null);

    if (error) {
      onNotify(error.message, 'error');
      return;
    }

    const res = data as { window_id: string; gate_name: string };
    onNotify(`Demo window created for ${res.gate_name} (locks in 3 min).`, 'success');
    await onWindowCreated(res.window_id);
  }

  async function handleAddSimulatedStudent() {
    if (!supabase || !selectedWindowId) return;
    setBusy('student');
    const { data, error } = await supabase.rpc('admin_add_demo_student', {
      p_window_id: selectedWindowId,
    });
    setBusy(null);

    if (error) {
      onNotify(error.message, 'error');
      return;
    }

    const res = data as { student_name: string; order_count: number; current_fee_paise: number };
    onNotify(
      `Added ${res.student_name} (${res.order_count} joined, fee now ${formatRupees(res.current_fee_paise)}).`,
      'success',
    );
    await onDataChanged();
  }

  async function handleResetDemoData() {
    if (!supabase) return;
    setBusy('reset');
    const { data, error } = await supabase.rpc('admin_reset_demo_data');
    setBusy(null);
    setConfirmResetOpen(false);

    if (error) {
      onNotify(error.message, 'error');
      return;
    }

    const res = data as {
      deleted_orders: number;
      deleted_windows: number;
      deleted_demo_students: number;
    };
    onNotify(
      `Reset complete: ${res.deleted_orders} demo orders, ${res.deleted_windows} demo windows, ${res.deleted_demo_students} simulated students removed. Real accounts untouched.`,
      'success',
    );
    await onDataChanged();
  }

  return (
    <>
      <BrutalCard variant="dashed" className="bd-stack">
        <div className="bd-status-bar">
          <h2 style={{ margin: 0 }}>Demo panel (admin only)</h2>
          <span className="nb-pill nb-pill--sand">Simulated</span>
        </div>
        <p className="nb-muted" style={{ margin: 0 }}>
          All simulated rows are flagged <code>is_demo = true</code>. Reset never touches real
          accounts or real orders.
        </p>

        {gates.length > 0 && (
          <BrutalSelect
            label="Gate for 3-minute demo window"
            value={gateId || gates[0]?.id || ''}
            onChange={(e) => setGateId(e.target.value)}
          >
            {gates.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </BrutalSelect>
        )}

        <div className="bd-stack">
          <BrutalButton
            variant="primary"
            fullWidth
            disabled={busy !== null}
            onClick={() => void handleCreateDemoWindow()}
          >
            {busy === 'window' ? 'Creating...' : 'Create 3-minute window'}
          </BrutalButton>

          <BrutalButton
            variant="success"
            fullWidth
            disabled={busy !== null || !selectedWindowId || !selectedWindowOpen}
            onClick={() => void handleAddSimulatedStudent()}
          >
            {busy === 'student' ? 'Adding student...' : 'Add 1 simulated student'}
          </BrutalButton>

          <BrutalButton
            variant="danger"
            fullWidth
            disabled={busy !== null}
            onClick={() => setConfirmResetOpen(true)}
          >
            {busy === 'reset' ? 'Resetting...' : 'Reset demo data'}
          </BrutalButton>
        </div>
      </BrutalCard>

      <BrutalModal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        badge="Confirm reset"
        title="Reset demo data?"
      >
        <p className="nb-muted" style={{ margin: '0 0 12px' }}>
          This deletes only rows flagged <code>is_demo = true</code> (simulated students, demo
          orders, and empty demo windows). Real student accounts and real orders stay untouched.
        </p>
        <div className="bd-actions-row">
          <BrutalButton variant="secondary" onClick={() => setConfirmResetOpen(false)}>
            Cancel
          </BrutalButton>
          <BrutalButton
            variant="primary"
            disabled={busy === 'reset'}
            onClick={() => void handleResetDemoData()}
          >
            {busy === 'reset' ? 'Resetting...' : 'Reset now'}
          </BrutalButton>
        </div>
      </BrutalModal>
    </>
  );
}
