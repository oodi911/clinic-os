export type ListNavigationKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

/**
 * Computes the next highlighted index for keyboard-navigable lists.
 * Returns -1 when the list is empty. Arrow movement wraps; entering from
 * ArrowDown starts at the first item, while ArrowUp starts at the last item.
 */
export function moveListIndex(
  currentIndex: number,
  itemCount: number,
  key: ListNavigationKey
): number {
  if (itemCount <= 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return itemCount - 1;

  if (key === 'ArrowDown') {
    return currentIndex < 0 ? 0 : (currentIndex + 1) % itemCount;
  }

  return currentIndex < 0 ? itemCount - 1 : (currentIndex - 1 + itemCount) % itemCount;
}

export function isListNavigationKey(value: string): value is ListNavigationKey {
  return value === 'ArrowDown' || value === 'ArrowUp' || value === 'Home' || value === 'End';
}
