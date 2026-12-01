import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get, ApiError } from './api';
import { IS_GITHUB } from './mode';
import type { Me, Partner } from './types';
import { useToast } from '../components/Toast';

interface SessionValue {
  me: Partner;
  partners: Partner[];
  brandName: string;
  online: number[];
  connected: boolean;
  partnerOf: (id: number) => Partner | undefined;
  other: Partner | undefined;
}

const SessionCtx = createContext<SessionValue | null>(null);

export function useSession() {
  const v = useContext(SessionCtx);
  if (!v) throw new Error('useSession outside provider');
  return v;
}

export function useMeQuery() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => get<Me>('/auth/me'),
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 2,
    staleTime: 60_000,
  });
}

/** Provides the signed-in partner + live realtime sync with the other partner. */
export function SessionProvider({ me, children }: { me: Me; children: ReactNode }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [online, setOnline] = useState<number[]>(me.online);
  const [connected, setConnected] = useState(false);
  const meId = me.user.id;
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    if (!IS_GITHUB) return;
    // GitHub edition: the backend polls the data repo and reports partner changes.
    let unsub: (() => void) | undefined;
    let cancelled = false;
    import('../github/backend').then(({ subscribe }) => {
      if (cancelled) return;
      setConnected(true);
      unsub = subscribe((e) => {
        if (e.type === 'status') setConnected(e.connected);
        else {
          qc.invalidateQueries();
          if (e.actorId !== meId) toastRef.current.show({ tone: 'info', title: 'Live update', message: e.summary });
        }
      });
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [qc, meId]);

  useEffect(() => {
    if (IS_GITHUB) return;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const connect = () => {
      es = new EventSource('/api/events');
      es.onopen = () => {
        setConnected(true);
        // Catch up on anything missed while disconnected.
        qc.invalidateQueries();
      };
      es.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'presence' || msg.type === 'hello') setOnline(msg.online);
        if (msg.type === 'change') {
          qc.invalidateQueries();
          if (msg.actorId !== meId) toastRef.current.show({ tone: 'info', title: 'Live update', message: msg.summary });
        }
      };
      es.onerror = () => {
        setConnected(false);
        es?.close();
        if (!closed) retry = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      es?.close();
    };
  }, [qc, meId]);

  const value: SessionValue = {
    me: me.user,
    partners: me.partners,
    brandName: me.brandName,
    online,
    connected,
    partnerOf: (id) => me.partners.find((p) => p.id === id),
    other: me.partners.find((p) => p.id !== me.user.id),
  };
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}
