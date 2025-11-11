import { test, expect, Page } from '@playwright/test';

test.describe('Lupo & Neo Activity Scout', () => {
  test('search flow surfaces play areas and favorites can be saved', async ({
    page,
  }) => {
    await mockApis(page);
    await page.goto('/');

    await expect(
      page.getByRole('heading', {
        name: 'Find dog-friendly play spots and weather-ready activities.',
      })
    ).toBeVisible();

    await page.getByLabel('City, address, or landmark').fill('Aust');

    const option = page
      .getByRole('option', { name: /Austin, Texas, USA/ })
      .first();
    await expect(option).toBeVisible();
    await option.click();

    await expect(
      page.getByRole('heading', { name: 'Central Bark Meadows' })
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'South River Dog Run' })
    ).toBeVisible();

    await expect(page.getByText('Temp: 24°C')).toBeVisible();

    await page
      .getByRole('button', { name: 'Save to favorites' })
      .first()
      .click();

    await expect(
      page
        .locator('#favoritesList')
        .getByRole('heading', { name: 'Central Bark Meadows' })
    ).toBeVisible();
    await expect(
      page.locator('#favoritesList').getByRole('link', { name: 'Open in Maps' })
    ).toHaveAttribute('href', /30\.27,-97\.75/);
  });
});

async function mockApis(page: Page) {
  await page.route('https://nominatim.openstreetmap.org/**', (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          display_name: 'Austin, Texas, USA',
          lat: 30.2672,
          lon: -97.7431,
        },
      ]),
    });
  });

  await page.route('https://api.open-meteo.com/**', (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        current: {
          temperature_2m: 24,
          apparent_temperature: 26,
          precipitation: 0.1,
          wind_speed_10m: 4.6,
          time: new Date().toISOString(),
        },
      }),
    });
  });

  await page.route('https://overpass-api.de/api/interpreter**', (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        elements: [
          {
            type: 'node',
            id: 101,
            lat: 30.27,
            lon: -97.75,
            tags: {
              name: 'Central Bark Meadows',
              leisure: 'dog_park',
              surface: 'grass',
            },
          },
          {
            type: 'way',
            id: 202,
            center: { lat: 30.265, lon: -97.74 },
            tags: {
              name: 'South River Dog Run',
              leisure: 'park',
              surface: 'dirt',
            },
          },
        ],
      }),
    });
  });
}
