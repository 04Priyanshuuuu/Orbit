import { useEffect } from 'react';

// Keep undo local to Orbit. Editable fields retain their native text history.
export function useUndoDelete(onRestore: (listId: string) => void, onError: (message: string) => void) {
  useEffect(() => {
    function undo(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !event.ctrlKey || event.altKey ||
          event.shiftKey || event.metaKey || event.key.toLowerCase() !== 'z') return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return;
      event.preventDefault();
      if (event.repeat) return;
      void window.orbit.undoDelete().then(id => {
        if (id) onRestore(id);
      }).catch(error => onError(error instanceof Error ? error.message : 'Unable to undo deletion.'));
    }
    window.addEventListener('keydown', undo);
    return () => window.removeEventListener('keydown', undo);
  }, [onRestore, onError]);
}
