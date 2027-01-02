import { createIcon } from '@chakra-ui/icons';

/**
 * A star: Цели. Chakra's own StarIcon fills its whole box, the icons next to it keep a margin in
 * theirs, so at the same size it looked bigger and heavier (Niki, 2027-01-02).
 */
export const GoalIcon = createIcon({
  displayName: 'GoalIcon',
  viewBox: '0 0 24 24',
  d: 'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
});
