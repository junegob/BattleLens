import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { getItem } from '../../../coach/src/dex';
import { Icon } from './Icon';
import { ItemIcon } from './ItemIcon';
import { FloatingTooltipCard } from './Tooltip';

export interface ItemControlProps {
  itemName: string;
  disabled?: boolean;
  onOpen: () => void;
  onClear: () => void;
}

function safeItem(name: string) {
  if (!name) return null;
  try {
    const found = getItem(name);
    return found?.exists ? found : null;
  } catch {
    return null;
  }
}

/**
 * Compact inline item control for the Pokémon data row. Hovering or focusing the trigger shows the
 * item's description tooltip; clicking opens the item chooser popup.
 */
export function ItemControl({ itemName, disabled = false, onOpen, onClear }: ItemControlProps) {
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const item = useMemo(() => safeItem(itemName), [itemName]);
  const tipId = `item-tip-${(item?.name ?? itemName ?? 'none')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .toLowerCase()}`;

  useEffect(() => {
    if (!tooltipOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setTooltipOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [tooltipOpen]);

  const description = item?.shortDesc || item?.desc || 'No description available.';
  const flingPower = item && typeof item.fling === 'number' && item.fling > 0 ? item.fling : null;

  return (
    <div class="set-id-field id-control id-control-item current-item">
      <button
        ref={triggerRef}
        type="button"
        class="current-item-select item-select-trigger"
        aria-label={itemName ? `Replace item (currently ${itemName})` : 'Choose item'}
        aria-describedby={tooltipOpen && item ? tipId : undefined}
        disabled={disabled}
        onClick={onOpen}
        onMouseEnter={() => {
          if (item) setTooltipOpen(true);
        }}
        onMouseLeave={() => setTooltipOpen(false)}
        onMouseOver={() => {
          if (item) setTooltipOpen(true);
        }}
        onMouseOut={(event) => {
          const next = (event as MouseEvent).relatedTarget as Node | null;
          const current = event.currentTarget as HTMLElement | null;
          if (!next || !current || !current.contains(next)) setTooltipOpen(false);
        }}
        onFocus={() => {
          if (item) setTooltipOpen(true);
        }}
        onBlur={() => setTooltipOpen(false)}
      >
        {itemName ? (
          <ItemIcon item={itemName} class="id-control-icon current-item-icon" />
        ) : (
          <Icon name="plus" class="id-control-icon" />
        )}
        <span class="current-item-label">{itemName || 'No item'}</span>
      </button>
      {itemName && (
        <button
          type="button"
          class="current-item-clear"
          aria-label="Clear item"
          title="Clear item"
          disabled={disabled}
          onClick={onClear}
        >
          <Icon name="close" class="button-icon" />
        </button>
      )}
      {tooltipOpen && item && (
        <FloatingTooltipCard
          open={tooltipOpen && Boolean(item)}
          triggerRef={triggerRef}
          className="item-detail-card"
          id={tipId}
          maxWidthRem={20}
        >
          <span class="item-detail-head">
            <ItemIcon item={item.name} class="item-detail-icon" />
            <strong>{item.name}</strong>
            {flingPower !== null && (
              <span class="current-item-fling">
                <span>Fling power</span>
                <strong>{flingPower}</strong>
              </span>
            )}
          </span>
          <span class="item-detail-desc">{description}</span>
        </FloatingTooltipCard>
      )}
    </div>
  );
}
