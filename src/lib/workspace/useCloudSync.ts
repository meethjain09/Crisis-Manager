import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserSession } from '../auth/authService';
import type { SavedPlan } from './scenarioStore';
import {
  loadSyncMeta,
  markPendingSync,
  recordPlanTombstone,
  syncUserPlans,
  type SyncStatus,
} from './syncManager';

const DEBOUNCE_MS = 1_200;

function plansDiffer(a: readonly SavedPlan[], b: readonly SavedPlan[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    const left = a.at(i);
    const right = b.at(i);
    if (!left || !right || left.id !== right.id || left.updatedAt !== right.updatedAt) {
      return true;
    }
  }
  return false;
}

export function useCloudSync(params: {
  session: UserSession;
  plans: readonly SavedPlan[];
  onApplyMergedPlans: (merged: SavedPlan[]) => void;
}): {
  syncStatus: SyncStatus;
  triggerSync: () => void;
  markLocalMutation: () => void;
  markPlanDeleted: (planId: string) => void;
} {
  const { session, plans, onApplyMergedPlans } = params;
  const canCloudSync = !session.isDemo && Boolean(session.token);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    session.isDemo ? 'demo-local' : session.token ? 'syncing' : 'local-only',
  );

  const plansRef = useRef(plans);
  const onApplyRef = useRef(onApplyMergedPlans);
  const inFlightRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const triggerSyncRef = useRef<() => void>(() => {});

  useEffect(() => {
    plansRef.current = plans;
  }, [plans]);

  useEffect(() => {
    onApplyRef.current = onApplyMergedPlans;
  }, [onApplyMergedPlans]);

  const scheduleSync = useCallback(() => {
    if (!canCloudSync || typeof window === 'undefined') return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      triggerSyncRef.current();
    }, DEBOUNCE_MS);
  }, [canCloudSync]);

  const triggerSync = useCallback(() => {
    if (!canCloudSync || inFlightRef.current) return;
    inFlightRef.current = true;
    setSyncStatus('syncing');
    void syncUserPlans(session, plansRef.current).then((result) => {
      inFlightRef.current = false;
      setSyncStatus(result.status);
      if (result.status === 'synced' && plansDiffer(plansRef.current, result.plans)) {
        onApplyRef.current(result.plans);
      }
      if (result.status === 'synced' && loadSyncMeta(session.userId).pendingSync) {
        scheduleSync();
      }
    });
  }, [canCloudSync, session, scheduleSync]);

  useEffect(() => {
    triggerSyncRef.current = triggerSync;
  }, [triggerSync]);

  const markLocalMutation = useCallback(() => {
    if (!canCloudSync) return;
    markPendingSync(session.userId);
    scheduleSync();
  }, [canCloudSync, session.userId, scheduleSync]);

  const markPlanDeleted = useCallback(
    (planId: string) => {
      if (session.isDemo) return;
      recordPlanTombstone(session.userId, planId);
      if (canCloudSync) scheduleSync();
    },
    [session.isDemo, session.userId, canCloudSync, scheduleSync],
  );

  useEffect(() => {
    if (!canCloudSync) return;
    triggerSync();
    const handleOnline = () => triggerSync();
    const handleOffline = () => setSyncStatus('offline-pending');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [canCloudSync, triggerSync]);

  return { syncStatus, triggerSync, markLocalMutation, markPlanDeleted };
}
