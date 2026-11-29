import type { Entry, LibraryState } from './library-domain.ts';
import type { SavedRecord } from './store.ts';
export type ImportScope = Pick<Entry, 'personId' | 'title' | 'category' | 'startDate' | 'endDate' | 'current'>;
export interface ImportDifference { entryId: string; title: string; source: string; key: SavedRecord['facts'][number]['key']; previous: string; incoming: string; kind: 'same' | 'different' }
/** Advisory comparisons only: never merge people, historical periods or differently named experiences. */
export function compareImport(state: LibraryState, scope: ImportScope, record: SavedRecord): ImportDifference[] {
  const result: ImportDifference[] = [];
  for (const entry of state.entries) {
    if (entry.deleted || entry.personId !== scope.personId || entry.category !== scope.category ||
        entry.startDate !== scope.startDate || entry.endDate !== scope.endDate || entry.current !== scope.current ||
        (scope.category !== 'profile' && entry.title !== scope.title)) continue;
    for (const fact of record.facts) {
      const old = entry.facts.find(value => value.key === fact.key);
      if (old && (old.value.trim() !== fact.value.trim() || entry.title === scope.title)) result.push({ entryId: entry.id, title: entry.title, source: entry.source.label, key: fact.key,
        previous: old.value, incoming: fact.value, kind: old.value.trim() === fact.value.trim() ? 'same' : 'different' });
    }
  }
  return result;
}
