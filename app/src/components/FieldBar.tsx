import { useEffect, useRef, useState } from 'preact/hooks';

import type { BattleProjection, ReferenceEntryKind } from '../../../coach/src/protocol/types';
import { buildReferenceEntry } from '../../../coach/src/reference/entries';
import { FloatingTooltipCard, useDismissStaleHover } from './Tooltip';

export interface FieldBarProps {
  field: BattleProjection['field'];
}

interface FieldTooltipInfo {
  id: string;
  name: string;
  description: string;
}

interface FieldRowModel {
  key: string;
  label: string;
  valueText: string;
  active: boolean;
  valueAttr?: string;
  tooltip: FieldTooltipInfo[];
  className?: string;
}

function listOrNone(items: readonly string[]): string {
  return items.length > 0 ? items.join(', ') : 'None';
}

function tooltipInfoFor(kind: ReferenceEntryKind, value: string): FieldTooltipInfo {
  const entry = buildReferenceEntry(kind, value);
  if (entry) {
    return { id: entry.id, name: entry.name, description: entry.description };
  }
  return {
    id: `${kind}:${value}`,
    name: value,
    description: `${value} is active on the field.`,
  };
}

function tooltipInfosFor(kind: ReferenceEntryKind, values: readonly string[]): FieldTooltipInfo[] {
  return values.map((value) => tooltipInfoFor(kind, value));
}

function FieldConditionRow({ row }: { row: FieldRowModel }) {
  const [open, setOpen] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const tipId = `field-condition-tip-${row.key}`;
  useDismissStaleHover(open, rowRef, () => setOpen(false));

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const hoverHandlers = {
    onMouseEnter: () => setOpen(true),
    onMouseOver: () => setOpen(true),
    onMouseLeave: () => setOpen(false),
    onMouseOut: (event: MouseEvent) => {
      const next = event.relatedTarget as Node | null;
      const current = event.currentTarget as HTMLElement | null;
      if (!next || !current || !current.contains(next)) {
        setOpen(false);
      }
    },
  };

  return (
    <div
      ref={rowRef}
      class={`field-row field-tile${row.className ? ` ${row.className}` : ''}`}
      data-active={row.active ? 'true' : 'false'}
      data-value={row.valueAttr}
      tabIndex={0}
      aria-describedby={open ? tipId : undefined}
      {...hoverHandlers}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <dt>{row.label}</dt>
      <dd>{row.valueText}</dd>
      <FloatingTooltipCard
        open={open}
        triggerRef={rowRef}
        className="field-tooltip"
        id={tipId}
        maxWidthRem={16}
      >
        {row.tooltip.map((info) => (
          <span class="field-tooltip-item" key={info.id}>
            <strong class="field-tooltip-title">{info.name}</strong>
            <span class="field-tooltip-desc">{info.description}</span>
          </span>
        ))}
      </FloatingTooltipCard>
    </div>
  );
}

/** Field overview: side-grouped field effects (everyone / your side / opponent's side). */
export function FieldBar({ field }: FieldBarProps) {
  const terrainName = field.terrain
    ? field.terrain.toLowerCase().endsWith('terrain')
      ? field.terrain
      : `${field.terrain} Terrain`
    : null;

  const everyoneRows: FieldRowModel[] = [
    {
      key: 'weather',
      label: 'Weather',
      valueText: field.weather ?? 'None',
      active: Boolean(field.weather),
      valueAttr: field.weather ?? 'None',
      className: 'field-weather',
      tooltip: field.weather
        ? tooltipInfosFor('weather', [field.weather])
        : [{ id: 'weather:none', name: 'Weather', description: 'No weather is active.' }],
    },
    {
      key: 'terrain',
      label: 'Terrain',
      valueText: terrainName ?? 'None',
      active: Boolean(terrainName),
      valueAttr: terrainName ?? 'None',
      className: 'field-terrain',
      tooltip: terrainName
        ? tooltipInfosFor('terrain', [terrainName])
        : [{ id: 'terrain:none', name: 'Terrain', description: 'No terrain is active.' }],
    },
  ];
  if (field.pseudoWeather.length > 0) {
    everyoneRows.push({
      key: 'field-effects',
      label: 'Field effects',
      valueText: listOrNone(field.pseudoWeather),
      active: true,
      className: 'field-tile-wide',
      tooltip: field.pseudoWeather.map((value) => tooltipInfoFor('term', value)),
    });
  }

  const sideRows = (side: 'self' | 'opponent'): FieldRowModel[] => {
    const rows: FieldRowModel[] = [
      {
        key: `${side}-hazards`,
        label: 'Hazards',
        valueText: listOrNone(field.hazards[side]),
        active: field.hazards[side].length > 0,
        tooltip:
          field.hazards[side].length > 0
            ? tooltipInfosFor('hazard', field.hazards[side])
            : [
                {
                  id: `hazard:none:${side}`,
                  name: 'Hazards',
                  description: 'No entry hazards are set on this side.',
                },
              ],
      },
      {
        key: `${side}-screens`,
        label: 'Screens',
        valueText: listOrNone(field.screens[side]),
        active: field.screens[side].length > 0,
        tooltip:
          field.screens[side].length > 0
            ? tooltipInfosFor('screen', field.screens[side])
            : [
                {
                  id: `screen:none:${side}`,
                  name: 'Screens',
                  description: 'No screens are active on this side.',
                },
              ],
      },
    ];
    if (field.tailwind[side]) {
      rows.push({
        key: `${side}-tailwind`,
        label: 'Tailwind',
        valueText: 'Active',
        active: true,
        className: 'field-tile-tailwind',
        tooltip: tooltipInfosFor('term', ['tailwind']),
      });
    }
    return rows;
  };

  return (
    <section class="field-bar state-panel" aria-label="Battle field">
      <div class="field-groups">
        <section
          class="field-group field-group-everyone"
          aria-labelledby="field-group-everyone-title"
        >
          <h5 class="field-group-title" id="field-group-everyone-title">
            Everyone
          </h5>
          <dl class="field-details field-details-everyone">
            {everyoneRows.map((row) => (
              <FieldConditionRow key={row.key} row={row} />
            ))}
          </dl>
        </section>

        <section class="field-group field-group-self" aria-labelledby="field-group-self-title">
          <h5 class="field-group-title" id="field-group-self-title">
            Your side
          </h5>
          <dl class="field-details field-details-self">
            {sideRows('self').map((row) => (
              <FieldConditionRow key={row.key} row={row} />
            ))}
          </dl>
        </section>

        <section
          class="field-group field-group-opponent"
          aria-labelledby="field-group-opponent-title"
        >
          <h5 class="field-group-title" id="field-group-opponent-title">
            Opponent's side
          </h5>
          <dl class="field-details field-details-opponent">
            {sideRows('opponent').map((row) => (
              <FieldConditionRow key={row.key} row={row} />
            ))}
          </dl>
        </section>
      </div>
    </section>
  );
}
