/** The words Niki gave for 17-12 (2027-01-02), and the two places that must say the same. */
import bg from '../../messages/bg.json';
import en from '../../messages/en.json';

it('the link to the categories and the page it opens have one name', () => {
  expect(bg.insightsHub.manageCategories).toBe('Управление на категории');
  expect(bg.categories.manageCategories).toBe(bg.insightsHub.manageCategories);
  expect(en.categories.manageCategories).toBe(en.insightsHub.manageCategories);
});

it('the row Прогноза: expenses for the whole month, not „до края“, which reads as money left', () => {
  expect(bg.hub.tile.forecastValue).toBe('~{amount} разходи за целия месец');
  expect(en.hub.tile.forecastValue).toBe('~{amount} in expenses for the whole month');
});

it('the row „Категории“ in Настройки', () => {
  expect([bg.settings.manageCategories, bg.settings.categoriesSummary]).toEqual([
    'Категории',
    'Добавяне и редактиране',
  ]);
});
