/**
 * One topic of a hub (17-3): the data a HubRow and a HubTile share, so a hub can show the same
 * topics as rows on a phone and as tiles on desktop (spec: the Анализи hub, "same component data,
 * two layouts").
 */
import type { ComponentType, ReactNode } from 'react';

export interface HubTopic {
  href: string;
  title: string;
  icon?: ComponentType;
  /** The live value ("2 члена", "Храна · 240 €"). */
  value?: ReactNode;
  /** One short line: what the topic is, or what the value means ("най-много този месец"). */
  description?: string;
  /** The value is still loading: a skeleton line in its place. */
  isLoading?: boolean;
  /** No data yet (D4): the condition, already translated ("първите разходи"). */
  notYet?: string;
}

/** Not-yet only with a condition to name: an empty string would read "Ще се появи след ". */
export const isNotYet = (notYet: string | undefined): notYet is string =>
  typeof notYet === 'string' && notYet.trim() !== '';
