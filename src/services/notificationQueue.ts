export type NotificationKind = 'error' | 'warning' | 'info' | 'success';

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  message: string;
  title?: string;
  input?: string;
  operation?: string;
  durationMs: number;
  sticky?: boolean;
  count: number;
  timestamp: number;
}

export interface PushNotificationOptions {
  kind: NotificationKind;
  message: string;
  title?: string;
  input?: string;
  operation?: string;
  durationMs?: number;
  sticky?: boolean;
}

export interface NotificationSnapshot {
  active: NotificationItem | null;
  queueLength: number;
  recentErrors: NotificationItem[];
  paused: boolean;
}

const PRIORITY: Record<NotificationKind, number> = {
  error: 4,
  warning: 3,
  info: 2,
  success: 1,
};

const DEFAULT_DURATION: Record<NotificationKind, number> = {
  success: 2200,
  info: 2200,
  warning: 2800,
  error: 3800,
};

type Listener = (snapshot: NotificationSnapshot) => void;

export class NotificationQueue {
  private active: NotificationItem | null = null;
  private queue: NotificationItem[] = [];
  private recentErrors: NotificationItem[] = [];
  private paused = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<Listener>();
  private seq = 0;

  private dedupKey(kind: NotificationKind, message: string, operation?: string): string {
    return `${kind}::${(operation || '').trim()}::${message.trim()}`;
  }

  push(opts: PushNotificationOptions): NotificationItem {
    const durationMs = opts.durationMs ?? DEFAULT_DURATION[opts.kind];
    const key = this.dedupKey(opts.kind, opts.message, opts.operation);
    const now = Date.now();

    // Deduplicate against active notification
    if (this.active && this.dedupKey(this.active.kind, this.active.message, this.active.operation) === key) {
      this.active = {
        ...this.active,
        count: this.active.count + 1,
        timestamp: now,
        input: opts.input ?? this.active.input,
        operation: opts.operation ?? this.active.operation,
        sticky: opts.sticky ?? this.active.sticky,
      };
      if (this.active.kind === 'error') {
        this.recordRecentError(this.active);
      }
      this.scheduleAutoDismiss();
      this.emit();
      return this.active;
    }

    // Deduplicate against queued notifications
    const existingIdx = this.queue.findIndex(
      (q) => this.dedupKey(q.kind, q.message, q.operation) === key
    );
    if (existingIdx >= 0) {
      const prev = this.queue[existingIdx];
      const updated: NotificationItem = {
        ...prev,
        count: prev.count + 1,
        timestamp: now,
        input: opts.input ?? prev.input,
        operation: opts.operation ?? prev.operation,
        sticky: opts.sticky ?? prev.sticky,
      };
      this.queue[existingIdx] = updated;
      if (updated.kind === 'error') {
        this.recordRecentError(updated);
      }
      this.emit();
      return updated;
    }

    const item: NotificationItem = {
      id: `notif_${now}_${++this.seq}`,
      kind: opts.kind,
      message: opts.message.trim(),
      title: opts.title,
      input: opts.input,
      operation: opts.operation,
      durationMs,
      sticky: opts.sticky,
      count: 1,
      timestamp: now,
    };

    if (item.kind === 'error') {
      this.recordRecentError(item);
    }

    if (!this.active) {
      this.active = item;
      this.scheduleAutoDismiss();
    } else if (PRIORITY[item.kind] > PRIORITY[this.active.kind]) {
      // Preempt lower-priority active item if it's still worth surfacing (or drop transient success)
      if (this.active.kind === 'error' || this.active.kind === 'warning') {
        this.queue.push(this.active);
        this.sortQueue();
      }
      this.active = item;
      this.scheduleAutoDismiss();
    } else {
      this.queue.push(item);
      this.sortQueue();
    }

    this.emit();
    return item;
  }

  success(message: string, title?: string): NotificationItem {
    return this.push({ kind: 'success', message, title });
  }

  info(message: string, title?: string): NotificationItem {
    return this.push({ kind: 'info', message, title });
  }

  warning(message: string, opts?: { title?: string; input?: string; operation?: string; sticky?: boolean }): NotificationItem {
    return this.push({ kind: 'warning', message, ...opts });
  }

  error(message: string, opts?: { title?: string; input?: string; operation?: string; sticky?: boolean; durationMs?: number }): NotificationItem {
    return this.push({ kind: 'error', message, ...opts });
  }

  dismissActive(): void {
    this.clearTimer();
    this.active = null;
    this.promoteNext();
    this.emit();
  }

  clearRecentErrors(): void {
    this.recentErrors = [];
    this.emit();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.clearTimer();
    } else {
      this.scheduleAutoDismiss();
    }
    this.emit();
  }

  getSnapshot(): NotificationSnapshot {
    return {
      active: this.active,
      queueLength: this.queue.length,
      recentErrors: [...this.recentErrors],
      paused: this.paused,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => {
      const pDiff = PRIORITY[b.kind] - PRIORITY[a.kind];
      if (pDiff !== 0) return pDiff;
      return b.timestamp - a.timestamp;
    });
  }

  private recordRecentError(item: NotificationItem): void {
    const key = this.dedupKey(item.kind, item.message, item.operation);
    const filtered = this.recentErrors.filter(
      (e) => this.dedupKey(e.kind, e.message, e.operation) !== key
    );
    this.recentErrors = [item, ...filtered].slice(0, 8);
  }

  private promoteNext(): void {
    if (this.queue.length === 0) return;
    this.sortQueue();
    this.active = this.queue.shift() || null;
    if (this.active) {
      this.scheduleAutoDismiss();
    }
  }

  private scheduleAutoDismiss(): void {
    this.clearTimer();
    if (!this.active || this.paused || this.active.sticky) return;
    const ms = Math.max(1000, this.active.durationMs);
    this.timer = setTimeout(() => {
      this.active = null;
      this.promoteNext();
      this.emit();
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }
}

export const appNotifications = new NotificationQueue();
