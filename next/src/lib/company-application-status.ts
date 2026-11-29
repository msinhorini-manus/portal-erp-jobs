import type { MessageKey } from '@/i18n'

export const LABELS: Record<string, MessageKey> = { applied: 'panel.applicationStatus.applied', reviewing: 'panel.applicationStatus.reviewing', interview: 'panel.applicationStatus.interview', accepted: 'panel.applicationStatus.accepted', rejected: 'panel.applicationStatus.rejected', withdrawn: 'panel.applicationStatus.withdrawn' }
export const NEXT: Record<string, string[]> = { applied: ['reviewing', 'rejected', 'withdrawn'], reviewing: ['interview', 'accepted', 'rejected', 'withdrawn'], interview: ['accepted', 'rejected', 'withdrawn'] }
