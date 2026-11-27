export const LABELS: Record<string, string> = { applied: 'Recebida', reviewing: 'Em análise', interview: 'Entrevista', accepted: 'Aceita', rejected: 'Rejeitada', withdrawn: 'Retirada' }
export const NEXT: Record<string, string[]> = { applied: ['reviewing', 'rejected', 'withdrawn'], reviewing: ['interview', 'accepted', 'rejected', 'withdrawn'], interview: ['accepted', 'rejected', 'withdrawn'] }
